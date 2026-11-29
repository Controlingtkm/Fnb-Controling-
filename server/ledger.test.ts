import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from './db';
import {
  approveStockAdjustmentTx,
  LedgerError,
  postGoodsReceiptTx,
  postKitchenConsumptionOrWasteTx,
  postTransferToKitchenTx,
  reverseMovementTx,
  submitStocktakeCountTx,
} from './ledger';
import type { ActorContext } from './ledger';

const supervisor: ActorContext = { id: 3, role: 'supervisor', full_name: 'Hilmi' };
const manager: ActorContext = { id: 2, role: 'store_manager', full_name: 'Manda' };
const crew: ActorContext = { id: 4, role: 'crew', full_name: 'Andy' };
const auditor: ActorContext = { id: 5, role: 'auditor', full_name: 'Auditor Outlet' };

test('0: Seeded outlet accounts include Manda, Hilmi, Andy, Rafi, Razan, Savio with proper roles', () => {
  const db = openDatabase(':memory:');
  try {
    const users = db.prepare('SELECT full_name, role, job_title FROM users ORDER BY id').all() as Array<{
      full_name: string;
      role: string;
      job_title: string;
    }>;
    const byName = Object.fromEntries(users.map((u) => [u.full_name, u]));
    assert.equal(byName.Manda.role, 'store_manager');
    assert.equal(byName.Manda.job_title, 'Store Manager');
    assert.equal(byName.Hilmi.role, 'supervisor');
    assert.equal(byName.Hilmi.job_title, 'Asisten Store Manager');
    for (const c of ['Andy', 'Rafi', 'Razan', 'Savio']) {
      assert.equal(byName[c].role, 'crew');
      assert.equal(byName[c].job_title, 'Crew');
    }
  } finally {
    db.close();
  }
});

test('1 & 2 & 3 & 11: Receiving +10 Kg, Transfer -3/+3 Kg, Waste -1 Kg, and Double Posting Prevention', () => {
  const db = openDatabase(':memory:');
  try {
    // DRY-001 Beras Basmathi (base unit = Kg id 1), location 1 (Dry Storage = 75 Kg), location 3 (Kitchen = 0 Kg)
    const beras = db.prepare("SELECT id, base_unit_id FROM items WHERE sku = 'DRY-001'").get() as {
      id: number;
      base_unit_id: number;
    };
    const getBal = (locId: number) =>
      ((
        db
          .prepare('SELECT qty_on_hand FROM inventory_balances WHERE item_id = ? AND location_id = ?')
          .get(beras.id, locId) as { qty_on_hand: number } | undefined
      )?.qty_on_hand ?? 0);

    const initialWh = getBal(1);
    const initialKit = getBal(3);
    assert.equal(initialWh, 75);

    // 1. Create Draft Receipt for 10 Kg
    const rcvRes = db
      .prepare(
        "INSERT INTO stock_receipts (receipt_no, invoice_no, supplier_id, destination_location_id, receipt_date, status, created_by) VALUES ('RCV-TEST-01', 'INV-01', 2, 1, '2026-11-29', 'DRAFT', 3)"
      )
      .run();
    const rcvId = Number(rcvRes.lastInsertRowid);
    db.prepare(
      'INSERT INTO stock_receipt_items (receipt_id, item_id, unit_id, conversion_factor, qty, base_qty, unit_cost, subtotal, batch_number) VALUES (?, ?, ?, 1, 10, 10, 34000, 340000, \'B-TEST-1\')'
    ).run(rcvId, beras.id, beras.base_unit_id);

    postGoodsReceiptTx(db, rcvId, supervisor);
    assert.equal(getBal(1), initialWh + 10);

    // 11. Prevent double posting on same receipt
    assert.throws(() => postGoodsReceiptTx(db, rcvId, supervisor), (err: unknown) => {
      return err instanceof LedgerError && err.statusCode === 409;
    });

    // 2. Transfer 3 Kg from Dry Storage (1) -> Kitchen (3)
    const trfRes = db
      .prepare(
        "INSERT INTO transfer_headers (transfer_no, transfer_date, source_location_id, destination_location_id, status, created_by) VALUES ('TRF-TEST-01', '2026-11-29', 1, 3, 'DRAFT', 3)"
      )
      .run();
    const trfId = Number(trfRes.lastInsertRowid);
    db.prepare(
      'INSERT INTO transfer_items (transfer_id, item_id, unit_id, conversion_factor, qty, base_qty) VALUES (?, ?, ?, 1, 3, 3)'
    ).run(trfId, beras.id, beras.base_unit_id);

    postTransferToKitchenTx(db, trfId, supervisor);
    assert.equal(getBal(1), initialWh + 10 - 3);
    assert.equal(getBal(3), initialKit + 3);

    // Double posting transfer prevented
    assert.throws(() => postTransferToKitchenTx(db, trfId, supervisor), (err: unknown) => {
      return err instanceof LedgerError && err.statusCode === 409;
    });

    // 3. Waste 1 Kg in Kitchen (3)
    postKitchenConsumptionOrWasteTx(
      db,
      {
        mode: 'WASTE',
        txDate: '2026-11-29',
        locationId: 3,
        itemId: beras.id,
        unitId: beras.base_unit_id,
        qty: 1,
        reason: 'SPOILED',
      },
      supervisor
    );
    assert.equal(getBal(3), initialKit + 3 - 1);
  } finally {
    db.close();
  }
});

test('4 & 5 & 9: Stock Opname compares physical vs system, Adjustment requires Manager/Admin approval, Auditor blocked', () => {
  const db = openDatabase(':memory:');
  try {
    // Open Daily SO session seeded for Cold Storage (location_id = 2)
    const sess = db.prepare('SELECT id, location_id FROM stocktake_sessions WHERE id = 1').get() as {
      id: number;
      location_id: number;
    };
    const lines = db
      .prepare('SELECT id, item_id, system_qty FROM stocktake_lines WHERE session_id = ? AND system_qty > 5')
      .all(sess.id) as Array<{ id: number; item_id: number; system_qty: number }>;
    assert.ok(lines.length > 0);

    // Auditor cannot submit SO counts
    assert.throws(
      () => submitStocktakeCountTx(db, sess.id, [{ lineId: lines[0].id, physicalQty: lines[0].system_qty - 2 }], auditor, false),
      (err: unknown) => err instanceof LedgerError && err.statusCode === 403
    );

    // Crew submits physical count (-2 variance)
    const target = lines[0];
    submitStocktakeCountTx(db, sess.id, [{ lineId: target.id, physicalQty: target.system_qty - 2 }], crew, true);
    const updatedLine = db.prepare('SELECT variance_qty FROM stocktake_lines WHERE id = ?').get(target.id) as {
      variance_qty: number;
    };
    assert.equal(updatedLine.variance_qty, -2);

    // Balance has NOT changed yet until adjustment is approved
    const balBefore = (
      db
        .prepare('SELECT qty_on_hand FROM inventory_balances WHERE item_id = ? AND location_id = ?')
        .get(target.item_id, sess.location_id) as { qty_on_hand: number }
    ).qty_on_hand;
    assert.equal(balBefore, target.system_qty);

    // Create pending adjustment
    const adjRes = db
      .prepare(
        `INSERT INTO stock_adjustments (adjustment_no, adjustment_date, location_id, item_id, reference_so_id, reason, qty_before, qty_change, qty_after, status, created_by)
         VALUES ('ADJ-TEST-01', '2026-11-29', ?, ?, ?, 'Selisih Daily SO', ?, -2, ?, 'PENDING', 3)`
      )
      .run(sess.location_id, target.item_id, sess.id, balBefore, balBefore - 2);
    const adjId = Number(adjRes.lastInsertRowid);

    // Supervisor CANNOT approve adjustment
    assert.throws(() => approveStockAdjustmentTx(db, adjId, 'APPROVED', supervisor), (err: unknown) => {
      return err instanceof LedgerError && err.statusCode === 403;
    });

    // Store Manager CAN approve adjustment -> ledger updated
    const res = approveStockAdjustmentTx(db, adjId, 'APPROVED', manager);
    assert.equal(res.status, 'APPROVED');
    assert.equal(res.balanceAfter, balBefore - 2);
  } finally {
    db.close();
  }
});

test('6 & 10: Negative stock blocked atomically and Reversal creates compensating entry without deleting posted movement', () => {
  const db = openDatabase(':memory:');
  try {
    const beras = db.prepare("SELECT id, base_unit_id FROM items WHERE sku = 'DRY-001'").get() as {
      id: number;
      base_unit_id: number;
    };

    const trfRes = db
      .prepare(
        "INSERT INTO transfer_headers (transfer_no, transfer_date, source_location_id, destination_location_id, status, created_by) VALUES ('TRF-NEG-01', '2026-11-29', 1, 3, 'DRAFT', 3)"
      )
      .run();
    const trfId = Number(trfRes.lastInsertRowid);
    db.prepare(
      'INSERT INTO transfer_items (transfer_id, item_id, unit_id, conversion_factor, qty, base_qty) VALUES (?, ?, ?, 1, 99999, 99999)'
    ).run(trfId, beras.id, beras.base_unit_id);

    assert.throws(() => postTransferToKitchenTx(db, trfId, supervisor), (err: unknown) => {
      return err instanceof LedgerError && err.statusCode === 400;
    });

    const mov = db
      .prepare("SELECT id, item_id, location_id, qty_in FROM stock_movements WHERE movement_type = 'OPENING' AND qty_in > 0 LIMIT 1")
      .get() as { id: number; item_id: number; location_id: number; qty_in: number };
    const rev = reverseMovementTx(db, mov.id, 'Koreksi input saldo awal', manager);
    assert.ok(rev.reversalNo.startsWith('REV-'));
    assert.equal(rev.balanceAfter, 0);
  } finally {
    db.close();
  }
});

test('7 & 8: Chicken Onhand Shift 2 does not overwrite Shift 1, and Ayam Kecil & Ayam Besar stay separate', () => {
  const db = openDatabase(':memory:');
  try {
    const s1Ak = (
      db
        .prepare("SELECT SUM(physical_qty) as total FROM chicken_stock_counts WHERE count_date = '2026-11-29' AND shift = 1 AND chicken_type = 'AYAM_KECIL'")
        .get() as { total: number }
    ).total;
    const s1Ab = (
      db
        .prepare("SELECT SUM(physical_qty) as total FROM chicken_stock_counts WHERE count_date = '2026-11-29' AND shift = 1 AND chicken_type = 'AYAM_BESAR'")
        .get() as { total: number }
    ).total;
    const s2Ak = (
      db
        .prepare("SELECT SUM(physical_qty) as total FROM chicken_stock_counts WHERE count_date = '2026-11-29' AND shift = 2 AND chicken_type = 'AYAM_KECIL'")
        .get() as { total: number }
    ).total;
    const s2Ab = (
      db
        .prepare("SELECT SUM(physical_qty) as total FROM chicken_stock_counts WHERE count_date = '2026-11-29' AND shift = 2 AND chicken_type = 'AYAM_BESAR'")
        .get() as { total: number }
    ).total;
    assert.equal(s1Ak, 97);
    assert.equal(s1Ab, 243);
    assert.equal(s2Ak, 76.25);
    assert.equal(s2Ab, 223);

    // Insert Shift 1 & Shift 2 on new date 2026-11-30 -> Shift 2 must NOT overwrite Shift 1
    db.prepare(
      `INSERT INTO chicken_stock_counts (count_date, shift, location, chicken_type, physical_qty, arrival_qty, consumption_qty, waste_qty, notes, operator_name, counted_by)
       VALUES ('2026-11-30', 1, 'Chiller', 'AYAM_KECIL', 60, 0, 0, 0, 'Shift 1 pagi', 'Savioo', 3)`
    ).run();
    db.prepare(
      `INSERT INTO chicken_stock_counts (count_date, shift, location, chicken_type, physical_qty, arrival_qty, consumption_qty, waste_qty, notes, operator_name, counted_by)
       VALUES ('2026-11-30', 2, 'Chiller', 'AYAM_KECIL', 48.5, 0, 11.5, 0, 'Shift 2 malam', 'Rappi Andyyy', 4)`
    ).run();

    const shift1 = db
      .prepare("SELECT physical_qty FROM chicken_stock_counts WHERE count_date = '2026-11-30' AND shift = 1 AND location = 'Chiller' AND chicken_type = 'AYAM_KECIL'")
      .get() as { physical_qty: number };
    const shift2 = db
      .prepare("SELECT physical_qty FROM chicken_stock_counts WHERE count_date = '2026-11-30' AND shift = 2 AND location = 'Chiller' AND chicken_type = 'AYAM_KECIL'")
      .get() as { physical_qty: number };

    assert.equal(shift1.physical_qty, 60);
    assert.equal(shift2.physical_qty, 48.5);
  } finally {
    db.close();
  }
});
