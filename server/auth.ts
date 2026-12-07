import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { User, UserRole } from '../src/shared/types';
import { getDb } from './db';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  let salt = '';
  let expectedHex = '';

  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return false;
    salt = parts[1] || '';
    expectedHex = parts[2] || '';
  } else {
    const parts = storedHash.split(':');
    if (parts.length !== 2) return false;
    salt = parts[0] || '';
    expectedHex = parts[1] || '';
  }

  if (!salt || !expectedHex) return false;

  try {
    const expected = Buffer.from(expectedHex, 'hex');
    if (expected.length === 0) return false;
    const derived = crypto.scryptSync(password, salt, expected.length);
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

interface TokenPayload {
  sub: number;
  role: UserRole;
  ver: number;
  jti: string;
  exp: number;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

export function signSessionToken(userId: number, role: UserRole, tokenVersion = 1): string {
  const payload: TokenPayload = {
    sub: userId,
    role,
    ver: tokenVersion,
    jti: crypto.randomBytes(12).toString('hex'),
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (
      !parsed ||
      typeof parsed.sub !== 'number' ||
      typeof parsed.ver !== 'number' ||
      typeof parsed.role !== 'string' ||
      typeof parsed.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function bumpUserTokenVersion(userId: number): number {
  const db = getDb();
  db.prepare(
    `UPDATE users
        SET token_version = COALESCE(token_version, 1) + 1,
            updated_at = datetime('now')
      WHERE id = ?`
  ).run(userId);
  const row = db
    .prepare(`SELECT token_version FROM users WHERE id = ?`)
    .get(userId) as { token_version: number } | undefined;
  return row ? Number(row.token_version) : 1;
}

export interface AuthenticatedRequest extends Request {
  currentUser?: User;
}

function resolveAuthenticatedUser(
  req: AuthenticatedRequest
): { status: number; error?: string; user?: User; hotelStatus?: string | null } {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return { status: 401, error: 'Authentication required. Please sign in.' };
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifySessionToken(token);
  if (!payload) {
    return { status: 401, error: 'Session expired or invalid. Please sign in again.' };
  }

  const row = getDb()
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.hotel_id, u.is_active, u.token_version, u.created_at,
              h.name AS hotel_name, h.city AS hotel_city, h.status AS hotel_status
         FROM users u
         LEFT JOIN hotels h ON h.id = u.hotel_id
        WHERE u.id = ?`
    )
    .get(payload.sub) as Record<string, unknown> | undefined;

  if (!row) {
    return { status: 401, error: 'Account not found.' };
  }
  if (Number(row.is_active) !== 1) {
    return { status: 403, error: 'Your account is currently suspended.' };
  }
  if (payload.role !== row.role || payload.ver !== Number(row.token_version ?? 1)) {
    return { status: 401, error: 'Session expired or revoked. Please sign in again.' };
  }

  return {
    status: 200,
    hotelStatus: row.hotel_status ? String(row.hotel_status) : null,
    user: {
      id: Number(row.id),
      full_name: String(row.full_name),
      email: String(row.email),
      phone: String(row.phone),
      role: row.role as UserRole,
      hotel_id: row.hotel_id === null ? null : Number(row.hotel_id),
      hotel_name: row.hotel_name ? String(row.hotel_name) : null,
      hotel_city: row.hotel_city ? String(row.hotel_city) : null,
      is_active: true,
      created_at: row.created_at ? String(row.created_at) : undefined,
    },
  };
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const result = resolveAuthenticatedUser(req);
  if (!result.user) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  req.currentUser = result.user;
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const result = resolveAuthenticatedUser(req);
    if (!result.user) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    if (!allowedRoles.includes(result.user.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    if ((result.user.role === 'manager' || result.user.role === 'housekeeping') && !result.user.hotel_id) {
      res.status(403).json({ error: 'Your account is not yet assigned to a hotel property.' });
      return;
    }
    if (
      (result.user.role === 'manager' || result.user.role === 'housekeeping') &&
      result.hotelStatus === 'suspended'
    ) {
      res.status(403).json({ error: 'Your assigned hotel property is currently suspended.' });
      return;
    }
    req.currentUser = result.user;
    next();
  };
}

export function createRateLimiter(options: {
  windowMs: number;
  maxAttempts: number;
  message?: string;
  keyFn?: (req: Request) => string;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  return (req: Request, res: Response, next: NextFunction): void => {
    if (process.env.STAYEASE_DISABLE_RATE_LIMIT === '1') {
      next();
      return;
    }

    const now = Date.now();
    if (hits.size > 500) {
      for (const [k, entry] of hits.entries()) {
        if (entry.resetAt <= now) hits.delete(k);
      }
    }

    const customKey = options.keyFn ? options.keyFn(req) : '';
    const clientKey = customKey
      ? `${req.path}:${customKey}`
      : `${req.ip || req.socket.remoteAddress || 'unknown'}:${req.path}`;

    const existing = hits.get(clientKey);
    if (!existing || existing.resetAt <= now) {
      hits.set(clientKey, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }

    existing.count += 1;
    if (existing.count > options.maxAttempts) {
      const retrySecs = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySecs));
      res.status(429).json({
        error: options.message || `Too many attempts. Please try again in ${retrySecs} seconds.`,
      });
      return;
    }

    next();
  };
}
