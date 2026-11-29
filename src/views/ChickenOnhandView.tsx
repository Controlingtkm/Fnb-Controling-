import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, FileText, PlusCircle } from 'lucide-react';
import { api } from '../lib/api';
import { exportRowsToPdf, exportRowsToXlsx } from '../lib/exportUtils';
import { formatDateID, formatNumberID, roundQty, todayJakartaISO } from '../lib/inventoryMath';
import type { ChickenLocation, ChickenStockCount, ChickenType, UserRole } from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Label, Select } from '../components/ui/input';

interface ChickenOnhandViewProps {
  userRole: UserRole;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const CHICKEN_LOCATIONS: ChickenLocation[] = [
  'Freezer 1',
  'Freezer 2',
  'Chiller',
  'Thawing',
  'Tiang',
  'Potongan',
];

type BatchGridState = Record<ChickenLocation, { kecil: string; besar: string }>;

function createEmptyGrid(): BatchGridState {
  return {
    'Freezer 1': { kecil: '0', besar: '0' },
    'Freezer 2': { kecil: '0', besar: '0' },
    Chiller: { kecil: '0', besar: '0' },
    Thawing: { kecil: '0', besar: '0' },
    Tiang: { kecil: '0', besar: '0' },
    Potongan: { kecil: '0', besar: '0' },
  };
}

export function ChickenOnhandView({ userRole, onToast }: ChickenOnhandViewProps) {
  const canSubmit = userRole !== 'auditor';

  const [allRecords, setAllRecords] = useState<ChickenStockCount[]>([]);
  const [selectedDate, setSelectedDate] = useState('');
  const [initialized, setInitialized] = useState(false);

  // Batch Shift Sheet input state
  const [formDate, setFormDate] = useState(todayJakartaISO());
  const [formShift, setFormShift] = useState<1 | 2>(1);
  const [operatorName, setOperatorName] = useState('');
  const [arrivalKecil, setArrivalKecil] = useState('0');
  const [arrivalBesar, setArrivalBesar] = useState('0');
  const [wasteKecil, setWasteKecil] = useState('0');
  const [wasteBesar, setWasteBesar] = useState('0');
  const [notes, setNotes] = useState('');
  const [grid, setGrid] = useState<BatchGridState>(createEmptyGrid);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async (preferredDate?: string) => {
    const res = await api.getChickenCounts();
    setAllRecords(res.records);

    const uniqueDates = [...new Set(res.records.map((r) => r.count_date))].sort((a, b) => b.localeCompare(a));
    if (preferredDate) {
      setSelectedDate(preferredDate);
    } else if (!initialized) {
      setInitialized(true);
      const today = todayJakartaISO();
      setSelectedDate(uniqueDates.includes(today) ? today : (uniqueDates[0] ?? today));
    }
  }, [initialized]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const availableDates = useMemo(
    () => [...new Set(allRecords.map((r) => r.count_date))].sort((a, b) => b.localeCompare(a)),
    [allRecords]
  );

  const activeRecords = useMemo(
    () => allRecords.filter((r) => r.count_date === selectedDate),
    [allRecords, selectedDate]
  );

  // Lookup helper for matrix cells
  const getQty = (shift: 1 | 2, loc: ChickenLocation, type: ChickenType): number => {
    const row = activeRecords.find((r) => r.shift === shift && r.location === loc && r.chicken_type === type);
    return row ? row.physical_qty : 0;
  };

  const hasShiftData = (shift: 1 | 2): boolean => activeRecords.some((r) => r.shift === shift);

  const getOperatorName = (shift: 1 | 2): string => {
    const row = activeRecords.find((r) => r.shift === shift && (r.operator_name || r.counted_by_name));
    return row?.operator_name || row?.counted_by_name || '-';
  };

  const sumShiftField = (shift: 1 | 2, type: ChickenType, field: 'physical_qty' | 'arrival_qty' | 'waste_qty' | 'consumption_qty') =>
    roundQty(
      activeRecords
        .filter((r) => r.shift === shift && r.chicken_type === type)
        .reduce((acc, r) => acc + Number(r[field] ?? 0), 0)
    );

  const s1KecilTotal = sumShiftField(1, 'AYAM_KECIL', 'physical_qty');
  const s1BesarTotal = sumShiftField(1, 'AYAM_BESAR', 'physical_qty');
  const s2KecilTotal = sumShiftField(2, 'AYAM_KECIL', 'physical_qty');
  const s2BesarTotal = sumShiftField(2, 'AYAM_BESAR', 'physical_qty');

  const s1KecilArr = sumShiftField(1, 'AYAM_KECIL', 'arrival_qty');
  const s1BesarArr = sumShiftField(1, 'AYAM_BESAR', 'arrival_qty');
  const s2KecilArr = sumShiftField(2, 'AYAM_KECIL', 'arrival_qty');
  const s2BesarArr = sumShiftField(2, 'AYAM_BESAR', 'arrival_qty');

  const s1KecilWaste = sumShiftField(1, 'AYAM_KECIL', 'waste_qty');
  const s1BesarWaste = sumShiftField(1, 'AYAM_BESAR', 'waste_qty');
  const s2KecilWaste = sumShiftField(2, 'AYAM_KECIL', 'waste_qty');
  const s2BesarWaste = sumShiftField(2, 'AYAM_BESAR', 'waste_qty');

  const s1Op = getOperatorName(1);
  const s2Op = getOperatorName(2);

  // Pemakaian aktual: Shift 1 + Kedatangan Shift 2 - Waste Shift 2 - Shift 2 (if both shifts exist), else logged consumption
  const pemakaianKecil = hasShiftData(1) && hasShiftData(2)
    ? roundQty(s1KecilTotal + s2KecilArr - s2KecilWaste - s2KecilTotal)
    : roundQty(sumShiftField(1, 'AYAM_KECIL', 'consumption_qty') + sumShiftField(2, 'AYAM_KECIL', 'consumption_qty'));

  const pemakaianBesar = hasShiftData(1) && hasShiftData(2)
    ? roundQty(s1BesarTotal + s2BesarArr - s2BesarWaste - s2BesarTotal)
    : roundQty(sumShiftField(1, 'AYAM_BESAR', 'consumption_qty') + sumShiftField(2, 'AYAM_BESAR', 'consumption_qty'));

  // Live totals inside the batch input grid
  const draftTotalKecil = roundQty(
    CHICKEN_LOCATIONS.reduce((acc, loc) => acc + (Number(grid[loc].kecil) || 0), 0)
  );
  const draftTotalBesar = roundQty(
    CHICKEN_LOCATIONS.reduce((acc, loc) => acc + (Number(grid[loc].besar) || 0), 0)
  );

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await api.createChickenBatch({
        count_date: formDate,
        shift: formShift,
        operator_name: operatorName,
        arrival_kecil: Number(arrivalKecil) || 0,
        arrival_besar: Number(arrivalBesar) || 0,
        waste_kecil: Number(wasteKecil) || 0,
        waste_besar: Number(wasteBesar) || 0,
        notes,
        rows: CHICKEN_LOCATIONS.map((loc) => ({
          location: loc,
          ayam_kecil: Number(grid[loc].kecil) || 0,
          ayam_besar: Number(grid[loc].besar) || 0,
        })),
      });
      setGrid(createEmptyGrid());
      setArrivalKecil('0');
      setArrivalBesar('0');
      setWasteKecil('0');
      setWasteBesar('0');
      setNotes('');
      await loadData(formDate);
      onToast(`Sheet Onhand Ayam Shift ${formShift} (${formatDateID(formDate)}) berhasil disimpan terpisah.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menyimpan sheet onhand ayam', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const matrixExportHeaders = [
    'No',
    'Tempat',
    `Shift 1 (${s1Op}) - Ayam Kecil`,
    `Shift 1 (${s1Op}) - Ayam Besar`,
    `Shift 2 (${s2Op}) - Ayam Kecil`,
    `Shift 2 (${s2Op}) - Ayam Besar`,
  ];

  const matrixExportRows: Array<Array<string | number>> = [
    ...CHICKEN_LOCATIONS.map((loc, idx) => [
      idx + 1,
      loc,
      formatNumberID(getQty(1, loc, 'AYAM_KECIL')),
      formatNumberID(getQty(1, loc, 'AYAM_BESAR')),
      formatNumberID(getQty(2, loc, 'AYAM_KECIL')),
      formatNumberID(getQty(2, loc, 'AYAM_BESAR')),
    ]),
    [
      '',
      'Kedatangan',
      formatNumberID(s1KecilArr),
      formatNumberID(s1BesarArr),
      formatNumberID(s2KecilArr),
      formatNumberID(s2BesarArr),
    ],
    [
      '',
      'Waste',
      formatNumberID(s1KecilWaste),
      formatNumberID(s1BesarWaste),
      formatNumberID(s2KecilWaste),
      formatNumberID(s2BesarWaste),
    ],
    [
      '',
      'TOTAL',
      formatNumberID(s1KecilTotal),
      formatNumberID(s1BesarTotal),
      formatNumberID(s2KecilTotal),
      formatNumberID(s2BesarTotal),
    ],
    [
      '',
      'Pemakaian Aktual',
      '-',
      '-',
      formatNumberID(pemakaianKecil),
      formatNumberID(pemakaianBesar),
    ],
  ];

  const renderQtyCell = (val: number) =>
    val === 0 ? (
      <span className="text-slate-300">-</span>
    ) : (
      <span className="font-mono tabular-nums font-semibold text-slate-900">{formatNumberID(val)}</span>
    );

  return (
    <div className="space-y-6">
      {/* 4 KPI Summary Cards: Shift 1 vs Shift 2, Ayam Kecil vs Ayam Besar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Shift 1 · Ayam Kecil</span>
              <span className="font-medium text-slate-700">{s1Op}</span>
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatNumberID(s1KecilTotal)} ekor
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Tanggal {formatDateID(selectedDate)} · Datang {formatNumberID(s1KecilArr)} · Waste {formatNumberID(s1KecilWaste)}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Shift 1 · Ayam Besar</span>
              <span className="font-medium text-slate-700">{s1Op}</span>
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatNumberID(s1BesarTotal)} ekor
            </div>
            <div className="mt-1 text-[11px] text-slate-500">
              Tanggal {formatDateID(selectedDate)} · Datang {formatNumberID(s1BesarArr)} · Waste {formatNumberID(s1BesarWaste)}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="text-blue-700 font-medium">Shift 2 · Ayam Kecil</span>
              <span className="font-medium text-slate-700">{s2Op}</span>
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatNumberID(s2KecilTotal)} ekor
            </div>
            <div className="mt-1 text-[11px] text-slate-500 font-mono">
              Pemakaian aktual: {formatNumberID(pemakaianKecil)} ekor
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span className="text-blue-700 font-medium">Shift 2 · Ayam Besar</span>
              <span className="font-medium text-slate-700">{s2Op}</span>
            </div>
            <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900">
              {formatNumberID(s2BesarTotal)} ekor
            </div>
            <div className="mt-1 text-[11px] text-slate-500 font-mono">
              Pemakaian aktual: {formatNumberID(pemakaianBesar)} ekor
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Main Dedicated Matrix: Onhand Ayam Actual */}
      <Card className="overflow-hidden">
        <CardHeader className="bg-slate-900 text-white border-b border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <CardTitle className="text-white text-base">Onhand Ayam Actual</CardTitle>
            <CardDescription className="text-slate-300">
              Tanggal {formatDateID(selectedDate)} · Shift 1 ({s1Op}) &amp; Shift 2 ({s2Op}) tersimpan terpisah
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Filter tanggal Onhand Ayam"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="w-38 bg-white border-slate-200 text-slate-900 text-xs h-9"
            />
            <Button
              size="sm"
              variant="outline"
              className="bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700"
              onClick={() =>
                exportRowsToXlsx(
                  `Onhand_Ayam_Actual_${selectedDate}.xlsx`,
                  'Onhand Ayam Actual',
                  matrixExportHeaders,
                  matrixExportRows
                )
              }
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Export XLSX</span>
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                exportRowsToPdf(
                  `Onhand_Ayam_Actual_${selectedDate}.pdf`,
                  'Onhand Ayam Actual',
                  `Tanggal: ${formatDateID(selectedDate)} · Shift 1: ${s1Op} · Shift 2: ${s2Op}`,
                  matrixExportHeaders,
                  matrixExportRows
                )
              }
            >
              <FileText className="h-4 w-4" />
              <span>Export PDF</span>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200 text-slate-700">
                  <th rowSpan={2} className="py-2.5 px-3 text-center font-semibold border-r border-slate-200 w-10">
                    No
                  </th>
                  <th rowSpan={2} className="py-2.5 px-4 text-left font-semibold border-r border-slate-200 min-w-[110px]">
                    Tempat
                  </th>
                  <th colSpan={2} className="py-2 px-4 text-center font-semibold border-r border-slate-200 bg-slate-100/80">
                    Shift 1 · <span className="text-slate-900">Nama: {s1Op}</span>
                  </th>
                  <th colSpan={2} className="py-2 px-4 text-center font-semibold bg-blue-50/70 text-blue-950">
                    Shift 2 · <span className="text-blue-700">Nama: {s2Op}</span>
                  </th>
                </tr>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <th className="py-2 px-4 text-right font-semibold border-r border-slate-200 w-32">Ayam Kecil</th>
                  <th className="py-2 px-4 text-right font-semibold border-r border-slate-200 w-32">Ayam Besar</th>
                  <th className="py-2 px-4 text-right font-semibold border-r border-slate-200 bg-blue-50/30 w-32">Ayam Kecil</th>
                  <th className="py-2 px-4 text-right font-semibold bg-blue-50/30 w-32">Ayam Besar</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {CHICKEN_LOCATIONS.map((loc, idx) => (
                  <tr key={loc} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-4 text-center font-mono text-slate-400 border-r border-slate-100">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-4 font-semibold text-slate-900 border-r border-slate-100">{loc}</td>
                    <td className="py-2.5 px-4 text-right border-r border-slate-100">
                      {renderQtyCell(getQty(1, loc, 'AYAM_KECIL'))}
                    </td>
                    <td className="py-2.5 px-4 text-right border-r border-slate-100">
                      {renderQtyCell(getQty(1, loc, 'AYAM_BESAR'))}
                    </td>
                    <td className="py-2.5 px-4 text-right border-r border-slate-100 bg-blue-50/15">
                      {renderQtyCell(getQty(2, loc, 'AYAM_KECIL'))}
                    </td>
                    <td className="py-2.5 px-4 text-right bg-blue-50/15">
                      {renderQtyCell(getQty(2, loc, 'AYAM_BESAR'))}
                    </td>
                  </tr>
                ))}

                {/* Kedatangan Row */}
                <tr className="bg-slate-50/60 border-t border-slate-200">
                  <td className="py-2 px-4 border-r border-slate-200" />
                  <td className="py-2 px-4 font-semibold text-slate-700 border-r border-slate-200">Kedatangan</td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 border-r border-slate-200">
                    {s1KecilArr > 0 ? formatNumberID(s1KecilArr) : '-'}
                  </td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 border-r border-slate-200">
                    {s1BesarArr > 0 ? formatNumberID(s1BesarArr) : '-'}
                  </td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600 border-r border-slate-200">
                    {s2KecilArr > 0 ? formatNumberID(s2KecilArr) : '-'}
                  </td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-slate-600">
                    {s2BesarArr > 0 ? formatNumberID(s2BesarArr) : '-'}
                  </td>
                </tr>

                {/* Waste Row */}
                <tr className="bg-slate-50/60">
                  <td className="py-2 px-4 border-r border-slate-200" />
                  <td className="py-2 px-4 font-semibold text-slate-700 border-r border-slate-200">Waste</td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-red-600 border-r border-slate-200">
                    {s1KecilWaste > 0 ? formatNumberID(s1KecilWaste) : '-'}
                  </td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-red-600 border-r border-slate-200">
                    {s1BesarWaste > 0 ? formatNumberID(s1BesarWaste) : '-'}
                  </td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-red-600 border-r border-slate-200">
                    {s2KecilWaste > 0 ? formatNumberID(s2KecilWaste) : '-'}
                  </td>
                  <td className="py-2 px-4 text-right font-mono tabular-nums text-red-600">
                    {s2BesarWaste > 0 ? formatNumberID(s2BesarWaste) : '-'}
                  </td>
                </tr>

                {/* TOTAL Row */}
                <tr className="bg-slate-900 text-white font-bold border-t border-slate-800">
                  <td className="py-3 px-4 border-r border-slate-800" />
                  <td className="py-3 px-4 tracking-wide border-r border-slate-800">TOTAL</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-sm border-r border-slate-800">
                    {formatNumberID(s1KecilTotal)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-sm border-r border-slate-800">
                    {formatNumberID(s1BesarTotal)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-sm text-blue-300 border-r border-slate-800">
                    {formatNumberID(s2KecilTotal)}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-sm text-blue-300">
                    {formatNumberID(s2BesarTotal)}
                  </td>
                </tr>

                {/* Pemakaian Actual Row */}
                <tr className="bg-amber-50/80 border-t border-amber-200 text-amber-950 font-semibold">
                  <td className="py-2.5 px-4 border-r border-amber-200" />
                  <td className="py-2.5 px-4 border-r border-amber-200">Pemakaian Aktual (Shift 1 → Shift 2)</td>
                  <td colSpan={2} className="py-2.5 px-4 text-center text-[11px] font-normal text-amber-800 border-r border-amber-200">
                    Selisih bersih: Shift 1 + Kedatangan S2 − Waste S2 − Shift 2
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-sm font-bold border-r border-amber-200">
                    {formatNumberID(pemakaianKecil)}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-sm font-bold">
                    {formatNumberID(pemakaianBesar)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Dedicated Batch Shift Input Form */}
      {canSubmit && (
        <Card>
          <CardHeader>
            <CardTitle>Input Sheet Onhand Ayam (Per Shift)</CardTitle>
            <CardDescription>
              Isi seluruh 6 tempat penyimpanan sekaligus dalam satu sheet. Pencatatan Shift 2 tersimpan terpisah dan tidak pernah menimpa Shift 1.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleBatchSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <Label htmlFor="co-date">Tanggal</Label>
                  <Input
                    id="co-date"
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                  />
                </div>
                <div>
                  <Label htmlFor="co-shift">Shift</Label>
                  <Select
                    id="co-shift"
                    value={formShift}
                    onChange={(e) => setFormShift(Number(e.target.value) as 1 | 2)}
                  >
                    <option value={1}>Shift 1</option>
                    <option value={2}>Shift 2</option>
                  </Select>
                </div>
                <div>
                  <Label htmlFor="co-operator">Nama Petugas Shift</Label>
                  <Input
                    id="co-operator"
                    value={operatorName}
                    onChange={(e) => setOperatorName(e.target.value)}
                    placeholder={formShift === 1 ? 'Contoh: Savioo' : 'Contoh: Rappi Andyyy'}
                  />
                </div>
                <div>
                  <Label htmlFor="co-notes">Catatan Shift</Label>
                  <Input
                    id="co-notes"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Keterangan kondisi chiller/freezer"
                  />
                </div>
              </div>

              {/* 6-Location Entry Matrix */}
              <div className="rounded-lg border border-slate-200 overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4 text-center font-semibold w-12">No</th>
                      <th className="py-2.5 px-4 text-left font-semibold">Tempat</th>
                      <th className="py-2.5 px-4 text-right font-semibold w-44">Ayam Kecil (Ekor)</th>
                      <th className="py-2.5 px-4 text-right font-semibold w-44">Ayam Besar (Ekor)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {CHICKEN_LOCATIONS.map((loc, idx) => (
                      <tr key={loc}>
                        <td className="py-2 px-4 text-center font-mono text-slate-400">{idx + 1}</td>
                        <td className="py-2 px-4 font-medium text-slate-900">{loc}</td>
                        <td className="py-2 px-4">
                          <Input
                            type="number"
                            step="0.25"
                            min="0"
                            aria-label={`${loc} Ayam Kecil`}
                            className="text-right font-mono tabular-nums h-9"
                            value={grid[loc].kecil}
                            onChange={(e) =>
                              setGrid((prev) => ({
                                ...prev,
                                [loc]: { ...prev[loc], kecil: e.target.value },
                              }))
                            }
                          />
                        </td>
                        <td className="py-2 px-4">
                          <Input
                            type="number"
                            step="0.25"
                            min="0"
                            aria-label={`${loc} Ayam Besar`}
                            className="text-right font-mono tabular-nums h-9"
                            value={grid[loc].besar}
                            onChange={(e) =>
                              setGrid((prev) => ({
                                ...prev,
                                [loc]: { ...prev[loc], besar: e.target.value },
                              }))
                            }
                          />
                        </td>
                      </tr>
                    ))}
                    <tr className="bg-slate-50/70">
                      <td className="py-2 px-4" />
                      <td className="py-2 px-4 font-medium text-slate-700">Kedatangan</td>
                      <td className="py-2 px-4">
                        <Input
                          type="number"
                          step="0.25"
                          min="0"
                          aria-label="Kedatangan Ayam Kecil"
                          className="text-right font-mono tabular-nums h-9"
                          value={arrivalKecil}
                          onChange={(e) => setArrivalKecil(e.target.value)}
                        />
                      </td>
                      <td className="py-2 px-4">
                        <Input
                          type="number"
                          step="0.25"
                          min="0"
                          aria-label="Kedatangan Ayam Besar"
                          className="text-right font-mono tabular-nums h-9"
                          value={arrivalBesar}
                          onChange={(e) => setArrivalBesar(e.target.value)}
                        />
                      </td>
                    </tr>
                    <tr className="bg-slate-50/70">
                      <td className="py-2 px-4" />
                      <td className="py-2 px-4 font-medium text-slate-700">Waste</td>
                      <td className="py-2 px-4">
                        <Input
                          type="number"
                          step="0.25"
                          min="0"
                          aria-label="Waste Ayam Kecil"
                          className="text-right font-mono tabular-nums h-9"
                          value={wasteKecil}
                          onChange={(e) => setWasteKecil(e.target.value)}
                        />
                      </td>
                      <td className="py-2 px-4">
                        <Input
                          type="number"
                          step="0.25"
                          min="0"
                          aria-label="Waste Ayam Besar"
                          className="text-right font-mono tabular-nums h-9"
                          value={wasteBesar}
                          onChange={(e) => setWasteBesar(e.target.value)}
                        />
                      </td>
                    </tr>
                    <tr className="bg-slate-100 font-bold text-slate-900">
                      <td className="py-2.5 px-4" />
                      <td className="py-2.5 px-4">TOTAL SHEET SHIFT {formShift}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatNumberID(draftTotalKecil)} ekor
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {formatNumberID(draftTotalBesar)} ekor
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <div className="flex justify-end">
                <Button type="submit" variant="primary" disabled={submitting}>
                  <PlusCircle className="h-4 w-4" />
                  <span>{submitting ? 'Menyimpan...' : `Simpan Sheet Shift ${formShift}`}</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
