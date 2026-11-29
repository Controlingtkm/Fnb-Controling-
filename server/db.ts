import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const SEED_VERSION = 'v4_outlet_users_20261129';

export function hashPassword(password: string, existingSalt?: string): string {
  const salt = existingSalt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, key] = storedHash.split(':');
  if (!salt || !key) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(key, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function openDatabase(customPath?: string): DatabaseSync {
  const dbPath =
    customPath ??
    process.env.DB_PATH ??
    path.resolve(process.cwd(), '.data', 'fnb_inventory.db');

  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
  }

  initSchema(db);
  seedOrUpgradeCurrentStockData(db);
  return db;
}

function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('super_admin', 'store_manager', 'supervisor', 'crew', 'auditor')),
      job_title TEXT,
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS storage_locations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      location_type TEXT NOT NULL CHECK (location_type IN ('WAREHOUSE_DRY', 'WAREHOUSE_COLD', 'KITCHEN', 'SUBLOCATION')),
      parent_id INTEGER REFERENCES storage_locations(id),
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS suppliers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      contact TEXT,
      address TEXT,
      notes TEXT,
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id),
      base_unit_id INTEGER NOT NULL REFERENCES units(id),
      purchase_unit_id INTEGER NOT NULL REFERENCES units(id),
      purchase_to_base_factor REAL NOT NULL CHECK (purchase_to_base_factor > 0),
      min_stock REAL NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
      max_stock REAL NOT NULL DEFAULT 0 CHECK (max_stock >= min_stock),
      is_critical INTEGER NOT NULL DEFAULT 0,
      so_frequency TEXT NOT NULL DEFAULT 'WEEKLY' CHECK (so_frequency IN ('DAILY', 'WEEKLY', 'CRITICAL', 'NONE')),
      is_active INTEGER NOT NULL DEFAULT 1,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS item_conversions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      from_unit_id INTEGER NOT NULL REFERENCES units(id),
      to_base_factor REAL NOT NULL CHECK (to_base_factor > 0),
      UNIQUE (item_id, from_unit_id)
    );

    CREATE TABLE IF NOT EXISTS item_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES items(id),
      location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      batch_number TEXT NOT NULL,
      expiry_date TEXT,
      qty_remaining REAL NOT NULL DEFAULT 0 CHECK (qty_remaining >= 0),
      unit_cost REAL NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (item_id, location_id, batch_number)
    );

    CREATE TABLE IF NOT EXISTS stock_receipts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_no TEXT NOT NULL UNIQUE,
      invoice_no TEXT NOT NULL,
      supplier_id INTEGER NOT NULL REFERENCES suppliers(id),
      destination_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      receipt_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED', 'CANCELLED')),
      total_amount REAL NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
      notes TEXT,
      proof_note TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id),
      posted_by INTEGER REFERENCES users(id),
      posted_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stock_receipt_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_id INTEGER NOT NULL REFERENCES stock_receipts(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      conversion_factor REAL NOT NULL CHECK (conversion_factor > 0),
      qty REAL NOT NULL CHECK (qty > 0),
      base_qty REAL NOT NULL CHECK (base_qty > 0),
      unit_cost REAL NOT NULL CHECK (unit_cost >= 0),
      subtotal REAL NOT NULL CHECK (subtotal >= 0),
      batch_number TEXT,
      expiry_date TEXT
    );

    CREATE TABLE IF NOT EXISTS transfer_headers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transfer_no TEXT NOT NULL UNIQUE,
      transfer_date TEXT NOT NULL,
      source_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      destination_location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED', 'CANCELLED')),
      notes TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id),
      posted_by INTEGER REFERENCES users(id),
      posted_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      CHECK (source_location_id != destination_location_id)
    );

    CREATE TABLE IF NOT EXISTS transfer_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transfer_id INTEGER NOT NULL REFERENCES transfer_headers(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      conversion_factor REAL NOT NULL CHECK (conversion_factor > 0),
      qty REAL NOT NULL CHECK (qty > 0),
      base_qty REAL NOT NULL CHECK (base_qty > 0)
    );

    CREATE TABLE IF NOT EXISTS inventory_balances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES items(id),
      location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      qty_on_hand REAL NOT NULL DEFAULT 0 CHECK (qty_on_hand >= 0),
      avg_unit_cost REAL NOT NULL DEFAULT 0 CHECK (avg_unit_cost >= 0),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (item_id, location_id)
    );

    CREATE TABLE IF NOT EXISTS stock_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_no TEXT NOT NULL UNIQUE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      source_location_id INTEGER REFERENCES storage_locations(id),
      destination_location_id INTEGER REFERENCES storage_locations(id),
      batch_id INTEGER REFERENCES item_batches(id),
      movement_type TEXT NOT NULL CHECK (
        movement_type IN ('OPENING', 'RECEIVING', 'TRANSFER_OUT', 'TRANSFER_IN', 'CONSUMPTION', 'WASTE', 'STOCK_ADJUSTMENT', 'REVERSAL')
      ),
      qty_in REAL NOT NULL DEFAULT 0 CHECK (qty_in >= 0),
      qty_out REAL NOT NULL DEFAULT 0 CHECK (qty_out >= 0),
      balance_after REAL NOT NULL CHECK (balance_after >= 0),
      unit_cost REAL NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
      total_cost REAL NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
      reference_type TEXT NOT NULL,
      reference_id INTEGER,
      reference_no TEXT NOT NULL,
      transaction_date TEXT NOT NULL,
      notes TEXT,
      reversed_movement_id INTEGER REFERENCES stock_movements(id),
      created_by INTEGER NOT NULL REFERENCES users(id),
      posted_at TEXT NOT NULL DEFAULT (datetime('now')),
      is_demo INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS waste_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      waste_no TEXT NOT NULL UNIQUE,
      waste_date TEXT NOT NULL,
      location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      item_id INTEGER NOT NULL REFERENCES items(id),
      unit_id INTEGER NOT NULL REFERENCES units(id),
      conversion_factor REAL NOT NULL CHECK (conversion_factor > 0),
      qty REAL NOT NULL CHECK (qty > 0),
      base_qty REAL NOT NULL CHECK (base_qty > 0),
      unit_cost REAL NOT NULL DEFAULT 0,
      total_cost REAL NOT NULL DEFAULT 0,
      reason TEXT NOT NULL CHECK (reason IN ('EXPIRED', 'SPOILED', 'PREPARATION_ERROR', 'OVERPRODUCTION', 'QUALITY_ISSUE', 'OTHER')),
      notes TEXT,
      status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
      created_by INTEGER NOT NULL REFERENCES users(id),
      posted_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stocktake_schedules (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE,
      location_id INTEGER NOT NULL REFERENCES storage_locations(id) ON DELETE CASCADE,
      frequency TEXT NOT NULL CHECK (frequency IN ('DAILY', 'WEEKLY', 'CRITICAL')),
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE (item_id, location_id, frequency)
    );

    CREATE TABLE IF NOT EXISTS stocktake_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_no TEXT NOT NULL UNIQUE,
      so_type TEXT NOT NULL CHECK (so_type IN ('DAILY', 'WEEKLY', 'CRITICAL')),
      so_date TEXT NOT NULL,
      location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SUBMITTED', 'APPROVED', 'CANCELLED')),
      blind_count INTEGER NOT NULL DEFAULT 1,
      notes TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id),
      submitted_by INTEGER REFERENCES users(id),
      submitted_at TEXT,
      approved_by INTEGER REFERENCES users(id),
      approved_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stocktake_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      session_id INTEGER NOT NULL REFERENCES stocktake_sessions(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id),
      system_qty REAL NOT NULL DEFAULT 0,
      physical_qty REAL CHECK (physical_qty >= 0),
      variance_qty REAL,
      variance_pct REAL,
      zero_system_note TEXT,
      line_status TEXT NOT NULL DEFAULT 'NOT_COUNTED' CHECK (line_status IN ('MATCH', 'SURPLUS', 'SHORTAGE', 'NOT_COUNTED', 'RECOUNT_REQUIRED')),
      expiry_date TEXT,
      notes TEXT,
      counted_by INTEGER REFERENCES users(id),
      counted_at TEXT,
      UNIQUE (session_id, item_id)
    );

    CREATE TABLE IF NOT EXISTS stocktake_counts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      line_id INTEGER NOT NULL REFERENCES stocktake_lines(id) ON DELETE CASCADE,
      counted_qty REAL NOT NULL CHECK (counted_qty >= 0),
      expiry_date TEXT,
      notes TEXT,
      counted_by INTEGER NOT NULL REFERENCES users(id),
      counted_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS stock_adjustments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      adjustment_no TEXT NOT NULL UNIQUE,
      adjustment_date TEXT NOT NULL,
      location_id INTEGER NOT NULL REFERENCES storage_locations(id),
      item_id INTEGER NOT NULL REFERENCES items(id),
      reference_so_id INTEGER REFERENCES stocktake_sessions(id),
      investigation_ref TEXT,
      reason TEXT NOT NULL,
      qty_before REAL NOT NULL,
      qty_change REAL NOT NULL,
      qty_after REAL NOT NULL CHECK (qty_after >= 0),
      unit_cost REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
      created_by INTEGER NOT NULL REFERENCES users(id),
      approved_by INTEGER REFERENCES users(id),
      approved_at TEXT,
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS chicken_stock_counts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      count_date TEXT NOT NULL,
      shift INTEGER NOT NULL CHECK (shift IN (1, 2)),
      location TEXT NOT NULL CHECK (location IN ('Freezer 1', 'Freezer 2', 'Chiller', 'Thawing', 'Tiang', 'Potongan')),
      chicken_type TEXT NOT NULL CHECK (chicken_type IN ('AYAM_KECIL', 'AYAM_BESAR')),
      physical_qty REAL NOT NULL CHECK (physical_qty >= 0),
      arrival_qty REAL NOT NULL DEFAULT 0 CHECK (arrival_qty >= 0),
      consumption_qty REAL NOT NULL DEFAULT 0 CHECK (consumption_qty >= 0),
      waste_qty REAL NOT NULL DEFAULT 0 CHECK (waste_qty >= 0),
      notes TEXT,
      operator_name TEXT,
      counted_by INTEGER NOT NULL REFERENCES users(id),
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (count_date, shift, location, chicken_type)
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES users(id),
      actor_role TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const chickenCols = db.prepare('PRAGMA table_info(chicken_stock_counts)').all() as Array<{ name: string }>;
  if (!chickenCols.some((c) => c.name === 'operator_name')) {
    db.exec('ALTER TABLE chicken_stock_counts ADD COLUMN operator_name TEXT;');
  }
  const userCols = db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>;
  if (!userCols.some((c) => c.name === 'job_title')) {
    db.exec('ALTER TABLE users ADD COLUMN job_title TEXT;');
  }
}

interface CurrentStockSeedItem {
  sku: string;
  name: string;
  cat: string;
  unit: string;
  qty: number;
  locId: number; // 1 = Dry Storage, 2 = Cold Storage, 3 = Kitchen
  min: number;
  max: number;
  crit: number;
  freq: 'DAILY' | 'WEEKLY' | 'CRITICAL' | 'NONE';
  cost: number;
  expDates: string[];
}

const SHEET_DATE = '2026-11-29';

const CURRENT_STOCK_ITEMS: CurrentStockSeedItem[] = [
  // Poultry & Meat
  { sku: 'PLT-001', name: 'Whole AK', cat: 'Poultry', unit: 'Ekor', qty: 76, locId: 2, min: 40, max: 200, crit: 1, freq: 'DAILY', cost: 32500, expDates: [] },
  { sku: 'PLT-002', name: 'Whole AB', cat: 'Poultry', unit: 'Ekor', qty: 223, locId: 2, min: 60, max: 300, crit: 1, freq: 'DAILY', cost: 44000, expDates: [] },
  { sku: 'MET-001', name: 'Lamb Mentah', cat: 'Meat', unit: 'Porsi', qty: 0, locId: 2, min: 10, max: 50, crit: 1, freq: 'DAILY', cost: 48000, expDates: ['2026-12-19'] },

  // Sambal & Frozen / Pastry / Kunafa / Samosa
  { sku: 'SAU-001', name: 'Sambal', cat: 'Seasoning', unit: 'Gram', qty: 20000, locId: 2, min: 5000, max: 30000, crit: 1, freq: 'DAILY', cost: 45, expDates: [] },
  { sku: 'SAU-002', name: 'Ems - Sambal', cat: 'Seasoning', unit: 'Gram', qty: 817, locId: 3, min: 500, max: 5000, crit: 0, freq: 'DAILY', cost: 45, expDates: [] },
  { sku: 'FRZ-001', name: 'Samosa Beef', cat: 'Meat', unit: 'Porsi', qty: 18, locId: 2, min: 10, max: 60, crit: 0, freq: 'DAILY', cost: 18000, expDates: ['2026-12-15'] },
  { sku: 'FRZ-002', name: 'Samosa Cheese', cat: 'Dairy', unit: 'Porsi', qty: 20, locId: 2, min: 10, max: 60, crit: 0, freq: 'DAILY', cost: 17000, expDates: ['2026-12-22'] },
  { sku: 'FRZ-003', name: 'Samosa Veggies', cat: 'Vegetables', unit: 'Porsi', qty: 13, locId: 2, min: 10, max: 60, crit: 0, freq: 'DAILY', cost: 14000, expDates: ['2026-12-16'] },
  { sku: 'KNF-001', name: 'Mozza Kunafa', cat: 'Dairy', unit: 'Porsi', qty: 19, locId: 2, min: 10, max: 50, crit: 0, freq: 'DAILY', cost: 24000, expDates: ['2026-12-02'] },
  { sku: 'KNF-002', name: 'Pisang Kunafa', cat: 'Others', unit: 'Porsi', qty: 13, locId: 2, min: 10, max: 50, crit: 0, freq: 'DAILY', cost: 21000, expDates: ['2026-12-02'] },
  { sku: 'KNF-003', name: 'Cheese kunafa loyang', cat: 'Dairy', unit: 'Porsi', qty: 5, locId: 2, min: 4, max: 20, crit: 0, freq: 'DAILY', cost: 95000, expDates: [] },

  // Dry Goods & Staples
  { sku: 'DRY-001', name: 'Beras Basmathi', cat: 'Dry Goods', unit: 'Kg', qty: 75, locId: 1, min: 25, max: 150, crit: 1, freq: 'DAILY', cost: 34000, expDates: ['2028-10-01'] },
  { sku: 'DRY-002', name: 'Roti Tortila', cat: 'Dry Goods', unit: 'Pcs', qty: 97, locId: 2, min: 30, max: 200, crit: 0, freq: 'DAILY', cost: 3500, expDates: ['2026-12-11'] },
  { sku: 'DRY-003', name: 'Minyak', cat: 'Dry Goods', unit: 'Liter', qty: 90, locId: 1, min: 25, max: 150, crit: 1, freq: 'DAILY', cost: 18500, expDates: ['2026-12-15'] },
  { sku: 'DAI-001', name: 'Susu UHT', cat: 'Dairy', unit: 'Liter', qty: 4, locId: 2, min: 6, max: 36, crit: 1, freq: 'DAILY', cost: 19500, expDates: ['2027-01-11'] },
  { sku: 'DRY-004', name: 'Gula', cat: 'Dry Goods', unit: 'Kg', qty: 2, locId: 1, min: 5, max: 30, crit: 0, freq: 'DAILY', cost: 17500, expDates: ['2027-10-27'] },
  { sku: 'DRY-005', name: 'Puff Pastry', cat: 'Dry Goods', unit: 'Gram', qty: 1050, locId: 2, min: 1000, max: 6000, crit: 0, freq: 'WEEKLY', cost: 55, expDates: ['2026-02-07', '2026-03-16'] },

  // Vegetables
  { sku: 'VEG-001', name: 'Timun', cat: 'Vegetables', unit: 'Gram', qty: 17988, locId: 2, min: 5000, max: 30000, crit: 0, freq: 'DAILY', cost: 12, expDates: [] },
  { sku: 'VEG-002', name: 'Bombay', cat: 'Vegetables', unit: 'Gram', qty: 5410, locId: 1, min: 3000, max: 20000, crit: 0, freq: 'DAILY', cost: 28, expDates: [] },
  { sku: 'VEG-003', name: 'Wortel', cat: 'Vegetables', unit: 'Gram', qty: 10475, locId: 2, min: 4000, max: 25000, crit: 0, freq: 'DAILY', cost: 15, expDates: [] },

  // Seasonings & Spices
  { sku: 'SEA-001', name: 'Seasoning Mandhi', cat: 'Seasoning', unit: 'Kg', qty: 5.5, locId: 1, min: 3, max: 20, crit: 1, freq: 'DAILY', cost: 125000, expDates: ['2026-08-15', '2026-09-15'] },
  { sku: 'SEA-002', name: 'Seasoning Kabsah', cat: 'Seasoning', unit: 'Kg', qty: 9.5, locId: 1, min: 3, max: 20, crit: 1, freq: 'DAILY', cost: 125000, expDates: ['2026-09-15'] },
  { sku: 'SEA-003', name: 'Seasoning Biryani', cat: 'Seasoning', unit: 'Kg', qty: 7.0, locId: 1, min: 3, max: 20, crit: 1, freq: 'DAILY', cost: 130000, expDates: ['2026-09-14', '2026-10-13'] },
  { sku: 'BEV-001', name: 'Mineral', cat: 'Beverage', unit: 'Botol', qty: 75, locId: 1, min: 24, max: 144, crit: 0, freq: 'DAILY', cost: 3000, expDates: [] },
  { sku: 'SEA-004', name: 'Safron', cat: 'Seasoning', unit: 'Gram', qty: 189, locId: 1, min: 50, max: 500, crit: 1, freq: 'WEEKLY', cost: 35000, expDates: [] },

  // Pack Items
  { sku: 'PCK-001', name: 'Parsley flakes', cat: 'Seasoning', unit: 'Pack', qty: 4, locId: 1, min: 2, max: 15, crit: 0, freq: 'WEEKLY', cost: 28000, expDates: [] },
  { sku: 'PCK-002', name: 'Ketumbar powder', cat: 'Seasoning', unit: 'Pack', qty: 8, locId: 1, min: 3, max: 20, crit: 0, freq: 'WEEKLY', cost: 22000, expDates: [] },
  { sku: 'PCK-003', name: 'Kelapa parut', cat: 'Dry Goods', unit: 'Pack', qty: 3, locId: 1, min: 2, max: 15, crit: 0, freq: 'WEEKLY', cost: 18000, expDates: [] },
  { sku: 'PCK-004', name: 'Bawang goreng', cat: 'Seasoning', unit: 'Pack', qty: 3, locId: 1, min: 2, max: 15, crit: 0, freq: 'WEEKLY', cost: 32000, expDates: [] },
  { sku: 'PCK-005', name: 'Almond', cat: 'Dry Goods', unit: 'Pack', qty: 3, locId: 1, min: 2, max: 15, crit: 0, freq: 'WEEKLY', cost: 65000, expDates: [] },
  { sku: 'PCK-006', name: 'Teh', cat: 'Beverage', unit: 'Pack', qty: 3, locId: 1, min: 2, max: 20, crit: 0, freq: 'WEEKLY', cost: 24000, expDates: [] },
  { sku: 'PCK-007', name: 'Sauce cheese', cat: 'Dairy', unit: 'Pack', qty: 7, locId: 2, min: 3, max: 20, crit: 0, freq: 'WEEKLY', cost: 45000, expDates: [] },
  { sku: 'PCK-008', name: 'Pistachio', cat: 'Dry Goods', unit: 'Pack', qty: 1, locId: 1, min: 2, max: 10, crit: 1, freq: 'WEEKLY', cost: 145000, expDates: [] },
  { sku: 'PCK-009', name: 'SKM', cat: 'Dairy', unit: 'Pack', qty: 2, locId: 1, min: 4, max: 24, crit: 0, freq: 'WEEKLY', cost: 19000, expDates: [] },
  { sku: 'PCK-010', name: 'Whip cream powder', cat: 'Dairy', unit: 'Pack', qty: 8, locId: 1, min: 3, max: 20, crit: 0, freq: 'WEEKLY', cost: 52000, expDates: [] },

  // Packaging
  { sku: 'PKG-001', name: 'Shopping Bag M', cat: 'Packaging', unit: 'Pcs', qty: 300, locId: 1, min: 150, max: 1000, crit: 0, freq: 'WEEKLY', cost: 850, expDates: [] },
  { sku: 'PKG-002', name: 'Shopping Bag H', cat: 'Packaging', unit: 'Pcs', qty: 420, locId: 1, min: 150, max: 1000, crit: 0, freq: 'WEEKLY', cost: 1100, expDates: [] },

  // Beverages & Pudding Powders
  { sku: 'BEV-002', name: 'Apple Tea', cat: 'Beverage', unit: 'Gram', qty: 0, locId: 1, min: 1000, max: 5000, crit: 1, freq: 'DAILY', cost: 90, expDates: ['2026-11-13'] },
  { sku: 'BEV-003', name: 'Blackcurrant', cat: 'Beverage', unit: 'Gram', qty: 0, locId: 1, min: 1000, max: 5000, crit: 1, freq: 'DAILY', cost: 90, expDates: ['2026-10-01', '2026-11-11'] },
  { sku: 'BEV-004', name: 'Lemontea', cat: 'Beverage', unit: 'Gram', qty: 1000, locId: 1, min: 1000, max: 5000, crit: 0, freq: 'DAILY', cost: 85, expDates: ['2026-08-21', '2026-09-16'] },
  { sku: 'BEV-005', name: 'Lemonade', cat: 'Beverage', unit: 'Gram', qty: 0, locId: 1, min: 1000, max: 5000, crit: 1, freq: 'DAILY', cost: 85, expDates: ['2026-10-17', '2026-12-15'] },
  { sku: 'BEV-006', name: 'Bubuk Karak Tea', cat: 'Beverage', unit: 'Gram', qty: 1340, locId: 1, min: 1000, max: 5000, crit: 0, freq: 'DAILY', cost: 130, expDates: [] },
  { sku: 'PUD-001', name: 'Pudding Coklat', cat: 'Dairy', unit: 'Gram', qty: 1265, locId: 2, min: 1000, max: 5000, crit: 0, freq: 'DAILY', cost: 95, expDates: ['2026-09-25', '2026-11-23'] },
  { sku: 'PUD-002', name: 'Pudding Vanilla', cat: 'Dairy', unit: 'Gram', qty: 451, locId: 2, min: 1000, max: 5000, crit: 0, freq: 'DAILY', cost: 95, expDates: ['2026-11-20'] },
  { sku: 'PUD-003', name: 'Pudding Mangga', cat: 'Dairy', unit: 'Gram', qty: 2750, locId: 2, min: 1000, max: 5000, crit: 0, freq: 'DAILY', cost: 95, expDates: ['2026-11-26'] },
  { sku: 'BEV-007', name: 'Kinza Cola', cat: 'Beverage', unit: 'Pcs', qty: 0, locId: 2, min: 24, max: 120, crit: 1, freq: 'DAILY', cost: 8500, expDates: [] },

  // Gas Cylinders
  { sku: 'OTH-001', name: 'Tabung Gas utuh', cat: 'Others', unit: 'Pcs', qty: 6, locId: 1, min: 4, max: 15, crit: 1, freq: 'DAILY', cost: 185000, expDates: [] },
  { sku: 'OTH-002', name: 'Tabung gas kosong', cat: 'Others', unit: 'Pcs', qty: 4, locId: 1, min: 0, max: 15, crit: 0, freq: 'WEEKLY', cost: 0, expDates: [] },
  { sku: 'OTH-003', name: 'Tabung gas dipakai', cat: 'Others', unit: 'Pcs', qty: 4, locId: 3, min: 2, max: 10, crit: 1, freq: 'DAILY', cost: 185000, expDates: [] },
];

function seedOrUpgradeCurrentStockData(db: DatabaseSync): void {
  const versionRow = db.prepare("SELECT value FROM app_settings WHERE key = 'seed_version'").get() as
    | { value: string }
    | undefined;
  if (versionRow?.value === SEED_VERSION) {
    return;
  }

  db.exec('PRAGMA foreign_keys = OFF;');
  db.exec('BEGIN IMMEDIATE');
  try {
    // Clear previous demo/seed tables cleanly to load the exact 49-item current stock dataset
    const tablesToReset = [
      'audit_logs',
      'chicken_stock_counts',
      'stock_adjustments',
      'stocktake_counts',
      'stocktake_lines',
      'stocktake_sessions',
      'stocktake_schedules',
      'waste_transactions',
      'stock_movements',
      'inventory_balances',
      'transfer_items',
      'transfer_headers',
      'stock_receipt_items',
      'stock_receipts',
      'item_batches',
      'item_conversions',
      'items',
      'suppliers',
      'storage_locations',
      'units',
      'categories',
      'users',
    ];
    for (const tbl of tablesToReset) {
      db.exec(`DELETE FROM ${tbl};`);
      db.exec(`DELETE FROM sqlite_sequence WHERE name = '${tbl}';`);
    }

    const demoBootPass = crypto.randomBytes(24).toString('hex');
    const demoHash = hashPassword(demoBootPass);

    const insertUser = db.prepare(
      'INSERT INTO users (email, full_name, role, job_title, password_hash, is_active, is_demo) VALUES (?, ?, ?, ?, ?, 1, 1)'
    );
    insertUser.run('admin@outlet-fnb.id', 'Admin Outlet', 'super_admin', 'Super Admin', demoHash);
    insertUser.run('manda@outlet-fnb.id', 'Manda', 'store_manager', 'Store Manager', demoHash);
    insertUser.run('hilmi@outlet-fnb.id', 'Hilmi', 'supervisor', 'Asisten Store Manager', demoHash);
    insertUser.run('andy@outlet-fnb.id', 'Andy', 'crew', 'Crew', demoHash);
    insertUser.run('auditor@outlet-fnb.id', 'Auditor Outlet', 'auditor', 'Auditor (Read-Only)', demoHash);
    insertUser.run('rafi@outlet-fnb.id', 'Rafi', 'crew', 'Crew', demoHash);
    insertUser.run('razan@outlet-fnb.id', 'Razan', 'crew', 'Crew', demoHash);
    insertUser.run('savio@outlet-fnb.id', 'Savio', 'crew', 'Crew', demoHash);

    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('admin_claimed', '0')").run();
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('seed_version', ?)").run(SEED_VERSION);

    // Categories
    const categories = [
      'Meat', 'Poultry', 'Seafood', 'Vegetables', 'Dry Goods',
      'Seasoning', 'Dairy', 'Beverage', 'Packaging', 'Others'
    ];
    const insertCat = db.prepare('INSERT INTO categories (name) VALUES (?)');
    for (const c of categories) insertCat.run(c);

    // Units (includes Ekor, Porsi, Botol, Pack, Kg, Gram, Liter, Pcs, Box, Carton)
    const units: Array<[string, string]> = [
      ['Kg', 'Kilogram'],
      ['Gram', 'Gram'],
      ['Liter', 'Liter'],
      ['Ml', 'Mililiter'],
      ['Pcs', 'Pieces'],
      ['Ekor', 'Ekor'],
      ['Porsi', 'Porsi'],
      ['Pack', 'Pack / Bungkus'],
      ['Botol', 'Botol'],
      ['Box', 'Box / Dus'],
      ['Carton', 'Karton'],
    ];
    const insertUnit = db.prepare('INSERT INTO units (code, name) VALUES (?, ?)');
    for (const [code, name] of units) insertUnit.run(code, name);

    // Storage Locations
    db.prepare("INSERT INTO storage_locations (code, name, location_type, parent_id) VALUES ('WH-DRY', 'Dry Storage', 'WAREHOUSE_DRY', NULL)").run();
    db.prepare("INSERT INTO storage_locations (code, name, location_type, parent_id) VALUES ('WH-COLD', 'Cold Storage', 'WAREHOUSE_COLD', NULL)").run();
    db.prepare("INSERT INTO storage_locations (code, name, location_type, parent_id) VALUES ('KITCHEN', 'Kitchen', 'KITCHEN', NULL)").run();
    db.prepare("INSERT INTO storage_locations (code, name, location_type, parent_id) VALUES ('WH-COLD-FRZ1', 'Freezer 1 (Cold Storage)', 'SUBLOCATION', 2)").run();
    db.prepare("INSERT INTO storage_locations (code, name, location_type, parent_id) VALUES ('KIT-CHILLER', 'Chiller Line Kitchen', 'SUBLOCATION', 3)").run();

    // Suppliers
    const insertSup = db.prepare('INSERT INTO suppliers (name, contact, address, notes) VALUES (?, ?, ?, ?)');
    insertSup.run('PT Segar Jaya Poultry', '0812-3456-7890', 'Tangerang', 'Pemasok Whole AK & Whole AB');
    insertSup.run('CV Pangan Timur Tengah', '0813-9876-5432', 'Jakarta Barat', 'Beras Basmathi, Seasoning Mandhi/Kabsah/Biryani, Safron');
    insertSup.run('UD Sayur Segar', '0856-1122-3344', 'Pasar Induk', 'Timun, Bombay, Wortel');
    insertSup.run('PT Mitra Kemasan & Gas', '0811-2233-4455', 'Jakarta', 'Shopping Bag M/H & Tabung Gas');

    const catId = (name: string) => (db.prepare('SELECT id FROM categories WHERE name = ?').get(name) as { id: number }).id;
    const unitId = (code: string) => (db.prepare('SELECT id FROM units WHERE code = ?').get(code) as { id: number }).id;

    const insertItem = db.prepare(`
      INSERT INTO items (sku, name, category_id, base_unit_id, purchase_unit_id, purchase_to_base_factor, min_stock, max_stock, is_critical, so_frequency, is_active, is_demo)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 1, 0)
    `);
    const insertConv = db.prepare('INSERT OR IGNORE INTO item_conversions (item_id, from_unit_id, to_base_factor) VALUES (?, ?, ?)');
    const insertBal = db.prepare('INSERT INTO inventory_balances (item_id, location_id, qty_on_hand, avg_unit_cost) VALUES (?, ?, ?, ?)');
    const insertBatch = db.prepare('INSERT INTO item_batches (item_id, location_id, batch_number, expiry_date, qty_remaining, unit_cost) VALUES (?, ?, ?, ?, ?, ?)');
    const insertMove = db.prepare(`
      INSERT INTO stock_movements (
        transaction_no, item_id, location_id, source_location_id, destination_location_id,
        batch_id, movement_type, qty_in, qty_out, balance_after, unit_cost, total_cost,
        reference_type, reference_id, reference_no, transaction_date, notes, created_by, is_demo
      ) VALUES (?, ?, ?, NULL, ?, ?, 'OPENING', ?, 0, ?, ?, ?, 'OPENING', NULL, 'CURR-20261129', ?, ?, 3, 0)
    `);
    const insertSched = db.prepare('INSERT OR IGNORE INTO stocktake_schedules (item_id, location_id, frequency, is_active) VALUES (?, ?, ?, 1)');

    for (const item of CURRENT_STOCK_ITEMS) {
      const bUnit = unitId(item.unit);
      const res = insertItem.run(
        item.sku,
        item.name,
        catId(item.cat),
        bUnit,
        bUnit,
        item.min,
        item.max,
        item.crit,
        item.freq
      );
      const itemId = Number(res.lastInsertRowid);
      insertConv.run(itemId, bUnit, 1);
      if (item.unit === 'Kg') insertConv.run(itemId, unitId('Gram'), 0.001);
      if (item.unit === 'Gram') insertConv.run(itemId, unitId('Kg'), 1000);

      // Insert exact STOK AKHIR balance at primary location
      insertBal.run(itemId, item.locId, item.qty, item.cost);

      // Record batches with expiry dates (handles single or dual expiry dates from sheet)
      let firstBatchId: number | null = null;
      if (item.expDates.length > 0) {
        const splitQty = item.expDates.length === 2 && item.qty > 0
          ? [Math.floor((item.qty * 1000) / 2) / 1000, item.qty - Math.floor((item.qty * 1000) / 2) / 1000]
          : item.expDates.map((_, idx) => (idx === 0 ? item.qty : 0));

        item.expDates.forEach((exp, idx) => {
          const bRes = insertBatch.run(
            itemId,
            item.locId,
            `BATCH-${item.sku}-${idx + 1}`,
            exp,
            splitQty[idx] ?? 0,
            item.cost
          );
          if (idx === 0) firstBatchId = Number(bRes.lastInsertRowid);
        });
      } else if (item.qty > 0) {
        const bRes = insertBatch.run(
          itemId,
          item.locId,
          `BATCH-${item.sku}-1`,
          null,
          item.qty,
          item.cost
        );
        firstBatchId = Number(bRes.lastInsertRowid);
      }

      insertMove.run(
        `CUR-${item.sku}`,
        itemId,
        item.locId,
        item.locId,
        firstBatchId,
        item.qty,
        item.qty,
        item.cost,
        Math.round(item.qty * item.cost * 100) / 100,
        SHEET_DATE,
        `Current Stok 29/11/2026 (Incharge: RAPPI & ANDYY)`
      );

      if (item.freq !== 'NONE') {
        insertSched.run(itemId, item.locId, item.freq);
      }
    }

    // Seed Chicken Onhand Actual on 2026-11-29 matching Onhand Ayam Actual sheet:
    // Shift 1 (Savioo): Ayam Kecil = 97 (Chiller 75, Tiang 22), Ayam Besar = 243 (Freezer 1: 50, Freezer 2: 165, Chiller: 20, Tiang: 8)
    // Shift 2 (Rappi Andyyy): Ayam Kecil = 76.25 (Chiller 55, Tiang 20, Potongan 1.25), Ayam Besar = 223 (Freezer 1: 120, Freezer 2: 80, Chiller: 20, Tiang: 2, Potongan: 1)
    const chickenSeedRows: Array<{
      shift: 1 | 2;
      operator: string;
      loc: string;
      type: 'AYAM_KECIL' | 'AYAM_BESAR';
      qty: number;
    }> = [
      // Shift 1 — Savioo
      { shift: 1, operator: 'Savioo', loc: 'Freezer 1', type: 'AYAM_KECIL', qty: 0 },
      { shift: 1, operator: 'Savioo', loc: 'Freezer 2', type: 'AYAM_KECIL', qty: 0 },
      { shift: 1, operator: 'Savioo', loc: 'Chiller', type: 'AYAM_KECIL', qty: 75 },
      { shift: 1, operator: 'Savioo', loc: 'Thawing', type: 'AYAM_KECIL', qty: 0 },
      { shift: 1, operator: 'Savioo', loc: 'Tiang', type: 'AYAM_KECIL', qty: 22 },
      { shift: 1, operator: 'Savioo', loc: 'Potongan', type: 'AYAM_KECIL', qty: 0 },

      { shift: 1, operator: 'Savioo', loc: 'Freezer 1', type: 'AYAM_BESAR', qty: 50 },
      { shift: 1, operator: 'Savioo', loc: 'Freezer 2', type: 'AYAM_BESAR', qty: 165 },
      { shift: 1, operator: 'Savioo', loc: 'Chiller', type: 'AYAM_BESAR', qty: 20 },
      { shift: 1, operator: 'Savioo', loc: 'Thawing', type: 'AYAM_BESAR', qty: 0 },
      { shift: 1, operator: 'Savioo', loc: 'Tiang', type: 'AYAM_BESAR', qty: 8 },
      { shift: 1, operator: 'Savioo', loc: 'Potongan', type: 'AYAM_BESAR', qty: 0 },

      // Shift 2 — Rappi Andyyy
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Freezer 1', type: 'AYAM_KECIL', qty: 0 },
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Freezer 2', type: 'AYAM_KECIL', qty: 0 },
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Chiller', type: 'AYAM_KECIL', qty: 55 },
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Thawing', type: 'AYAM_KECIL', qty: 0 },
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Tiang', type: 'AYAM_KECIL', qty: 20 },
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Potongan', type: 'AYAM_KECIL', qty: 1.25 },

      { shift: 2, operator: 'Rappi Andyyy', loc: 'Freezer 1', type: 'AYAM_BESAR', qty: 120 },
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Freezer 2', type: 'AYAM_BESAR', qty: 80 },
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Chiller', type: 'AYAM_BESAR', qty: 20 },
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Thawing', type: 'AYAM_BESAR', qty: 0 },
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Tiang', type: 'AYAM_BESAR', qty: 2 },
      { shift: 2, operator: 'Rappi Andyyy', loc: 'Potongan', type: 'AYAM_BESAR', qty: 1 },
    ];

    const insChicken = db.prepare(`
      INSERT INTO chicken_stock_counts (count_date, shift, location, chicken_type, physical_qty, arrival_qty, consumption_qty, waste_qty, notes, operator_name, counted_by, is_demo)
      VALUES (?, ?, ?, ?, ?, 0, 0, 0, 'Onhand Ayam Actual 29-11-2026', ?, 3, 0)
    `);
    for (const row of chickenSeedRows) {
      insChicken.run(SHEET_DATE, row.shift, row.loc, row.type, row.qty, row.operator);
    }

    // Seed 1 Open Daily SO session for Cold Storage (Blind Count)
    const soRes = db.prepare(`
      INSERT INTO stocktake_sessions (session_no, so_type, so_date, location_id, status, blind_count, notes, created_by, is_demo)
      VALUES ('SO-DAILY-COLD-20261129', 'DAILY', ?, 2, 'OPEN', 1, 'Daily SO Cold Storage · Incharge: RAPPI & ANDYY', 3, 0)
    `).run(SHEET_DATE);
    const soId = Number(soRes.lastInsertRowid);
    const dailyColdItems = db.prepare(`
      SELECT i.id, COALESCE(b.qty_on_hand, 0) as sys_qty
      FROM items i
      JOIN inventory_balances b ON b.item_id = i.id AND b.location_id = 2
      WHERE i.so_frequency IN ('DAILY', 'CRITICAL') AND i.is_active = 1
      ORDER BY i.id
    `).all() as Array<{ id: number; sys_qty: number }>;
    const insLine = db.prepare("INSERT INTO stocktake_lines (session_id, item_id, system_qty, line_status) VALUES (?, ?, ?, 'NOT_COUNTED')");
    for (const row of dailyColdItems) {
      insLine.run(soId, row.id, row.sys_qty);
    }

    db.prepare(`
      INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details)
      VALUES (3, 'supervisor', 'LOAD_CURRENT_STOCK_20261129', 'system', '0', '{"incharge":"RAPPI & ANDYY","tanggal":"29-11-2026","total_items":49}')
    `).run();

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    db.exec('PRAGMA foreign_keys = ON;');
  }
}
