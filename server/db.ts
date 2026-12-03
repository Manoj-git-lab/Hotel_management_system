import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from './auth';

let dbInstance: DatabaseSync | null = null;

function isoDateOffset(offsetDays: number): string {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() + offsetDays);
  return dt.toISOString().slice(0, 10);
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const dataDir = path.resolve(process.cwd(), 'data');
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
  const dbPath = path.join(dataDir, 'stayease.db');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA journal_mode = WAL;');

  initSchema(db);
  seedIfEmpty(db);

  dbInstance = db;
  return dbInstance;
}

export function withTransaction<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE;');
  try {
    const result = fn(db);
    db.exec('COMMIT;');
    return result;
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hotels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      address TEXT NOT NULL,
      description TEXT NOT NULL,
      star_rating INTEGER NOT NULL DEFAULT 4 CHECK (star_rating BETWEEN 1 AND 5),
      phone TEXT NOT NULL,
      email TEXT NOT NULL,
      image_url TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'suspended')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      phone TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('admin', 'manager', 'guest', 'housekeeping')),
      hotel_id INTEGER NULL REFERENCES hotels(id) ON DELETE SET NULL ON UPDATE CASCADE,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS room_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hotel_id INTEGER NOT NULL REFERENCES hotels(id) ON DELETE CASCADE ON UPDATE CASCADE,
      name TEXT NOT NULL,
      description TEXT NOT NULL,
      base_price REAL NOT NULL CHECK (base_price > 0),
      capacity INTEGER NOT NULL DEFAULT 2 CHECK (capacity >= 1),
      bed_type TEXT NOT NULL DEFAULT 'Queen Bed',
      amenities TEXT NOT NULL DEFAULT 'Free Wi-Fi, Air Conditioning, Smart TV',
      image_url TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (hotel_id, name)
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hotel_id INTEGER NOT NULL REFERENCES hotels(id) ON DELETE CASCADE ON UPDATE CASCADE,
      room_type_id INTEGER NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      room_number TEXT NOT NULL,
      floor INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'occupied', 'dirty', 'cleaning', 'maintenance')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (hotel_id, room_number)
    );

    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_code TEXT NOT NULL UNIQUE,
      guest_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      hotel_id INTEGER NOT NULL REFERENCES hotels(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      room_type_id INTEGER NOT NULL REFERENCES room_types(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      check_in_date TEXT NOT NULL,
      check_out_date TEXT NOT NULL,
      num_guests INTEGER NOT NULL DEFAULT 1 CHECK (num_guests >= 1),
      total_amount REAL NOT NULL CHECK (total_amount >= 0),
      special_requests TEXT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (check_out_date > check_in_date)
    );

    CREATE TABLE IF NOT EXISTS housekeeping_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hotel_id INTEGER NOT NULL REFERENCES hotels(id) ON DELETE CASCADE ON UPDATE CASCADE,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE ON UPDATE CASCADE,
      booking_id INTEGER NULL REFERENCES bookings(id) ON DELETE SET NULL ON UPDATE CASCADE,
      assigned_to INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      assigned_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
      task_type TEXT NOT NULL DEFAULT 'checkout_clean' CHECK (task_type IN ('checkout_clean', 'daily_service', 'deep_clean', 'maintenance_check')),
      priority TEXT NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'in_progress', 'completed')),
      notes TEXT NULL,
      staff_remarks TEXT NULL,
      assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
      started_at TEXT NULL,
      completed_at TEXT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_bookings_room_dates ON bookings(room_id, check_in_date, check_out_date, status);
    CREATE INDEX IF NOT EXISTS idx_hk_staff_status ON housekeeping_tasks(assigned_to, status);
  `);
}

function seedIfEmpty(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM hotels').get() as { cnt: number };
  if (row.cnt > 0) return;

  db.exec('BEGIN IMMEDIATE;');
  try {
    const insertHotel = db.prepare(
      `INSERT INTO hotels (id, name, city, address, description, star_rating, phone, email, image_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertHotel.run(
      1,
      'Grand Azure Resort & Spa',
      'Goa',
      '14 Miramar Beachfront Road, Panaji, Goa 403001',
      'Beachfront architectural resort featuring ocean-facing suites, an infinity edge pool, and full-service wellness pavilion.',
      5,
      '+91-832-5550101',
      'contact@grandazure.stayease.com',
      '/src/assets/images/hero_resort_oceanfront_1796315111757.jpg',
      'active'
    );
    insertHotel.run(
      2,
      'Royal Horizon Suites',
      'Bengaluru',
      '88 MG Road, Central Business District, Bengaluru 560001',
      'Contemporary glass-atrium executive hotel crafted for business travelers and urban weekend stays.',
      4,
      '+91-80-5550202',
      'stay@royalhorizon.stayease.com',
      '/src/assets/images/hotel_urban_horizon_1796315112436.jpg',
      'active'
    );
    insertHotel.run(
      3,
      'Emerald Crown Heritage',
      'Jaipur',
      '22 Palace Courtyard Lane, Amer Road, Jaipur 302002',
      'Restored sandstone courtyard haveli offering royal heritage suites, reflection pools, and fort vistas.',
      5,
      '+91-141-5550303',
      'concierge@emeraldcrown.stayease.com',
      '/src/assets/images/hotel_heritage_courtyard_1796315112285.jpg',
      'pending'
    );

    const insertUser = db.prepare(
      `INSERT INTO users (id, full_name, email, phone, password_hash, role, hotel_id, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    );
    insertUser.run(1, 'Vikramaditya Rao', 'admin@stayease.com', '+91-9800000001', hashPassword('StayEase@123'), 'admin', null);
    insertUser.run(2, 'Neha Kapoor', 'manager.azure@stayease.com', '+91-9800000002', hashPassword('StayEase@123'), 'manager', 1);
    insertUser.run(3, 'Rohan Verma', 'manager.horizon@stayease.com', '+91-9800000003', hashPassword('StayEase@123'), 'manager', 2);
    insertUser.run(4, 'Arjun Mehta', 'arjun.mehta@example.com', '+91-9811112222', hashPassword('StayEase@123'), 'guest', null);
    insertUser.run(5, 'Priya Nair', 'priya.nair@example.com', '+91-9811113333', hashPassword('StayEase@123'), 'guest', null);
    insertUser.run(6, 'Ravi Kumar', 'hk.ravi@stayease.com', '+91-9822221111', hashPassword('StayEase@123'), 'housekeeping', 1);
    insertUser.run(7, 'Anita Sharma', 'hk.anita@stayease.com', '+91-9822222222', hashPassword('StayEase@123'), 'housekeeping', 1);
    insertUser.run(8, 'Kiran Patel', 'hk.kiran@stayease.com', '+91-9822223333', hashPassword('StayEase@123'), 'housekeeping', 2);

    const insertRoomType = db.prepare(
      `INSERT INTO room_types (id, hotel_id, name, description, base_price, capacity, bed_type, amenities, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertRoomType.run(1, 1, 'Deluxe Ocean View', 'Sunlit sea-facing room with private teak balcony and rain shower.', 5499, 2, 'King Bed', 'High-Speed Wi-Fi, Ocean Balcony, Smart TV, Breakfast Included', '/src/assets/images/room_deluxe_ocean_1796315113610.jpg');
    insertRoomType.run(2, 1, 'Executive Sea Suite', 'Two-room luxury suite with separate lounge and ocean terrace.', 8999, 3, 'King + Sofa Bed', 'Ocean Terrace, Lounge Area, Bathtub, Espresso Bar, Airport Transfer', '/src/assets/images/room_executive_suite_1796315114006.jpg');
    insertRoomType.run(3, 1, 'Royal Presidential Villa', 'Private beachfront villa with travertine plunge pool and timber terrace.', 14999, 4, '2 King Beds', 'Private Plunge Pool, Beach Access, Butler Service, Dining Pavilion', '/src/assets/images/room_presidential_villa_1796315114328.jpg');
    insertRoomType.run(4, 2, 'Business Studio', 'Ergonomic contemporary studio built for focused work and restful sleep.', 3999, 2, 'Queen Bed', 'Fiber Wi-Fi, Executive Desk, Smart TV, Gym Access', '/src/assets/images/room_deluxe_ocean_1796315113610.jpg');
    insertRoomType.run(5, 2, 'Skyline Club Suite', 'Corner skyline suite with tailored lounge seating and club breakfast.', 6999, 3, 'King Bed', 'Skyline View, Club Lounge, Deep Soak Tub, Late Check-Out', '/src/assets/images/room_executive_suite_1796315114006.jpg');
    insertRoomType.run(6, 3, 'Heritage Courtyard Room', 'Handcrafted sandstone suite overlooking lit reflection gardens.', 6499, 2, 'Four-Poster King', 'Courtyard View, Heritage Craft, Free Wi-Fi, Breakfast Included', '/src/assets/images/hotel_heritage_courtyard_1796315112285.jpg');

    const insertRoom = db.prepare(
      `INSERT INTO rooms (id, hotel_id, room_type_id, room_number, floor, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertRoom.run(1, 1, 1, '101', 1, 'occupied');
    insertRoom.run(2, 1, 1, '102', 1, 'available');
    insertRoom.run(3, 1, 1, '103', 1, 'available');
    insertRoom.run(4, 1, 1, '104', 1, 'available');
    insertRoom.run(5, 1, 2, '201', 2, 'dirty');
    insertRoom.run(6, 1, 2, '202', 2, 'cleaning');
    insertRoom.run(7, 1, 3, '301', 3, 'available');
    insertRoom.run(8, 1, 3, '302', 3, 'maintenance');
    insertRoom.run(9, 2, 4, '401', 4, 'available');
    insertRoom.run(10, 2, 4, '402', 4, 'available');
    insertRoom.run(11, 2, 5, '501', 5, 'occupied');
    insertRoom.run(12, 2, 5, '502', 5, 'available');
    insertRoom.run(13, 3, 6, '101', 1, 'available');
    insertRoom.run(14, 3, 6, '102', 1, 'available');

    const insertBooking = db.prepare(
      `INSERT INTO bookings (id, booking_code, guest_id, hotel_id, room_type_id, room_id, check_in_date, check_out_date, num_guests, total_amount, special_requests, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertBooking.run(1, 'SE-2026-1001', 4, 1, 1, 1, isoDateOffset(-1), isoDateOffset(2), 2, 16497, 'Late evening arrival, high floor preferred.', 'checked_in');
    insertBooking.run(2, 'SE-2026-1002', 5, 1, 1, 2, isoDateOffset(5), isoDateOffset(8), 2, 16497, 'Vegetarian breakfast option.', 'confirmed');
    insertBooking.run(3, 'SE-2026-1003', 4, 1, 2, 5, isoDateOffset(-4), isoDateOffset(-1), 2, 26997, 'Extra hypoallergenic pillows.', 'checked_out');
    insertBooking.run(4, 'SE-2026-1004', 5, 1, 2, 6, isoDateOffset(-3), isoDateOffset(0), 3, 26997, 'Airport shuttle pickup.', 'checked_out');
    insertBooking.run(5, 'SE-2026-1005', 4, 1, 3, 7, isoDateOffset(10), isoDateOffset(13), 4, 44997, 'Anniversary welcome setup.', 'pending');
    insertBooking.run(6, 'SE-2026-1006', 5, 2, 4, 9, isoDateOffset(3), isoDateOffset(5), 1, 7998, 'Quiet corner room away from elevator.', 'cancelled');
    insertBooking.run(7, 'SE-2026-1007', 5, 2, 5, 11, isoDateOffset(0), isoDateOffset(2), 2, 13998, 'Early check-in confirmed.', 'checked_in');

    const insertTask = db.prepare(
      `INSERT INTO housekeeping_tasks (id, hotel_id, room_id, booking_id, assigned_to, assigned_by, task_type, priority, status, notes, staff_remarks, assigned_at, started_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'), ?, ?)`
    );
    insertTask.run(1, 1, 5, 3, 6, 2, 'checkout_clean', 'high', 'pending', 'Guest checked out of Suite 201. Full linen turnover and minibar restock needed.', null, null, null);
    insertTask.run(2, 1, 6, 4, 7, 2, 'checkout_clean', 'urgent', 'in_progress', 'Priority turnover for Suite 202 ahead of afternoon arrival.', 'Bathroom sanitized; replacing plush bathrobes.', isoDateOffset(0) + ' 09:15:00', null);
    insertTask.run(3, 1, 4, null, 6, 2, 'deep_clean', 'medium', 'completed', 'Weekly deep clean for Room 104.', 'Completed deep vacuuming, balcony glass polish, and filter check.', isoDateOffset(-1) + ' 10:00:00', isoDateOffset(-1) + ' 11:00:00');
    insertTask.run(4, 2, 12, null, 8, 3, 'daily_service', 'low', 'completed', 'Pre-arrival inspection for Suite 502.', 'All amenities verified and room marked guest-ready.', isoDateOffset(0) + ' 07:00:00', isoDateOffset(0) + ' 07:45:00');

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}
