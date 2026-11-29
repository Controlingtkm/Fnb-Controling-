import express from 'express';
import type { DatabaseSync } from 'node:sqlite';
import {
  computeLineSubtotal,
  convertToBaseUnit,
  roundQty,
  todayJakartaISO,
} from '../src/lib/inventoryMath';
import type { UserRole, WasteReason, ChickenLocation, ChickenType } from '../src/types/inventory';
import { hashPassword, verifyPassword } from './db';
import { createAuthMiddleware, requireRoles, signAuthToken, type AuthenticatedRequest } from './auth';
import {
  approveStockAdjustmentTx,
  LedgerError,
  postGoodsReceiptTx,
  postKitchenConsumptionOrWasteTx,
  postTransferToKitchenTx,
  reverseMovementTx,
  submitStocktakeCountTx,
} from './ledger';

export function buildApiRouter(db: DatabaseSync) {
  const router = express.Router();
  const requireAuth = createAuthMiddleware(db);

  const handleError = (res: express.Response, err: unknown) => {
    if (err instanceof LedgerError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    const msg = err instanceof Error ? err.message : 'Terjadi kesalahan server.';
    res.status(400).json({ error: msg });
  };

  // ==================== AUTH ROUTES (NO PUBLIC REGISTRATION) ====================
  router.get('/auth/status', (_req, res) => {
    const setting = db.prepare("SELECT value FROM app_settings WHERE key = 'admin_claimed'").get() as
      | { value: string }
      | undefined;
    const demoUsers = db
      .prepare('SELECT id, email, full_name, role, job_title FROM users WHERE is_demo = 1 AND is_active = 1 ORDER BY id')
      .all();
    res.json({
      adminClaimed: setting?.value === '1',
      demoModeAvailable: process.env.DISABLE_DEMO_MODE !== 'true',
      demoUsers,
    });
  });

  router.post('/auth/claim-admin', (req, res) => {
    const { password } = req.body as { password?: string };
    const setting = db.prepare("SELECT value FROM app_settings WHERE key = 'admin_claimed'").get() as
      | { value: string }
      | undefined;
    if (setting?.value === '1') {
      res.status(403).json({ error: 'Password Super Admin sudah diklaim sebelumnya.' });
      return;
    }
    if (!password || password.length < 8) {
      res.status(400).json({ error: 'Password minimal 8 karakter.' });
      return;
    }
    const hash = hashPassword(password);
    db.prepare("UPDATE users SET password_hash = ? WHERE role = 'super_admin' AND id = 1").run(hash);
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('admin_claimed', '1')").run();
    const admin = db.prepare('SELECT id, email, full_name, role, job_title, is_demo FROM users WHERE id = 1').get() as {
      id: number;
      email: string;
      full_name: string;
      role: UserRole;
      job_title: string | null;
      is_demo: number;
    };
    const token = signAuthToken(admin.id, admin.role);
    res.json({ token, user: admin });
  });

  router.post('/auth/login', (req, res) => {
    const { email, password } = req.body as { email?: string; password?: string };
    if (!email || !password) {
      res.status(400).json({ error: 'Email dan password wajib diisi.' });
      return;
    }
    const user = db
      .prepare('SELECT id, email, full_name, role, job_title, password_hash, is_active, is_demo FROM users WHERE lower(email) = lower(?)')
      .get(email.trim()) as
      | {
          id: number;
          email: string;
          full_name: string;
          role: UserRole;
          job_title: string | null;
          password_hash: string;
          is_active: number;
          is_demo: number;
        }
      | undefined;

    if (!user || user.is_active !== 1 || !verifyPassword(password, user.password_hash)) {
      res.status(401).json({ error: 'Email atau password salah.' });
      return;
    }
    const token = signAuthToken(user.id, user.role);
    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        full_name: user.full_name,
        role: user.role,
        job_title: user.job_title,
        is_demo: user.is_demo,
      },
    });
  });

  router.post('/auth/demo-login', (req, res) => {
    if (process.env.DISABLE_DEMO_MODE === 'true') {
      res.status(403).json({ error: 'Mode akses cepat dinonaktifkan.' });
      return;
    }
    const { userId, role } = req.body as { userId?: number; role?: UserRole };
    const user = userId
      ? (db
          .prepare('SELECT id, email, full_name, role, job_title, is_demo FROM users WHERE id = ? AND is_demo = 1 AND is_active = 1')
          .get(Number(userId)) as
          | { id: number; email: string; full_name: string; role: UserRole; job_title: string | null; is_demo: number }
          | undefined)
      : (db
          .prepare('SELECT id, email, full_name, role, job_title, is_demo FROM users WHERE role = ? AND is_demo = 1 AND is_active = 1 LIMIT 1')
          .get(role ?? 'super_admin') as
          | { id: number; email: string; full_name: string; role: UserRole; job_title: string | null; is_demo: number }
          | undefined);
    if (!user) {
      res.status(404).json({ error: 'Akun operator tersebut tidak ditemukan atau tidak aktif.' });
      return;
    }
    const token = signAuthToken(user.id, user.role);
    res.json({ token, user });
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  // ==================== USER MANAGEMENT (SUPER ADMIN ONLY) ====================
  router.get('/users', requireAuth, requireRoles('super_admin', 'store_manager', 'auditor'), (_req, res) => {
    const rows = db
      .prepare('SELECT id, email, full_name, role, job_title, is_active, is_demo, created_at FROM users ORDER BY id')
      .all();
    res.json({ users: rows });
  });

  router.post('/users', requireAuth, requireRoles('super_admin'), (req: AuthenticatedRequest, res) => {
    try {
      const { email, full_name, role, job_title, password } = req.body as {
        email?: string;
        full_name?: string;
        role?: UserRole;
        job_title?: string;
        password?: string;
      };
      if (!email?.trim() || !full_name?.trim() || !role || !password || password.length < 8) {
        res.status(400).json({ error: 'Email, nama lengkap, role, dan password (min 8 karakter) wajib diisi.' });
        return;
      }
      const totalUsers = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;
      if (totalUsers >= 50) {
        res.status(400).json({ error: 'Batas operasional outlet (< 50 pengguna) tercapai.' });
        return;
      }
      const hash = hashPassword(password);
      const info = db
        .prepare('INSERT INTO users (email, full_name, role, job_title, password_hash, is_active, is_demo) VALUES (?, ?, ?, ?, ?, 1, 0)')
        .run(email.trim().toLowerCase(), full_name.trim(), role, job_title?.trim() || null, hash);
      db.prepare(
        'INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(req.authUser!.id, req.authUser!.role, 'CREATE_USER', 'users', String(info.lastInsertRowid), JSON.stringify({ email, role }));
      res.status(201).json({ id: Number(info.lastInsertRowid) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/users/:id', requireAuth, requireRoles('super_admin'), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const { role, job_title, is_active } = req.body as { role?: UserRole; job_title?: string; is_active?: number };
      if (role) {
        db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
      }
      if (typeof job_title === 'string') {
        db.prepare('UPDATE users SET job_title = ? WHERE id = ?').run(job_title.trim() || null, id);
      }
      if (typeof is_active === 'number') {
        db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(is_active ? 1 : 0, id);
      }
      db.prepare(
        'INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(req.authUser!.id, req.authUser!.role, 'UPDATE_USER', 'users', String(id), JSON.stringify({ role, job_title, is_active }));
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/users/:id/reset-password', requireAuth, requireRoles('super_admin'), (req: AuthenticatedRequest, res) => {
    try {
      const id = Number(req.params.id);
      const { password } = req.body as { password?: string };
      if (!password || password.length < 8) {
        res.status(400).json({ error: 'Password baru minimal 8 karakter.' });
        return;
      }
      const target = db.prepare('SELECT id, email FROM users WHERE id = ?').get(id) as { id: number; email: string } | undefined;
      if (!target) {
        res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
        return;
      }
      const hash = hashPassword(password);
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, id);
      db.prepare(
        'INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(req.authUser!.id, req.authUser!.role, 'RESET_USER_PASSWORD', 'users', String(id), JSON.stringify({ email: target.email }));
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== MASTER DATA ====================
  router.get('/master/all', requireAuth, (_req, res) => {
    const categories = db.prepare('SELECT * FROM categories ORDER BY name').all();
    const units = db.prepare('SELECT * FROM units ORDER BY code').all();
    const locations = db.prepare('SELECT * FROM storage_locations ORDER BY id').all();
    const suppliers = db.prepare('SELECT * FROM suppliers ORDER BY name').all();
    const items = db
      .prepare(
        `SELECT i.*, c.name as category_name, bu.code as base_unit_code, pu.code as purchase_unit_code
         FROM items i
         JOIN categories c ON c.id = i.category_id
         JOIN units bu ON bu.id = i.base_unit_id
         JOIN units pu ON pu.id = i.purchase_unit_id
         ORDER BY i.sku`
      )
      .all();
    const conversions = db
      .prepare(
        `SELECT ic.*, u.code as from_unit_code
         FROM item_conversions ic
         JOIN units u ON u.id = ic.from_unit_id`
      )
      .all();
    const schedules = db
      .prepare(
        `SELECT s.*, i.sku, i.name as item_name, l.name as location_name
         FROM stocktake_schedules s
         JOIN items i ON i.id = s.item_id
         JOIN storage_locations l ON l.id = s.location_id
         ORDER BY s.frequency, i.name`
      )
      .all();

    res.json({ categories, units, locations, suppliers, items, conversions, schedules });
  });

  router.post('/master/items', requireAuth, requireRoles('super_admin', 'store_manager'), (req: AuthenticatedRequest, res) => {
    try {
      const {
        sku,
        name,
        category_id,
        base_unit_id,
        purchase_unit_id,
        purchase_to_base_factor,
        min_stock,
        max_stock,
        is_critical,
        so_frequency,
      } = req.body as Record<string, unknown>;
      if (!sku || !name || !category_id || !base_unit_id || !purchase_unit_id) {
        res.status(400).json({ error: 'SKU, nama bahan, kategori, dan satuan wajib diisi.' });
        return;
      }
      const factor = Number(purchase_to_base_factor ?? 1);
      if (factor <= 0) {
        res.status(400).json({ error: 'Faktor konversi satuan harus > 0.' });
        return;
      }
      const r = db
        .prepare(
          `INSERT INTO items (sku, name, category_id, base_unit_id, purchase_unit_id, purchase_to_base_factor, min_stock, max_stock, is_critical, so_frequency, is_active, is_demo)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`
        )
        .run(
          String(sku).trim().toUpperCase(),
          String(name).trim(),
          Number(category_id),
          Number(base_unit_id),
          Number(purchase_unit_id),
          factor,
          Number(min_stock ?? 0),
          Number(max_stock ?? 0),
          is_critical ? 1 : 0,
          String(so_frequency ?? 'WEEKLY')
        );
      const itemId = Number(r.lastInsertRowid);
      db.prepare('INSERT OR IGNORE INTO item_conversions (item_id, from_unit_id, to_base_factor) VALUES (?, ?, 1)').run(
        itemId,
        Number(base_unit_id)
      );
      db.prepare('INSERT OR IGNORE INTO item_conversions (item_id, from_unit_id, to_base_factor) VALUES (?, ?, ?)').run(
        itemId,
        Number(purchase_unit_id),
        factor
      );
      res.status(201).json({ id: itemId });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.patch('/master/items/:id', requireAuth, requireRoles('super_admin', 'store_manager'), (req, res) => {
    try {
      const id = Number(req.params.id);
      const { name, min_stock, max_stock, is_critical, so_frequency, is_active, purchase_to_base_factor } = req.body as Record<string, unknown>;
      db.prepare(
        `UPDATE items
         SET name = COALESCE(?, name),
             min_stock = COALESCE(?, min_stock),
             max_stock = COALESCE(?, max_stock),
             is_critical = COALESCE(?, is_critical),
             so_frequency = COALESCE(?, so_frequency),
             is_active = COALESCE(?, is_active),
             purchase_to_base_factor = COALESCE(?, purchase_to_base_factor)
         WHERE id = ?`
      ).run(
        name !== undefined ? String(name).trim() : null,
        min_stock !== undefined ? Number(min_stock) : null,
        max_stock !== undefined ? Number(max_stock) : null,
        is_critical !== undefined ? (is_critical ? 1 : 0) : null,
        so_frequency !== undefined ? String(so_frequency) : null,
        is_active !== undefined ? (is_active ? 1 : 0) : null,
        purchase_to_base_factor !== undefined ? Number(purchase_to_base_factor) : null,
        id
      );
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/master/categories', requireAuth, requireRoles('super_admin', 'store_manager'), (req, res) => {
    try {
      const { name, description } = req.body as { name?: string; description?: string };
      if (!name?.trim()) {
        res.status(400).json({ error: 'Nama kategori wajib diisi.' });
        return;
      }
      const r = db.prepare('INSERT INTO categories (name, description) VALUES (?, ?)').run(name.trim(), description ?? null);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/master/units', requireAuth, requireRoles('super_admin', 'store_manager'), (req, res) => {
    try {
      const { code, name } = req.body as { code?: string; name?: string };
      if (!code?.trim() || !name?.trim()) {
        res.status(400).json({ error: 'Kode dan nama satuan wajib diisi.' });
        return;
      }
      const r = db.prepare('INSERT INTO units (code, name) VALUES (?, ?)').run(code.trim(), name.trim());
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/master/locations', requireAuth, requireRoles('super_admin'), (req, res) => {
    try {
      const { code, name, location_type, parent_id } = req.body as {
        code?: string;
        name?: string;
        location_type?: string;
        parent_id?: number | null;
      };
      if (!code?.trim() || !name?.trim() || !location_type) {
        res.status(400).json({ error: 'Kode, nama, dan tipe lokasi wajib diisi.' });
        return;
      }
      const r = db
        .prepare('INSERT INTO storage_locations (code, name, location_type, parent_id) VALUES (?, ?, ?, ?)')
        .run(code.trim().toUpperCase(), name.trim(), location_type, parent_id ?? null);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/master/suppliers', requireAuth, requireRoles('super_admin', 'store_manager'), (req, res) => {
    try {
      const { name, contact, address, notes } = req.body as {
        name?: string;
        contact?: string;
        address?: string;
        notes?: string;
      };
      if (!name?.trim()) {
        res.status(400).json({ error: 'Nama supplier wajib diisi.' });
        return;
      }
      const r = db
        .prepare('INSERT INTO suppliers (name, contact, address, notes) VALUES (?, ?, ?, ?)')
        .run(name.trim(), contact ?? null, address ?? null, notes ?? null);
      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/master/import-weekly', requireAuth, requireRoles('super_admin', 'store_manager'), (req: AuthenticatedRequest, res) => {
    try {
      const { rows } = req.body as {
        rows: Array<{
          sku: string;
          name: string;
          category: string;
          baseUnit: string;
          purchaseUnit: string;
          conversionFactor: number;
          minStock: number;
          maxStock: number;
          soFrequency: 'DAILY' | 'WEEKLY' | 'CRITICAL' | 'NONE';
        }>;
      };
      if (!Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'Tidak ada baris valid untuk diimpor.' });
        return;
      }

      db.exec('BEGIN IMMEDIATE');
      let inserted = 0;
      let updated = 0;
      try {
        for (const r of rows) {
          let cat = db.prepare('SELECT id FROM categories WHERE lower(name) = lower(?)').get(r.category) as { id: number } | undefined;
          if (!cat) {
            const cRes = db.prepare('INSERT INTO categories (name) VALUES (?)').run(r.category);
            cat = { id: Number(cRes.lastInsertRowid) };
          }
          const baseU = db.prepare('SELECT id FROM units WHERE lower(code) = lower(?)').get(r.baseUnit) as { id: number } | undefined;
          const purchU = db.prepare('SELECT id FROM units WHERE lower(code) = lower(?)').get(r.purchaseUnit) as { id: number } | undefined;
          if (!baseU || !purchU) {
            throw new LedgerError(`Satuan '${r.baseUnit}' / '${r.purchaseUnit}' belum terdaftar di Master Units.`, 400);
          }

          const existing = db.prepare('SELECT id FROM items WHERE sku = ?').get(r.sku.toUpperCase()) as { id: number } | undefined;
          if (existing) {
            // Update master attributes WITHOUT touching ledger history
            db.prepare(
              `UPDATE items SET name = ?, category_id = ?, base_unit_id = ?, purchase_unit_id = ?,
               purchase_to_base_factor = ?, min_stock = ?, max_stock = ?, so_frequency = ?, is_active = 1
               WHERE id = ?`
            ).run(r.name, cat.id, baseU.id, purchU.id, r.conversionFactor, r.minStock, r.maxStock, r.soFrequency, existing.id);
            db.prepare('INSERT OR REPLACE INTO item_conversions (item_id, from_unit_id, to_base_factor) VALUES (?, ?, ?)').run(
              existing.id,
              purchU.id,
              r.conversionFactor
            );
            updated++;
          } else {
            const ins = db
              .prepare(
                `INSERT INTO items (sku, name, category_id, base_unit_id, purchase_unit_id, purchase_to_base_factor, min_stock, max_stock, is_critical, so_frequency, is_active, is_demo)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`
              )
              .run(
                r.sku.toUpperCase(),
                r.name,
                cat.id,
                baseU.id,
                purchU.id,
                r.conversionFactor,
                r.minStock,
                r.maxStock,
                r.soFrequency === 'CRITICAL' ? 1 : 0,
                r.soFrequency
              );
            const itemId = Number(ins.lastInsertRowid);
            db.prepare('INSERT OR IGNORE INTO item_conversions (item_id, from_unit_id, to_base_factor) VALUES (?, ?, 1)').run(itemId, baseU.id);
            db.prepare('INSERT OR IGNORE INTO item_conversions (item_id, from_unit_id, to_base_factor) VALUES (?, ?, ?)').run(
              itemId,
              purchU.id,
              r.conversionFactor
            );
            inserted++;
          }
        }
        db.prepare(
          'INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(
          req.authUser!.id,
          req.authUser!.role,
          'IMPORT_WEEKLY_ITEMS',
          'items',
          'bulk',
          JSON.stringify({ inserted, updated })
        );
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      res.json({ inserted, updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== CURRENT STOCK, BALANCES & STOCK CARD / LEDGER ====================
  router.get('/inventory/current-stock', requireAuth, (req, res) => {
    const locationId = req.query.location_id ? Number(req.query.location_id) : null;
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;

    const items = db
      .prepare(
        `SELECT i.id as item_id, i.sku, i.name, c.name as category_name, i.category_id,
                u.code as unit_code, i.min_stock, i.max_stock, i.is_critical, i.so_frequency,
                COALESCE(SUM(b.qty_on_hand), 0) as current_stock,
                COALESCE(MAX(b.avg_unit_cost), 0) as avg_unit_cost,
                COALESCE(SUM(b.qty_on_hand * b.avg_unit_cost), 0) as total_value,
                GROUP_CONCAT(DISTINCT l.name) as locations_text
         FROM items i
         JOIN categories c ON c.id = i.category_id
         JOIN units u ON u.id = i.base_unit_id
         LEFT JOIN inventory_balances b ON b.item_id = i.id AND (? IS NULL OR b.location_id = ?)
         LEFT JOIN storage_locations l ON l.id = b.location_id
         WHERE i.is_active = 1
           AND (? IS NULL OR i.category_id = ?)
         GROUP BY i.id
         ORDER BY i.id ASC`
      )
      .all(locationId, locationId, categoryId, categoryId) as Array<Record<string, unknown>>;

    const batchStmt = db.prepare(
      `SELECT expiry_date, qty_remaining, batch_number
       FROM item_batches
       WHERE item_id = ? AND expiry_date IS NOT NULL
       ORDER BY expiry_date ASC`
    );

    const rows = items.map((it) => {
      const batches = batchStmt.all(Number(it.item_id)) as Array<{
        expiry_date: string;
        qty_remaining: number;
        batch_number: string;
      }>;
      const expDates = [...new Set(batches.map((b) => b.expiry_date))];
      return {
        ...it,
        exp_dates: expDates,
        nearest_expiry: expDates[0] ?? null,
      };
    });

    res.json({
      incharge: 'RAPPI & ANDYY',
      snapshot_date: '2026-11-29',
      items: rows,
    });
  });

  router.get('/inventory/balances', requireAuth, (req, res) => {
    const locationId = req.query.location_id ? Number(req.query.location_id) : null;
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    const rows = db
      .prepare(
        `SELECT b.id, b.item_id, i.sku, i.name as item_name, c.name as category_name,
                u.code as base_unit_code, b.location_id, l.name as location_name, l.location_type,
                b.qty_on_hand, b.avg_unit_cost, ROUND(b.qty_on_hand * b.avg_unit_cost, 2) as total_value,
                i.min_stock, i.max_stock, i.is_critical, b.updated_at
         FROM inventory_balances b
         JOIN items i ON i.id = b.item_id
         JOIN categories c ON c.id = i.category_id
         JOIN units u ON u.id = i.base_unit_id
         JOIN storage_locations l ON l.id = b.location_id
         WHERE (? IS NULL OR b.location_id = ?)
           AND (? IS NULL OR i.category_id = ?)
         ORDER BY i.sku, l.id`
      )
      .all(locationId, locationId, categoryId, categoryId);
    res.json({ balances: rows });
  });

  router.get('/inventory/batches', requireAuth, (_req, res) => {
    const batches = db
      .prepare(
        `SELECT ib.*, i.sku, i.name as item_name, u.code as base_unit_code, l.name as location_name
         FROM item_batches ib
         JOIN items i ON i.id = ib.item_id
         JOIN units u ON u.id = i.base_unit_id
         JOIN storage_locations l ON l.id = ib.location_id
         WHERE ib.qty_remaining > 0
         ORDER BY ib.expiry_date ASC NULLS LAST`
      )
      .all();
    res.json({ batches });
  });

  router.get('/inventory/movements', requireAuth, (req: AuthenticatedRequest, res) => {
    const itemId = req.query.item_id ? Number(req.query.item_id) : null;
    const locationId = req.query.location_id ? Number(req.query.location_id) : null;
    const movementType = req.query.movement_type ? String(req.query.movement_type) : null;
    const dateFrom = req.query.date_from ? String(req.query.date_from) : null;
    const dateTo = req.query.date_to ? String(req.query.date_to) : null;
    const crewFilter = req.authUser!.role === 'crew' ? req.authUser!.id : null;

    const rows = db
      .prepare(
        `SELECT m.*, i.sku, i.name as item_name, u.code as base_unit_code,
                l.name as location_name, sl.name as source_location_name, dl.name as destination_location_name,
                b.batch_number, usr.full_name as created_by_name
         FROM stock_movements m
         JOIN items i ON i.id = m.item_id
         JOIN units u ON u.id = i.base_unit_id
         JOIN storage_locations l ON l.id = m.location_id
         LEFT JOIN storage_locations sl ON sl.id = m.source_location_id
         LEFT JOIN storage_locations dl ON dl.id = m.destination_location_id
         LEFT JOIN item_batches b ON b.id = m.batch_id
         JOIN users usr ON usr.id = m.created_by
         WHERE (? IS NULL OR m.item_id = ?)
           AND (? IS NULL OR m.location_id = ?)
           AND (? IS NULL OR m.movement_type = ?)
           AND (? IS NULL OR m.transaction_date >= ?)
           AND (? IS NULL OR m.transaction_date <= ?)
           AND (? IS NULL OR m.created_by = ?)
         ORDER BY m.id DESC
         LIMIT 500`
      )
      .all(
        itemId, itemId,
        locationId, locationId,
        movementType, movementType,
        dateFrom, dateFrom,
        dateTo, dateTo,
        crewFilter, crewFilter
      );
    res.json({ movements: rows });
  });

  router.post('/movements/:id/reverse', requireAuth, requireRoles('super_admin', 'store_manager'), (req: AuthenticatedRequest, res) => {
    try {
      const movementId = Number(req.params.id);
      const { reason } = req.body as { reason?: string };
      const out = reverseMovementTx(db, movementId, reason ?? '', req.authUser!);
      res.json(out);
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== GOODS RECEIVING ====================
  router.get('/receipts', requireAuth, (req: AuthenticatedRequest, res) => {
    const crewFilter = req.authUser!.role === 'crew' ? req.authUser!.id : null;
    const headers = db
      .prepare(
        `SELECT r.*, s.name as supplier_name, l.name as destination_location_name, u.full_name as created_by_name
         FROM stock_receipts r
         JOIN suppliers s ON s.id = r.supplier_id
         JOIN storage_locations l ON l.id = r.destination_location_id
         JOIN users u ON u.id = r.created_by
         WHERE (? IS NULL OR r.created_by = ?)
         ORDER BY r.id DESC`
      )
      .all(crewFilter, crewFilter) as Array<Record<string, unknown>>;

    const itemStmt = db.prepare(
      `SELECT ri.*, i.sku, i.name as item_name, u.code as unit_code, bu.code as base_unit_code
       FROM stock_receipt_items ri
       JOIN items i ON i.id = ri.item_id
       JOIN units u ON u.id = ri.unit_id
       JOIN units bu ON bu.id = i.base_unit_id
       WHERE ri.receipt_id = ?`
    );
    const receipts = headers.map((h) => ({ ...h, items: itemStmt.all(Number(h.id)) }));
    res.json({ receipts });
  });

  router.post('/receipts', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor'), (req: AuthenticatedRequest, res) => {
    try {
      const { invoice_no, supplier_id, destination_location_id, receipt_date, notes, proof_note, items } = req.body as {
        invoice_no?: string;
        supplier_id?: number;
        destination_location_id?: number;
        receipt_date?: string;
        notes?: string;
        proof_note?: string;
        items?: Array<{
          item_id: number;
          unit_id: number;
          qty: number;
          unit_cost: number;
          batch_number?: string;
          expiry_date?: string;
        }>;
      };

      if (!invoice_no?.trim() || !supplier_id || !destination_location_id || !Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Supplier, nomor invoice, lokasi tujuan, dan minimal 1 item wajib diisi.' });
        return;
      }

      db.exec('BEGIN IMMEDIATE');
      let receiptId = 0;
      try {
        const receiptNo = `RCV-${Date.now().toString().slice(-6)}`;
        let totalAmount = 0;
        const rRes = db
          .prepare(
            `INSERT INTO stock_receipts (receipt_no, invoice_no, supplier_id, destination_location_id, receipt_date, status, total_amount, notes, proof_note, created_by, is_demo)
             VALUES (?, ?, ?, ?, ?, 'DRAFT', 0, ?, ?, ?, 0)`
          )
          .run(
            receiptNo,
            invoice_no.trim(),
            Number(supplier_id),
            Number(destination_location_id),
            receipt_date ?? todayJakartaISO(),
            notes ?? null,
            proof_note ?? null,
            req.authUser!.id
          );
        receiptId = Number(rRes.lastInsertRowid);

        for (const line of items) {
          const item = db
            .prepare('SELECT id, base_unit_id, purchase_unit_id, purchase_to_base_factor FROM items WHERE id = ?')
            .get(line.item_id) as
            | { id: number; base_unit_id: number; purchase_unit_id: number; purchase_to_base_factor: number }
            | undefined;
          if (!item) throw new LedgerError('Item tidak ditemukan.', 404);

          let factor = 1;
          if (line.unit_id !== item.base_unit_id) {
            const conv = db
              .prepare('SELECT to_base_factor FROM item_conversions WHERE item_id = ? AND from_unit_id = ?')
              .get(line.item_id, line.unit_id) as { to_base_factor: number } | undefined;
            factor = conv?.to_base_factor ?? (line.unit_id === item.purchase_unit_id ? item.purchase_to_base_factor : 0);
          }
          if (factor <= 0) throw new LedgerError('Konversi satuan tidak ditemukan.', 400);

          const baseQty = convertToBaseUnit(Number(line.qty), factor);
          const subtotal = computeLineSubtotal(Number(line.qty), Number(line.unit_cost));
          totalAmount += subtotal;

          db.prepare(
            `INSERT INTO stock_receipt_items (receipt_id, item_id, unit_id, conversion_factor, qty, base_qty, unit_cost, subtotal, batch_number, expiry_date)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).run(
            receiptId,
            line.item_id,
            line.unit_id,
            factor,
            roundQty(Number(line.qty)),
            baseQty,
            Number(line.unit_cost),
            subtotal,
            line.batch_number?.trim() || null,
            line.expiry_date || null
          );
        }

        db.prepare('UPDATE stock_receipts SET total_amount = ? WHERE id = ?').run(totalAmount, receiptId);
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      res.status(201).json({ id: receiptId });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/receipts/:id/post', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor'), (req: AuthenticatedRequest, res) => {
    try {
      const result = postGoodsReceiptTx(db, Number(req.params.id), req.authUser!);
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.delete('/receipts/:id', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor'), (req, res) => {
    const row = db.prepare('SELECT status FROM stock_receipts WHERE id = ?').get(Number(req.params.id)) as { status: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Dokumen penerimaan tidak ditemukan.' });
      return;
    }
    if (row.status === 'POSTED') {
      res.status(409).json({ error: 'Transaksi yang sudah POSTED tidak boleh diedit atau dihapus. Gunakan Reversal.' });
      return;
    }
    db.prepare('DELETE FROM stock_receipts WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ==================== TRANSFER TO KITCHEN ====================
  router.get('/transfers', requireAuth, (req: AuthenticatedRequest, res) => {
    const crewFilter = req.authUser!.role === 'crew' ? req.authUser!.id : null;
    const headers = db
      .prepare(
        `SELECT t.*, sl.name as source_location_name, dl.name as destination_location_name, u.full_name as created_by_name
         FROM transfer_headers t
         JOIN storage_locations sl ON sl.id = t.source_location_id
         JOIN storage_locations dl ON dl.id = t.destination_location_id
         JOIN users u ON u.id = t.created_by
         WHERE (? IS NULL OR t.created_by = ?)
         ORDER BY t.id DESC`
      )
      .all(crewFilter, crewFilter) as Array<Record<string, unknown>>;

    const itemStmt = db.prepare(
      `SELECT ti.*, i.sku, i.name as item_name, u.code as unit_code, bu.code as base_unit_code
       FROM transfer_items ti
       JOIN items i ON i.id = ti.item_id
       JOIN units u ON u.id = ti.unit_id
       JOIN units bu ON bu.id = i.base_unit_id
       WHERE ti.transfer_id = ?`
    );
    const transfers = headers.map((h) => ({ ...h, items: itemStmt.all(Number(h.id)) }));
    res.json({ transfers });
  });

  router.post('/transfers', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor'), (req: AuthenticatedRequest, res) => {
    try {
      const { transfer_date, source_location_id, destination_location_id, notes, items, post_now } = req.body as {
        transfer_date?: string;
        source_location_id?: number;
        destination_location_id?: number;
        notes?: string;
        post_now?: boolean;
        items?: Array<{ item_id: number; unit_id: number; qty: number }>;
      };
      if (!source_location_id || !destination_location_id || !Array.isArray(items) || items.length === 0) {
        res.status(400).json({ error: 'Lokasi asal, tujuan, dan minimal 1 item wajib diisi.' });
        return;
      }

      db.exec('BEGIN IMMEDIATE');
      let transferId = 0;
      try {
        const transferNo = `TRF-${Date.now().toString().slice(-6)}`;
        const tRes = db
          .prepare(
            `INSERT INTO transfer_headers (transfer_no, transfer_date, source_location_id, destination_location_id, status, notes, created_by, is_demo)
             VALUES (?, ?, ?, ?, 'DRAFT', ?, ?, 0)`
          )
          .run(
            transferNo,
            transfer_date ?? todayJakartaISO(),
            Number(source_location_id),
            Number(destination_location_id),
            notes ?? null,
            req.authUser!.id
          );
        transferId = Number(tRes.lastInsertRowid);

        for (const line of items) {
          const item = db
            .prepare('SELECT id, base_unit_id, purchase_unit_id, purchase_to_base_factor FROM items WHERE id = ?')
            .get(line.item_id) as
            | { id: number; base_unit_id: number; purchase_unit_id: number; purchase_to_base_factor: number }
            | undefined;
          if (!item) throw new LedgerError('Item tidak ditemukan.', 404);
          let factor = 1;
          if (line.unit_id !== item.base_unit_id) {
            const conv = db
              .prepare('SELECT to_base_factor FROM item_conversions WHERE item_id = ? AND from_unit_id = ?')
              .get(line.item_id, line.unit_id) as { to_base_factor: number } | undefined;
            factor = conv?.to_base_factor ?? (line.unit_id === item.purchase_unit_id ? item.purchase_to_base_factor : 0);
          }
          if (factor <= 0) throw new LedgerError('Konversi satuan tidak ditemukan.', 400);
          const baseQty = convertToBaseUnit(Number(line.qty), factor);
          db.prepare(
            'INSERT INTO transfer_items (transfer_id, item_id, unit_id, conversion_factor, qty, base_qty) VALUES (?, ?, ?, ?, ?, ?)'
          ).run(transferId, line.item_id, line.unit_id, factor, roundQty(Number(line.qty)), baseQty);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      if (post_now) {
        const posted = postTransferToKitchenTx(db, transferId, req.authUser!);
        res.status(201).json({ id: transferId, ...posted, status: 'POSTED' });
        return;
      }

      res.status(201).json({ id: transferId, status: 'DRAFT' });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/transfers/:id/post', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor'), (req: AuthenticatedRequest, res) => {
    try {
      const out = postTransferToKitchenTx(db, Number(req.params.id), req.authUser!);
      res.json(out);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.delete('/transfers/:id', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor'), (req, res) => {
    const row = db.prepare('SELECT status FROM transfer_headers WHERE id = ?').get(Number(req.params.id)) as { status: string } | undefined;
    if (!row) {
      res.status(404).json({ error: 'Dokumen transfer tidak ditemukan.' });
      return;
    }
    if (row.status === 'POSTED') {
      res.status(409).json({ error: 'Transfer yang sudah POSTED tidak boleh diedit atau dihapus.' });
      return;
    }
    db.prepare('DELETE FROM transfer_headers WHERE id = ?').run(Number(req.params.id));
    res.json({ ok: true });
  });

  // ==================== KITCHEN CONSUMPTION & WASTE ====================
  router.get('/kitchen/waste', requireAuth, (req: AuthenticatedRequest, res) => {
    const crewFilter = req.authUser!.role === 'crew' ? req.authUser!.id : null;
    const rows = db
      .prepare(
        `SELECT w.*, i.sku, i.name as item_name, u.code as unit_code, bu.code as base_unit_code,
                l.name as location_name, usr.full_name as created_by_name
         FROM waste_transactions w
         JOIN items i ON i.id = w.item_id
         JOIN units u ON u.id = w.unit_id
         JOIN units bu ON bu.id = i.base_unit_id
         JOIN storage_locations l ON l.id = w.location_id
         JOIN users usr ON usr.id = w.created_by
         WHERE (? IS NULL OR w.created_by = ?)
         ORDER BY w.id DESC`
      )
      .all(crewFilter, crewFilter);
    res.json({ waste: rows });
  });

  router.post('/kitchen/consume', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor', 'crew'), (req: AuthenticatedRequest, res) => {
    try {
      const { tx_date, location_id, item_id, unit_id, qty, notes } = req.body as {
        tx_date?: string;
        location_id?: number;
        item_id?: number;
        unit_id?: number;
        qty?: number;
        notes?: string;
      };
      const out = postKitchenConsumptionOrWasteTx(
        db,
        {
          mode: 'CONSUMPTION',
          txDate: tx_date ?? todayJakartaISO(),
          locationId: Number(location_id ?? 3),
          itemId: Number(item_id),
          unitId: Number(unit_id),
          qty: Number(qty),
          notes,
        },
        req.authUser!
      );
      res.status(201).json(out);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/kitchen/waste', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor', 'crew'), (req: AuthenticatedRequest, res) => {
    try {
      const { waste_date, location_id, item_id, unit_id, qty, reason, notes } = req.body as {
        waste_date?: string;
        location_id?: number;
        item_id?: number;
        unit_id?: number;
        qty?: number;
        reason?: WasteReason;
        notes?: string;
      };
      const out = postKitchenConsumptionOrWasteTx(
        db,
        {
          mode: 'WASTE',
          txDate: waste_date ?? todayJakartaISO(),
          locationId: Number(location_id ?? 3),
          itemId: Number(item_id),
          unitId: Number(unit_id),
          qty: Number(qty),
          reason: reason ?? 'OTHER',
          notes,
        },
        req.authUser!
      );
      res.status(201).json(out);
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== STOCK OPNAME (DAILY / WEEKLY / CRITICAL, BLIND COUNT) ====================
  router.get('/stocktakes', requireAuth, (req: AuthenticatedRequest, res) => {
    const sessions = db
      .prepare(
        `SELECT s.*, l.name as location_name, cu.full_name as created_by_name,
                su.full_name as submitted_by_name, au.full_name as approved_by_name
         FROM stocktake_sessions s
         JOIN storage_locations l ON l.id = s.location_id
         JOIN users cu ON cu.id = s.created_by
         LEFT JOIN users su ON su.id = s.submitted_by
         LEFT JOIN users au ON au.id = s.approved_by
         ORDER BY s.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    const lineStmt = db.prepare(
      `SELECT sl.*, i.sku, i.name as item_name, u.code as base_unit_code, i.is_critical, cb.full_name as counted_by_name
       FROM stocktake_lines sl
       JOIN items i ON i.id = sl.item_id
       JOIN units u ON u.id = i.base_unit_id
       LEFT JOIN users cb ON cb.id = sl.counted_by
       WHERE sl.session_id = ?
       ORDER BY i.sku`
    );

    const enriched = sessions.map((s) => {
      const lines = lineStmt.all(Number(s.id)) as Array<Record<string, unknown>>;
      // BLIND COUNT PROTECTION: Hide system_qty and variance while session is OPEN!
      const isBlindActive = Number(s.blind_count) === 1 && s.status === 'OPEN';
      const sanitizedLines = lines.map((ln) =>
        isBlindActive
          ? {
              ...ln,
              system_qty: null,
              variance_qty: null,
              variance_pct: null,
              zero_system_note: null,
            }
          : ln
      );
      return { ...s, lines: sanitizedLines };
    });

    res.json({ sessions: enriched });
  });

  router.post('/stocktakes/generate', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor'), (req: AuthenticatedRequest, res) => {
    try {
      const { so_type, so_date, location_id, notes, blind_count } = req.body as {
        so_type?: 'DAILY' | 'WEEKLY' | 'CRITICAL';
        so_date?: string;
        location_id?: number;
        notes?: string;
        blind_count?: boolean;
      };
      const type = so_type ?? 'DAILY';
      const locId = Number(location_id ?? 3);

      const items = db
        .prepare(
          `SELECT i.id, COALESCE(b.qty_on_hand, 0) as sys_qty
           FROM items i
           LEFT JOIN inventory_balances b ON b.item_id = i.id AND b.location_id = ?
           WHERE i.is_active = 1
             AND (
               (? = 'DAILY' AND i.so_frequency IN ('DAILY', 'CRITICAL'))
               OR (? = 'WEEKLY' AND i.so_frequency = 'WEEKLY')
               OR (? = 'CRITICAL' AND (i.is_critical = 1 OR i.so_frequency = 'CRITICAL'))
             )
           ORDER BY i.sku`
        )
        .all(locId, type, type, type) as Array<{ id: number; sys_qty: number }>;

      if (items.length === 0) {
        res.status(400).json({ error: `Tidak ada bahan aktif dengan jadwal ${type} SO.` });
        return;
      }

      db.exec('BEGIN IMMEDIATE');
      let sessionId = 0;
      try {
        const sessionNo = `SO-${type.slice(0, 3)}-${Date.now().toString().slice(-6)}`;
        const sRes = db
          .prepare(
            `INSERT INTO stocktake_sessions (session_no, so_type, so_date, location_id, status, blind_count, notes, created_by, is_demo)
             VALUES (?, ?, ?, ?, 'OPEN', ?, ?, ?, 0)`
          )
          .run(sessionNo, type, so_date ?? todayJakartaISO(), locId, blind_count === false ? 0 : 1, notes ?? null, req.authUser!.id);
        sessionId = Number(sRes.lastInsertRowid);

        const insLine = db.prepare(
          "INSERT INTO stocktake_lines (session_id, item_id, system_qty, line_status) VALUES (?, ?, ?, 'NOT_COUNTED')"
        );
        for (const it of items) {
          insLine.run(sessionId, it.id, it.sys_qty);
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
      res.status(201).json({ id: sessionId });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/stocktakes/:id/count', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor', 'crew'), (req: AuthenticatedRequest, res) => {
    try {
      const { counts, finalize } = req.body as {
        counts: Array<{ lineId: number; physicalQty: number; expiryDate?: string | null; notes?: string | null }>;
        finalize?: boolean;
      };
      const out = submitStocktakeCountTx(db, Number(req.params.id), counts ?? [], req.authUser!, Boolean(finalize));
      res.json(out);
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/stocktakes/:id/approve', requireAuth, requireRoles('super_admin', 'store_manager'), (req: AuthenticatedRequest, res) => {
    try {
      const sessionId = Number(req.params.id);
      const sess = db.prepare('SELECT * FROM stocktake_sessions WHERE id = ?').get(sessionId) as
        | { id: number; session_no: string; location_id: number; so_date: string; status: string }
        | undefined;
      if (!sess) {
        res.status(404).json({ error: 'Sesi SO tidak ditemukan.' });
        return;
      }
      if (sess.status !== 'SUBMITTED') {
        res.status(409).json({ error: 'Hanya sesi SO berstatus SUBMITTED yang dapat di-review/approve.' });
        return;
      }

      const { create_adjustments } = req.body as { create_adjustments?: boolean };

      db.exec('BEGIN IMMEDIATE');
      try {
        db.prepare(
          "UPDATE stocktake_sessions SET status = 'APPROVED', approved_by = ?, approved_at = datetime('now') WHERE id = ?"
        ).run(req.authUser!.id, sessionId);

        let adjCreated = 0;
        if (create_adjustments) {
          const varianceLines = db
            .prepare(
              `SELECT sl.*, COALESCE(b.qty_on_hand, 0) as current_qty, COALESCE(b.avg_unit_cost, 0) as unit_cost
               FROM stocktake_lines sl
               LEFT JOIN inventory_balances b ON b.item_id = sl.item_id AND b.location_id = ?
               WHERE sl.session_id = ? AND sl.variance_qty IS NOT NULL AND sl.variance_qty != 0`
            )
            .all(sess.location_id, sessionId) as Array<{
            item_id: number;
            variance_qty: number;
            current_qty: number;
            unit_cost: number;
          }>;

          for (const v of varianceLines) {
            const adjNo = `ADJ-${sess.session_no}-${v.item_id}`;
            const qtyAfter = Math.max(0, roundQty(v.current_qty + v.variance_qty));
            db.prepare(
              `INSERT OR IGNORE INTO stock_adjustments (
                adjustment_no, adjustment_date, location_id, item_id, reference_so_id,
                reason, qty_before, qty_change, qty_after, unit_cost, status, created_by, is_demo
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, 0)`
            ).run(
              adjNo,
              sess.so_date,
              sess.location_id,
              v.item_id,
              sessionId,
              `Selisih hasil ${sess.session_no}`,
              v.current_qty,
              v.variance_qty,
              qtyAfter,
              v.unit_cost,
              req.authUser!.id
            );
            adjCreated++;
          }
        }
        db.exec('COMMIT');
        res.json({ ok: true, adjustmentsCreated: adjCreated });
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== STOCK ADJUSTMENTS & APPROVAL ====================
  router.get('/adjustments', requireAuth, (req: AuthenticatedRequest, res) => {
    const crewFilter = req.authUser!.role === 'crew' ? req.authUser!.id : null;
    const rows = db
      .prepare(
        `SELECT a.*, i.sku, i.name as item_name, u.code as base_unit_code, l.name as location_name,
                s.session_no as reference_so_no, cu.full_name as created_by_name, au.full_name as approved_by_name
         FROM stock_adjustments a
         JOIN items i ON i.id = a.item_id
         JOIN units u ON u.id = i.base_unit_id
         JOIN storage_locations l ON l.id = a.location_id
         LEFT JOIN stocktake_sessions s ON s.id = a.reference_so_id
         JOIN users cu ON cu.id = a.created_by
         LEFT JOIN users au ON au.id = a.approved_by
         WHERE (? IS NULL OR a.created_by = ?)
         ORDER BY a.id DESC`
      )
      .all(crewFilter, crewFilter);
    res.json({ adjustments: rows });
  });

  router.post('/adjustments', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor'), (req: AuthenticatedRequest, res) => {
    try {
      const { adjustment_date, location_id, item_id, reference_so_id, investigation_ref, reason, qty_change } = req.body as {
        adjustment_date?: string;
        location_id?: number;
        item_id?: number;
        reference_so_id?: number | null;
        investigation_ref?: string;
        reason?: string;
        qty_change?: number;
      };
      if (!location_id || !item_id || !reason?.trim() || (!reference_so_id && !investigation_ref?.trim()) || !qty_change) {
        res.status(400).json({ error: 'Lokasi, item, alasan, referensi SO/investigasi, dan selisih kuantitas wajib diisi.' });
        return;
      }
      const bal = db
        .prepare('SELECT qty_on_hand, avg_unit_cost FROM inventory_balances WHERE item_id = ? AND location_id = ?')
        .get(Number(item_id), Number(location_id)) as { qty_on_hand: number; avg_unit_cost: number } | undefined;
      const qtyBefore = bal?.qty_on_hand ?? 0;
      const qtyAfter = roundQty(qtyBefore + Number(qty_change));
      if (qtyAfter < 0) {
        res.status(400).json({ error: `Adjustment menyebabkan stok negatif (${qtyAfter}).` });
        return;
      }
      const adjNo = `ADJ-${Date.now().toString().slice(-6)}`;
      const r = db
        .prepare(
          `INSERT INTO stock_adjustments (
            adjustment_no, adjustment_date, location_id, item_id, reference_so_id, investigation_ref,
            reason, qty_before, qty_change, qty_after, unit_cost, status, created_by, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, 0)`
        )
        .run(
          adjNo,
          adjustment_date ?? todayJakartaISO(),
          Number(location_id),
          Number(item_id),
          reference_so_id ?? null,
          investigation_ref?.trim() ?? null,
          reason.trim(),
          qtyBefore,
          roundQty(Number(qty_change)),
          qtyAfter,
          bal?.avg_unit_cost ?? 0,
          req.authUser!.id
        );
      res.status(201).json({ id: Number(r.lastInsertRowid), adjustment_no: adjNo });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/adjustments/:id/decision', requireAuth, requireRoles('super_admin', 'store_manager'), (req: AuthenticatedRequest, res) => {
    try {
      const { decision } = req.body as { decision?: 'APPROVED' | 'REJECTED' };
      if (decision !== 'APPROVED' && decision !== 'REJECTED') {
        res.status(400).json({ error: 'Keputusan harus APPROVED atau REJECTED.' });
        return;
      }
      const out = approveStockAdjustmentTx(db, Number(req.params.id), decision, req.authUser!);
      res.json(out);
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== CHICKEN ONHAND (SHIFT 1 & SHIFT 2 ISOLATED) ====================
  router.get('/chicken', requireAuth, (req: AuthenticatedRequest, res) => {
    const countDate = req.query.date ? String(req.query.date) : null;
    const rows = db
      .prepare(
        `SELECT c.*, COALESCE(c.operator_name, u.full_name) as counted_by_name
         FROM chicken_stock_counts c
         JOIN users u ON u.id = c.counted_by
         WHERE (? IS NULL OR c.count_date = ?)
         ORDER BY c.count_date DESC, c.shift ASC, c.chicken_type ASC, c.location ASC`
      )
      .all(countDate, countDate);
    res.json({ records: rows });
  });

  router.post('/chicken', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor', 'crew'), (req: AuthenticatedRequest, res) => {
    try {
      const {
        count_date,
        shift,
        location,
        chicken_type,
        physical_qty,
        arrival_qty,
        consumption_qty,
        waste_qty,
        operator_name,
        notes,
      } = req.body as {
        count_date?: string;
        shift?: 1 | 2;
        location?: ChickenLocation;
        chicken_type?: ChickenType;
        physical_qty?: number;
        arrival_qty?: number;
        consumption_qty?: number;
        waste_qty?: number;
        operator_name?: string;
        notes?: string;
      };

      if (!shift || ![1, 2].includes(Number(shift)) || !location || !chicken_type || physical_qty === undefined || physical_qty < 0) {
        res.status(400).json({ error: 'Tanggal, Shift (1/2), lokasi, jenis ayam, dan kuantitas fisik (>= 0) wajib diisi.' });
        return;
      }

      const dateVal = count_date ?? todayJakartaISO();
      const existing = db
        .prepare('SELECT id FROM chicken_stock_counts WHERE count_date = ? AND shift = ? AND location = ? AND chicken_type = ?')
        .get(dateVal, Number(shift), location, chicken_type) as { id: number } | undefined;

      if (existing) {
        res.status(409).json({
          error: `Pencatatan Shift ${shift} untuk ${chicken_type === 'AYAM_KECIL' ? 'Ayam Kecil' : 'Ayam Besar'} di ${location} tanggal ${dateVal} sudah ada dan tidak dapat ditimpa.`,
        });
        return;
      }

      const operatorVal = operator_name?.trim() || req.authUser!.full_name;
      const r = db
        .prepare(
          `INSERT INTO chicken_stock_counts (
            count_date, shift, location, chicken_type, physical_qty, arrival_qty,
            consumption_qty, waste_qty, notes, operator_name, counted_by, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
        )
        .run(
          dateVal,
          Number(shift),
          location,
          chicken_type,
          roundQty(Number(physical_qty)),
          roundQty(Number(arrival_qty ?? 0)),
          roundQty(Number(consumption_qty ?? 0)),
          roundQty(Number(waste_qty ?? 0)),
          notes ?? null,
          operatorVal,
          req.authUser!.id
        );

      db.prepare(
        'INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)'
      ).run(
        req.authUser!.id,
        req.authUser!.role,
        'LOG_CHICKEN_COUNT',
        'chicken_stock_counts',
        String(r.lastInsertRowid),
        JSON.stringify({ count_date: dateVal, shift, location, chicken_type, physical_qty, operator_name: operatorVal })
      );

      res.status(201).json({ id: Number(r.lastInsertRowid) });
    } catch (err) {
      handleError(res, err);
    }
  });

  router.post('/chicken/batch', requireAuth, requireRoles('super_admin', 'store_manager', 'supervisor', 'crew'), (req: AuthenticatedRequest, res) => {
    try {
      const {
        count_date,
        shift,
        operator_name,
        arrival_kecil,
        arrival_besar,
        waste_kecil,
        waste_besar,
        consumption_kecil,
        consumption_besar,
        notes,
        rows,
      } = req.body as {
        count_date?: string;
        shift?: 1 | 2;
        operator_name?: string;
        arrival_kecil?: number;
        arrival_besar?: number;
        waste_kecil?: number;
        waste_besar?: number;
        consumption_kecil?: number;
        consumption_besar?: number;
        notes?: string;
        rows?: Array<{ location: ChickenLocation; ayam_kecil: number; ayam_besar: number }>;
      };

      if (!shift || ![1, 2].includes(Number(shift)) || !Array.isArray(rows) || rows.length === 0) {
        res.status(400).json({ error: 'Tanggal, Shift (1/2), dan data per tempat penyimpanan wajib diisi.' });
        return;
      }

      const dateVal = count_date ?? todayJakartaISO();
      const operatorVal = operator_name?.trim() || req.authUser!.full_name;

      const existing = db
        .prepare('SELECT id FROM chicken_stock_counts WHERE count_date = ? AND shift = ? LIMIT 1')
        .get(dateVal, Number(shift)) as { id: number } | undefined;

      if (existing) {
        res.status(409).json({
          error: `Sheet Onhand Shift ${shift} untuk tanggal ${dateVal} sudah tercatat dan tidak dapat ditimpa.`,
        });
        return;
      }

      db.exec('BEGIN IMMEDIATE');
      try {
        const ins = db.prepare(
          `INSERT INTO chicken_stock_counts (
            count_date, shift, location, chicken_type, physical_qty, arrival_qty,
            consumption_qty, waste_qty, notes, operator_name, counted_by, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`
        );

        rows.forEach((row, idx) => {
          const kecil = Math.max(0, roundQty(Number(row.ayam_kecil ?? 0)));
          const besar = Math.max(0, roundQty(Number(row.ayam_besar ?? 0)));
          ins.run(
            dateVal,
            Number(shift),
            row.location,
            'AYAM_KECIL',
            kecil,
            idx === 0 ? Math.max(0, roundQty(Number(arrival_kecil ?? 0))) : 0,
            idx === 0 ? Math.max(0, roundQty(Number(consumption_kecil ?? 0))) : 0,
            idx === 0 ? Math.max(0, roundQty(Number(waste_kecil ?? 0))) : 0,
            notes ?? null,
            operatorVal,
            req.authUser!.id
          );
          ins.run(
            dateVal,
            Number(shift),
            row.location,
            'AYAM_BESAR',
            besar,
            idx === 0 ? Math.max(0, roundQty(Number(arrival_besar ?? 0))) : 0,
            idx === 0 ? Math.max(0, roundQty(Number(consumption_besar ?? 0))) : 0,
            idx === 0 ? Math.max(0, roundQty(Number(waste_besar ?? 0))) : 0,
            notes ?? null,
            operatorVal,
            req.authUser!.id
          );
        });

        db.prepare(
          'INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)'
        ).run(
          req.authUser!.id,
          req.authUser!.role,
          'LOG_CHICKEN_BATCH',
          'chicken_stock_counts',
          `${dateVal}:S${shift}`,
          JSON.stringify({ count_date: dateVal, shift, operator_name: operatorVal, rowsCount: rows.length })
        );

        db.exec('COMMIT');
        res.status(201).json({ ok: true });
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    } catch (err) {
      handleError(res, err);
    }
  });

  // ==================== DASHBOARD & ANALYTICS (REAL SQLITE QUERIES) ====================
  router.get('/dashboard', requireAuth, (req, res) => {
    const today = todayJakartaISO();
    const dateFrom = req.query.date_from ? String(req.query.date_from) : null;
    const dateTo = req.query.date_to ? String(req.query.date_to) : null;
    const locationId = req.query.location_id ? Number(req.query.location_id) : null;
    const categoryId = req.query.category_id ? Number(req.query.category_id) : null;
    const itemId = req.query.item_id ? Number(req.query.item_id) : null;

    const invValRow = db
      .prepare(
        `SELECT COALESCE(SUM(b.qty_on_hand * b.avg_unit_cost), 0) as total_val
         FROM inventory_balances b
         JOIN items i ON i.id = b.item_id
         WHERE (? IS NULL OR b.location_id = ?)
           AND (? IS NULL OR i.category_id = ?)
           AND (? IS NULL OR b.item_id = ?)`
      )
      .get(locationId, locationId, categoryId, categoryId, itemId, itemId) as { total_val: number };

    const totalItems = (db.prepare('SELECT COUNT(*) as cnt FROM items WHERE is_active = 1').get() as { cnt: number }).cnt;
    const lowStockList = db
      .prepare(
        `SELECT i.id, i.sku, i.name, i.min_stock, i.is_critical, u.code as base_unit_code,
                COALESCE(SUM(b.qty_on_hand), 0) as total_on_hand
         FROM items i
         JOIN units u ON u.id = i.base_unit_id
         LEFT JOIN inventory_balances b ON b.item_id = i.id AND (? IS NULL OR b.location_id = ?)
         WHERE i.is_active = 1
         GROUP BY i.id
         HAVING total_on_hand <= i.min_stock`
      )
      .all(locationId, locationId) as Array<Record<string, unknown>>;

    const criticalItemsCount = (
      db.prepare('SELECT COUNT(*) as cnt FROM items WHERE is_active = 1 AND is_critical = 1').get() as { cnt: number }
    ).cnt;
    const pendingSoCount = (
      db.prepare("SELECT COUNT(*) as cnt FROM stocktake_sessions WHERE status IN ('OPEN', 'SUBMITTED')").get() as { cnt: number }
    ).cnt;
    const pendingApprovalCount = (
      db.prepare("SELECT COUNT(*) as cnt FROM stock_adjustments WHERE status = 'PENDING'").get() as { cnt: number }
    ).cnt;

    const todayReceiving = (
      db
        .prepare("SELECT COALESCE(SUM(total_amount), 0) as total FROM stock_receipts WHERE status = 'POSTED' AND receipt_date = ?")
        .get(today) as { total: number }
    ).total;
    const todayTransferCount = (
      db
        .prepare(
          "SELECT COALESCE(SUM(qty_in), 0) as qty FROM stock_movements WHERE movement_type = 'TRANSFER_IN' AND transaction_date = ?"
        )
        .get(today) as { qty: number }
    ).qty;
    const todayWasteVal = (
      db
        .prepare("SELECT COALESCE(SUM(total_cost), 0) as total FROM waste_transactions WHERE status = 'POSTED' AND waste_date = ?")
        .get(today) as { total: number }
    ).total;
    const totalVarianceVal = (
      db
        .prepare(
          `SELECT COALESCE(SUM(ABS(sl.variance_qty) * COALESCE(b.avg_unit_cost, 0)), 0) as total
           FROM stocktake_lines sl
           JOIN stocktake_sessions s ON s.id = sl.session_id
           LEFT JOIN inventory_balances b ON b.item_id = sl.item_id AND b.location_id = s.location_id
           WHERE s.status IN ('SUBMITTED', 'APPROVED') AND sl.variance_qty IS NOT NULL`
        )
        .get() as { total: number }
    ).total;

    const valueByCategory = db
      .prepare(
        `SELECT c.name as category, COALESCE(SUM(b.qty_on_hand * b.avg_unit_cost), 0) as value
         FROM categories c
         LEFT JOIN items i ON i.category_id = c.id
         LEFT JOIN inventory_balances b ON b.item_id = i.id AND (? IS NULL OR b.location_id = ?)
         GROUP BY c.id
         HAVING value > 0
         ORDER BY value DESC`
      )
      .all(locationId, locationId);

    const movementTrend = db
      .prepare(
        `SELECT transaction_date as date,
                COALESCE(SUM(CASE WHEN movement_type = 'RECEIVING' THEN total_cost ELSE 0 END), 0) as receiving_val,
                COALESCE(SUM(CASE WHEN movement_type = 'TRANSFER_IN' THEN total_cost ELSE 0 END), 0) as transfer_val,
                COALESCE(SUM(CASE WHEN movement_type = 'WASTE' THEN total_cost ELSE 0 END), 0) as waste_val,
                COALESCE(SUM(qty_in), 0) as total_in,
                COALESCE(SUM(qty_out), 0) as total_out
         FROM stock_movements
         WHERE (? IS NULL OR transaction_date >= ?)
           AND (? IS NULL OR transaction_date <= ?)
         GROUP BY transaction_date
         ORDER BY transaction_date ASC
         LIMIT 14`
      )
      .all(dateFrom, dateFrom, dateTo, dateTo);

    const topVarianceItems = db
      .prepare(
        `SELECT i.sku, i.name as item_name, COALESCE(SUM(sl.variance_qty), 0) as variance_qty,
                COALESCE(SUM(ABS(sl.variance_qty) * COALESCE(b.avg_unit_cost, 0)), 0) as variance_value
         FROM stocktake_lines sl
         JOIN stocktake_sessions s ON s.id = sl.session_id
         JOIN items i ON i.id = sl.item_id
         LEFT JOIN inventory_balances b ON b.item_id = sl.item_id AND b.location_id = s.location_id
         WHERE s.status IN ('SUBMITTED', 'APPROVED') AND sl.variance_qty IS NOT NULL AND sl.variance_qty != 0
         GROUP BY i.id
         ORDER BY variance_value DESC
         LIMIT 10`
      )
      .all();

    const chickenTrend = db
      .prepare(
        `SELECT count_date as date, shift, chicken_type, COALESCE(SUM(physical_qty), 0) as total_qty
         FROM chicken_stock_counts
         GROUP BY count_date, shift, chicken_type
         ORDER BY count_date ASC, shift ASC
         LIMIT 24`
      )
      .all();

    const expiringBatches = db
      .prepare(
        `SELECT ib.id, i.sku, i.name as item_name, l.name as location_name, ib.batch_number, ib.expiry_date, ib.qty_remaining, u.code as base_unit_code
         FROM item_batches ib
         JOIN items i ON i.id = ib.item_id
         JOIN units u ON u.id = i.base_unit_id
         JOIN storage_locations l ON l.id = ib.location_id
         WHERE ib.qty_remaining > 0 AND ib.expiry_date IS NOT NULL
           AND ib.expiry_date <= date(?, '+7 days')
         ORDER BY ib.expiry_date ASC`
      )
      .all(today);

    res.json({
      kpis: {
        totalInventoryValue: invValRow.total_val,
        totalItems,
        lowStockCount: lowStockList.length,
        criticalItemsCount,
        pendingSoCount,
        pendingApprovalCount,
        todayReceiving,
        todayTransferQty: todayTransferCount,
        todayWasteValue: todayWasteVal,
        totalVarianceValue: totalVarianceVal,
      },
      charts: {
        valueByCategory,
        movementTrend,
        topVarianceItems,
        chickenTrend,
      },
      notifications: {
        lowStock: lowStockList,
        expiringOrExpired: expiringBatches,
        pendingSoCount,
        pendingApprovalCount,
      },
    });
  });

  // ==================== AUDIT LOGS & BACKUP PORTABILITY ====================
  router.get('/audit-logs', requireAuth, requireRoles('super_admin', 'store_manager', 'auditor'), (_req, res) => {
    const logs = db
      .prepare(
        `SELECT a.*, u.full_name as actor_name
         FROM audit_logs a
         LEFT JOIN users u ON u.id = a.actor_id
         ORDER BY a.id DESC
         LIMIT 200`
      )
      .all();
    res.json({ logs });
  });

  router.get('/backup/full', requireAuth, requireRoles('super_admin', 'store_manager', 'auditor'), (_req, res) => {
    res.json({
      exported_at: new Date().toISOString(),
      timezone: 'Asia/Jakarta',
      categories: db.prepare('SELECT * FROM categories').all(),
      units: db.prepare('SELECT * FROM units').all(),
      storage_locations: db.prepare('SELECT * FROM storage_locations').all(),
      suppliers: db.prepare('SELECT * FROM suppliers').all(),
      items: db.prepare('SELECT * FROM items').all(),
      inventory_balances: db.prepare('SELECT * FROM inventory_balances').all(),
      stock_movements: db.prepare('SELECT * FROM stock_movements ORDER BY id').all(),
      stock_receipts: db.prepare('SELECT * FROM stock_receipts').all(),
      stock_receipt_items: db.prepare('SELECT * FROM stock_receipt_items').all(),
      transfer_headers: db.prepare('SELECT * FROM transfer_headers').all(),
      transfer_items: db.prepare('SELECT * FROM transfer_items').all(),
      waste_transactions: db.prepare('SELECT * FROM waste_transactions').all(),
      stocktake_sessions: db.prepare('SELECT * FROM stocktake_sessions').all(),
      stocktake_lines: db.prepare('SELECT * FROM stocktake_lines').all(),
      stock_adjustments: db.prepare('SELECT * FROM stock_adjustments').all(),
      chicken_stock_counts: db.prepare('SELECT * FROM chicken_stock_counts').all(),
    });
  });

  return router;
}
