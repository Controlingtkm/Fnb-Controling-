import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addQty,
  subtractQty,
  convertToBaseUnit,
  computeLineSubtotal,
  computeMovingAverageCost,
  computeStockOpnameVariance,
  formatDateID,
  formatNumberID,
  validateWeeklyImportRows,
} from './inventoryMath';

test('fixed-point decimal arithmetic prevents float drift', () => {
  assert.equal(addQty(0.1, 0.2), 0.3);
  assert.equal(subtractQty(10, 3), 7);
  assert.equal(subtractQty(7, 1.25), 5.75);
});

test('unit conversion converts purchase unit to base unit accurately', () => {
  // 1 Kg = 1000 Gram
  assert.equal(convertToBaseUnit(2.5, 1000), 2500);
  // 10 Kg base unit = 10
  assert.equal(convertToBaseUnit(10, 1), 10);
  assert.throws(() => convertToBaseUnit(-1, 1));
  assert.throws(() => convertToBaseUnit(5, 0));
});

test('receiving subtotal & moving average cost calculation', () => {
  assert.equal(computeLineSubtotal(10, 45500), 455000);
  // Existing 10 Kg @ 40,000 + Incoming 10 Kg @ 50,000 => 45,000
  assert.equal(computeMovingAverageCost(10, 40000, 10, 50000), 45000);
});

test('stock opname variance handles normal, zero-system-stock, and recount threshold', () => {
  const match = computeStockOpnameVariance(10, 10);
  assert.equal(match.varianceQty, 0);
  assert.equal(match.variancePct, 0);
  assert.equal(match.status, 'MATCH');

  const shortage = computeStockOpnameVariance(100, 95);
  assert.equal(shortage.varianceQty, -5);
  assert.equal(shortage.variancePct, -5);
  assert.equal(shortage.status, 'SHORTAGE');

  const recount = computeStockOpnameVariance(10, 8); // -20% >= 10% threshold
  assert.equal(recount.varianceQty, -2);
  assert.equal(recount.variancePct, -20);
  assert.equal(recount.status, 'RECOUNT_REQUIRED');

  // Zero system stock must NEVER divide by zero (Infinity/NaN)
  const zeroSys = computeStockOpnameVariance(0, 3.5);
  assert.equal(zeroSys.varianceQty, 3.5);
  assert.equal(zeroSys.variancePct, null);
  assert.equal(zeroSys.status, 'SURPLUS');
  assert.ok(zeroSys.zeroSystemNote?.includes('0'));

  const notCounted = computeStockOpnameVariance(12, null);
  assert.equal(notCounted.status, 'NOT_COUNTED');
  assert.equal(notCounted.varianceQty, null);
});

test('Indonesian formatting produces DD-MM-YYYY and Indonesian decimals', () => {
  assert.equal(formatDateID('2026-11-29'), '29-11-2026');
  assert.equal(formatNumberID(1250.5, 2), '1.250,5');
});

test('Weekly SO Excel import validator catches duplicates and unknown units', () => {
  const rows = [
    { SKU: 'ING-001', Nama: 'Beras', Kategori: 'Dry Goods', SatuanDasar: 'Kg', SatuanBeli: 'Kg', Konversi: 1, Min: 5, Max: 50, Jadwal: 'WEEKLY' },
    { SKU: 'ING-001', Nama: 'Beras Duplikat', Kategori: 'Dry Goods', SatuanDasar: 'Kg', SatuanBeli: 'Kg', Konversi: 1, Min: 5, Max: 50, Jadwal: 'WEEKLY' },
    { SKU: 'ING-002', Nama: 'Kecap', Kategori: 'Seasoning', SatuanDasar: 'GalonAneh', SatuanBeli: 'Botol', Konversi: 1, Min: 2, Max: 10, Jadwal: 'DAILY' },
  ];
  const result = validateWeeklyImportRows(
    rows,
    {
      sku: 'SKU',
      name: 'Nama',
      category: 'Kategori',
      baseUnit: 'SatuanDasar',
      purchaseUnit: 'SatuanBeli',
      conversionFactor: 'Konversi',
      minStock: 'Min',
      maxStock: 'Max',
      soFrequency: 'Jadwal',
    },
    new Set(['ING-001']),
    new Set(['Kg', 'Gram', 'Botol', 'Liter'])
  );

  assert.equal(result[0].existsInMaster, true);
  assert.equal(result[0].errors.length, 0);
  assert.equal(result[1].isDuplicateInFile, true);
  assert.ok(result[1].errors.some((e) => e.includes('Duplikat')));
  assert.ok(result[2].errors.some((e) => e.includes('belum terdaftar')));
});
