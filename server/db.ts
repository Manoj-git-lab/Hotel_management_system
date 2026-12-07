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

export function resetDbForTests(): void {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close errors during test teardown
    }
    dbInstance = null;
  }
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const customDbPath = process.env.STAYEASE_DB_PATH?.trim();
  let dbPath: string;
  if (customDbPath === ':memory:') {
    dbPath = ':memory:';
  } else if (customDbPath) {
    dbPath = path.resolve(customDbPath);
    const parent = path.dirname(dbPath);
    if (!fs.existsSync(parent)) {
      fs.mkdirSync(parent, { recursive: true });
    }
  } else {
    const dataDir = path.resolve(process.cwd(), 'data');
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    dbPath = path.join(dataDir, 'stayease.db');
  }

  // Remove orphaned WAL/SHM files if main DB file is absent
  if (dbPath !== ':memory:' && !fs.existsSync(dbPath)) {
    for (const suffix of ['-wal', '-shm']) {
      const staleFile = `${dbPath}${suffix}`;
      if (fs.existsSync(staleFile)) {
        fs.unlinkSync(staleFile);
      }
    }
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  initSchema(db);
  seedIfEmpty(db);
  seedComplianceIfEmpty(db);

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
    try {
      db.exec('ROLLBACK;');
    } catch {
      // rollback already complete or connection closed
    }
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
      token_version INTEGER NOT NULL DEFAULT 1,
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
    CREATE INDEX IF NOT EXISTS idx_bookings_hotel_status ON bookings(hotel_id, status);
    CREATE INDEX IF NOT EXISTS idx_bookings_guest ON bookings(guest_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_rooms_hotel_status ON rooms(hotel_id, status);
    CREATE INDEX IF NOT EXISTS idx_hotels_status_city ON hotels(status, city);
    CREATE INDEX IF NOT EXISTS idx_hk_staff_status ON housekeeping_tasks(assigned_to, status);
    CREATE INDEX IF NOT EXISTS idx_hk_hotel_status ON housekeeping_tasks(hotel_id, status);

    CREATE TABLE IF NOT EXISTS iso_compliance_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      hotel_id INTEGER NULL REFERENCES hotels(id) ON DELETE CASCADE ON UPDATE CASCADE,
      standard_code TEXT NOT NULL CHECK (standard_code IN ('ISO 9001', 'ISO 14001', 'ISO/IEC 27001', 'ISO 45001', 'ISO 22000')),
      status TEXT NOT NULL DEFAULT 'pending_review' CHECK (status IN ('compliant', 'in_progress', 'pending_review')),
      checklist_completed INTEGER NOT NULL DEFAULT 0 CHECK (checklist_completed >= 0),
      checklist_total INTEGER NOT NULL DEFAULT 4 CHECK (checklist_total >= 1),
      evidence_reference TEXT NOT NULL DEFAULT '',
      pending_documentation TEXT NOT NULL DEFAULT '',
      recommendations TEXT NOT NULL DEFAULT '',
      last_review_date TEXT NULL,
      reviewed_by TEXT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (hotel_id, standard_code)
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_iso_platform_std ON iso_compliance_records(standard_code) WHERE hotel_id IS NULL;
    CREATE INDEX IF NOT EXISTS idx_iso_hotel ON iso_compliance_records(hotel_id, standard_code);

    CREATE TABLE IF NOT EXISTS iso_policy_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      standard_code TEXT NOT NULL CHECK (standard_code IN ('ISO 9001', 'ISO 14001', 'ISO/IEC 27001', 'ISO 45001', 'ISO 22000')),
      title TEXT NOT NULL,
      owner_role TEXT NOT NULL,
      doc_status TEXT NOT NULL DEFAULT 'pending_review' CHECK (doc_status IN ('verified', 'in_progress', 'pending_review')),
      summary TEXT NOT NULL,
      last_updated TEXT NOT NULL DEFAULT (datetime('now')),
      updated_by TEXT NOT NULL DEFAULT 'System Governance'
    );
  `);

  const userColumns = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
  if (!userColumns.some((col) => col.name === 'token_version')) {
    db.exec('ALTER TABLE users ADD COLUMN token_version INTEGER NOT NULL DEFAULT 1;');
  }
}

function seedIfEmpty(db: DatabaseSync): void {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM hotels').get() as { cnt: number };
  if (row.cnt > 0) return;

  const demoPasswordHash = hashPassword('StayEase@123');

  db.exec('BEGIN IMMEDIATE;');
  try {
    const insertHotel = db.prepare(
      `INSERT INTO hotels (id, name, city, address, description, star_rating, phone, email, image_url, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const hotels = [
      [
        1,
        'Grand Azure Resort & Spa',
        'Goa',
        '14 Miramar Beachfront Road, Panaji, Goa 403001',
        'Beachfront architectural resort featuring ocean-facing suites, an infinity edge pool, and full-service wellness pavilion.',
        5,
        '+91-832-5550101',
        'contact@grandazure.stayease.com',
        '/src/assets/images/hero_resort_oceanfront_1796315111757.jpg',
        'active',
      ],
      [
        2,
        'Royal Horizon Suites',
        'Bengaluru',
        '88 MG Road, Central Business District, Bengaluru 560001',
        'Contemporary glass-atrium executive hotel crafted for business travelers and urban weekend stays.',
        4,
        '+91-80-5550202',
        'stay@royalhorizon.stayease.com',
        '/src/assets/images/hotel_urban_horizon_1796315112436.jpg',
        'active',
      ],
      [
        3,
        'Emerald Crown Heritage',
        'Jaipur',
        '21 Amer Fort Palace Road, Jaipur, Rajasthan 302002',
        'Restored sandstone courtyard haveli offering royal heritage suites, reflection pools, and fort vistas.',
        5,
        '+91-141-5550303',
        'reservations@emeraldcrown.stayease.com',
        '/src/assets/images/hotel_heritage_courtyard_1796315112285.jpg',
        'active',
      ],
      [
        4,
        'Serene Backwaters Retreat',
        'Alleppey',
        '7 Punnamada Lake Lagoon Lane, Alappuzha, Kerala 688006',
        'Tranquil Kerala backwaters sanctuary featuring thatched lagoon pavilions, Ayurvedic spa rituals, and private sunset decks.',
        5,
        '+91-477-5550404',
        'lagoon@serenebackwaters.stayease.com',
        '/src/assets/images/hotel_kerala_backwaters_1796318936384.jpg',
        'active',
      ],
      [
        5,
        'Coral Crest Bayfront',
        'Mumbai',
        '105 Marine Drive Promenade, South Mumbai 400020',
        'Sleek coastal high-rise overlooking the Arabian Sea with rooftop infinity dining, executive club floors, and bayfront suites.',
        5,
        '+91-22-5550505',
        'concierge@coralcrest.stayease.com',
        '/src/assets/images/hotel_mumbai_bayfront_1796318936788.jpg',
        'active',
      ],
      [
        6,
        'Saffron Lakefront Palace',
        'Udaipur',
        '4 Lake Pichola Eastern Promenade, Udaipur, Rajasthan 313001',
        'White-marble lakeside heritage hotel illuminated with arched colonnades, boat-jetty arrivals, and candlelit courtyard dining.',
        5,
        '+91-294-5550606',
        'palace@saffronlakefront.stayease.com',
        '/src/assets/images/hotel_udaipur_lakefront_1796318936948.jpg',
        'active',
      ],
      [
        7,
        'The Himalayan Cedar Lodge',
        'Shimla',
        '19 Chhota Shimla Ridge Crest, Shimla, Himachal Pradesh 171002',
        'Warm stone-and-deodar mountain lodge perched above pine valleys with fireplace lounges and panoramic alpine balconies.',
        4,
        '+91-177-5550707',
        'ridge@himalayancedar.stayease.com',
        '/src/assets/images/hotel_himalayan_lodge_1796318936742.jpg',
        'active',
      ],
      [
        8,
        'Bayview Rushikonda Resort',
        'Visakhapatnam',
        '32 Beach Cliff Road, Rushikonda, Visakhapatnam, Andhra Pradesh 530045',
        'Cliffside coastal resort overlooking the Bay of Bengal at Rushikonda Beach with tiered infinity pools and limestone suites.',
        5,
        '+91-891-5550808',
        'coast@bayviewrushikonda.stayease.com',
        '/src/assets/images/hotel_vizag_rushikonda_1796319460954.jpg',
        'active',
      ],
      [
        9,
        'Seshachalam Foothills Sanctuary',
        'Tirupati',
        '11 Alipiri Sanctuary Avenue, Tirupati, Andhra Pradesh 517507',
        'Tranquil stone-and-granite courtyard sanctuary beneath misty Seshachalam hills featuring lotus reflection pools and serene suites.',
        5,
        '+91-877-5550909',
        'sanctuary@seshachalam.stayease.com',
        '/src/assets/images/hotel_tirupati_foothills_1796319460992.jpg',
        'active',
      ],
      [
        10,
        'Krishna Riverfront Pavilion',
        'Vijayawada',
        '45 Bhavanipuram Riverbank Boulevard, Vijayawada, Andhra Pradesh 520012',
        'Contemporary timber-and-stone riverside hotel overlooking the Krishna River with sunset promenade terraces and business lounges.',
        4,
        '+91-866-5551010',
        'riverfront@krishnapavilion.stayease.com',
        '/src/assets/images/hotel_vijayawada_riverfront_1796319461604.jpg',
        'active',
      ],
    ];

    for (const h of hotels) {
      insertHotel.run(...h);
    }

    const insertUser = db.prepare(
      `INSERT INTO users (id, full_name, email, phone, password_hash, role, hotel_id, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const users = [
      [1, 'Vikramaditya Rao', 'admin@stayease.com', '+91-9810010001', demoPasswordHash, 'admin', null, 1],
      [2, 'Ananya Deshmukh', 'manager.azure@stayease.com', '+91-9820020001', demoPasswordHash, 'manager', 1, 1],
      [3, 'Karthik Subramanian', 'manager.horizon@stayease.com', '+91-9820020002', demoPasswordHash, 'manager', 2, 1],
      [4, 'Meera Rathore', 'manager.emerald@stayease.com', '+91-9820020003', demoPasswordHash, 'manager', 3, 1],
      [5, 'Srinivasulu Naidu', 'manager.vizag@stayease.com', '+91-9820020008', demoPasswordHash, 'manager', 8, 1],
      [6, 'Arjun Mehta', 'arjun.mehta@example.com', '+91-9830030001', demoPasswordHash, 'guest', null, 1],
      [7, 'Priya Nair', 'priya.nair@example.com', '+91-9830030002', demoPasswordHash, 'guest', null, 1],
      [8, 'Ravi Kumar', 'hk.ravi@stayease.com', '+91-9840040001', demoPasswordHash, 'housekeeping', 1, 1],
      [9, 'Lakshmi Devi', 'hk.lakshmi@stayease.com', '+91-9840040002', demoPasswordHash, 'housekeeping', 1, 1],
      [10, 'Suresh Babu', 'hk.suresh@stayease.com', '+91-9840040003', demoPasswordHash, 'housekeeping', 2, 1],
    ];

    for (const u of users) {
      insertUser.run(...u);
    }

    const insertRoomType = db.prepare(
      `INSERT INTO room_types (id, hotel_id, name, description, base_price, capacity, bed_type, amenities, image_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const roomTypes: [number, number, string, string, number, number, string, string, string][] = [
      [1, 1, 'Deluxe Ocean View', 'Sunlit sea-facing room with private teak balcony and rain shower.', 5499, 2, 'King Bed', 'High-Speed Wi-Fi, Ocean Balcony, Smart TV, Breakfast Included', '/src/assets/images/room_deluxe_ocean_1796315113610.jpg'],
      [2, 1, 'Executive Sea Suite', 'Two-room luxury suite with separate lounge and ocean terrace.', 8999, 3, 'King + Sofa Bed', 'Ocean Terrace, Lounge Area, Bathtub, Espresso Bar, Airport Transfer', '/src/assets/images/room_executive_suite_1796315114006.jpg'],
      [3, 1, 'Royal Presidential Villa', 'Private beachfront villa with travertine plunge pool and timber terrace.', 14999, 4, '2 King Beds', 'Private Plunge Pool, Beach Access, Butler Service, Dining Pavilion', '/src/assets/images/room_presidential_villa_1796315114328.jpg'],
      [4, 2, 'Executive Business King', 'Ergonomic cityscape room with dedicated workspace and soundproofing.', 3999, 2, 'King Bed', 'Fiber Wi-Fi, Ergonomic Desk, Espresso Machine, Gym Access', '/src/assets/images/room_executive_suite_1796315114006.jpg'],
      [5, 2, 'Club Corner Suite', 'Spacious corner suite with skyline views and evening club lounge access.', 6999, 3, 'King + Daybed', 'Club Lounge Access, Late Checkout, Skyline View, Smart TV', '/src/assets/images/room_deluxe_ocean_1796315113610.jpg'],
      [6, 3, 'Courtyard Heritage Room', 'Hand-carved sandstone chamber overlooking landscaped reflection pools.', 6499, 2, 'Four-Poster Queen', 'Courtyard View, Artisan Linens, High Tea, Cultural Walk', '/src/assets/images/hotel_heritage_courtyard_1796315112285.jpg'],
      [7, 4, 'Lagoon Pavilion', 'Thatched waterfront pavilion with private deck over Vembanad channels.', 6999, 2, 'King Bed', 'Private Jetty Deck, Ayurvedic Welcome, Breakfast, Canoe Tour', '/src/assets/images/hotel_kerala_backwaters_1796318936384.jpg'],
      [8, 4, 'Backwater Pool Villa', 'Private plunge-pool sanctuary surrounded by coconut palms.', 12999, 4, '2 Queen Beds', 'Private Pool, Spa Credit, Butler Service, Sunset Cruise', '/src/assets/images/room_presidential_villa_1796315114328.jpg'],
      [9, 5, 'Arabian Sea Premier', 'High-floor bayfront room with floor-to-ceiling Marine Drive views.', 7499, 2, 'King Bed', 'Sea View, Rooftop Pool Access, High-Speed Wi-Fi, Breakfast', '/src/assets/images/hotel_mumbai_bayfront_1796318936788.jpg'],
      [10, 6, 'Lake Pichola Suite', 'Marble-clad heritage suite with arched jharokha lake balcony.', 8499, 3, 'King Bed', 'Lake Balcony, Boat Transfer, Candlelit Dining Access, Spa Credit', '/src/assets/images/hotel_udaipur_lakefront_1796318936948.jpg'],
      [11, 7, 'Pine Valley Chalet', 'Warm timber suite with stone fireplace and panoramic cedar valley deck.', 4999, 2, 'Queen Bed', 'Fireplace Lounge, Heated Floors, Mountain View, Breakfast', '/src/assets/images/hotel_himalayan_lodge_1796318936742.jpg'],
      [12, 8, 'Rushikonda Cliff Suite', 'Limestone coastal suite perched above the golden crescent bay.', 5999, 3, 'King Bed', 'Bay Balcony, Infinity Pool Access, Breakfast Included, Smart TV', '/src/assets/images/hotel_vizag_rushikonda_1796319460954.jpg'],
      [13, 9, 'Lotus Courtyard Suite', 'Granite courtyard sanctuary room steps from serene reflection pools.', 5499, 2, 'King Bed', 'Courtyard Terrace, Temple Shuttle, Satvik Breakfast, Wi-Fi', '/src/assets/images/hotel_tirupati_foothills_1796319460992.jpg'],
      [14, 10, 'Krishna Riverfront Room', 'Timber-and-stone riverside room overlooking sunset promenade.', 4499, 2, 'King Bed', 'River View, Business Lounge, Breakfast Included, High-Speed Wi-Fi', '/src/assets/images/hotel_vijayawada_riverfront_1796319461604.jpg'],
    ];

    for (const rt of roomTypes) {
      insertRoomType.run(...rt);
    }

    const insertRoom = db.prepare(
      `INSERT INTO rooms (id, hotel_id, room_type_id, room_number, floor, status)
       VALUES (?, ?, ?, ?, ?, ?)`
    );

    // 42 rooms total across 10 hotels matching operational dashboard counts
    const rooms: [number, number, number, string, number, string][] = [
      // Hotel 1: 8 rooms (4 available, 1 occupied, 2 dirty, 1 cleaning)
      [1, 1, 1, '101', 1, 'available'],
      [2, 1, 1, '102', 1, 'available'],
      [3, 1, 1, '103', 1, 'available'],
      [4, 1, 1, '104', 1, 'dirty'],
      [5, 1, 2, '201', 2, 'available'],
      [6, 1, 2, '202', 2, 'occupied'],
      [7, 1, 2, '203', 2, 'cleaning'],
      [8, 1, 3, '301', 3, 'dirty'],
      // Hotel 2: 4 rooms (3 available, 1 occupied)
      [9, 2, 4, '401', 4, 'available'],
      [10, 2, 4, '402', 4, 'available'],
      [11, 2, 5, '501', 5, 'available'],
      [12, 2, 5, '502', 5, 'occupied'],
      // Hotel 3: 4 rooms (2 available, 2 maintenance/dirty -> 2 ready)
      [13, 3, 6, '101', 1, 'available'],
      [14, 3, 6, '102', 1, 'available'],
      [15, 3, 6, '103', 1, 'dirty'],
      [16, 3, 6, '104', 1, 'maintenance'],
      // Hotel 4: 4 rooms
      [17, 4, 7, '101', 1, 'available'],
      [18, 4, 7, '102', 1, 'available'],
      [19, 4, 7, '103', 1, 'available'],
      [20, 4, 8, '201', 2, 'available'],
      // Hotel 5: 4 rooms (3 available, 1 dirty)
      [21, 5, 9, '801', 8, 'available'],
      [22, 5, 9, '802', 8, 'available'],
      [23, 5, 9, '803', 8, 'available'],
      [24, 5, 9, '804', 8, 'dirty'],
      // Hotel 6: 4 rooms
      [25, 6, 10, '201', 2, 'available'],
      [26, 6, 10, '202', 2, 'available'],
      [27, 6, 10, '203', 2, 'available'],
      [28, 6, 10, '204', 2, 'available'],
      // Hotel 7: 3 rooms
      [29, 7, 11, '101', 1, 'available'],
      [30, 7, 11, '102', 1, 'available'],
      [31, 7, 11, '103', 1, 'available'],
      // Hotel 8: 4 rooms
      [32, 8, 12, '101', 1, 'available'],
      [33, 8, 12, '102', 1, 'available'],
      [34, 8, 12, '103', 1, 'available'],
      [35, 8, 12, '104', 1, 'available'],
      // Hotel 9: 4 rooms (3 available, 1 dirty)
      [36, 9, 13, '101', 1, 'available'],
      [37, 9, 13, '102', 1, 'available'],
      [38, 9, 13, '103', 1, 'available'],
      [39, 9, 13, '104', 1, 'dirty'],
      // Hotel 10: 3 rooms
      [40, 10, 14, '301', 3, 'available'],
      [41, 10, 14, '302', 3, 'available'],
      [42, 10, 14, '303', 3, 'available'],
    ];

    for (const r of rooms) {
      insertRoom.run(...r);
    }

    const insertBooking = db.prepare(
      `INSERT INTO bookings (id, booking_code, guest_id, hotel_id, room_type_id, room_id, check_in_date, check_out_date, num_guests, total_amount, special_requests, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const bookings: [number, string, number, number, number, number, string, string, number, number, string | null, string][] = [
      // Hotel 1 (5 bookings, 4 paid)
      [1, 'SE-2026-A101', 6, 1, 2, 6, isoDateOffset(-1), isoDateOffset(2), 2, 26997, 'Late evening airport pickup', 'checked_in'],
      [2, 'SE-2026-A102', 7, 1, 3, 8, isoDateOffset(-5), isoDateOffset(-3), 3, 29998, 'Poolside welcome basket', 'checked_out'],
      [3, 'SE-2026-A103', 6, 1, 1, 1, isoDateOffset(3), isoDateOffset(5), 2, 10998, 'High floor ocean view', 'confirmed'],
      [4, 'SE-2026-A104', 7, 1, 2, 5, isoDateOffset(6), isoDateOffset(8), 2, 17998, null, 'confirmed'],
      [5, 'SE-2026-A105', 6, 1, 1, 2, isoDateOffset(10), isoDateOffset(12), 2, 10998, 'Early check-in requested', 'pending'],
      // Hotel 2
      [6, 'SE-2026-B201', 7, 2, 5, 12, isoDateOffset(-1), isoDateOffset(1), 2, 13998, 'Quiet corner room', 'checked_in'],
      [7, 'SE-2026-B202', 6, 2, 4, 9, isoDateOffset(-8), isoDateOffset(-5), 1, 11997, null, 'checked_out'],
      // Hotel 3
      [8, 'SE-2026-C301', 6, 3, 6, 15, isoDateOffset(-4), isoDateOffset(-1), 2, 19497, 'Heritage courtyard dinner', 'checked_out'],
      // Hotel 4
      [9, 'SE-2026-D401', 7, 4, 8, 20, isoDateOffset(7), isoDateOffset(10), 4, 38997, 'Sunset boat ride', 'confirmed'],
      // Hotel 5
      [10, 'SE-2026-E501', 6, 5, 9, 24, isoDateOffset(-6), isoDateOffset(-2), 2, 29996, null, 'checked_out'],
      // Hotel 6
      [11, 'SE-2026-F601', 7, 6, 10, 25, isoDateOffset(12), isoDateOffset(16), 2, 33996, 'Lake facing suite', 'confirmed'],
      // Hotel 7
      [12, 'SE-2026-G701', 6, 7, 11, 29, isoDateOffset(15), isoDateOffset(18), 2, 14997, 'Extra firewood', 'pending'],
      // Hotel 8
      [13, 'SE-2026-H801', 7, 8, 12, 32, isoDateOffset(4), isoDateOffset(7), 2, 17997, 'Seafront balcony', 'confirmed'],
      // Hotel 9 & 10
      [14, 'SE-2026-J901', 6, 9, 13, 39, isoDateOffset(-3), isoDateOffset(-1), 2, 10998, null, 'checked_out'],
    ];

    for (const b of bookings) {
      insertBooking.run(...b);
    }

    const insertTask = db.prepare(
      `INSERT INTO housekeeping_tasks (id, hotel_id, room_id, booking_id, assigned_to, assigned_by, task_type, priority, status, notes, staff_remarks, started_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const tasks: [number, number, number, number | null, number, number, string, string, string, string | null, string | null, string | null, string | null][] = [
      [1, 1, 4, null, 8, 2, 'checkout_clean', 'high', 'pending', 'Full turnover and fresh linen setup before afternoon arrivals.', null, null, null],
      [2, 1, 7, null, 8, 2, 'deep_clean', 'urgent', 'in_progress', 'Deep steam clean suite upholstery and restock espresso bar.', 'Bathroom sanitized, starting living lounge.', new Date().toISOString(), null],
      [3, 1, 8, 2, 9, 2, 'checkout_clean', 'medium', 'pending', 'Inspect plunge pool deck and refresh pool towels.', null, null, null],
      [4, 1, 1, null, 8, 2, 'daily_service', 'low', 'completed', 'Morning refresh completed.', 'Completed on schedule.', isoDateOffset(-1), isoDateOffset(-1)],
    ];

    for (const t of tasks) {
      insertTask.run(...t);
    }

    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  }
}

export function ensureHotelComplianceRows(db: DatabaseSync, hotelId: number): void {
  const defaults: [string, string, number, number, string, string, string, string | null, string | null][] = [
    [
      'ISO 9001',
      'in_progress',
      3,
      4,
      'Front-desk SLA & room inspection log active',
      'Quarterly guest satisfaction corrective-action sign-off',
      'Complete quarterly arrival-time and pre-arrival room inspection review.',
      isoDateOffset(-12),
      'Property Management',
    ],
    [
      'ISO 14001',
      'in_progress',
      2,
      4,
      'Linen conservation & room power-off policy active',
      'Monthly waste sorting weight & utility conservation record',
      'Verify housekeeping waste segregation bins and record monthly water/energy readings.',
      isoDateOffset(-16),
      'Property Management',
    ],
    [
      'ISO/IEC 27001',
      'in_progress',
      3,
      4,
      'Role-scoped StayEase portal accounts active',
      'Annual staff access privilege review confirmation',
      'Audit active manager and housekeeping accounts quarterly and deactivate departed staff.',
      isoDateOffset(-9),
      'Property Management',
    ],
    [
      'ISO 45001',
      'pending_review',
      2,
      4,
      'Housekeeping PPE kit & hazard reporting workflow active',
      'Chemical SDS binder inspection & emergency drill log',
      'Schedule quarterly floor safety walkthrough and verify PPE replacement stock.',
      isoDateOffset(-20),
      null,
    ],
    [
      'ISO 22000',
      'pending_review',
      1,
      4,
      'Room-service tray sanitation protocol drafted',
      'Kitchen cold-chain temperature log & supplier allergen matrix',
      'Upload calibrated kitchen refrigeration logs and allergen chart verification.',
      null,
      null,
    ],
  ];

  const insertStmt = db.prepare(
    `INSERT OR IGNORE INTO iso_compliance_records
       (hotel_id, standard_code, status, checklist_completed, checklist_total, evidence_reference, pending_documentation, recommendations, last_review_date, reviewed_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  for (const row of defaults) {
    insertStmt.run(hotelId, ...row);
  }
}

function seedComplianceIfEmpty(db: DatabaseSync): void {
  const existing = db.prepare('SELECT COUNT(*) AS cnt FROM iso_compliance_records').get() as { cnt: number };
  if (existing.cnt > 0) return;

  db.exec('BEGIN IMMEDIATE;');
  try {
    const insertPlatform = db.prepare(
      `INSERT INTO iso_compliance_records
         (hotel_id, standard_code, status, checklist_completed, checklist_total, evidence_reference, pending_documentation, recommendations, last_review_date, reviewed_by)
       VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );

    const platformRows: [string, string, number, number, string, string, string, string | null, string | null][] = [
      [
        'ISO 9001',
        'compliant',
        4,
        4,
        'SOP-9001 Internal Quality & SLA Review Log #2026-Q4',
        'None',
        'Continue quarterly service turnaround sampling across newly approved hotels.',
        isoDateOffset(-5),
        'Vikramaditya Rao',
      ],
      [
        'ISO 14001',
        'in_progress',
        3,
        4,
        'ECO-14001 Linen Conservation & Energy Guidelines v1.2',
        'Consolidated property utility & waste reduction sheets',
        'Standardize monthly recyclable waste logs across all participating resort properties.',
        isoDateOffset(-10),
        'Vikramaditya Rao',
      ],
      [
        'ISO/IEC 27001',
        'compliant',
        4,
        4,
        'SEC-27001 RBAC, Password Scrypt & Query Audit #2026-12',
        'None',
        'Maintain semi-annual role privilege audits and enforce rate-limit monitoring.',
        isoDateOffset(-3),
        'Vikramaditya Rao',
      ],
      [
        'ISO 45001',
        'in_progress',
        2,
        4,
        'OHS-45001 Staff Safety & Maintenance Lockout Policy v1.1',
        'Quarterly housekeeping safety drill sign-offs & SDS binders',
        'Verify PPE stock checks and wet-floor hazard logs across active properties.',
        isoDateOffset(-14),
        'Vikramaditya Rao',
      ],
      [
        'ISO 22000',
        'pending_review',
        2,
        4,
        'FSMS-22000 Kitchen Hygiene & Allergen Policy Draft',
        'Cold-chain thermometer calibration & F&B vendor traceability logs',
        'Complete kitchen storage temperature checks and allergen menu verification before review.',
        isoDateOffset(-21),
        'Vikramaditya Rao',
      ],
    ];

    for (const r of platformRows) {
      insertPlatform.run(...r);
    }

    const activeHotels = db.prepare(`SELECT id FROM hotels WHERE status = 'active'`).all() as { id: number }[];
    for (const h of activeHotels) {
      ensureHotelComplianceRows(db, Number(h.id));
    }

    const docCount = db.prepare('SELECT COUNT(*) AS cnt FROM iso_policy_documents').get() as { cnt: number };
    if (docCount.cnt === 0) {
      const insertDoc = db.prepare(
        `INSERT INTO iso_policy_documents (standard_code, title, owner_role, doc_status, summary, updated_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      const docs: [string, string, string, string, string, string][] = [
        [
          'ISO 9001',
          'Guest Service & Front-Desk Check-In Quality SOP',
          'Hotel Manager',
          'verified',
          'Defines check-in SLA benchmarks, pre-arrival room readiness checks, and service recovery logging.',
          'Vikramaditya Rao',
        ],
        [
          'ISO 14001',
          'Eco-Friendly Housekeeping & Energy Conservation Guide',
          'Housekeeping Staff',
          'in_progress',
          'Specifies vacant-room HVAC/lighting shutoff, water-saving linen cycles, and waste sorting bins.',
          'Vikramaditya Rao',
        ],
        [
          'ISO/IEC 27001',
          'Guest Data Privacy, RBAC & Access Control Standard',
          'Platform Admin',
          'verified',
          'Establishes role-isolated permissions, salted scrypt authentication, and booking record confidentiality.',
          'Vikramaditya Rao',
        ],
        [
          'ISO 45001',
          'Workplace Ergonomics, PPE & Hazard Escalation Manual',
          'Housekeeping Staff',
          'in_progress',
          'Covers chemical SDS handling, protective gloves, ergonomic cart operation, and Maintenance lockouts.',
          'Vikramaditya Rao',
        ],
        [
          'ISO 22000',
          'Hotel Kitchen Hygiene, Cold-Chain & Room Dining Protocol',
          'Hotel Manager',
          'pending_review',
          'Sets food receiving checks, storage temperature monitoring, allergen disclosures, and tray sanitization.',
          'Vikramaditya Rao',
        ],
      ];
      for (const d of docs) {
        insertDoc.run(...d);
      }
    }

    db.exec('COMMIT;');
  } catch (err) {
    try {
      db.exec('ROLLBACK;');
    } catch {
      // ignore rollback error
    }
    throw err;
  }
}

