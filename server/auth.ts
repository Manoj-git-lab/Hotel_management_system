import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import type { User, UserRole } from '../src/shared/types';
import { getDb } from './db';

const EPHEMERAL_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  return envSecret && envSecret.length >= 16 ? envSecret : EPHEMERAL_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }
  const [, salt, hexDigest] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hexDigest, 'hex');
  if (derived.length !== expected.length) {
    return false;
  }
  return crypto.timingSafeEqual(derived, expected);
}

interface TokenPayload {
  uid: number;
  role: UserRole;
  exp: number;
}

export function signSessionToken(userId: number, role: UserRole): string {
  const payload: TokenPayload = {
    uid: userId,
    role,
    exp: Date.now() + 1000 * 60 * 60 * 12,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.uid || !parsed.role || parsed.exp < Date.now()) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export interface AuthenticatedRequest extends Request {
  currentUser?: User;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const payload = verifySessionToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.hotel_id, u.is_active, u.created_at,
              h.name AS hotel_name, h.city AS hotel_city
         FROM users u
         LEFT JOIN hotels h ON h.id = u.hotel_id
        WHERE u.id = ?`
    )
    .get(payload.uid) as Record<string, unknown> | undefined;

  if (!row || Number(row.is_active) !== 1) {
    res.status(401).json({ error: 'Account is inactive or unavailable.' });
    return;
  }

  req.currentUser = {
    id: Number(row.id),
    full_name: String(row.full_name),
    email: String(row.email),
    phone: String(row.phone),
    role: row.role as UserRole,
    hotel_id: row.hotel_id === null ? null : Number(row.hotel_id),
    hotel_name: row.hotel_name ? String(row.hotel_name) : null,
    hotel_city: row.hotel_city ? String(row.hotel_city) : null,
    is_active: Boolean(row.is_active),
    created_at: row.created_at ? String(row.created_at) : undefined,
  };
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    requireAuth(req, res, () => {
      const user = req.currentUser;
      if (!user || !allowedRoles.includes(user.role)) {
        res.status(403).json({ error: 'Access denied for your account role.' });
        return;
      }
      if ((user.role === 'manager' || user.role === 'housekeeping') && !user.hotel_id) {
        res.status(403).json({ error: 'Account is not assigned to any hotel property.' });
        return;
      }
      next();
    });
  };
}
