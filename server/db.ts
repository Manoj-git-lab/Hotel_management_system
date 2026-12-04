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
  seedAdditionalHotels(db);
  seedAndhraPradeshHotels(db);
  seedAdditionalRevenueBookings(db);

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

function seedAdditionalHotels(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM hotels WHERE id IN (4, 5, 6, 7)').get() as { cnt: number };
  if (existing.cnt === 4) return;

  db.exec('BEGIN IMMEDIATE;');
  try {
    const insertHotel = db.prepare(
      `INSERT OR IGNORE INTO hotels (id, name, city, address, description, star_rating, phone, email, image_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertHotel.run(
      4,
      'Serene Backwaters Retreat',
      'Alleppey',
      '19 Punnamada Lagoon Road, Alleppey, Kerala 688006',
      'Tranquil Kerala backwaters sanctuary featuring thatched lagoon pavilions, Ayurvedic spa rituals, and private sunset decks.',
      5,
      '+91-477-5550404',
      'stay@serenebackwaters.stayease.com',
      '/src/assets/images/hotel_kerala_backwaters_1796318936384.jpg',
      'active'
    );
    insertHotel.run(
      5,
      'The Himalayan Cedar Lodge',
      'Shimla',
      '7 Mashobra Ridge Trail, Shimla, Himachal Pradesh 171007',
      'Warm stone-and-deodar mountain lodge perched above pine valleys with fireplace lounges and panoramic alpine balconies.',
      4,
      '+91-177-5550505',
      'concierge@cedarlodge.stayease.com',
      '/src/assets/images/hotel_himalayan_lodge_1796318936742.jpg',
      'active'
    );
    insertHotel.run(
      6,
      'Coral Crest Bayfront',
      'Mumbai',
      '105 Marine Drive Promenade, Churchgate, Mumbai 400020',
      'Sleek coastal high-rise overlooking the Arabian Sea with rooftop infinity dining, executive club floors, and bayfront suites.',
      5,
      '+91-22-5550606',
      'reservations@coralcrest.stayease.com',
      '/src/assets/images/hotel_mumbai_bayfront_1796318936788.jpg',
      'active'
    );
    insertHotel.run(
      7,
      'Saffron Lakefront Palace',
      'Udaipur',
      '31 Lake Pichola Promenade, Old City, Udaipur 313001',
      'White-marble lakeside heritage hotel illuminated with arched colonnades, boat-jetty arrivals, and candlelit courtyard dining.',
      5,
      '+91-294-5550707',
      'palace@saffronlakefront.stayease.com',
      '/src/assets/images/hotel_udaipur_lakefront_1796318936948.jpg',
      'active'
    );

    const insertRoomType = db.prepare(
      `INSERT OR IGNORE INTO room_types (id, hotel_id, name, description, base_price, capacity, bed_type, amenities, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertRoomType.run(7, 4, 'Lagoon Garden Pavilion', 'Thatched waterfront pavilion opening onto quiet backwater palms and lotus ponds.', 6999, 2, 'King Bed', 'Lagoon Terrace, Ayurvedic Bath, Wi-Fi, Breakfast Included', '/src/assets/images/room_deluxe_ocean_1796315113610.jpg');
    insertRoomType.run(8, 4, 'Waterfront Pool Villa', 'Private backwaters villa with plunge pool, dining deck, and dedicated boat jetty.', 12999, 4, '2 King Beds', 'Private Plunge Pool, Canal Deck, Butler Service, Spa Credit', '/src/assets/images/room_presidential_villa_1796315114328.jpg');
    insertRoomType.run(9, 5, 'Alpine Cedar Room', 'Cozy timber-lined mountain room overlooking cedar ridges and morning mist.', 4999, 2, 'Queen Bed', 'Valley Balcony, Heated Floors, Espresso Bar, Free Wi-Fi', '/src/assets/images/room_deluxe_ocean_1796315113610.jpg');
    insertRoomType.run(10, 5, 'Ridge Fireplace Suite', 'Spacious alpine suite featuring a wood-burning hearth and panoramic cedar terrace.', 7999, 3, 'King + Daybed', 'Private Fireplace, Cedar Deck, Deep Soak Tub, Breakfast Included', '/src/assets/images/room_executive_suite_1796315114006.jpg');
    insertRoomType.run(11, 6, 'Marine Bay Studio', 'Sun-drenched coastal studio tailored for business and leisure stays along Marine Drive.', 7499, 2, 'King Bed', 'Sea View, Fiber Wi-Fi, Workspace, Rain Shower', '/src/assets/images/room_deluxe_ocean_1796315113610.jpg');
    insertRoomType.run(12, 6, 'Arabian Sea Corner Suite', 'Elevated corner suite with wraparound ocean glass and executive club lounge access.', 11999, 3, 'King + Sofa Bed', 'Panoramic Sea Lounge, Club Access, Bathtub, Airport Chauffeur', '/src/assets/images/room_executive_suite_1796315114006.jpg');
    insertRoomType.run(13, 7, 'Pichola Marble Chamber', 'Hand-carved marble room with arched lakefront jharokha seating and brass accents.', 8499, 2, 'Four-Poster King', 'Lake View Jharokha, Marble Bath, Wi-Fi, Breakfast Included', '/src/assets/images/room_executive_suite_1796315114006.jpg');
    insertRoomType.run(14, 7, 'Maharana Lakefront Suite', 'Expansive palace suite opening onto private marble terraces above Lake Pichola.', 15999, 4, '2 King Beds', 'Private Boat Jetty, Lake Terrace, Butler Service, Dining Salon', '/src/assets/images/room_presidential_villa_1796315114328.jpg');

    const insertRoom = db.prepare(
      `INSERT OR IGNORE INTO rooms (id, hotel_id, room_type_id, room_number, floor, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertRoom.run(15, 4, 7, '101', 1, 'available');
    insertRoom.run(16, 4, 7, '102', 1, 'available');
    insertRoom.run(17, 4, 8, '201', 2, 'available');
    insertRoom.run(18, 4, 8, '202', 2, 'available');
    insertRoom.run(19, 5, 9, '101', 1, 'available');
    insertRoom.run(20, 5, 9, '102', 1, 'available');
    insertRoom.run(21, 5, 10, '201', 2, 'available');
    insertRoom.run(22, 5, 10, '202', 2, 'maintenance');
    insertRoom.run(23, 6, 11, '601', 6, 'available');
    insertRoom.run(24, 6, 11, '602', 6, 'available');
    insertRoom.run(25, 6, 12, '801', 8, 'available');
    insertRoom.run(26, 6, 12, '802', 8, 'dirty');
    insertRoom.run(27, 7, 13, '101', 1, 'available');
    insertRoom.run(28, 7, 13, '102', 1, 'available');
    insertRoom.run(29, 7, 14, '201', 2, 'available');
    insertRoom.run(30, 7, 14, '202', 2, 'available');

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function seedAndhraPradeshHotels(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM hotels WHERE id IN (8, 9, 10)').get() as { cnt: number };
  if (existing.cnt === 3) return;

  db.exec('BEGIN IMMEDIATE;');
  try {
    const insertHotel = db.prepare(
      `INSERT OR IGNORE INTO hotels (id, name, city, address, description, star_rating, phone, email, image_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertHotel.run(
      8,
      'Bayview Rushikonda Resort',
      'Visakhapatnam',
      '24 Rushikonda Coastal Highway, Visakhapatnam, Andhra Pradesh 530045',
      'Cliffside coastal resort overlooking the Bay of Bengal at Rushikonda Beach with tiered infinity pools and limestone suites.',
      5,
      '+91-891-5550808',
      'stay@bayviewrushikonda.stayease.com',
      '/src/assets/images/hotel_vizag_rushikonda_1796319460954.jpg',
      'active'
    );
    insertHotel.run(
      9,
      'Seshachalam Foothills Sanctuary',
      'Tirupati',
      '12 Kapila Theertham Road, Tirumala Foothills, Tirupati, Andhra Pradesh 517501',
      'Tranquil stone-and-granite courtyard sanctuary beneath misty Seshachalam hills featuring lotus reflection pools and serene suites.',
      5,
      '+91-877-5550909',
      'concierge@seshachalamsanctuary.stayease.com',
      '/src/assets/images/hotel_tirupati_foothills_1796319460992.jpg',
      'active'
    );
    insertHotel.run(
      10,
      'Krishna Riverfront Pavilion',
      'Vijayawada',
      '48 Bhavanipuram Riverfront Boulevard, Vijayawada, Andhra Pradesh 520012',
      'Contemporary timber-and-stone riverside hotel overlooking the Krishna River with sunset promenade terraces and business lounges.',
      4,
      '+91-866-5551010',
      'reservations@krishnapavilion.stayease.com',
      '/src/assets/images/hotel_vijayawada_riverfront_1796319461604.jpg',
      'active'
    );

    const insertRoomType = db.prepare(
      `INSERT OR IGNORE INTO room_types (id, hotel_id, name, description, base_price, capacity, bed_type, amenities, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertRoomType.run(15, 8, 'Rushikonda Sea Terrace', 'Sunlit coastal room with private limestone terrace overlooking the Bay of Bengal.', 5999, 2, 'King Bed', 'Bay View Balcony, Infinity Pool Access, Wi-Fi, Breakfast Included', '/src/assets/images/room_deluxe_ocean_1796315113610.jpg');
    insertRoomType.run(16, 8, 'Bay of Bengal Ocean Villa', 'Two-bedroom cliffside villa featuring a private plunge pool and coastal dining deck.', 11499, 4, '2 King Beds', 'Private Plunge Pool, Coastal Deck, Butler Service, Airport Transfer', '/src/assets/images/room_presidential_villa_1796315114328.jpg');
    insertRoomType.run(17, 9, 'Tirumala Courtyard Suite', 'Calm granite-colonnade suite opening onto the central lotus pool and hill views.', 5499, 2, 'King Bed', 'Lotus Courtyard View, Granite Veranda, Sattvic Breakfast, Wi-Fi', '/src/assets/images/room_executive_suite_1796315114006.jpg');
    insertRoomType.run(18, 9, 'Seshachalam Heritage Pavilion', 'Expansive family pavilion designed for multi-generational retreats below Tirumala.', 9499, 4, 'King + Twin Beds', 'Hillside Terrace, Meditation Alcove, Deep Soak Bath, Chauffeur Drop', '/src/assets/images/room_presidential_villa_1796315114328.jpg');
    insertRoomType.run(19, 10, 'Krishna River Deluxe', 'Tailored executive room featuring full-height river views and quiet study alcove.', 4499, 2, 'Queen Bed', 'Riverfront Window, Ergonomic Desk, Fiber Wi-Fi, Breakfast Included', '/src/assets/images/room_deluxe_ocean_1796315113610.jpg');
    insertRoomType.run(20, 10, 'Amaravati Sunset Suite', 'Corner riverfront suite with spacious lounge seating and sunset balcony access.', 7499, 3, 'King + Sofa Bed', 'Panoramic River Lounge, Club Access, Rain Shower, Late Check-Out', '/src/assets/images/room_executive_suite_1796315114006.jpg');

    const insertRoom = db.prepare(
      `INSERT OR IGNORE INTO rooms (id, hotel_id, room_type_id, room_number, floor, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    insertRoom.run(101, 8, 15, '101', 1, 'available');
    insertRoom.run(102, 8, 15, '102', 1, 'available');
    insertRoom.run(103, 8, 16, '201', 2, 'available');
    insertRoom.run(104, 8, 16, '202', 2, 'available');
    insertRoom.run(105, 9, 17, '101', 1, 'available');
    insertRoom.run(106, 9, 17, '102', 1, 'available');
    insertRoom.run(107, 9, 18, '201', 2, 'available');
    insertRoom.run(108, 9, 18, '202', 2, 'dirty');
    insertRoom.run(109, 10, 19, '301', 3, 'available');
    insertRoom.run(110, 10, 19, '302', 3, 'available');
    insertRoom.run(111, 10, 20, '401', 4, 'available');
    insertRoom.run(112, 10, 20, '402', 4, 'maintenance');

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

function seedAdditionalRevenueBookings(db: DatabaseSync): void {
  const existing = db
    .prepare(`SELECT COUNT(*) AS cnt FROM bookings WHERE booking_code LIKE 'SE-2026-200%'`)
    .get() as { cnt: number };
  if (existing.cnt >= 7) return;

  db.exec('BEGIN IMMEDIATE;');
  try {
    const insertBooking = db.prepare(
      `INSERT OR IGNORE INTO bookings (id, booking_code, guest_id, hotel_id, room_type_id, room_id, check_in_date, check_out_date, num_guests, total_amount, special_requests, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    insertBooking.run(101, 'SE-2026-2001', 4, 4, 8, 17, isoDateOffset(-10), isoDateOffset(-7), 2, 38997, 'Backwater sunset boat transfer.', 'checked_out');
    insertBooking.run(102, 'SE-2026-2002', 5, 5, 10, 21, isoDateOffset(-9), isoDateOffset(-6), 2, 23997, 'Fireplace firewood setup before arrival.', 'checked_out');
    insertBooking.run(103, 'SE-2026-2003', 4, 6, 12, 25, isoDateOffset(-8), isoDateOffset(-5), 2, 35997, 'Late evening airport chauffeur.', 'checked_out');
    insertBooking.run(104, 'SE-2026-2004', 5, 7, 14, 29, isoDateOffset(-11), isoDateOffset(-8), 3, 47997, 'Lake Pichola private jetty welcome.', 'checked_out');
    insertBooking.run(105, 'SE-2026-2005', 4, 8, 16, 103, isoDateOffset(-7), isoDateOffset(-4), 3, 34497, 'Sea-facing upper deck seating.', 'checked_out');
    insertBooking.run(106, 'SE-2026-2006', 5, 9, 18, 107, isoDateOffset(-6), isoDateOffset(-3), 4, 28497, 'Early morning temple darshan cab.', 'checked_out');
    insertBooking.run(107, 'SE-2026-2007', 4, 10, 20, 111, isoDateOffset(-5), isoDateOffset(-3), 2, 14998, 'Quiet executive suite near lounge.', 'checked_out');

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}
