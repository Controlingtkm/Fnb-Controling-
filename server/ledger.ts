import { DatabaseSync } from 'node:sqlite';
import {
  addQty,
  computeLineSubtotal,
  computeMovingAverageCost,
  computeStockOpnameVariance,
  convertToBaseUnit,
  roundMoney,
  roundQty,
  subtractQty,
} from '../src/lib/inventoryMath';
import type { UserRole, WasteReason } from '../src/types/inventory';

export class LedgerError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export interface ActorContext {
  id: number;
  role: UserRole;
  full_name: string;
}

function logAudit(
  db: DatabaseSync,
  actor: ActorContext,
  action: string,
  entityType: string,
  entityId: string | number,
  details: Record<string, unknown>
) {
  db.prepare(
    'INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(actor.id, actor.role, action, entityType, String(entityId), JSON.stringify(details));
}

function getBalanceRow(db: DatabaseSync, itemId: number, locationId: number) {
  return db
    .prepare('SELECT id, qty_on_hand, avg_unit_cost FROM inventory_balances WHERE item_id = ? AND location_id = ?')
    .get(itemId, locationId) as { id: number; qty_on_hand: number; avg_unit_cost: number } | undefined;
}

function upsertBalance(
  db: DatabaseSync,
  itemId: number,
  locationId: number,
  newQty: number,
  newAvgCost: number
) {
  const safeQty = roundQty(newQty);
  if (safeQty < 0) {
    throw new LedgerError('Saldo stok tidak diperbolehkan bernilai negatif.', 400);
  }
  const safeCost = roundMoney(newAvgCost);
  const existing = getBalanceRow(db, itemId, locationId);
  if (existing) {
    db.prepare(
      "UPDATE inventory_balances SET qty_on_hand = ?, avg_unit_cost = ?, updated_at = datetime('now') WHERE id = ?"
    ).run(safeQty, safeCost, existing.id);
  } else {
    db.prepare(
      "INSERT INTO inventory_balances (item_id, location_id, qty_on_hand, avg_unit_cost, updated_at) VALUES (?, ?, ?, ?, datetime('now'))"
    ).run(itemId, locationId, safeQty, safeCost);
  }
}

export function postGoodsReceiptTx(
  db: DatabaseSync,
  receiptId: number,
  actor: ActorContext
): { receiptNo: string; totalAmount: number } {
  if (!['super_admin', 'store_manager', 'supervisor'].includes(actor.role)) {
    throw new LedgerError('Akses ditolak untuk posting penerimaan barang.', 403);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const hdr = db
      .prepare('SELECT * FROM stock_receipts WHERE id = ?')
      .get(receiptId) as
      | {
          id: number;
          receipt_no: string;
          destination_location_id: number;
          receipt_date: string;
          status: string;
          is_demo: number;
        }
      | undefined;

    if (!hdr) throw new LedgerError('Dokumen penerimaan tidak ditemukan.', 404);
    if (hdr.status !== 'DRAFT') {
      throw new LedgerError(`Double posting dicegah: dokumen sudah berstatus ${hdr.status}.`, 409);
    }

    const lines = db
      .prepare(
        `SELECT ri.*, i.name as item_name
         FROM stock_receipt_items ri
         JOIN items i ON i.id = ri.item_id
         WHERE ri.receipt_id = ?`
      )
      .all(receiptId) as Array<{
      id: number;
      item_id: number;
      item_name: string;
      unit_id: number;
      conversion_factor: number;
      qty: number;
      base_qty: number;
      unit_cost: number;
      subtotal: number;
      batch_number: string | null;
      expiry_date: string | null;
    }>;

    if (lines.length === 0) {
      throw new LedgerError('Minimal harus ada 1 item sebelum dokumen di-POST.', 400);
    }

    let totalAmount = 0;

    for (const line of lines) {
      const baseQty = convertToBaseUnit(line.qty, line.conversion_factor);
      const subtotal = computeLineSubtotal(line.qty, line.unit_cost);
      const baseUnitCost = roundMoney(subtotal / baseQty);
      totalAmount = roundMoney(totalAmount + subtotal);

      const currentBal = getBalanceRow(db, line.item_id, hdr.destination_location_id);
      const curQty = currentBal?.qty_on_hand ?? 0;
      const curCost = currentBal?.avg_unit_cost ?? baseUnitCost;
      const nextQty = addQty(curQty, baseQty);
      const nextCost = computeMovingAverageCost(curQty, curCost, baseQty, baseUnitCost);

      upsertBalance(db, line.item_id, hdr.destination_location_id, nextQty, nextCost);

      const batchNum = (line.batch_number?.trim() || `${hdr.receipt_no}-L${line.id}`).toUpperCase();
      const existingBatch = db
        .prepare('SELECT id, qty_remaining FROM item_batches WHERE item_id = ? AND location_id = ? AND batch_number = ?')
        .get(line.item_id, hdr.destination_location_id, batchNum) as { id: number; qty_remaining: number } | undefined;

      let batchId: number;
      if (existingBatch) {
        db.prepare('UPDATE item_batches SET qty_remaining = ?, expiry_date = COALESCE(?, expiry_date), unit_cost = ? WHERE id = ?').run(
          addQty(existingBatch.qty_remaining, baseQty),
          line.expiry_date,
          baseUnitCost,
          existingBatch.id
        );
        batchId = existingBatch.id;
      } else {
        const bRes = db
          .prepare(
            'INSERT INTO item_batches (item_id, location_id, batch_number, expiry_date, qty_remaining, unit_cost) VALUES (?, ?, ?, ?, ?, ?)'
          )
          .run(line.item_id, hdr.destination_location_id, batchNum, line.expiry_date, baseQty, baseUnitCost);
        batchId = Number(bRes.lastInsertRowid);
      }

      db.prepare(
        `INSERT INTO stock_movements (
          transaction_no, item_id, location_id, source_location_id, destination_location_id,
          batch_id, movement_type, qty_in, qty_out, balance_after, unit_cost, total_cost,
          reference_type, reference_id, reference_no, transaction_date, notes, created_by, is_demo
        ) VALUES (?, ?, ?, NULL, ?, ?, 'RECEIVING', ?, 0, ?, ?, ?, 'RECEIPT', ?, ?, ?, ?, ?, ?)`
      ).run(
        `${hdr.receipt_no}-L${line.id}`,
        line.item_id,
        hdr.destination_location_id,
        hdr.destination_location_id,
        batchId,
        baseQty,
        nextQty,
        baseUnitCost,
        subtotal,
        hdr.id,
        hdr.receipt_no,
        hdr.receipt_date,
        `Penerimaan barang (${line.item_name})`,
        actor.id,
        hdr.is_demo
      );
    }

    db.prepare(
      "UPDATE stock_receipts SET status = 'POSTED', total_amount = ?, posted_by = ?, posted_at = datetime('now') WHERE id = ?"
    ).run(totalAmount, actor.id, receiptId);

    logAudit(db, actor, 'POST_GOODS_RECEIPT', 'stock_receipts', receiptId, {
      receipt_no: hdr.receipt_no,
      total_amount: totalAmount,
    });

    db.exec('COMMIT');
    return { receiptNo: hdr.receipt_no, totalAmount };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function postTransferToKitchenTx(
  db: DatabaseSync,
  transferId: number,
  actor: ActorContext
): { transferNo: string } {
  if (!['super_admin', 'store_manager', 'supervisor'].includes(actor.role)) {
    throw new LedgerError('Akses ditolak untuk posting transfer bahan.', 403);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const hdr = db
      .prepare('SELECT * FROM transfer_headers WHERE id = ?')
      .get(transferId) as
      | {
          id: number;
          transfer_no: string;
          transfer_date: string;
          source_location_id: number;
          destination_location_id: number;
          status: string;
          is_demo: number;
        }
      | undefined;

    if (!hdr) throw new LedgerError('Dokumen transfer tidak ditemukan.', 404);
    if (hdr.status !== 'DRAFT') {
      throw new LedgerError(`Double posting dicegah: transfer sudah berstatus ${hdr.status}.`, 409);
    }
    if (hdr.source_location_id === hdr.destination_location_id) {
      throw new LedgerError('Lokasi asal dan tujuan tidak boleh sama.', 400);
    }

    const lines = db
      .prepare(
        `SELECT ti.*, i.name as item_name
         FROM transfer_items ti
         JOIN items i ON i.id = ti.item_id
         WHERE ti.transfer_id = ?`
      )
      .all(transferId) as Array<{
      id: number;
      item_id: number;
      item_name: string;
      conversion_factor: number;
      qty: number;
      base_qty: number;
    }>;

    if (lines.length === 0) {
      throw new LedgerError('Dokumen transfer minimal harus memiliki 1 item.', 400);
    }

    for (const line of lines) {
      const baseQty = convertToBaseUnit(line.qty, line.conversion_factor);
      const srcBal = getBalanceRow(db, line.item_id, hdr.source_location_id);
      const available = srcBal?.qty_on_hand ?? 0;

      if (available < baseQty) {
        throw new LedgerError(
          `Stok tidak mencukupi di lokasi sumber untuk '${line.item_name}' (tersedia ${available}, diminta ${baseQty}).`,
          400
        );
      }

      const unitCost = srcBal?.avg_unit_cost ?? 0;
      const totalCost = roundMoney(baseQty * unitCost);
      const nextSrcQty = subtractQty(available, baseQty);

      upsertBalance(db, line.item_id, hdr.source_location_id, nextSrcQty, unitCost);

      // Deduct source ledger entry
      db.prepare(
        `INSERT INTO stock_movements (
          transaction_no, item_id, location_id, source_location_id, destination_location_id,
          movement_type, qty_in, qty_out, balance_after, unit_cost, total_cost,
          reference_type, reference_id, reference_no, transaction_date, notes, created_by, is_demo
        ) VALUES (?, ?, ?, ?, ?, 'TRANSFER_OUT', 0, ?, ?, ?, ?, 'TRANSFER', ?, ?, ?, ?, ?, ?)`
      ).run(
        `${hdr.transfer_no}-OUT-${line.id}`,
        line.item_id,
        hdr.source_location_id,
        hdr.source_location_id,
        hdr.destination_location_id,
        baseQty,
        nextSrcQty,
        unitCost,
        totalCost,
        hdr.id,
        hdr.transfer_no,
        hdr.transfer_date,
        `Transfer keluar (${line.item_name})`,
        actor.id,
        hdr.is_demo
      );

      // Add destination ledger entry
      const dstBal = getBalanceRow(db, line.item_id, hdr.destination_location_id);
      const dstCurQty = dstBal?.qty_on_hand ?? 0;
      const dstCurCost = dstBal?.avg_unit_cost ?? unitCost;
      const nextDstQty = addQty(dstCurQty, baseQty);
      const nextDstCost = computeMovingAverageCost(dstCurQty, dstCurCost, baseQty, unitCost);

      upsertBalance(db, line.item_id, hdr.destination_location_id, nextDstQty, nextDstCost);

      db.prepare(
        `INSERT INTO stock_movements (
          transaction_no, item_id, location_id, source_location_id, destination_location_id,
          movement_type, qty_in, qty_out, balance_after, unit_cost, total_cost,
          reference_type, reference_id, reference_no, transaction_date, notes, created_by, is_demo
        ) VALUES (?, ?, ?, ?, ?, 'TRANSFER_IN', ?, 0, ?, ?, ?, 'TRANSFER', ?, ?, ?, ?, ?, ?)`
      ).run(
        `${hdr.transfer_no}-IN-${line.id}`,
        line.item_id,
        hdr.destination_location_id,
        hdr.source_location_id,
        hdr.destination_location_id,
        baseQty,
        nextDstQty,
        unitCost,
        totalCost,
        hdr.id,
        hdr.transfer_no,
        hdr.transfer_date,
        `Transfer masuk (${line.item_name})`,
        actor.id,
        hdr.is_demo
      );
    }

    db.prepare(
      "UPDATE transfer_headers SET status = 'POSTED', posted_by = ?, posted_at = datetime('now') WHERE id = ?"
    ).run(actor.id, transferId);

    logAudit(db, actor, 'POST_TRANSFER', 'transfer_headers', transferId, {
      transfer_no: hdr.transfer_no,
      line_count: lines.length,
    });

    db.exec('COMMIT');
    return { transferNo: hdr.transfer_no };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function postKitchenConsumptionOrWasteTx(
  db: DatabaseSync,
  params: {
    mode: 'CONSUMPTION' | 'WASTE';
    txDate: string;
    locationId: number;
    itemId: number;
    unitId: number;
    qty: number;
    reason?: WasteReason;
    notes?: string;
    isDemo?: number;
  },
  actor: ActorContext
): { refNo: string; baseQty: number; balanceAfter: number } {
  if (!['super_admin', 'store_manager', 'supervisor', 'crew'].includes(actor.role)) {
    throw new LedgerError('Akses ditolak: role Auditor hanya bersifat baca.', 403);
  }
  if (params.qty <= 0) {
    throw new LedgerError('Kuantitas harus lebih besar dari 0.', 400);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const item = db
      .prepare('SELECT id, name, base_unit_id, purchase_unit_id, purchase_to_base_factor FROM items WHERE id = ?')
      .get(params.itemId) as
      | {
          id: number;
          name: string;
          base_unit_id: number;
          purchase_unit_id: number;
          purchase_to_base_factor: number;
        }
      | undefined;
    if (!item) throw new LedgerError('Bahan tidak ditemukan.', 404);

    let factor = 1;
    if (params.unitId !== item.base_unit_id) {
      const conv = db
        .prepare('SELECT to_base_factor FROM item_conversions WHERE item_id = ? AND from_unit_id = ?')
        .get(params.itemId, params.unitId) as { to_base_factor: number } | undefined;
      if (conv) {
        factor = conv.to_base_factor;
      } else if (params.unitId === item.purchase_unit_id) {
        factor = item.purchase_to_base_factor;
      } else {
        throw new LedgerError('Konversi satuan untuk item ini tidak ditemukan.', 400);
      }
    }

    const baseQty = convertToBaseUnit(params.qty, factor);
    const bal = getBalanceRow(db, params.itemId, params.locationId);
    const available = bal?.qty_on_hand ?? 0;

    if (available < baseQty) {
      throw new LedgerError(
        `Stok di lokasi tidak mencukupi untuk '${item.name}' (tersedia ${available}, diminta ${baseQty}).`,
        400
      );
    }

    const unitCost = bal?.avg_unit_cost ?? 0;
    const totalCost = roundMoney(baseQty * unitCost);
    const nextQty = subtractQty(available, baseQty);

    upsertBalance(db, params.itemId, params.locationId, nextQty, unitCost);

    const prefix = params.mode === 'WASTE' ? 'WST' : 'CSM';
    const refNo = `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const isDemo = params.isDemo ?? 0;
    let refId: number | null = null;

    if (params.mode === 'WASTE') {
      const wRes = db
        .prepare(
          `INSERT INTO waste_transactions (
            waste_no, waste_date, location_id, item_id, unit_id, conversion_factor,
            qty, base_qty, unit_cost, total_cost, reason, notes, status, created_by, posted_at, is_demo
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'POSTED', ?, datetime('now'), ?)`
        )
        .run(
          refNo,
          params.txDate,
          params.locationId,
          params.itemId,
          params.unitId,
          factor,
          params.qty,
          baseQty,
          unitCost,
          totalCost,
          params.reason ?? 'OTHER',
          params.notes ?? null,
          actor.id,
          isDemo
        );
      refId = Number(wRes.lastInsertRowid);
    }

    db.prepare(
      `INSERT INTO stock_movements (
        transaction_no, item_id, location_id, source_location_id, destination_location_id,
        movement_type, qty_in, qty_out, balance_after, unit_cost, total_cost,
        reference_type, reference_id, reference_no, transaction_date, notes, created_by, is_demo
      ) VALUES (?, ?, ?, ?, NULL, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      refNo,
      params.itemId,
      params.locationId,
      params.locationId,
      params.mode,
      baseQty,
      nextQty,
      unitCost,
      totalCost,
      params.mode,
      refId,
      refNo,
      params.txDate,
      params.notes ?? (params.mode === 'WASTE' ? `Waste (${params.reason ?? 'OTHER'})` : 'Pemakaian dapur'),
      actor.id,
      isDemo
    );

    logAudit(db, actor, `POST_${params.mode}`, 'stock_movements', refNo, {
      item_id: params.itemId,
      location_id: params.locationId,
      base_qty: baseQty,
      balance_after: nextQty,
    });

    db.exec('COMMIT');
    return { refNo, baseQty, balanceAfter: nextQty };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function submitStocktakeCountTx(
  db: DatabaseSync,
  sessionId: number,
  counts: Array<{ lineId: number; physicalQty: number; expiryDate?: string | null; notes?: string | null }>,
  actor: ActorContext,
  finalizeSession = false
): { updated: number } {
  if (!['super_admin', 'store_manager', 'supervisor', 'crew'].includes(actor.role)) {
    throw new LedgerError('Auditor tidak dapat mengirim hasil hitung stock opname.', 403);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const sess = db
      .prepare('SELECT * FROM stocktake_sessions WHERE id = ?')
      .get(sessionId) as { id: number; session_no: string; status: string } | undefined;
    if (!sess) throw new LedgerError('Sesi Stock Opname tidak ditemukan.', 404);
    if (sess.status !== 'OPEN') {
      throw new LedgerError('Sesi Stock Opname sudah ditutup/disubmit dan tidak dapat diubah.', 409);
    }

    let updated = 0;
    for (const c of counts) {
      const line = db
        .prepare('SELECT id, system_qty FROM stocktake_lines WHERE id = ? AND session_id = ?')
        .get(c.lineId, sessionId) as { id: number; system_qty: number } | undefined;
      if (!line) continue;

      const variance = computeStockOpnameVariance(line.system_qty, c.physicalQty);
      db.prepare(
        `UPDATE stocktake_lines
         SET physical_qty = ?, variance_qty = ?, variance_pct = ?, zero_system_note = ?,
             line_status = ?, expiry_date = COALESCE(?, expiry_date), notes = ?,
             counted_by = ?, counted_at = datetime('now')
         WHERE id = ?`
      ).run(
        roundQty(c.physicalQty),
        variance.varianceQty,
        variance.variancePct,
        variance.zeroSystemNote,
        variance.status,
        c.expiryDate ?? null,
        c.notes ?? null,
        actor.id,
        line.id
      );

      db.prepare(
        'INSERT INTO stocktake_counts (line_id, counted_qty, expiry_date, notes, counted_by) VALUES (?, ?, ?, ?, ?)'
      ).run(line.id, roundQty(c.physicalQty), c.expiryDate ?? null, c.notes ?? null, actor.id);

      updated++;
    }

    if (finalizeSession) {
      db.prepare(
        "UPDATE stocktake_sessions SET status = 'SUBMITTED', submitted_by = ?, submitted_at = datetime('now') WHERE id = ?"
      ).run(actor.id, sessionId);
    }

    logAudit(db, actor, finalizeSession ? 'SUBMIT_STOCKTAKE' : 'SAVE_STOCKTAKE_COUNT', 'stocktake_sessions', sessionId, {
      session_no: sess.session_no,
      updated_lines: updated,
    });

    db.exec('COMMIT');
    return { updated };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function approveStockAdjustmentTx(
  db: DatabaseSync,
  adjustmentId: number,
  decision: 'APPROVED' | 'REJECTED',
  actor: ActorContext
): { status: string; balanceAfter?: number } {
  if (!['super_admin', 'store_manager'].includes(actor.role)) {
    throw new LedgerError('Hanya Store Manager atau Super Admin yang dapat melakukan approval adjustment.', 403);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const adj = db
      .prepare('SELECT * FROM stock_adjustments WHERE id = ?')
      .get(adjustmentId) as
      | {
          id: number;
          adjustment_no: string;
          adjustment_date: string;
          location_id: number;
          item_id: number;
          qty_change: number;
          reason: string;
          status: string;
          is_demo: number;
        }
      | undefined;

    if (!adj) throw new LedgerError('Dokumen adjustment tidak ditemukan.', 404);
    if (adj.status !== 'PENDING') {
      throw new LedgerError(`Adjustment sudah berstatus ${adj.status} dan tidak boleh diubah.`, 409);
    }

    if (decision === 'REJECTED') {
      db.prepare(
        "UPDATE stock_adjustments SET status = 'REJECTED', approved_by = ?, approved_at = datetime('now') WHERE id = ?"
      ).run(actor.id, adjustmentId);
      logAudit(db, actor, 'REJECT_ADJUSTMENT', 'stock_adjustments', adjustmentId, { adjustment_no: adj.adjustment_no });
      db.exec('COMMIT');
      return { status: 'REJECTED' };
    }

    const bal = getBalanceRow(db, adj.item_id, adj.location_id);
    const curQty = bal?.qty_on_hand ?? 0;
    const unitCost = bal?.avg_unit_cost ?? 0;
    const nextQty = addQty(curQty, adj.qty_change);

    if (nextQty < 0) {
      throw new LedgerError(`Approval ditolak: saldo akhir akan menjadi negatif (${nextQty}).`, 400);
    }

    upsertBalance(db, adj.item_id, adj.location_id, nextQty, unitCost);

    const qtyIn = adj.qty_change > 0 ? roundQty(adj.qty_change) : 0;
    const qtyOut = adj.qty_change < 0 ? roundQty(Math.abs(adj.qty_change)) : 0;
    const totalCost = roundMoney(Math.abs(adj.qty_change) * unitCost);

    db.prepare(
      `INSERT INTO stock_movements (
        transaction_no, item_id, location_id, movement_type, qty_in, qty_out,
        balance_after, unit_cost, total_cost, reference_type, reference_id, reference_no,
        transaction_date, notes, created_by, is_demo
      ) VALUES (?, ?, ?, 'STOCK_ADJUSTMENT', ?, ?, ?, ?, ?, 'ADJUSTMENT', ?, ?, ?, ?, ?, ?)`
    ).run(
      adj.adjustment_no,
      adj.item_id,
      adj.location_id,
      qtyIn,
      qtyOut,
      nextQty,
      unitCost,
      totalCost,
      adj.id,
      adj.adjustment_no,
      adj.adjustment_date,
      `Adjustment disetujui: ${adj.reason}`,
      actor.id,
      adj.is_demo
    );

    db.prepare(
      "UPDATE stock_adjustments SET status = 'APPROVED', qty_before = ?, qty_after = ?, approved_by = ?, approved_at = datetime('now') WHERE id = ?"
    ).run(curQty, nextQty, actor.id, adjustmentId);

    logAudit(db, actor, 'APPROVE_ADJUSTMENT', 'stock_adjustments', adjustmentId, {
      adjustment_no: adj.adjustment_no,
      qty_before: curQty,
      qty_after: nextQty,
    });

    db.exec('COMMIT');
    return { status: 'APPROVED', balanceAfter: nextQty };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function reverseMovementTx(
  db: DatabaseSync,
  movementId: number,
  reason: string,
  actor: ActorContext
): { reversalNo: string; balanceAfter: number } {
  if (!['super_admin', 'store_manager'].includes(actor.role)) {
    throw new LedgerError('Hanya Store Manager atau Super Admin yang berhak melakukan reversal.', 403);
  }
  if (!reason.trim()) {
    throw new LedgerError('Alasan reversal wajib diisi.', 400);
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const mov = db
      .prepare('SELECT * FROM stock_movements WHERE id = ?')
      .get(movementId) as
      | {
          id: number;
          transaction_no: string;
          item_id: number;
          location_id: number;
          movement_type: string;
          qty_in: number;
          qty_out: number;
          unit_cost: number;
          total_cost: number;
          transaction_date: string;
          is_demo: number;
        }
      | undefined;

    if (!mov) throw new LedgerError('Mutasi ledger tidak ditemukan.', 404);
    if (mov.movement_type === 'REVERSAL') {
      throw new LedgerError('Transaksi reversal tidak dapat di-reverse ulang.', 400);
    }

    const alreadyReversed = db
      .prepare('SELECT id FROM stock_movements WHERE reversed_movement_id = ?')
      .get(movementId);
    if (alreadyReversed) {
      throw new LedgerError('Transaksi ini sudah pernah di-reverse sebelumnya.', 409);
    }

    const bal = getBalanceRow(db, mov.item_id, mov.location_id);
    const curQty = bal?.qty_on_hand ?? 0;
    const curCost = bal?.avg_unit_cost ?? mov.unit_cost;

    const revIn = mov.qty_out;
    const revOut = mov.qty_in;
    const nextQty = subtractQty(addQty(curQty, revIn), revOut);

    if (nextQty < 0) {
      throw new LedgerError('Reversal gagal: stok saat ini tidak mencukupi untuk membatalkan mutasi masuk.', 400);
    }

    upsertBalance(db, mov.item_id, mov.location_id, nextQty, curCost);

    const reversalNo = `REV-${mov.transaction_no}-${Date.now().toString().slice(-4)}`;
    db.prepare(
      `INSERT INTO stock_movements (
        transaction_no, item_id, location_id, movement_type, qty_in, qty_out,
        balance_after, unit_cost, total_cost, reference_type, reference_id, reference_no,
        transaction_date, notes, reversed_movement_id, created_by, is_demo
      ) VALUES (?, ?, ?, 'REVERSAL', ?, ?, ?, ?, ?, 'REVERSAL', ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      reversalNo,
      mov.item_id,
      mov.location_id,
      revIn,
      revOut,
      nextQty,
      mov.unit_cost,
      mov.total_cost,
      mov.id,
      mov.transaction_no,
      mov.transaction_date,
      `Reversal atas ${mov.transaction_no}: ${reason.trim()}`,
      mov.id,
      actor.id,
      mov.is_demo
    );

    logAudit(db, actor, 'REVERSE_MOVEMENT', 'stock_movements', movementId, {
      original_tx: mov.transaction_no,
      reversal_no: reversalNo,
      reason: reason.trim(),
    });

    db.exec('COMMIT');
    return { reversalNo, balanceAfter: nextQty };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
