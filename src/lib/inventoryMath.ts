import type { SoLineStatus } from '../types/inventory';

const QTY_SCALE = 10000; // 4 decimal places precision (NUMERIC(18,4))
const MONEY_SCALE = 100; // 2 decimal places precision (NUMERIC(18,2))

export function roundQty(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error('Kuantitas tidak valid.');
  }
  return Math.round((value + Number.EPSILON) * QTY_SCALE) / QTY_SCALE;
}

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) {
    throw new Error('Nilai uang tidak valid.');
  }
  return Math.round((value + Number.EPSILON) * MONEY_SCALE) / MONEY_SCALE;
}

export function addQty(a: number, b: number): number {
  const scaled = Math.round(a * QTY_SCALE) + Math.round(b * QTY_SCALE);
  return scaled / QTY_SCALE;
}

export function subtractQty(a: number, b: number): number {
  const scaled = Math.round(a * QTY_SCALE) - Math.round(b * QTY_SCALE);
  return scaled / QTY_SCALE;
}

export function convertToBaseUnit(qty: number, conversionFactor: number): number {
  if (qty < 0) {
    throw new Error('Kuantitas tidak boleh negatif.');
  }
  if (conversionFactor <= 0) {
    throw new Error('Faktor konversi satuan harus lebih besar dari nol.');
  }
  return roundQty(qty * conversionFactor);
}

export function computeLineSubtotal(qty: number, unitCost: number): number {
  if (qty < 0 || unitCost < 0) {
    throw new Error('Kuantitas dan harga satuan tidak boleh negatif.');
  }
  return roundMoney(qty * unitCost);
}

export function computeMovingAverageCost(
  currentQty: number,
  currentAvgCost: number,
  incomingQty: number,
  incomingUnitCost: number
): number {
  if (incomingQty <= 0) {
    return roundMoney(currentAvgCost);
  }
  const effectiveCurrentQty = Math.max(0, currentQty);
  const totalQty = addQty(effectiveCurrentQty, incomingQty);
  if (totalQty <= 0) {
    return roundMoney(incomingUnitCost);
  }
  const totalValue =
    effectiveCurrentQty * currentAvgCost + incomingQty * incomingUnitCost;
  return roundMoney(totalValue / totalQty);
}

export interface StockOpnameVarianceResult {
  varianceQty: number | null;
  variancePct: number | null;
  status: SoLineStatus;
  zeroSystemNote: string | null;
}

export function computeStockOpnameVariance(
  systemQty: number,
  physicalQty: number | null,
  recountThresholdPct = 10
): StockOpnameVarianceResult {
  if (physicalQty === null || physicalQty === undefined || Number.isNaN(physicalQty)) {
    return {
      varianceQty: null,
      variancePct: null,
      status: 'NOT_COUNTED',
      zeroSystemNote: null,
    };
  }

  if (physicalQty < 0) {
    throw new Error('Stok fisik tidak boleh negatif.');
  }

  const sys = roundQty(systemQty);
  const phys = roundQty(physicalQty);
  const varianceQty = subtractQty(phys, sys);

  // Special handling when system stock = 0 (never divide by zero)
  if (sys === 0) {
    if (varianceQty === 0) {
      return {
        varianceQty: 0,
        variancePct: 0,
        status: 'MATCH',
        zeroSystemNote: 'Stok sistem dan fisik sama-sama 0',
      };
    }
    return {
      varianceQty,
      variancePct: null,
      status: varianceQty > 0 ? 'SURPLUS' : 'SHORTAGE',
      zeroSystemNote: 'Stok sistem 0 — persentase selisih tidak dihitung (N/A)',
    };
  }

  const variancePct = roundMoney((varianceQty / sys) * 100);
  if (varianceQty === 0) {
    return {
      varianceQty: 0,
      variancePct: 0,
      status: 'MATCH',
      zeroSystemNote: null,
    };
  }

  if (Math.abs(variancePct) >= recountThresholdPct) {
    return {
      varianceQty,
      variancePct,
      status: 'RECOUNT_REQUIRED',
      zeroSystemNote: null,
    };
  }

  return {
    varianceQty,
    variancePct,
    status: varianceQty > 0 ? 'SURPLUS' : 'SHORTAGE',
    zeroSystemNote: null,
  };
}

export function formatNumberID(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '-';
  }
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatCurrencyID(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return '-';
  }
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Math.round(value));
}

export function formatDateID(isoDateOrTimestamp: string | null | undefined): string {
  if (!isoDateOrTimestamp) return '-';
  // Handle YYYY-MM-DD directly to avoid UTC shift
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDateOrTimestamp)) {
    const [y, m, d] = isoDateOrTimestamp.split('-');
    return `${d}-${m}-${y}`;
  }
  const dt = new Date(isoDateOrTimestamp);
  if (Number.isNaN(dt.getTime())) return isoDateOrTimestamp;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(dt);
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  return `${d}-${m}-${y}`;
}

export function formatDateTimeID(isoTimestamp: string | null | undefined): string {
  if (!isoTimestamp) return '-';
  const dt = new Date(isoTimestamp);
  if (Number.isNaN(dt.getTime())) return isoTimestamp;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(dt);
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const h = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const min = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${d}-${m}-${y} ${h}:${min}`;
}

export function todayJakartaISO(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

export interface ColumnMapping {
  sku: string;
  name: string;
  category: string;
  baseUnit: string;
  purchaseUnit: string;
  conversionFactor: string;
  minStock: string;
  maxStock: string;
  soFrequency: string;
}

export interface ValidatedImportRow {
  rowNumber: number;
  sku: string;
  name: string;
  category: string;
  baseUnit: string;
  purchaseUnit: string;
  conversionFactor: number;
  minStock: number;
  maxStock: number;
  soFrequency: 'DAILY' | 'WEEKLY' | 'CRITICAL' | 'NONE';
  isDuplicateInFile: boolean;
  existsInMaster: boolean;
  errors: string[];
}

export function validateWeeklyImportRows(
  rawRows: Record<string, unknown>[],
  mapping: ColumnMapping,
  existingSkus: Set<string>,
  validUnitCodes: Set<string>
): ValidatedImportRow[] {
  const seenSkus = new Set<string>();
  const validFreq = new Set(['DAILY', 'WEEKLY', 'CRITICAL', 'NONE']);

  return rawRows.map((row, idx) => {
    const errors: string[] = [];
    const sku = String(row[mapping.sku] ?? '').trim().toUpperCase();
    const name = String(row[mapping.name] ?? '').trim();
    const category = String(row[mapping.category] ?? 'Dry Goods').trim() || 'Dry Goods';
    const baseUnit = String(row[mapping.baseUnit] ?? '').trim();
    const purchaseUnit = String(row[mapping.purchaseUnit] ?? baseUnit).trim() || baseUnit;
    const rawFactor = Number(row[mapping.conversionFactor] ?? 1);
    const rawMin = Number(row[mapping.minStock] ?? 0);
    const rawMax = Number(row[mapping.maxStock] ?? 0);
    const rawFreq = String(row[mapping.soFrequency] ?? 'WEEKLY').trim().toUpperCase();

    if (!sku) errors.push('SKU kosong');
    if (!name) errors.push('Nama bahan kosong');
    if (!baseUnit) {
      errors.push('Base unit kosong');
    } else if (![...validUnitCodes].some((u) => u.toLowerCase() === baseUnit.toLowerCase())) {
      errors.push(`Satuan dasar '${baseUnit}' belum terdaftar`);
    }

    if (!purchaseUnit) {
      errors.push('Satuan beli kosong');
    } else if (![...validUnitCodes].some((u) => u.toLowerCase() === purchaseUnit.toLowerCase())) {
      errors.push(`Satuan beli '${purchaseUnit}' belum terdaftar`);
    }

    if (!Number.isFinite(rawFactor) || rawFactor <= 0) {
      errors.push('Konversi harus > 0');
    }
    if (!Number.isFinite(rawMin) || rawMin < 0) {
      errors.push('Minimum stok tidak valid');
    }
    if (!Number.isFinite(rawMax) || rawMax < rawMin) {
      errors.push('Maksimum stok harus >= minimum stok');
    }

    const soFrequency = (validFreq.has(rawFreq) ? rawFreq : 'WEEKLY') as
      | 'DAILY'
      | 'WEEKLY'
      | 'CRITICAL'
      | 'NONE';

    const isDuplicateInFile = sku !== '' && seenSkus.has(sku);
    if (isDuplicateInFile) {
      errors.push(`Duplikat SKU '${sku}' di dalam file Excel`);
    }
    if (sku) {
      seenSkus.add(sku);
    }

    return {
      rowNumber: idx + 1,
      sku,
      name,
      category,
      baseUnit,
      purchaseUnit,
      conversionFactor: Number.isFinite(rawFactor) && rawFactor > 0 ? roundQty(rawFactor) : 1,
      minStock: Number.isFinite(rawMin) && rawMin >= 0 ? roundQty(rawMin) : 0,
      maxStock: Number.isFinite(rawMax) && rawMax >= 0 ? roundQty(rawMax) : 0,
      soFrequency,
      isDuplicateInFile,
      existsInMaster: sku !== '' && existingSkus.has(sku),
      errors,
    };
  });
}
