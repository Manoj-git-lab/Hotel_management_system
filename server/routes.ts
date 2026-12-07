import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import {
  calculateBookingTotal,
  calculateNights,
  canCheckIn,
  canCheckOut,
  nextRoomStatusOnTaskTransition,
  parsePositiveInt,
  validateBookingDateRange,
} from '../src/shared/rules';
import type { UserRole } from '../src/shared/types';
import {
  bumpUserTokenVersion,
  createRateLimiter,
  hashPassword,
  requireAuth,
  requireRole,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth';
import { getDb, withTransaction } from './db';
import { registerAiRoutes } from './ai';
import { registerComplianceRoutes } from './complianceRoutes';

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const PHONE_RE = /^[0-9+\-\s()]{7,20}$/;

function asTrimmedString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

function asRawString(val: unknown): string {
  return typeof val === 'string' ? val : '';
}

function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function addDaysIso(baseIso: string, days: number): string {
  const dt = new Date(`${baseIso}T00:00:00Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function isSafeImageUrl(url: string): boolean {
  if (!url) return true;
  if (url.length > 500 || /[\s\u0000-\u001F<>'"]/.test(url)) return false;
  if (url.startsWith('/src/assets/')) return !url.includes('..');
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function sendSqlError(res: Response, err: unknown): void {
  const msg = err instanceof Error ? err.message : 'Database operation failed.';
  if (msg.includes('UNIQUE constraint failed')) {
    res.status(409).json({ error: 'A record with those unique details already exists.' });
    return;
  }
  if (msg.includes('FOREIGN KEY constraint failed')) {
    res.status(409).json({ error: 'Cannot complete operation because linked records exist.' });
    return;
  }
  console.error('Database error:', err);
  res.status(500).json({ error: 'An unexpected database error occurred.' });
}

const loginLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxAttempts: 25,
  message: 'Too many sign-in attempts. Please wait a moment before trying again.',
});

const loginAccountLimiter = createRateLimiter({
  windowMs: 5 * 60 * 1000,
  maxAttempts: 15,
  keyFn: (req) => asTrimmedString(req.body?.email).toLowerCase().slice(0, 160) || 'anonymous',
  message: 'Too many sign-in attempts for this account. Please wait a few minutes and try again.',
});

const registerLimiter = createRateLimiter({
  windowMs: 10 * 60 * 1000,
  maxAttempts: 15,
  message: 'Too many registration requests. Please try again later.',
});

const partnerAppLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxAttempts: 10,
  message: 'Too many property applications submitted. Please try again later.',
});

export function registerRoutes(app: Express): void {
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // ===========================================================================
  // PUBLIC & AUTH ROUTES
  // ===========================================================================
  app.get('/api/public/landing', (_req, res) => {
    const db = getDb();
    const hotels = db
      .prepare(
        `SELECT h.*,
                (SELECT MIN(rt.base_price) FROM room_types rt WHERE rt.hotel_id = h.id) AS starting_price,
                (SELECT COUNT(*) FROM rooms r WHERE r.hotel_id = h.id AND r.status = 'available') AS available_rooms,
                (SELECT COUNT(*) FROM rooms r WHERE r.hotel_id = h.id) AS total_rooms
           FROM hotels h
          WHERE h.status = 'active'
          ORDER BY h.star_rating DESC, h.id ASC`
      )
      .all();

    const citiesRows = db
      .prepare(`SELECT DISTINCT city FROM hotels WHERE status = 'active' ORDER BY city ASC`)
      .all() as { city: string }[];

    res.json({
      hotels,
      cities: citiesRows.map((c) => c.city),
    });
  });

  app.get('/api/hotels', (req, res) => {
    const db = getDb();
    const city = asTrimmedString(req.query.city).toLowerCase().slice(0, 80);
    const guests = Math.max(1, Math.min(12, Number(req.query.guests) || 1));
    const today = todayIso();
    let checkIn = asTrimmedString(req.query.check_in) || today;
    let checkOut = asTrimmedString(req.query.check_out) || addDaysIso(today, 2);

    if (validateBookingDateRange(checkIn, checkOut, today)) {
      checkIn = today;
      checkOut = addDaysIso(today, 2);
    }

    const params: (string | number)[] = [guests, checkOut, checkIn];
    let sql = `
      SELECT h.*,
             MIN(rt.base_price) AS starting_price,
             (
               SELECT COUNT(*)
                 FROM rooms r
                 JOIN room_types rt2 ON rt2.id = r.room_type_id
                WHERE r.hotel_id = h.id
                  AND r.status <> 'maintenance'
                  AND rt2.capacity >= ?
                  AND NOT EXISTS (
                    SELECT 1 FROM bookings b
                     WHERE b.room_id = r.id
                       AND b.status IN ('pending', 'confirmed', 'checked_in')
                       AND b.check_in_date < ?
                       AND b.check_out_date > ?
                  )
             ) AS available_rooms
        FROM hotels h
        JOIN room_types rt ON rt.hotel_id = h.id
       WHERE h.status = 'active'
    `;
    if (city) {
      const escapedCity = `%${escapeLike(city)}%`;
      sql += ` AND (LOWER(h.city) LIKE ? ESCAPE '\\' OR LOWER(h.name) LIKE ? ESCAPE '\\' OR LOWER(h.address) LIKE ? ESCAPE '\\')`;
      params.push(escapedCity, escapedCity, escapedCity);
    }
    sql += `
       GROUP BY h.id
      HAVING available_rooms > 0
       ORDER BY h.star_rating DESC, starting_price ASC
    `;

    const hotels = db.prepare(sql).all(...params);
    const citiesRows = db
      .prepare(`SELECT DISTINCT city FROM hotels WHERE status = 'active' ORDER BY city ASC`)
      .all() as { city: string }[];

    res.json({
      hotels,
      cities: citiesRows.map((c) => c.city),
      filters: { city: asTrimmedString(req.query.city).slice(0, 80), check_in: checkIn, check_out: checkOut, guests },
    });
  });

  app.get('/api/hotels/:id', (req, res) => {
    const db = getDb();
    const hotelId = parsePositiveInt(req.params.id);
    if (!hotelId) {
      res.status(400).json({ error: 'Invalid hotel ID.' });
      return;
    }
    const today = todayIso();
    let checkIn = String(req.query.check_in || today).trim();
    let checkOut = String(req.query.check_out || addDaysIso(today, 2)).trim();
    const guests = Math.max(1, Math.min(12, Number(req.query.guests) || 1));

    const dateErr = validateBookingDateRange(checkIn, checkOut, today);
    if (dateErr) {
      checkIn = today;
      checkOut = addDaysIso(today, 2);
    }

    const hotel = db
      .prepare(`SELECT * FROM hotels WHERE id = ? AND status = 'active'`)
      .get(hotelId);
    if (!hotel) {
      res.status(404).json({ error: 'Hotel not found or currently inactive.' });
      return;
    }

    const roomTypes = db
      .prepare(
        `SELECT rt.*,
                (
                  SELECT COUNT(*)
                    FROM rooms r
                   WHERE r.room_type_id = rt.id
                     AND r.hotel_id = rt.hotel_id
                     AND r.status <> 'maintenance'
                     AND NOT EXISTS (
                       SELECT 1 FROM bookings b
                        WHERE b.room_id = r.id
                          AND b.status IN ('pending', 'confirmed', 'checked_in')
                          AND b.check_in_date < ?
                          AND b.check_out_date > ?
                     )
                ) AS available_rooms
           FROM room_types rt
          WHERE rt.hotel_id = ? AND rt.capacity >= ?
          ORDER BY rt.base_price ASC`
      )
      .all(checkOut, checkIn, hotelId, guests);

    res.json({
      hotel,
      roomTypes,
      check_in: checkIn,
      check_out: checkOut,
      guests,
      nights: calculateNights(checkIn, checkOut),
    });
  });

  app.post('/api/public/hotel-applications', partnerAppLimiter, (req, res) => {
    const name = asTrimmedString(req.body?.name);
    const city = asTrimmedString(req.body?.city);
    const address = asTrimmedString(req.body?.address);
    const description = asTrimmedString(req.body?.description) || `${name} — hospitality partner application.`;
    const star_rating = Number(req.body?.star_rating);
    const phone = asTrimmedString(req.body?.phone);
    const email = asTrimmedString(req.body?.email).toLowerCase();

    if (
      name.length < 3 ||
      name.length > 120 ||
      city.length < 2 ||
      city.length > 80 ||
      address.length < 5 ||
      address.length > 250 ||
      description.length > 1500 ||
      !Number.isInteger(star_rating) ||
      star_rating < 1 ||
      star_rating > 5 ||
      email.length > 160 ||
      !EMAIL_RE.test(email) ||
      !PHONE_RE.test(phone)
    ) {
      res.status(400).json({ error: 'Provide valid property name, city, street address, star rating (1–5), phone, and email.' });
      return;
    }

    try {
      const result = getDb()
        .prepare(
          `INSERT INTO hotels (name, city, address, description, star_rating, phone, email, image_url, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, '/src/assets/images/hero_resort_oceanfront_1796315111757.jpg', 'pending')`
        )
        .run(name, city, address, description, star_rating, phone, email);
      res.status(201).json({
        id: Number(result.lastInsertRowid),
        message: 'Property application submitted for Admin review and approval.',
      });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.post('/api/auth/login', loginLimiter, loginAccountLimiter, (req, res) => {
    const email = asTrimmedString(req.body?.email).toLowerCase();
    const password = asRawString(req.body?.password);

    if (!email || email.length > 160 || !EMAIL_RE.test(email) || !password || password.length > 128) {
      res.status(400).json({ error: 'Enter a valid email address and password.' });
      return;
    }

    const db = getDb();
    const user = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone, u.password_hash, u.role, u.hotel_id, u.is_active, u.token_version,
                h.name AS hotel_name, h.city AS hotel_city
           FROM users u
           LEFT JOIN hotels h ON h.id = u.hotel_id
          WHERE u.email = ?`
      )
      .get(email) as Record<string, unknown> | undefined;

    if (!user || !verifyPassword(password, String(user.password_hash))) {
      res.status(401).json({ error: 'Invalid email address or password.' });
      return;
    }
    if (Number(user.is_active) !== 1) {
      res.status(403).json({ error: 'Your account is currently suspended.' });
      return;
    }

    const token = signSessionToken(Number(user.id), user.role as UserRole, Number(user.token_version ?? 1));
    res.json({
      token,
      user: {
        id: Number(user.id),
        full_name: String(user.full_name),
        email: String(user.email),
        phone: String(user.phone),
        role: user.role as UserRole,
        hotel_id: user.hotel_id === null ? null : Number(user.hotel_id),
        hotel_name: user.hotel_name ? String(user.hotel_name) : null,
        hotel_city: user.hotel_city ? String(user.hotel_city) : null,
        is_active: true,
      },
    });
  });

  app.post('/api/auth/register', registerLimiter, (req, res) => {
    const full_name = asTrimmedString(req.body?.full_name);
    const email = asTrimmedString(req.body?.email).toLowerCase();
    const phone = asTrimmedString(req.body?.phone);
    const password = asRawString(req.body?.password);

    if (full_name.length < 2 || full_name.length > 100) {
      res.status(400).json({ error: 'Full name must be between 2 and 100 characters.' });
      return;
    }
    if (email.length > 160 || !EMAIL_RE.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!PHONE_RE.test(phone)) {
      res.status(400).json({ error: 'Please enter a valid phone number.' });
      return;
    }
    if (password.length < 8 || password.length > 128) {
      res.status(400).json({ error: 'Password must be between 8 and 128 characters long.' });
      return;
    }

    const db = getDb();
    try {
      const result = db
        .prepare(
          `INSERT INTO users (full_name, email, phone, password_hash, role, hotel_id, is_active, token_version)
           VALUES (?, ?, ?, ?, 'guest', NULL, 1, 1)`
        )
        .run(full_name, email, phone, hashPassword(password));
      const newId = Number(result.lastInsertRowid);
      const token = signSessionToken(newId, 'guest', 1);
      res.status(201).json({
        token,
        user: {
          id: newId,
          full_name,
          email,
          phone,
          role: 'guest',
          hotel_id: null,
          hotel_name: null,
          hotel_city: null,
          is_active: true,
        },
      });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    bumpUserTokenVersion(req.currentUser!.id);
    res.json({ message: 'Signed out securely.' });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.currentUser });
  });

  app.patch('/api/account/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const full_name = asTrimmedString(req.body?.full_name);
    const phone = asTrimmedString(req.body?.phone);
    if (full_name.length < 2 || full_name.length > 100 || !PHONE_RE.test(phone)) {
      res.status(400).json({ error: 'Enter a valid full name and phone number.' });
      return;
    }
    getDb()
      .prepare(`UPDATE users SET full_name = ?, phone = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(full_name, phone, req.currentUser!.id);
    res.json({ message: 'Profile updated successfully.' });
  });

  app.patch('/api/account/password', requireAuth, (req: AuthenticatedRequest, res) => {
    const current_password = asRawString(req.body?.current_password);
    const new_password = asRawString(req.body?.new_password);
    if (new_password.length < 8 || new_password.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters long.' });
      return;
    }
    const db = getDb();
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.currentUser!.id) as { password_hash: string };
    if (!current_password || current_password.length > 128 || !verifyPassword(current_password, row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hashPassword(new_password),
      req.currentUser!.id
    );
    const nextVersion = bumpUserTokenVersion(req.currentUser!.id);
    const token = signSessionToken(req.currentUser!.id, req.currentUser!.role, nextVersion);
    res.json({ message: 'Password changed successfully.', token });
  });

  // ===========================================================================
  // ADMIN ROUTES
  // ===========================================================================
  app.get('/api/admin/dashboard', requireRole('admin'), (_req, res) => {
    const db = getDb();
    const stats = db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM hotels) AS total_hotels,
          (SELECT COUNT(*) FROM hotels WHERE status = 'active') AS active_hotels,
          (SELECT COUNT(*) FROM hotels WHERE status = 'pending') AS pending_hotels,
          (SELECT COUNT(*) FROM users) AS total_users,
          (SELECT COUNT(*) FROM users WHERE role = 'guest') AS total_guests,
          (SELECT COUNT(*) FROM users WHERE role = 'manager') AS total_managers,
          (SELECT COUNT(*) FROM users WHERE role = 'housekeeping') AS total_housekeeping,
          (SELECT COUNT(*) FROM rooms) AS total_rooms,
          (SELECT COUNT(*) FROM rooms WHERE status = 'occupied') AS occupied_rooms,
          (SELECT COUNT(*) FROM bookings) AS total_bookings,
          (SELECT COALESCE(SUM(total_amount), 0)
             FROM bookings WHERE status IN ('confirmed', 'checked_in', 'checked_out')) AS total_revenue`
      )
      .get() as Record<string, number>;

    const totalRooms = stats.total_rooms || 0;
    stats.occupancy_rate = totalRooms ? Math.round(((stats.occupied_rooms || 0) / totalRooms) * 1000) / 10 : 0;

    const hotelPerformance = db
      .prepare(
        `SELECT h.id, h.name, h.city, h.status, h.star_rating,
                (SELECT COUNT(*) FROM rooms r WHERE r.hotel_id = h.id) AS room_count,
                (SELECT COUNT(*) FROM bookings b WHERE b.hotel_id = h.id) AS booking_count,
                (SELECT COUNT(*) FROM bookings b WHERE b.hotel_id = h.id AND b.status IN ('confirmed', 'checked_in', 'checked_out')) AS paid_booking_count,
                (SELECT COALESCE(SUM(b.total_amount), 0)
                   FROM bookings b
                  WHERE b.hotel_id = h.id
                    AND b.status IN ('confirmed', 'checked_in', 'checked_out')) AS revenue
           FROM hotels h
          ORDER BY revenue DESC, h.id ASC`
      )
      .all();

    const recentBookings = db
      .prepare(
        `SELECT b.*, h.name AS hotel_name, u.full_name AS guest_name
           FROM bookings b
           JOIN hotels h ON h.id = b.hotel_id
           JOIN users u ON u.id = b.guest_id
          ORDER BY b.created_at DESC
          LIMIT 6`
      )
      .all();

    res.json({ stats, hotelPerformance, recentBookings });
  });

  app.get('/api/admin/hotels', requireRole('admin'), (_req, res) => {
    const db = getDb();
    const hotels = db
      .prepare(
        `SELECT h.*,
                COUNT(DISTINCT r.id) AS total_rooms,
                GROUP_CONCAT(DISTINCT CASE WHEN u.role = 'manager' AND u.is_active = 1 THEN u.full_name END) AS managers
           FROM hotels h
           LEFT JOIN rooms r ON r.hotel_id = h.id
           LEFT JOIN users u ON u.hotel_id = h.id
          GROUP BY h.id
          ORDER BY h.id DESC`
      )
      .all();
    res.json({ hotels });
  });

  app.post('/api/admin/hotels', requireRole('admin'), (req, res) => {
    const name = asTrimmedString(req.body?.name);
    const city = asTrimmedString(req.body?.city);
    const address = asTrimmedString(req.body?.address);
    const description = asTrimmedString(req.body?.description) || name;
    const star_rating = Number(req.body?.star_rating);
    const phone = asTrimmedString(req.body?.phone);
    const email = asTrimmedString(req.body?.email).toLowerCase();
    const image_url =
      asTrimmedString(req.body?.image_url) || '/src/assets/images/hero_resort_oceanfront_1796315111757.jpg';
    const status = ['pending', 'active', 'suspended'].includes(req.body?.status) ? req.body.status : 'active';

    if (
      !name ||
      name.length > 120 ||
      !city ||
      city.length > 80 ||
      !address ||
      address.length > 250 ||
      description.length > 1500 ||
      !Number.isInteger(star_rating) ||
      star_rating < 1 ||
      star_rating > 5 ||
      email.length > 160 ||
      !EMAIL_RE.test(email) ||
      !PHONE_RE.test(phone)
    ) {
      res.status(400).json({ error: 'Provide valid hotel name, city, address, rating (1–5), phone, and email.' });
      return;
    }
    if (!isSafeImageUrl(image_url)) {
      res.status(400).json({ error: 'Invalid image URL scheme.' });
      return;
    }

    try {
      const db = getDb();
      const result = db
        .prepare(
          `INSERT INTO hotels (name, city, address, description, star_rating, phone, email, image_url, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(name, city, address, description, star_rating, phone, email, image_url, status);
      res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Hotel registered successfully.' });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.put('/api/admin/hotels/:id', requireRole('admin'), (req, res) => {
    const hotelId = parsePositiveInt(req.params.id);
    if (!hotelId) {
      res.status(400).json({ error: 'Invalid hotel ID.' });
      return;
    }
    const name = asTrimmedString(req.body?.name);
    const city = asTrimmedString(req.body?.city);
    const address = asTrimmedString(req.body?.address);
    const description = asTrimmedString(req.body?.description) || name;
    const star_rating = Number(req.body?.star_rating);
    const phone = asTrimmedString(req.body?.phone);
    const email = asTrimmedString(req.body?.email).toLowerCase();
    const requestedImage = asTrimmedString(req.body?.image_url);
    const status = ['pending', 'active', 'suspended'].includes(req.body?.status) ? req.body.status : 'active';

    if (
      !name ||
      name.length > 120 ||
      !city ||
      city.length > 80 ||
      !address ||
      address.length > 250 ||
      description.length > 1500 ||
      !Number.isInteger(star_rating) ||
      star_rating < 1 ||
      star_rating > 5 ||
      email.length > 160 ||
      !EMAIL_RE.test(email) ||
      !PHONE_RE.test(phone)
    ) {
      res.status(400).json({ error: 'Invalid hotel details.' });
      return;
    }
    if (requestedImage && !isSafeImageUrl(requestedImage)) {
      res.status(400).json({ error: 'Invalid image URL scheme.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT image_url FROM hotels WHERE id = ?').get(hotelId) as { image_url: string } | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Hotel not found.' });
      return;
    }
    const image_url = requestedImage || existing.image_url;

    db.prepare(
      `UPDATE hotels
          SET name = ?, city = ?, address = ?, description = ?, star_rating = ?, phone = ?, email = ?, image_url = ?, status = ?, updated_at = datetime('now')
        WHERE id = ?`
    ).run(name, city, address, description, star_rating, phone, email, image_url, status, hotelId);
    res.json({ message: 'Hotel updated.' });
  });

  app.patch('/api/admin/hotels/:id/status', requireRole('admin'), (req, res) => {
    const hotelId = parsePositiveInt(req.params.id);
    if (!hotelId) {
      res.status(400).json({ error: 'Invalid hotel ID.' });
      return;
    }
    const status = asTrimmedString(req.body?.status);
    if (!['pending', 'active', 'suspended'].includes(status)) {
      res.status(400).json({ error: 'Invalid status value.' });
      return;
    }
    const info = getDb()
      .prepare(`UPDATE hotels SET status = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(status, hotelId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Hotel not found.' });
      return;
    }
    res.json({ message: `Hotel status changed to ${status}.` });
  });

  app.delete('/api/admin/hotels/:id', requireRole('admin'), (req, res) => {
    const hotelId = parsePositiveInt(req.params.id);
    if (!hotelId) {
      res.status(400).json({ error: 'Invalid hotel ID.' });
      return;
    }
    try {
      const info = getDb().prepare('DELETE FROM hotels WHERE id = ?').run(hotelId);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Hotel not found.' });
        return;
      }
      res.json({ message: 'Hotel deleted permanently.' });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.get('/api/admin/users', requireRole('admin'), (req, res) => {
    const role = asTrimmedString(req.query.role);
    const status = asTrimmedString(req.query.status);
    const q = asTrimmedString(req.query.q).toLowerCase().slice(0, 100);
    const params: (string | number)[] = [];
    let sql = `
      SELECT u.id, u.full_name, u.email, u.phone, u.role, u.hotel_id, u.is_active, u.created_at,
             h.name AS hotel_name
        FROM users u
        LEFT JOIN hotels h ON h.id = u.hotel_id
       WHERE 1=1
    `;
    if (['admin', 'manager', 'guest', 'housekeeping'].includes(role)) {
      sql += ' AND u.role = ?';
      params.push(role);
    }
    if (status === 'active') sql += ' AND u.is_active = 1';
    if (status === 'inactive') sql += ' AND u.is_active = 0';
    if (q) {
      const escapedQ = `%${escapeLike(q)}%`;
      sql += " AND (LOWER(u.full_name) LIKE ? ESCAPE '\\' OR LOWER(u.email) LIKE ? ESCAPE '\\' OR LOWER(u.phone) LIKE ? ESCAPE '\\')";
      params.push(escapedQ, escapedQ, escapedQ);
    }
    sql += ' ORDER BY u.id DESC';

    const users = getDb().prepare(sql).all(...params);
    res.json({ users });
  });

  app.post('/api/admin/users/manager', requireRole('admin'), (req, res) => {
    const full_name = asTrimmedString(req.body?.full_name);
    const email = asTrimmedString(req.body?.email).toLowerCase();
    const phone = asTrimmedString(req.body?.phone);
    const password = asRawString(req.body?.password);
    const hotel_id = parsePositiveInt(req.body?.hotel_id);

    if (
      full_name.length < 2 ||
      full_name.length > 100 ||
      email.length > 160 ||
      !EMAIL_RE.test(email) ||
      !PHONE_RE.test(phone) ||
      password.length < 8 ||
      password.length > 128 ||
      !hotel_id
    ) {
      res.status(400).json({ error: 'Provide valid manager details, 8+ char password, and a valid hotel.' });
      return;
    }

    const db = getDb();
    const hotel = db.prepare('SELECT id FROM hotels WHERE id = ?').get(hotel_id);
    if (!hotel) {
      res.status(404).json({ error: 'Selected hotel does not exist.' });
      return;
    }

    try {
      db.prepare(
        `INSERT INTO users (full_name, email, phone, password_hash, role, hotel_id, is_active, token_version)
         VALUES (?, ?, ?, ?, 'manager', ?, 1, 1)`
      ).run(full_name, email, phone, hashPassword(password), hotel_id);
      res.status(201).json({ message: 'Hotel Manager account created and assigned.' });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.patch('/api/admin/users/:id/hotel', requireRole('admin'), (req, res) => {
    const userId = parsePositiveInt(req.params.id);
    const hotelId = parsePositiveInt(req.body?.hotel_id);
    if (!userId || !hotelId) {
      res.status(400).json({ error: 'Invalid user or hotel ID.' });
      return;
    }
    const db = getDb();
    const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(userId) as { id: number; role: string } | undefined;
    if (!user || !['manager', 'housekeeping'].includes(user.role)) {
      res.status(400).json({ error: 'Only manager or housekeeping accounts can be assigned to a hotel.' });
      return;
    }
    if (!db.prepare('SELECT id FROM hotels WHERE id = ?').get(hotelId)) {
      res.status(404).json({ error: 'Target hotel not found.' });
      return;
    }
    db.prepare(`UPDATE users SET hotel_id = ?, token_version = COALESCE(token_version, 1) + 1, updated_at = datetime('now') WHERE id = ?`).run(
      hotelId,
      userId
    );
    res.json({ message: 'Hotel assignment updated.' });
  });

  app.patch('/api/admin/users/:id/toggle', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const userId = parsePositiveInt(req.params.id);
    if (!userId) {
      res.status(400).json({ error: 'Invalid user ID.' });
      return;
    }
    if (userId === req.currentUser!.id) {
      res.status(400).json({ error: 'You cannot suspend your own Admin account.' });
      return;
    }
    const db = getDb();
    const user = db.prepare('SELECT is_active FROM users WHERE id = ?').get(userId) as { is_active: number } | undefined;
    if (!user) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    const nextVal = user.is_active ? 0 : 1;
    db.prepare(
      `UPDATE users
          SET is_active = ?,
              token_version = COALESCE(token_version, 1) + 1,
              updated_at = datetime('now')
        WHERE id = ?`
    ).run(nextVal, userId);
    res.json({ message: nextVal ? 'User activated.' : 'User suspended.' });
  });

  app.get('/api/admin/bookings', requireRole('admin'), (req, res) => {
    const hotelId = Number(req.query.hotel_id) || 0;
    const status = asTrimmedString(req.query.status);
    const q = asTrimmedString(req.query.q).toLowerCase().slice(0, 100);
    const params: (string | number)[] = [];
    let sql = `
      SELECT b.*, h.name AS hotel_name, h.city AS hotel_city,
             rt.name AS room_type_name, r.room_number,
             u.full_name AS guest_name, u.email AS guest_email
        FROM bookings b
        JOIN hotels h ON h.id = b.hotel_id
        JOIN room_types rt ON rt.id = b.room_type_id
        JOIN rooms r ON r.id = b.room_id
        JOIN users u ON u.id = b.guest_id
       WHERE 1=1
    `;
    if (Number.isInteger(hotelId) && hotelId > 0) {
      sql += ' AND b.hotel_id = ?';
      params.push(hotelId);
    }
    if (['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled'].includes(status)) {
      sql += ' AND b.status = ?';
      params.push(status);
    }
    if (q) {
      const escapedQ = `%${escapeLike(q)}%`;
      sql += " AND (LOWER(b.booking_code) LIKE ? ESCAPE '\\' OR LOWER(u.full_name) LIKE ? ESCAPE '\\' OR LOWER(h.name) LIKE ? ESCAPE '\\')";
      params.push(escapedQ, escapedQ, escapedQ);
    }
    sql += ' ORDER BY b.created_at DESC';

    res.json({ bookings: getDb().prepare(sql).all(...params) });
  });

  // ===========================================================================
  // MANAGER ROUTES (Strictly scoped to req.currentUser.hotel_id)
  // ===========================================================================
  app.get('/api/manager/dashboard', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const db = getDb();
    const today = todayIso();

    const hotel = db.prepare('SELECT * FROM hotels WHERE id = ?').get(hotelId);
    const roomStats = db
      .prepare(
        `SELECT COUNT(*) AS total_rooms,
                SUM(CASE WHEN status = 'available' THEN 1 ELSE 0 END) AS available_rooms,
                SUM(CASE WHEN status = 'occupied' THEN 1 ELSE 0 END) AS occupied_rooms,
                SUM(CASE WHEN status = 'dirty' THEN 1 ELSE 0 END) AS dirty_rooms,
                SUM(CASE WHEN status = 'cleaning' THEN 1 ELSE 0 END) AS cleaning_rooms,
                SUM(CASE WHEN status = 'maintenance' THEN 1 ELSE 0 END) AS maintenance_rooms
           FROM rooms WHERE hotel_id = ?`
      )
      .get(hotelId);

    const bookingStats = db
      .prepare(
        `SELECT SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_bookings,
                SUM(CASE WHEN status = 'confirmed' AND check_in_date = ? THEN 1 ELSE 0 END) AS todays_arrivals,
                SUM(CASE WHEN status = 'checked_in' AND check_out_date = ? THEN 1 ELSE 0 END) AS todays_departures,
                COALESCE(SUM(CASE WHEN status IN ('confirmed', 'checked_in', 'checked_out') THEN total_amount ELSE 0 END), 0) AS hotel_revenue
           FROM bookings WHERE hotel_id = ?`
      )
      .get(today, today, hotelId);

    const recentBookings = db
      .prepare(
        `SELECT b.*, u.full_name AS guest_name, rt.name AS room_type_name, r.room_number
           FROM bookings b
           JOIN users u ON u.id = b.guest_id
           JOIN room_types rt ON rt.id = b.room_type_id
           JOIN rooms r ON r.id = b.room_id
          WHERE b.hotel_id = ?
          ORDER BY b.created_at DESC LIMIT 6`
      )
      .all(hotelId);

    const openTasks = db
      .prepare(
        `SELECT ht.*, r.room_number, u.full_name AS staff_name
           FROM housekeeping_tasks ht
           JOIN rooms r ON r.id = ht.room_id
           JOIN users u ON u.id = ht.assigned_to
          WHERE ht.hotel_id = ? AND ht.status <> 'completed'
          ORDER BY CASE ht.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END, ht.assigned_at DESC`
      )
      .all(hotelId);

    res.json({ hotel, roomStats, bookingStats, recentBookings, openTasks });
  });

  app.get('/api/manager/room-types', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const roomTypes = getDb()
      .prepare(
        `SELECT rt.*, COUNT(r.id) AS room_count
           FROM room_types rt
           LEFT JOIN rooms r ON r.room_type_id = rt.id
          WHERE rt.hotel_id = ?
          GROUP BY rt.id
          ORDER BY rt.base_price ASC`
      )
      .all(req.currentUser!.hotel_id!);
    res.json({ roomTypes });
  });

  app.post('/api/manager/room-types', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const name = asTrimmedString(req.body?.name);
    const description = asTrimmedString(req.body?.description) || name;
    const base_price = Number(req.body?.base_price);
    const capacity = Number(req.body?.capacity);
    const bed_type = asTrimmedString(req.body?.bed_type) || 'Queen Bed';
    const amenities = asTrimmedString(req.body?.amenities) || 'Free Wi-Fi, AC, Smart TV';
    const image_url = asTrimmedString(req.body?.image_url) || '/src/assets/images/room_deluxe_ocean_1796315113610.jpg';

    if (
      !name ||
      name.length > 100 ||
      description.length > 1000 ||
      bed_type.length > 60 ||
      amenities.length > 400 ||
      Number.isNaN(base_price) ||
      !Number.isFinite(base_price) ||
      base_price <= 0 ||
      base_price > 1000000 ||
      !Number.isInteger(capacity) ||
      capacity < 1 ||
      capacity > 12
    ) {
      res.status(400).json({ error: 'Provide a valid room category name, positive rate, and guest capacity (1–12).' });
      return;
    }
    if (!isSafeImageUrl(image_url)) {
      res.status(400).json({ error: 'Invalid image URL scheme.' });
      return;
    }

    try {
      getDb()
        .prepare(
          `INSERT INTO room_types (hotel_id, name, description, base_price, capacity, bed_type, amenities, image_url)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(hotelId, name, description, Math.round(base_price * 100) / 100, capacity, bed_type, amenities, image_url);
      res.status(201).json({ message: 'Room category created.' });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.put('/api/manager/room-types/:id', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const roomTypeId = parsePositiveInt(req.params.id);
    if (!roomTypeId) {
      res.status(400).json({ error: 'Invalid room category ID.' });
      return;
    }
    const name = asTrimmedString(req.body?.name);
    const description = asTrimmedString(req.body?.description) || name;
    const base_price = Number(req.body?.base_price);
    const capacity = Number(req.body?.capacity);
    const bed_type = asTrimmedString(req.body?.bed_type) || 'Queen Bed';
    const amenities = asTrimmedString(req.body?.amenities);
    const image_url = asTrimmedString(req.body?.image_url) || '/src/assets/images/room_deluxe_ocean_1796315113610.jpg';

    if (
      !name ||
      name.length > 100 ||
      description.length > 1000 ||
      bed_type.length > 60 ||
      amenities.length > 400 ||
      Number.isNaN(base_price) ||
      !Number.isFinite(base_price) ||
      base_price <= 0 ||
      base_price > 1000000 ||
      !Number.isInteger(capacity) ||
      capacity < 1 ||
      capacity > 12
    ) {
      res.status(400).json({ error: 'Invalid room category details.' });
      return;
    }
    if (!isSafeImageUrl(image_url)) {
      res.status(400).json({ error: 'Invalid image URL scheme.' });
      return;
    }

    try {
      const info = getDb()
        .prepare(
          `UPDATE room_types
              SET name = ?, description = ?, base_price = ?, capacity = ?, bed_type = ?, amenities = ?, image_url = ?
            WHERE id = ? AND hotel_id = ?`
        )
        .run(name, description, Math.round(base_price * 100) / 100, capacity, bed_type, amenities, image_url, roomTypeId, hotelId);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Room category not found for your hotel.' });
        return;
      }
      res.json({ message: 'Room category updated.' });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.delete('/api/manager/room-types/:id', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const roomTypeId = parsePositiveInt(req.params.id);
    if (!roomTypeId) {
      res.status(400).json({ error: 'Invalid room category ID.' });
      return;
    }
    try {
      const info = getDb()
        .prepare('DELETE FROM room_types WHERE id = ? AND hotel_id = ?')
        .run(roomTypeId, req.currentUser!.hotel_id!);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Room category not found.' });
        return;
      }
      res.json({ message: 'Room category deleted.' });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.get('/api/manager/rooms', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const status = String(req.query.status || '');
    const params: (string | number)[] = [hotelId];
    let sql = `
      SELECT r.*, rt.name AS room_type_name, rt.base_price, rt.capacity,
             (SELECT u.full_name FROM bookings b JOIN users u ON u.id = b.guest_id
               WHERE b.room_id = r.id AND b.status = 'checked_in' LIMIT 1) AS current_guest
        FROM rooms r
        JOIN room_types rt ON rt.id = r.room_type_id
       WHERE r.hotel_id = ?
    `;
    if (['available', 'occupied', 'dirty', 'cleaning', 'maintenance'].includes(status)) {
      sql += ' AND r.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY r.floor ASC, r.room_number ASC';

    res.json({ rooms: getDb().prepare(sql).all(...params) });
  });

  app.post('/api/manager/rooms', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const room_type_id = Number(req.body?.room_type_id);
    const room_number = asTrimmedString(req.body?.room_number);
    const floor = Number(req.body?.floor);

    if (!Number.isInteger(room_type_id) || room_type_id < 1 || !room_number || room_number.length > 20 || !Number.isInteger(floor) || floor < 0 || floor > 100) {
      res.status(400).json({ error: 'Provide a room type, room number, and valid floor.' });
      return;
    }

    const db = getDb();
    if (!db.prepare('SELECT id FROM room_types WHERE id = ? AND hotel_id = ?').get(room_type_id, hotelId)) {
      res.status(400).json({ error: 'Invalid room type for your hotel.' });
      return;
    }

    try {
      db.prepare(`INSERT INTO rooms (hotel_id, room_type_id, room_number, floor, status) VALUES (?, ?, ?, ?, 'available')`).run(
        hotelId,
        room_type_id,
        room_number,
        floor
      );
      res.status(201).json({ message: `Room ${room_number} added.` });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.patch('/api/manager/rooms/:id/status', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const roomId = parsePositiveInt(req.params.id);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room ID.' });
      return;
    }
    const status = String(req.body?.status || '');
    if (!['available', 'dirty', 'maintenance'].includes(status)) {
      res.status(400).json({ error: 'Managers can manually set status to Available, Dirty, or Maintenance.' });
      return;
    }

    const db = getDb();
    const room = db.prepare('SELECT status FROM rooms WHERE id = ? AND hotel_id = ?').get(roomId, hotelId) as { status: string } | undefined;
    if (!room) {
      res.status(404).json({ error: 'Room not found.' });
      return;
    }
    if (room.status === 'occupied') {
      res.status(400).json({ error: 'Check out the guest before changing room status.' });
      return;
    }
    if (room.status === 'cleaning') {
      res.status(400).json({ error: 'Housekeeping is currently cleaning this room.' });
      return;
    }

    db.prepare(`UPDATE rooms SET status = ?, updated_at = datetime('now') WHERE id = ? AND hotel_id = ?`).run(status, roomId, hotelId);
    res.json({ message: `Room status updated to ${status}.` });
  });

  app.delete('/api/manager/rooms/:id', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const roomId = parsePositiveInt(req.params.id);
    if (!roomId) {
      res.status(400).json({ error: 'Invalid room ID.' });
      return;
    }
    try {
      const info = getDb()
        .prepare('DELETE FROM rooms WHERE id = ? AND hotel_id = ?')
        .run(roomId, req.currentUser!.hotel_id!);
      if (info.changes === 0) {
        res.status(404).json({ error: 'Room not found.' });
        return;
      }
      res.json({ message: 'Room deleted.' });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.get('/api/manager/bookings', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const status = String(req.query.status || '');
    const params: (string | number)[] = [hotelId];
    let sql = `
      SELECT b.*, u.full_name AS guest_name, u.email AS guest_email, u.phone AS guest_phone,
             rt.name AS room_type_name, r.room_number, r.status AS room_status
        FROM bookings b
        JOIN users u ON u.id = b.guest_id
        JOIN room_types rt ON rt.id = b.room_type_id
        JOIN rooms r ON r.id = b.room_id
       WHERE b.hotel_id = ?
    `;
    if (['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled'].includes(status)) {
      sql += ' AND b.status = ?';
      params.push(status);
    }
    sql += ' ORDER BY b.check_in_date ASC, b.id DESC';

    res.json({ bookings: getDb().prepare(sql).all(...params) });
  });

  app.put('/api/manager/hotel', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const phone = asTrimmedString(req.body?.phone);
    const email = asTrimmedString(req.body?.email).toLowerCase();
    const description = asTrimmedString(req.body?.description);
    if (!PHONE_RE.test(phone) || email.length > 160 || !EMAIL_RE.test(email) || description.length < 10 || description.length > 1500) {
      res.status(400).json({ error: 'Provide valid hotel contact phone, email, and a description (10–1500 chars).' });
      return;
    }
    getDb()
      .prepare(`UPDATE hotels SET phone = ?, email = ?, description = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(phone, email, description, hotelId);
    res.json({ message: 'Property profile updated.' });
  });

  app.post('/api/manager/bookings/:id/confirm', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const bookingId = parsePositiveInt(req.params.id);
    if (!bookingId) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }
    const info = getDb()
      .prepare(`UPDATE bookings SET status = 'confirmed', updated_at = datetime('now') WHERE id = ? AND hotel_id = ? AND status = 'pending'`)
      .run(bookingId, req.currentUser!.hotel_id!);
    if (info.changes === 0) {
      res.status(400).json({ error: 'Only pending bookings at your hotel can be confirmed.' });
      return;
    }
    res.json({ message: 'Booking confirmed.' });
  });

  app.post('/api/manager/bookings/:id/cancel', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const bookingId = parsePositiveInt(req.params.id);
    if (!bookingId) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }
    const info = getDb()
      .prepare(
        `UPDATE bookings SET status = 'cancelled', updated_at = datetime('now')
          WHERE id = ? AND hotel_id = ? AND status IN ('pending', 'confirmed')`
      )
      .run(bookingId, req.currentUser!.hotel_id!);
    if (info.changes === 0) {
      res.status(400).json({ error: 'Only pending or confirmed bookings can be cancelled.' });
      return;
    }
    res.json({ message: 'Booking cancelled.' });
  });

  app.post('/api/manager/bookings/:id/check-in', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const bookingId = parsePositiveInt(req.params.id);
    if (!bookingId) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    const outcome = withTransaction((db) => {
      const row = db
        .prepare(
          `SELECT b.id, b.status, b.room_id, r.status AS room_status, r.room_number
             FROM bookings b JOIN rooms r ON r.id = b.room_id
            WHERE b.id = ? AND b.hotel_id = ?`
        )
        .get(bookingId, hotelId) as { id: number; status: string; room_id: number; room_status: string; room_number: string } | undefined;

      if (!row) return { status: 404, error: 'Booking not found.' };
      if (!canCheckIn(row.status as never, row.room_status as never)) {
        return {
          status: 400,
          error:
            row.status !== 'confirmed'
              ? 'Booking must be confirmed before check-in.'
              : `Room ${row.room_number} is currently ${row.room_status}. Make it available before check-in.`,
        };
      }

      db.prepare(`UPDATE bookings SET status = 'checked_in', updated_at = datetime('now') WHERE id = ?`).run(bookingId);
      db.prepare(`UPDATE rooms SET status = 'occupied', updated_at = datetime('now') WHERE id = ?`).run(row.room_id);
      return { status: 200, message: `Guest checked into Room ${row.room_number}.` };
    });

    if (outcome.error) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json({ message: outcome.message });
  });

  app.post('/api/manager/bookings/:id/check-out', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const managerId = req.currentUser!.id;
    const bookingId = parsePositiveInt(req.params.id);
    if (!bookingId) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }

    const outcome = withTransaction((db) => {
      const row = db
        .prepare(
          `SELECT b.id, b.booking_code, b.status, b.room_id, r.room_number
             FROM bookings b JOIN rooms r ON r.id = b.room_id
            WHERE b.id = ? AND b.hotel_id = ?`
        )
        .get(bookingId, hotelId) as { id: number; booking_code: string; status: string; room_id: number; room_number: string } | undefined;

      if (!row) return { status: 404, error: 'Booking not found.' };
      if (!canCheckOut(row.status as never)) {
        return { status: 400, error: 'Only checked-in bookings can be checked out.' };
      }

      db.prepare(`UPDATE bookings SET status = 'checked_out', updated_at = datetime('now') WHERE id = ?`).run(bookingId);
      db.prepare(`UPDATE rooms SET status = 'dirty', updated_at = datetime('now') WHERE id = ?`).run(row.room_id);

      // Auto-dispatch turnover cleaning task to least-loaded active housekeeping staff if none is open
      const existingTask = db
        .prepare(`SELECT id FROM housekeeping_tasks WHERE room_id = ? AND status IN ('pending', 'in_progress')`)
        .get(row.room_id);

      let assignedStaff: string | null = null;
      if (!existingTask) {
        const staff = db
          .prepare(
            `SELECT u.id, u.full_name,
                    (SELECT COUNT(*) FROM housekeeping_tasks ht WHERE ht.assigned_to = u.id AND ht.status <> 'completed') AS open_count
               FROM users u
              WHERE u.hotel_id = ? AND u.role = 'housekeeping' AND u.is_active = 1
              ORDER BY open_count ASC, u.id ASC
              LIMIT 1`
          )
          .get(hotelId) as { id: number; full_name: string } | undefined;

        if (staff) {
          db.prepare(
            `INSERT INTO housekeeping_tasks (hotel_id, room_id, booking_id, assigned_to, assigned_by, task_type, priority, status, notes)
             VALUES (?, ?, ?, ?, ?, 'checkout_clean', 'high', 'pending', ?)`
          ).run(
            hotelId,
            row.room_id,
            bookingId,
            staff.id,
            managerId,
            `Automatic checkout turnover for booking ${row.booking_code}.`
          );
          assignedStaff = staff.full_name;
        }
      }

      return {
        status: 200,
        task_dispatched: Boolean(assignedStaff),
        assigned_staff: assignedStaff,
        message: assignedStaff
          ? `Guest checked out. Room ${row.room_number} marked dirty and assigned to ${assignedStaff}.`
          : `Guest checked out. Room ${row.room_number} marked dirty for housekeeping.`,
      };
    });

    if (outcome.error) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json({
      message: outcome.message,
      task_dispatched: outcome.task_dispatched,
      assigned_staff: outcome.assigned_staff,
    });
  });

  app.get('/api/manager/guests', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const guests = getDb()
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone,
                COUNT(b.id) AS total_bookings,
                MAX(b.check_out_date) AS latest_checkout,
                COALESCE(SUM(CASE WHEN b.status IN ('confirmed', 'checked_in', 'checked_out') THEN b.total_amount ELSE 0 END), 0) AS total_spent
           FROM users u
           JOIN bookings b ON b.guest_id = u.id
          WHERE b.hotel_id = ?
          GROUP BY u.id
          ORDER BY latest_checkout DESC`
      )
      .all(req.currentUser!.hotel_id!);
    res.json({ guests });
  });

  app.get('/api/manager/housekeeping', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const db = getDb();

    const staff = db
      .prepare(
        `SELECT id, full_name, email, phone, is_active,
                (SELECT COUNT(*) FROM housekeeping_tasks ht WHERE ht.assigned_to = users.id AND ht.status <> 'completed') AS open_tasks
           FROM users
          WHERE hotel_id = ? AND role = 'housekeeping'
          ORDER BY full_name ASC`
      )
      .all(hotelId);

    const rooms = db
      .prepare(
        `SELECT r.id, r.room_number, r.floor, r.status, rt.name AS room_type_name
           FROM rooms r
           JOIN room_types rt ON rt.id = r.room_type_id
          WHERE r.hotel_id = ? AND r.status IN ('dirty', 'available', 'maintenance')
          ORDER BY CASE r.status WHEN 'dirty' THEN 1 WHEN 'maintenance' THEN 2 ELSE 3 END, r.room_number ASC`
      )
      .all(hotelId);

    const tasks = db
      .prepare(
        `SELECT ht.*, r.room_number, r.status AS room_status, rt.name AS room_type_name, u.full_name AS staff_name
           FROM housekeeping_tasks ht
           JOIN rooms r ON r.id = ht.room_id
           JOIN room_types rt ON rt.id = r.room_type_id
           JOIN users u ON u.id = ht.assigned_to
          WHERE ht.hotel_id = ?
          ORDER BY CASE ht.status WHEN 'pending' THEN 1 WHEN 'in_progress' THEN 2 ELSE 3 END,
                   CASE ht.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
                   ht.assigned_at DESC`
      )
      .all(hotelId);

    res.json({ staff, rooms, tasks });
  });

  app.post('/api/manager/housekeeping/staff', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const full_name = asTrimmedString(req.body?.full_name);
    const email = asTrimmedString(req.body?.email).toLowerCase();
    const phone = asTrimmedString(req.body?.phone);
    const password = asRawString(req.body?.password);

    if (
      full_name.length < 2 ||
      full_name.length > 100 ||
      email.length > 160 ||
      !EMAIL_RE.test(email) ||
      !PHONE_RE.test(phone) ||
      password.length < 8 ||
      password.length > 128
    ) {
      res.status(400).json({ error: 'Provide valid staff details and an 8+ character password.' });
      return;
    }

    try {
      getDb()
        .prepare(
          `INSERT INTO users (full_name, email, phone, password_hash, role, hotel_id, is_active, token_version)
           VALUES (?, ?, ?, ?, 'housekeeping', ?, 1, 1)`
        )
        .run(full_name, email, phone, hashPassword(password), hotelId);
      res.status(201).json({ message: 'Housekeeping staff member added.' });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.patch('/api/manager/housekeeping/staff/:id/toggle', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const staffId = parsePositiveInt(req.params.id);
    if (!staffId) {
      res.status(400).json({ error: 'Invalid staff ID.' });
      return;
    }
    const db = getDb();
    const staff = db
      .prepare(`SELECT is_active FROM users WHERE id = ? AND hotel_id = ? AND role = 'housekeeping'`)
      .get(staffId, hotelId) as { is_active: number } | undefined;
    if (!staff) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    db.prepare(
      `UPDATE users
          SET is_active = ?,
              token_version = COALESCE(token_version, 1) + 1,
              updated_at = datetime('now')
        WHERE id = ?`
    ).run(staff.is_active ? 0 : 1, staffId);
    res.json({ message: 'Staff account status updated.' });
  });

  app.post('/api/manager/housekeeping/tasks', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const managerId = req.currentUser!.id;
    const room_id = Number(req.body?.room_id);
    const staff_id = Number(req.body?.staff_id);
    const task_type = asTrimmedString(req.body?.task_type) || 'checkout_clean';
    const priority = asTrimmedString(req.body?.priority) || 'medium';
    const notesRaw = asTrimmedString(req.body?.notes);
    if (notesRaw.length > 500) {
      res.status(400).json({ error: 'Task notes must be 500 characters or fewer.' });
      return;
    }
    const notes = notesRaw || null;

    if (!Number.isInteger(room_id) || room_id < 1 || !Number.isInteger(staff_id) || staff_id < 1) {
      res.status(400).json({ error: 'Select a valid room and active housekeeping staff member.' });
      return;
    }
    if (!['checkout_clean', 'daily_service', 'deep_clean', 'maintenance_check'].includes(task_type)) {
      res.status(400).json({ error: 'Invalid task type.' });
      return;
    }
    if (!['low', 'medium', 'high', 'urgent'].includes(priority)) {
      res.status(400).json({ error: 'Invalid priority.' });
      return;
    }

    const outcome = withTransaction((db) => {
      const room = db.prepare('SELECT id, room_number FROM rooms WHERE id = ? AND hotel_id = ?').get(room_id, hotelId) as
        | { id: number; room_number: string }
        | undefined;
      if (!room) return { status: 400, error: 'Selected room does not belong to your hotel.' };

      const staff = db
        .prepare(`SELECT id, full_name FROM users WHERE id = ? AND hotel_id = ? AND role = 'housekeeping' AND is_active = 1`)
        .get(staff_id, hotelId) as { id: number; full_name: string } | undefined;
      if (!staff) return { status: 400, error: 'Selected housekeeping staff member is inactive or invalid.' };

      const existing = db
        .prepare(`SELECT id FROM housekeeping_tasks WHERE room_id = ? AND status IN ('pending', 'in_progress')`)
        .get(room_id);
      if (existing) {
        return { status: 409, error: `Room ${room.room_number} already has an active housekeeping task.` };
      }

      const lastBooking = db
        .prepare(`SELECT id FROM bookings WHERE room_id = ? AND status = 'checked_out' ORDER BY updated_at DESC LIMIT 1`)
        .get(room_id) as { id: number } | undefined;

      db.prepare(
        `INSERT INTO housekeeping_tasks (hotel_id, room_id, booking_id, assigned_to, assigned_by, task_type, priority, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
      ).run(hotelId, room_id, lastBooking ? lastBooking.id : null, staff_id, managerId, task_type, priority, notes);

      return { status: 201, message: `Task assigned to ${staff.full_name} for Room ${room.room_number}.` };
    });

    if (outcome.error) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.status(201).json({ message: outcome.message });
  });

  // ===========================================================================
  // GUEST ROUTES
  // ===========================================================================
  app.get('/api/guest/bookings', requireRole('guest'), (req: AuthenticatedRequest, res) => {
    const bookings = getDb()
      .prepare(
        `SELECT b.*, h.name AS hotel_name, h.city AS hotel_city, h.image_url AS hotel_image,
                rt.name AS room_type_name, r.room_number
           FROM bookings b
           JOIN hotels h ON h.id = b.hotel_id
           JOIN room_types rt ON rt.id = b.room_type_id
           JOIN rooms r ON r.id = b.room_id
          WHERE b.guest_id = ?
          ORDER BY b.created_at DESC`
      )
      .all(req.currentUser!.id);
    res.json({ bookings });
  });

  app.post('/api/guest/bookings', requireRole('guest'), (req: AuthenticatedRequest, res) => {
    const guestId = req.currentUser!.id;
    const hotel_id = Number(req.body?.hotel_id);
    const room_type_id = Number(req.body?.room_type_id);
    const check_in_date = asTrimmedString(req.body?.check_in_date);
    const check_out_date = asTrimmedString(req.body?.check_out_date);
    const num_guests = Number(req.body?.num_guests);
    const specialReqRaw = asTrimmedString(req.body?.special_requests);
    if (specialReqRaw.length > 500) {
      res.status(400).json({ error: 'Special requests must be 500 characters or fewer.' });
      return;
    }
    const special_requests = specialReqRaw || null;

    const dateErr = validateBookingDateRange(check_in_date, check_out_date, todayIso());
    if (dateErr) {
      res.status(400).json({ error: dateErr });
      return;
    }
    if (
      !Number.isInteger(hotel_id) ||
      hotel_id < 1 ||
      !Number.isInteger(room_type_id) ||
      room_type_id < 1 ||
      !Number.isInteger(num_guests) ||
      num_guests < 1
    ) {
      res.status(400).json({ error: 'Invalid booking selection.' });
      return;
    }

    const nights = calculateNights(check_in_date, check_out_date);

    const outcome = withTransaction((db) => {
      const rt = db
        .prepare(
          `SELECT rt.base_price, rt.capacity, h.status AS hotel_status
             FROM room_types rt JOIN hotels h ON h.id = rt.hotel_id
            WHERE rt.id = ? AND rt.hotel_id = ?`
        )
        .get(room_type_id, hotel_id) as { base_price: number; capacity: number; hotel_status: string } | undefined;

      if (!rt || rt.hotel_status !== 'active') {
        return { status: 404, error: 'Selected hotel or room category is unavailable.' };
      }
      if (num_guests > rt.capacity) {
        return { status: 400, error: `Room supports a maximum of ${rt.capacity} guest(s).` };
      }

      const candidate = db
        .prepare(
          `SELECT r.id, r.room_number
             FROM rooms r
            WHERE r.hotel_id = ?
              AND r.room_type_id = ?
              AND r.status <> 'maintenance'
              AND NOT EXISTS (
                SELECT 1 FROM bookings b
                 WHERE b.room_id = r.id
                   AND b.status IN ('pending', 'confirmed', 'checked_in')
                   AND b.check_in_date < ?
                   AND b.check_out_date > ?
              )
            ORDER BY CASE r.status WHEN 'available' THEN 1 WHEN 'cleaning' THEN 2 WHEN 'dirty' THEN 3 ELSE 4 END, r.room_number ASC
            LIMIT 1`
        )
        .get(hotel_id, room_type_id, check_out_date, check_in_date) as { id: number; room_number: string } | undefined;

      if (!candidate) {
        return { status: 409, error: 'All rooms of this category are already booked for your selected dates.' };
      }

      const totalAmount = calculateBookingTotal(rt.base_price, nights);
      const bookingCode = `SE-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      db.prepare(
        `INSERT INTO bookings (booking_code, guest_id, hotel_id, room_type_id, room_id, check_in_date, check_out_date, num_guests, total_amount, special_requests, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`
      ).run(bookingCode, guestId, hotel_id, room_type_id, candidate.id, check_in_date, check_out_date, num_guests, totalAmount, special_requests);

      return { status: 201, booking_code: bookingCode, total_amount: totalAmount, room_number: candidate.room_number };
    });

    if (outcome.error) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.status(201).json(outcome);
  });

  app.post('/api/guest/bookings/:id/cancel', requireRole('guest'), (req: AuthenticatedRequest, res) => {
    const bookingId = parsePositiveInt(req.params.id);
    if (!bookingId) {
      res.status(400).json({ error: 'Invalid booking ID.' });
      return;
    }
    const info = getDb()
      .prepare(
        `UPDATE bookings SET status = 'cancelled', updated_at = datetime('now')
          WHERE id = ? AND guest_id = ? AND status IN ('pending', 'confirmed')`
      )
      .run(bookingId, req.currentUser!.id);
    if (info.changes === 0) {
      res.status(400).json({ error: 'Only your pending or confirmed bookings can be cancelled.' });
      return;
    }
    res.json({ message: 'Your booking has been cancelled.' });
  });

  app.patch('/api/guest/profile', requireRole('guest'), (req: AuthenticatedRequest, res) => {
    const full_name = asTrimmedString(req.body?.full_name);
    const phone = asTrimmedString(req.body?.phone);
    if (full_name.length < 2 || full_name.length > 100 || !PHONE_RE.test(phone)) {
      res.status(400).json({ error: 'Enter a valid full name and phone number.' });
      return;
    }
    getDb()
      .prepare(`UPDATE users SET full_name = ?, phone = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(full_name, phone, req.currentUser!.id);
    res.json({ message: 'Profile updated successfully.' });
  });

  app.patch('/api/guest/password', requireRole('guest'), (req: AuthenticatedRequest, res) => {
    const current_password = asRawString(req.body?.current_password);
    const new_password = asRawString(req.body?.new_password);
    if (new_password.length < 8 || new_password.length > 128) {
      res.status(400).json({ error: 'New password must be between 8 and 128 characters long.' });
      return;
    }
    const db = getDb();
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.currentUser!.id) as { password_hash: string };
    if (!current_password || current_password.length > 128 || !verifyPassword(current_password, row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hashPassword(new_password),
      req.currentUser!.id
    );
    const nextVersion = bumpUserTokenVersion(req.currentUser!.id);
    const token = signSessionToken(req.currentUser!.id, req.currentUser!.role, nextVersion);
    res.json({ message: 'Password changed successfully.', token });
  });

  // ===========================================================================
  // HOUSEKEEPING STAFF ROUTES
  // ===========================================================================
  app.get('/api/housekeeping/dashboard', requireRole('housekeeping'), (req: AuthenticatedRequest, res) => {
    const staffId = req.currentUser!.id;
    const hotelId = req.currentUser!.hotel_id!;
    const db = getDb();
    const today = todayIso();

    const stats = db
      .prepare(
        `SELECT SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pending_count,
                SUM(CASE WHEN status = 'in_progress' THEN 1 ELSE 0 END) AS in_progress_count,
                SUM(CASE WHEN status = 'completed' AND substr(completed_at, 1, 10) = ? THEN 1 ELSE 0 END) AS completed_today
           FROM housekeeping_tasks
          WHERE assigned_to = ? AND hotel_id = ?`
      )
      .get(today, staffId, hotelId);

    const activeTasks = db
      .prepare(
        `SELECT ht.*, r.room_number, r.floor, r.status AS room_status,
                rt.name AS room_type_name, mgr.full_name AS assigned_by_name
           FROM housekeeping_tasks ht
           JOIN rooms r ON r.id = ht.room_id
           JOIN room_types rt ON rt.id = r.room_type_id
           JOIN users mgr ON mgr.id = ht.assigned_by
          WHERE ht.assigned_to = ? AND ht.hotel_id = ? AND ht.status IN ('pending', 'in_progress')
          ORDER BY CASE ht.status WHEN 'in_progress' THEN 1 ELSE 2 END,
                   CASE ht.priority WHEN 'urgent' THEN 1 WHEN 'high' THEN 2 WHEN 'medium' THEN 3 ELSE 4 END,
                   ht.assigned_at ASC`
      )
      .all(staffId, hotelId);

    const completedTasks = db
      .prepare(
        `SELECT ht.*, r.room_number, r.floor, rt.name AS room_type_name, mgr.full_name AS assigned_by_name
           FROM housekeeping_tasks ht
           JOIN rooms r ON r.id = ht.room_id
           JOIN room_types rt ON rt.id = r.room_type_id
           JOIN users mgr ON mgr.id = ht.assigned_by
          WHERE ht.assigned_to = ? AND ht.hotel_id = ? AND ht.status = 'completed'
          ORDER BY ht.completed_at DESC`
      )
      .all(staffId, hotelId);

    res.json({ stats, activeTasks, completedTasks });
  });

  app.post('/api/housekeeping/tasks/:id/start', requireRole('housekeeping'), (req: AuthenticatedRequest, res) => {
    const taskId = parsePositiveInt(req.params.id);
    if (!taskId) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const staffId = req.currentUser!.id;
    const hotelId = req.currentUser!.hotel_id!;

    const outcome = withTransaction((db) => {
      const task = db
        .prepare(
          `SELECT ht.id, ht.status, ht.room_id, r.room_number
             FROM housekeeping_tasks ht JOIN rooms r ON r.id = ht.room_id
            WHERE ht.id = ? AND ht.assigned_to = ? AND ht.hotel_id = ?`
        )
        .get(taskId, staffId, hotelId) as { id: number; status: string; room_id: number; room_number: string } | undefined;

      if (!task) return { status: 404, error: 'Assigned task not found.' };
      if (task.status !== 'pending') return { status: 400, error: 'Only pending tasks can be started.' };

      const nextStatus = nextRoomStatusOnTaskTransition('in_progress')!;
      db.prepare(`UPDATE housekeeping_tasks SET status = 'in_progress', started_at = datetime('now') WHERE id = ?`).run(taskId);
      db.prepare(`UPDATE rooms SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(nextStatus, task.room_id);
      return { status: 200, message: `Cleaning started for Room ${task.room_number}.` };
    });

    if (outcome.error) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json({ message: outcome.message });
  });

  app.post('/api/housekeeping/tasks/:id/complete', requireRole('housekeeping'), (req: AuthenticatedRequest, res) => {
    const taskId = parsePositiveInt(req.params.id);
    if (!taskId) {
      res.status(400).json({ error: 'Invalid task ID.' });
      return;
    }
    const staffId = req.currentUser!.id;
    const hotelId = req.currentUser!.hotel_id!;
    const remarksRaw = asTrimmedString(req.body?.staff_remarks);
    if (remarksRaw.length > 500) {
      res.status(400).json({ error: 'Remarks must be 500 characters or fewer.' });
      return;
    }
    const remarks = remarksRaw || null;
    const rawOutcome = req.body?.outcome === 'maintenance' ? 'maintenance' : 'available';

    if (rawOutcome === 'maintenance' && (!remarks || remarks.length < 4)) {
      res.status(400).json({ error: 'Provide brief remarks describing the maintenance issue.' });
      return;
    }

    const outcome = withTransaction((db) => {
      const task = db
        .prepare(
          `SELECT ht.id, ht.status, ht.room_id, r.room_number
             FROM housekeeping_tasks ht JOIN rooms r ON r.id = ht.room_id
            WHERE ht.id = ? AND ht.assigned_to = ? AND ht.hotel_id = ?`
        )
        .get(taskId, staffId, hotelId) as { id: number; status: string; room_id: number; room_number: string } | undefined;

      if (!task) return { status: 404, error: 'Assigned task not found.' };
      if (task.status !== 'in_progress') return { status: 400, error: 'Start the cleaning task before completing it.' };

      const nextRoomStatus = nextRoomStatusOnTaskTransition('completed', rawOutcome)!;
      db.prepare(
        `UPDATE housekeeping_tasks SET status = 'completed', completed_at = datetime('now'), staff_remarks = ? WHERE id = ?`
      ).run(remarks, taskId);
      db.prepare(`UPDATE rooms SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(nextRoomStatus, task.room_id);
      return {
        status: 200,
        room_status: nextRoomStatus,
        message:
          nextRoomStatus === 'maintenance'
            ? `Room ${task.room_number} flagged for Maintenance and logged.`
            : `Room ${task.room_number} marked clean and Available.`,
      };
    });

    if (outcome.error) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json({ message: outcome.message, room_status: outcome.room_status });
  });

  registerComplianceRoutes(app);
  registerAiRoutes(app);
}
