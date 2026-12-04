import crypto from 'node:crypto';
import type { Express, Response } from 'express';
import {
  calculateBookingTotal,
  calculateNights,
  canCheckIn,
  canCheckOut,
  validateBookingDateRange,
} from '../src/shared/rules';
import type { UserRole } from '../src/shared/types';
import {
  hashPassword,
  requireAuth,
  requireRole,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth';
import { getDb, withTransaction } from './db';

const EMAIL_RE = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/;
const PHONE_RE = /^[0-9+\-\s()]{7,20}$/;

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
  return url.startsWith('/src/assets/') || url.startsWith('https://') || url.startsWith('http://');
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
  res.status(500).json({ error: msg });
}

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
    const city = String(req.query.city || '').trim().toLowerCase();
    const guests = Math.max(1, Math.min(12, Number(req.query.guests) || 1));
    const today = todayIso();
    let checkIn = String(req.query.check_in || today).trim();
    let checkOut = String(req.query.check_out || addDaysIso(today, 2)).trim();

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
                  AND r.id NOT IN (
                    SELECT b.room_id FROM bookings b
                     WHERE b.status IN ('pending', 'confirmed', 'checked_in')
                       AND b.check_in_date < ?
                       AND b.check_out_date > ?
                  )
             ) AS available_rooms
        FROM hotels h
        JOIN room_types rt ON rt.hotel_id = h.id
       WHERE h.status = 'active'
    `;
    if (city) {
      sql += ` AND (LOWER(h.city) LIKE ? OR LOWER(h.name) LIKE ? OR LOWER(h.address) LIKE ?)`;
      params.push(`%${city}%`, `%${city}%`, `%${city}%`);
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
      filters: { city: req.query.city || '', check_in: checkIn, check_out: checkOut, guests },
    });
  });

  app.get('/api/hotels/:id', (req, res) => {
    const db = getDb();
    const hotelId = Number(req.params.id);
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
                     AND r.id NOT IN (
                       SELECT b.room_id FROM bookings b
                        WHERE b.status IN ('pending', 'confirmed', 'checked_in')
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

  app.post('/api/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!EMAIL_RE.test(email) || !password) {
      res.status(400).json({ error: 'Enter a valid email address and password.' });
      return;
    }

    const db = getDb();
    const user = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone, u.password_hash, u.role, u.hotel_id, u.is_active,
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

    const token = signSessionToken(Number(user.id), user.role as UserRole);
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

  app.post('/api/auth/register', (req, res) => {
    const full_name = String(req.body?.full_name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const password = String(req.body?.password || '');

    if (full_name.length < 2) {
      res.status(400).json({ error: 'Full name must be at least 2 characters.' });
      return;
    }
    if (!EMAIL_RE.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!PHONE_RE.test(phone)) {
      res.status(400).json({ error: 'Please enter a valid phone number.' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }

    const db = getDb();
    try {
      const result = db
        .prepare(
          `INSERT INTO users (full_name, email, phone, password_hash, role, hotel_id, is_active)
           VALUES (?, ?, ?, ?, 'guest', NULL, 1)`
        )
        .run(full_name, email, phone, hashPassword(password));
      const newId = Number(result.lastInsertRowid);
      const token = signSessionToken(newId, 'guest');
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

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.currentUser });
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
    const name = String(req.body?.name || '').trim();
    const city = String(req.body?.city || '').trim();
    const address = String(req.body?.address || '').trim();
    const description = String(req.body?.description || '').trim() || name;
    const star_rating = Number(req.body?.star_rating);
    const phone = String(req.body?.phone || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const image_url =
      String(req.body?.image_url || '').trim() || '/src/assets/images/hero_resort_oceanfront_1796315111757.jpg';
    const status = ['pending', 'active', 'suspended'].includes(req.body?.status) ? req.body.status : 'active';

    if (!name || !city || !address || !Number.isInteger(star_rating) || star_rating < 1 || star_rating > 5 || !EMAIL_RE.test(email) || !PHONE_RE.test(phone)) {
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
    const hotelId = Number(req.params.id);
    const name = String(req.body?.name || '').trim();
    const city = String(req.body?.city || '').trim();
    const address = String(req.body?.address || '').trim();
    const description = String(req.body?.description || '').trim() || name;
    const star_rating = Number(req.body?.star_rating);
    const phone = String(req.body?.phone || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const image_url =
      String(req.body?.image_url || '').trim() || '/src/assets/images/hero_resort_oceanfront_1796315111757.jpg';
    const status = ['pending', 'active', 'suspended'].includes(req.body?.status) ? req.body.status : 'active';

    if (!name || !city || !address || !Number.isInteger(star_rating) || star_rating < 1 || star_rating > 5 || !EMAIL_RE.test(email) || !PHONE_RE.test(phone)) {
      res.status(400).json({ error: 'Invalid hotel details.' });
      return;
    }
    if (!isSafeImageUrl(image_url)) {
      res.status(400).json({ error: 'Invalid image URL scheme.' });
      return;
    }

    const db = getDb();
    const info = db
      .prepare(
        `UPDATE hotels
            SET name = ?, city = ?, address = ?, description = ?, star_rating = ?, phone = ?, email = ?, image_url = ?, status = ?, updated_at = datetime('now')
          WHERE id = ?`
      )
      .run(name, city, address, description, star_rating, phone, email, image_url, status, hotelId);
    if (info.changes === 0) {
      res.status(404).json({ error: 'Hotel not found.' });
      return;
    }
    res.json({ message: 'Hotel updated.' });
  });

  app.patch('/api/admin/hotels/:id/status', requireRole('admin'), (req, res) => {
    const hotelId = Number(req.params.id);
    const status = String(req.body?.status || '');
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
    try {
      const info = getDb().prepare('DELETE FROM hotels WHERE id = ?').run(Number(req.params.id));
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
    const role = String(req.query.role || '');
    const status = String(req.query.status || '');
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
    sql += ' ORDER BY u.id DESC';

    const users = getDb().prepare(sql).all(...params);
    res.json({ users });
  });

  app.post('/api/admin/users/manager', requireRole('admin'), (req, res) => {
    const full_name = String(req.body?.full_name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const password = String(req.body?.password || '');
    const hotel_id = Number(req.body?.hotel_id);

    if (full_name.length < 2 || !EMAIL_RE.test(email) || !PHONE_RE.test(phone) || password.length < 8 || !Number.isInteger(hotel_id) || hotel_id < 1) {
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
        `INSERT INTO users (full_name, email, phone, password_hash, role, hotel_id, is_active)
         VALUES (?, ?, ?, ?, 'manager', ?, 1)`
      ).run(full_name, email, phone, hashPassword(password), hotel_id);
      res.status(201).json({ message: 'Hotel Manager account created and assigned.' });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.patch('/api/admin/users/:id/hotel', requireRole('admin'), (req, res) => {
    const userId = Number(req.params.id);
    const hotelId = Number(req.body?.hotel_id);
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
    db.prepare(`UPDATE users SET hotel_id = ?, updated_at = datetime('now') WHERE id = ?`).run(hotelId, userId);
    res.json({ message: 'Hotel assignment updated.' });
  });

  app.patch('/api/admin/users/:id/toggle', requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const userId = Number(req.params.id);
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
    db.prepare(`UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(nextVal, userId);
    res.json({ message: nextVal ? 'User activated.' : 'User suspended.' });
  });

  app.get('/api/admin/bookings', requireRole('admin'), (req, res) => {
    const hotelId = Number(req.query.hotel_id) || 0;
    const status = String(req.query.status || '');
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
    if (hotelId > 0) {
      sql += ' AND b.hotel_id = ?';
      params.push(hotelId);
    }
    if (['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled'].includes(status)) {
      sql += ' AND b.status = ?';
      params.push(status);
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
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim() || name;
    const base_price = Number(req.body?.base_price);
    const capacity = Number(req.body?.capacity);
    const bed_type = String(req.body?.bed_type || 'Queen Bed').trim();
    const amenities = String(req.body?.amenities || 'Free Wi-Fi, AC, Smart TV').trim();
    const image_url = String(req.body?.image_url || '').trim() || '/src/assets/images/room_deluxe_ocean_1796315113610.jpg';

    if (!name || Number.isNaN(base_price) || base_price <= 0 || !Number.isInteger(capacity) || capacity < 1 || capacity > 12) {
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
    const roomTypeId = Number(req.params.id);
    const name = String(req.body?.name || '').trim();
    const description = String(req.body?.description || '').trim() || name;
    const base_price = Number(req.body?.base_price);
    const capacity = Number(req.body?.capacity);
    const bed_type = String(req.body?.bed_type || 'Queen Bed').trim();
    const amenities = String(req.body?.amenities || '').trim();
    const image_url = String(req.body?.image_url || '').trim() || '/src/assets/images/room_deluxe_ocean_1796315113610.jpg';

    if (!name || Number.isNaN(base_price) || base_price <= 0 || !Number.isInteger(capacity) || capacity < 1 || capacity > 12) {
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
    try {
      const info = getDb()
        .prepare('DELETE FROM room_types WHERE id = ? AND hotel_id = ?')
        .run(Number(req.params.id), req.currentUser!.hotel_id!);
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
    const room_number = String(req.body?.room_number || '').trim();
    const floor = Number(req.body?.floor);

    if (!Number.isInteger(room_type_id) || !room_number || !Number.isInteger(floor) || floor < 0 || floor > 100) {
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
    const roomId = Number(req.params.id);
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
    try {
      const info = getDb()
        .prepare('DELETE FROM rooms WHERE id = ? AND hotel_id = ?')
        .run(Number(req.params.id), req.currentUser!.hotel_id!);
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

  app.post('/api/manager/bookings/:id/confirm', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const info = getDb()
      .prepare(`UPDATE bookings SET status = 'confirmed', updated_at = datetime('now') WHERE id = ? AND hotel_id = ? AND status = 'pending'`)
      .run(Number(req.params.id), req.currentUser!.hotel_id!);
    if (info.changes === 0) {
      res.status(400).json({ error: 'Only pending bookings at your hotel can be confirmed.' });
      return;
    }
    res.json({ message: 'Booking confirmed.' });
  });

  app.post('/api/manager/bookings/:id/cancel', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const info = getDb()
      .prepare(
        `UPDATE bookings SET status = 'cancelled', updated_at = datetime('now')
          WHERE id = ? AND hotel_id = ? AND status IN ('pending', 'confirmed')`
      )
      .run(Number(req.params.id), req.currentUser!.hotel_id!);
    if (info.changes === 0) {
      res.status(400).json({ error: 'Only pending or confirmed bookings can be cancelled.' });
      return;
    }
    res.json({ message: 'Booking cancelled.' });
  });

  app.post('/api/manager/bookings/:id/check-in', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const bookingId = Number(req.params.id);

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
    const bookingId = Number(req.params.id);

    const outcome = withTransaction((db) => {
      const row = db
        .prepare(
          `SELECT b.id, b.status, b.room_id, r.room_number
             FROM bookings b JOIN rooms r ON r.id = b.room_id
            WHERE b.id = ? AND b.hotel_id = ?`
        )
        .get(bookingId, hotelId) as { id: number; status: string; room_id: number; room_number: string } | undefined;

      if (!row) return { status: 404, error: 'Booking not found.' };
      if (!canCheckOut(row.status as never)) {
        return { status: 400, error: 'Only checked-in bookings can be checked out.' };
      }

      db.prepare(`UPDATE bookings SET status = 'checked_out', updated_at = datetime('now') WHERE id = ?`).run(bookingId);
      db.prepare(`UPDATE rooms SET status = 'dirty', updated_at = datetime('now') WHERE id = ?`).run(row.room_id);
      return { status: 200, message: `Guest checked out. Room ${row.room_number} marked dirty for housekeeping.` };
    });

    if (outcome.error) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json({ message: outcome.message });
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
    const full_name = String(req.body?.full_name || '').trim();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const password = String(req.body?.password || '');

    if (full_name.length < 2 || !EMAIL_RE.test(email) || !PHONE_RE.test(phone) || password.length < 8) {
      res.status(400).json({ error: 'Provide valid staff details and an 8+ character password.' });
      return;
    }

    try {
      getDb()
        .prepare(
          `INSERT INTO users (full_name, email, phone, password_hash, role, hotel_id, is_active)
           VALUES (?, ?, ?, ?, 'housekeeping', ?, 1)`
        )
        .run(full_name, email, phone, hashPassword(password), hotelId);
      res.status(201).json({ message: 'Housekeeping staff member added.' });
    } catch (err) {
      sendSqlError(res, err);
    }
  });

  app.patch('/api/manager/housekeeping/staff/:id/toggle', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const staffId = Number(req.params.id);
    const db = getDb();
    const staff = db
      .prepare(`SELECT is_active FROM users WHERE id = ? AND hotel_id = ? AND role = 'housekeeping'`)
      .get(staffId, hotelId) as { is_active: number } | undefined;
    if (!staff) {
      res.status(404).json({ error: 'Staff member not found.' });
      return;
    }
    db.prepare(`UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(staff.is_active ? 0 : 1, staffId);
    res.json({ message: 'Staff account status updated.' });
  });

  app.post('/api/manager/housekeeping/tasks', requireRole('manager'), (req: AuthenticatedRequest, res) => {
    const hotelId = req.currentUser!.hotel_id!;
    const managerId = req.currentUser!.id;
    const room_id = Number(req.body?.room_id);
    const staff_id = Number(req.body?.staff_id);
    const task_type = String(req.body?.task_type || 'checkout_clean');
    const priority = String(req.body?.priority || 'medium');
    const notes = String(req.body?.notes || '').trim() || null;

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
    const check_in_date = String(req.body?.check_in_date || '').trim();
    const check_out_date = String(req.body?.check_out_date || '').trim();
    const num_guests = Number(req.body?.num_guests);
    const special_requests = String(req.body?.special_requests || '').trim() || null;

    const dateErr = validateBookingDateRange(check_in_date, check_out_date, todayIso());
    if (dateErr) {
      res.status(400).json({ error: dateErr });
      return;
    }
    if (!Number.isInteger(hotel_id) || !Number.isInteger(room_type_id) || !Number.isInteger(num_guests) || num_guests < 1) {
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
              AND r.id NOT IN (
                SELECT b.room_id FROM bookings b
                 WHERE b.status IN ('pending', 'confirmed', 'checked_in')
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
      const bookingCode = `SE-${new Date().getFullYear()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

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
    const info = getDb()
      .prepare(
        `UPDATE bookings SET status = 'cancelled', updated_at = datetime('now')
          WHERE id = ? AND guest_id = ? AND status IN ('pending', 'confirmed')`
      )
      .run(Number(req.params.id), req.currentUser!.id);
    if (info.changes === 0) {
      res.status(400).json({ error: 'Only your pending or confirmed bookings can be cancelled.' });
      return;
    }
    res.json({ message: 'Your booking has been cancelled.' });
  });

  app.patch('/api/guest/profile', requireRole('guest'), (req: AuthenticatedRequest, res) => {
    const full_name = String(req.body?.full_name || '').trim();
    const phone = String(req.body?.phone || '').trim();
    if (full_name.length < 2 || !PHONE_RE.test(phone)) {
      res.status(400).json({ error: 'Enter a valid full name and phone number.' });
      return;
    }
    getDb()
      .prepare(`UPDATE users SET full_name = ?, phone = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(full_name, phone, req.currentUser!.id);
    res.json({ message: 'Profile updated successfully.' });
  });

  app.patch('/api/guest/password', requireRole('guest'), (req: AuthenticatedRequest, res) => {
    const current_password = String(req.body?.current_password || '');
    const new_password = String(req.body?.new_password || '');
    if (new_password.length < 8) {
      res.status(400).json({ error: 'New password must be at least 8 characters long.' });
      return;
    }
    const db = getDb();
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.currentUser!.id) as { password_hash: string };
    if (!verifyPassword(current_password, row.password_hash)) {
      res.status(400).json({ error: 'Current password is incorrect.' });
      return;
    }
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hashPassword(new_password),
      req.currentUser!.id
    );
    res.json({ message: 'Password changed successfully.' });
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
    const taskId = Number(req.params.id);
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

      db.prepare(`UPDATE housekeeping_tasks SET status = 'in_progress', started_at = datetime('now') WHERE id = ?`).run(taskId);
      db.prepare(`UPDATE rooms SET status = 'cleaning', updated_at = datetime('now') WHERE id = ?`).run(task.room_id);
      return { status: 200, message: `Cleaning started for Room ${task.room_number}.` };
    });

    if (outcome.error) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json({ message: outcome.message });
  });

  app.post('/api/housekeeping/tasks/:id/complete', requireRole('housekeeping'), (req: AuthenticatedRequest, res) => {
    const taskId = Number(req.params.id);
    const staffId = req.currentUser!.id;
    const hotelId = req.currentUser!.hotel_id!;
    const remarks = String(req.body?.staff_remarks || '').trim() || null;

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

      db.prepare(
        `UPDATE housekeeping_tasks SET status = 'completed', completed_at = datetime('now'), staff_remarks = ? WHERE id = ?`
      ).run(remarks, taskId);
      db.prepare(`UPDATE rooms SET status = 'available', updated_at = datetime('now') WHERE id = ?`).run(task.room_id);
      return { status: 200, message: `Room ${task.room_number} marked clean and Available.` };
    });

    if (outcome.error) {
      res.status(outcome.status).json({ error: outcome.error });
      return;
    }
    res.json({ message: outcome.message });
  });
}
