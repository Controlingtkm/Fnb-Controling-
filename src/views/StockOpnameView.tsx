import React, { useEffect, useState, useCallback } from 'react';
import * as XLSX from 'xlsx';
import { ClipboardCheck, EyeOff, FileSpreadsheet, Upload } from 'lucide-react';
import { api } from '../lib/api';
import {
  formatDateID,
  formatNumberID,
  todayJakartaISO,
  validateWeeklyImportRows,
  type ColumnMapping,
  type ValidatedImportRow,
} from '../lib/inventoryMath';
import type { IngredientItem, StocktakeSession, StorageLocation, Unit, UserRole } from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Label, Select } from '../components/ui/input';

interface StockOpnameViewProps {
  userRole: UserRole;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function StockOpnameView({ userRole, onToast }: StockOpnameViewProps) {
  const canGenerate = ['super_admin', 'store_manager', 'supervisor'].includes(userRole);
  const canCount = ['super_admin', 'store_manager', 'supervisor', 'crew'].includes(userRole);
  const canApprove = ['super_admin', 'store_manager'].includes(userRole);

  const [subTab, setSubTab] = useState<'daily' | 'weekly_import'>('daily');
  const [sessions, setSessions] = useState<StocktakeSession[]>([]);
  const [locations, setLocations] = useState<StorageLocation[]>([]);
  const [masterItems, setMasterItems] = useState<IngredientItem[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);

  const [genType, setGenType] = useState<'DAILY' | 'WEEKLY' | 'CRITICAL'>('DAILY');
  const [genLocId, setGenLocId] = useState('3');
  const [genDate, setGenDate] = useState(todayJakartaISO());

  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [countInputs, setCountInputs] = useState<Record<number, { qty: string; expiry: string; notes: string }>>({});

  // Weekly Excel Import states
  const [excelHeaders, setExcelHeaders] = useState<string[]>([]);
  const [rawExcelRows, setRawExcelRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<ColumnMapping>({
    sku: 'SKU',
    name: 'Nama',
    category: 'Kategori',
    baseUnit: 'BaseUnit',
    purchaseUnit: 'PurchaseUnit',
    conversionFactor: 'Konversi',
    minStock: 'MinStok',
    maxStock: 'MaxStok',
    soFrequency: 'FrekuensiSO',
  });
  const [previewRows, setPreviewRows] = useState<ValidatedImportRow[]>([]);

  const loadAll = useCallback(async () => {
    const [soRes, mRes] = await Promise.all([api.getStocktakes(), api.getMasterAll()]);
    setSessions(soRes.sessions);
    setLocations(mRes.locations);
    setMasterItems(mRes.items);
    setUnits(mRes.units);
    if (!activeSessionId && soRes.sessions[0]) {
      setActiveSessionId(soRes.sessions[0].id);
    }
  }, [activeSessionId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const activeSession = sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? null;

  useEffect(() => {
    if (!activeSession?.lines) return;
    const init: Record<number, { qty: string; expiry: string; notes: string }> = {};
    for (const ln of activeSession.lines) {
      init[ln.id] = {
        qty: ln.physical_qty !== null ? String(ln.physical_qty) : '',
        expiry: ln.expiry_date ?? '',
        notes: ln.notes ?? '',
      };
    }
    setCountInputs(init);
  }, [activeSession]);

  const handleGenerate = async () => {
    try {
      const res = await api.generateStocktake({
        so_type: genType,
        so_date: genDate,
        location_id: Number(genLocId),
        blind_count: true,
      });
      await loadAll();
      setActiveSessionId(res.id);
      onToast(`Sesi ${genType} SO berhasil digenerate (Blind Count aktif).`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal generate SO', 'error');
    }
  };

  const handleSubmitCounts = async (finalize: boolean) => {
    if (!activeSession?.lines) return;
    const payload = activeSession.lines
      .filter((ln) => countInputs[ln.id]?.qty !== '' && countInputs[ln.id]?.qty !== undefined)
      .map((ln) => ({
        lineId: ln.id,
        physicalQty: Number(countInputs[ln.id].qty),
        expiryDate: countInputs[ln.id].expiry || null,
        notes: countInputs[ln.id].notes || null,
      }));
    if (payload.length === 0) {
      onToast('Masukkan minimal 1 angka hitung fisik sebelum mengirim.', 'error');
      return;
    }
    try {
      await api.submitStocktakeCount(activeSession.id, payload, finalize);
      await loadAll();
      onToast(
        finalize
          ? 'Hasil hitung fisik dikirim! Selisih & persentase variance dihitung otomatis.'
          : 'Draft hitungan disimpan.',
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengirim hasil hitung', 'error');
    }
  };

  const handleApproveSession = async (createAdjustments: boolean) => {
    if (!activeSession) return;
    try {
      const res = await api.approveStocktake(activeSession.id, createAdjustments);
      await loadAll();
      onToast(
        `Sesi ${activeSession.session_no} disetujui. ${res.adjustmentsCreated} usulan adjustment dibuat untuk approval final.`,
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal approve SO', 'error');
    }
  };

  // Excel import parsing
  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    const wb = XLSX.read(buffer, { type: 'array' });
    const firstSheet = wb.Sheets[wb.SheetNames[0]];
    const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });
    if (json.length === 0) {
      onToast('File Excel kosong.', 'error');
      return;
    }
    const headers = Object.keys(json[0]);
    setExcelHeaders(headers);
    setRawExcelRows(json);
    setPreviewRows([]);
  };

  const handleDownloadSampleWeeklyTemplate = () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['SKU', 'Nama', 'Kategori', 'BaseUnit', 'PurchaseUnit', 'Konversi', 'MinStok', 'MaxStok', 'FrekuensiSO'],
      ['DRY-001', 'Beras Pandan Wangi Premium', 'Dry Goods', 'Kg', 'Carton', 25, 30, 150, 'WEEKLY'],
      ['SEA-009', 'Saus Teriyaki Kikkoman', 'Seasoning', 'Liter', 'Bottle', 2, 4, 20, 'WEEKLY'],
    ]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Template_Weekly_SO');
    XLSX.writeFile(wb, 'Template_Import_Weekly_SO.xlsx');
  };

  const handleRunPreview = () => {
    const existingSkus = new Set(masterItems.map((i) => i.sku.toUpperCase()));
    const validUnits = new Set(units.map((u) => u.code));
    const validated = validateWeeklyImportRows(rawExcelRows, mapping, existingSkus, validUnits);
    setPreviewRows(validated);
  };

  const handleConfirmImport = async () => {
    const validOnly = previewRows.filter((r) => r.errors.length === 0);
    if (validOnly.length === 0) {
      onToast('Tidak ada baris valid untuk diimpor.', 'error');
      return;
    }
    try {
      const res = await api.importWeeklyItems(validOnly);
      await loadAll();
      setPreviewRows([]);
      setRawExcelRows([]);
      onToast(`Import selesai: ${res.inserted} item baru, ${res.updated} item diperbarui tanpa menghapus histori.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal impor master item', 'error');
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setSubTab('daily')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
            subTab === 'daily' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Daily &amp; Weekly Stock Opname (Blind Count)
        </button>
        <button
          type="button"
          onClick={() => setSubTab('weekly_import')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
            subTab === 'weekly_import' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
          }`}
        >
          Import Master Weekly SO (Excel)
        </button>
      </div>

      {subTab === 'daily' && (
        <div className="space-y-5">
          {canGenerate && (
            <Card>
              <CardHeader>
                <CardTitle>Generate Sesi Stock Opname Otomatis</CardTitle>
                <CardDescription>
                  Daftar item otomatis diambil dari Master Jadwal SO. Mode Blind Count menyembunyikan stok sistem saat penghitungan.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                  <div>
                    <Label htmlFor="so-type">Jenis SO</Label>
                    <Select id="so-type" value={genType} onChange={(e) => setGenType(e.target.value as typeof genType)}>
                      <option value="DAILY">Daily SO</option>
                      <option value="WEEKLY">Weekly SO</option>
                      <option value="CRITICAL">Critical SO</option>
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="so-loc">Lokasi</Label>
                    <Select id="so-loc" value={genLocId} onChange={(e) => setGenLocId(e.target.value)}>
                      {locations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="so-date">Tanggal Cutoff</Label>
                    <Input id="so-date" type="date" value={genDate} onChange={(e) => setGenDate(e.target.value)} />
                  </div>
                  <Button variant="primary" onClick={handleGenerate}>
                    <ClipboardCheck className="h-4 w-4" />
                    <span>Generate Daftar SO</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Session Picker + Active Session Table */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <Card className="lg:col-span-4">
              <CardHeader>
                <CardTitle>Daftar Sesi SO ({sessions.length})</CardTitle>
              </CardHeader>
              <CardContent className="p-2 space-y-1.5">
                {sessions.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setActiveSessionId(s.id)}
                    className={`w-full text-left rounded-lg border p-3 text-xs transition-colors cursor-pointer ${
                      activeSession?.id === s.id
                        ? 'border-blue-600 bg-blue-50/60'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between font-mono font-semibold text-slate-900">
                      <span>{s.session_no}</span>
                      <span
                        className={
                          s.status === 'APPROVED'
                            ? 'text-emerald-700'
                            : s.status === 'SUBMITTED'
                              ? 'text-blue-700'
                              : 'text-amber-700'
                        }
                      >
                        {s.status}
                      </span>
                    </div>
                    <div className="mt-1 text-slate-600">
                      {s.so_type} · {s.location_name} · {formatDateID(s.so_date)}
                    </div>
                  </button>
                ))}
              </CardContent>
            </Card>

            <Card className="lg:col-span-8">
              {activeSession ? (
                <>
                  <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <CardTitle className="flex items-center gap-2">
                        <span>{activeSession.session_no}</span>
                        {activeSession.status === 'OPEN' && activeSession.blind_count === 1 && (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-700">
                            <EyeOff className="h-3.5 w-3.5" /> Blind Count Aktif
                          </span>
                        )}
                      </CardTitle>
                      <CardDescription>
                        {activeSession.location_name} · Tanggal {formatDateID(activeSession.so_date)} · Status {activeSession.status}
                      </CardDescription>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {activeSession.status === 'OPEN' && canCount && (
                        <>
                          <Button size="sm" variant="outline" onClick={() => handleSubmitCounts(false)}>
                            Simpan Draft Hitung
                          </Button>
                          <Button size="sm" variant="primary" onClick={() => handleSubmitCounts(true)}>
                            Kirim Hasil SO
                          </Button>
                        </>
                      )}
                      {activeSession.status === 'SUBMITTED' && canApprove && (
                        <Button size="sm" variant="success" onClick={() => handleApproveSession(true)}>
                          Review &amp; Buat Usulan Adjustment
                        </Button>
                      )}
                    </div>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="py-2.5 px-4 font-semibold">SKU &amp; Bahan</th>
                            <th className="py-2.5 px-3 font-semibold text-right">System</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Fisik</th>
                            <th className="py-2.5 px-3 font-semibold text-right">Selisih</th>
                            <th className="py-2.5 px-3 font-semibold">Status</th>
                            <th className="py-2.5 px-3 font-semibold">Expiry / Catatan</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {activeSession.lines?.map((ln) => {
                            const inp = countInputs[ln.id] ?? { qty: '', expiry: '', notes: '' };
                            return (
                              <tr key={ln.id}>
                                <td className="py-2.5 px-4">
                                  <div className="font-mono text-[11px] text-slate-500">{ln.sku}</div>
                                  <div className="font-medium text-slate-900">
                                    {ln.item_name} ({ln.base_unit_code})
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                                  {ln.system_qty === null ? 'Tersembunyi' : formatNumberID(ln.system_qty)}
                                </td>
                                <td className="py-2.5 px-3 text-right">
                                  {activeSession.status === 'OPEN' && canCount ? (
                                    <Input
                                      type="number"
                                      step="0.01"
                                      min="0"
                                      aria-label={`Hitung fisik ${ln.item_name}`}
                                      value={inp.qty}
                                      onChange={(e) =>
                                        setCountInputs((p) => ({
                                          ...p,
                                          [ln.id]: { ...inp, qty: e.target.value },
                                        }))
                                      }
                                      className="h-8 w-24 text-right font-mono ml-auto"
                                    />
                                  ) : (
                                    <span className="font-mono tabular-nums font-medium">
                                      {formatNumberID(ln.physical_qty)}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                  {ln.variance_qty === null ? (
                                    '-'
                                  ) : (
                                    <span
                                      className={
                                        ln.variance_qty < 0
                                          ? 'text-red-600 font-semibold'
                                          : ln.variance_qty > 0
                                            ? 'text-blue-700 font-semibold'
                                            : 'text-emerald-700'
                                      }
                                    >
                                      {ln.variance_qty > 0 ? `+${formatNumberID(ln.variance_qty)}` : formatNumberID(ln.variance_qty)}
                                      {ln.variance_pct !== null ? ` (${formatNumberID(ln.variance_pct)}%)` : ' (N/A)'}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 font-mono text-[11px]">
                                  <span
                                    className={
                                      ln.line_status === 'MATCH'
                                        ? 'text-emerald-700'
                                        : ln.line_status === 'SHORTAGE' || ln.line_status === 'RECOUNT_REQUIRED'
                                          ? 'text-red-600 font-semibold'
                                          : ln.line_status === 'SURPLUS'
                                            ? 'text-blue-700'
                                            : 'text-slate-400'
                                    }
                                  >
                                    {ln.line_status}
                                  </span>
                                  {ln.zero_system_note && (
                                    <div className="text-[10px] text-amber-700">{ln.zero_system_note}</div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3">
                                  {activeSession.status === 'OPEN' && canCount ? (
                                    <Input
                                      value={inp.notes}
                                      placeholder="Catatan..."
                                      onChange={(e) =>
                                        setCountInputs((p) => ({
                                          ...p,
                                          [ln.id]: { ...inp, notes: e.target.value },
                                        }))
                                      }
                                      className="h-8 text-xs"
                                    />
                                  ) : (
                                    <span className="text-slate-600">{ln.notes ?? '-'}</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </CardContent>
                </>
              ) : (
                <CardContent className="py-12 text-center text-xs text-slate-500">
                  Belum ada sesi Stock Opname.
                </CardContent>
              )}
            </Card>
          </div>
        </div>
      )}

      {subTab === 'weekly_import' && (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle>Import Master Daftar Bahan Weekly SO dari Excel / CSV</CardTitle>
              <CardDescription>
                Mapping kolom fleksibel, deteksi duplikat otomatis, validasi satuan, dan update master tanpa menghapus histori transaksi
              </CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={handleDownloadSampleWeeklyTemplate}>
              <FileSpreadsheet className="h-4 w-4" />
              <span>Unduh Template Excel</span>
            </Button>
          </CardHeader>
          <CardContent className="space-y-5">
            {!canApprove ? (
              <p className="text-xs text-slate-500">Hanya Super Admin atau Store Manager yang dapat mengimpor master item.</p>
            ) : (
              <>
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5">
                  <Label htmlFor="excel-upload">Pilih File Excel (.xlsx, .xls, .csv)</Label>
                  <Input
                    id="excel-upload"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={handleFileUpload}
                    className="max-w-md bg-white"
                  />
                </div>

                {excelHeaders.length > 0 && (
                  <div className="space-y-4">
                    <div className="text-xs font-semibold text-slate-800">
                      Mapping Kolom Excel ({rawExcelRows.length} baris terbaca)
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                      {(
                        [
                          ['sku', 'Kolom SKU'],
                          ['name', 'Kolom Nama Bahan'],
                          ['category', 'Kolom Kategori'],
                          ['baseUnit', 'Kolom Base Unit'],
                          ['purchaseUnit', 'Kolom Satuan Beli'],
                          ['conversionFactor', 'Kolom Konversi'],
                          ['minStock', 'Kolom Min Stok'],
                          ['maxStock', 'Kolom Max Stok'],
                          ['soFrequency', 'Kolom Jadwal SO'],
                        ] as const
                      ).map(([field, label]) => (
                        <div key={field}>
                          <Label>{label}</Label>
                          <Select
                            value={mapping[field]}
                            onChange={(e) => setMapping((m) => ({ ...m, [field]: e.target.value }))}
                          >
                            {excelHeaders.map((h) => (
                              <option key={h} value={h}>
                                {h}
                              </option>
                            ))}
                          </Select>
                        </div>
                      ))}
                    </div>
                    <Button variant="primary" onClick={handleRunPreview}>
                      Validasi &amp; Preview Data Import
                    </Button>
                  </div>
                )}

                {previewRows.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-slate-600">
                        Valid: <strong className="text-emerald-700">{previewRows.filter((r) => r.errors.length === 0).length}</strong> · Error/Duplikat:{' '}
                        <strong className="text-red-600">{previewRows.filter((r) => r.errors.length > 0).length}</strong>
                      </span>
                      <Button variant="success" onClick={handleConfirmImport}>
                        <Upload className="h-4 w-4" />
                        <span>Konfirmasi Import Baris Valid</span>
                      </Button>
                    </div>
                    <div className="overflow-x-auto border border-slate-200 rounded-lg">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200">
                          <tr>
                            <th className="py-2 px-3">Baris</th>
                            <th className="py-2 px-3">SKU</th>
                            <th className="py-2 px-3">Nama Bahan</th>
                            <th className="py-2 px-3">Satuan</th>
                            <th className="py-2 px-3">Aksi</th>
                            <th className="py-2 px-3">Validasi</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {previewRows.map((r) => (
                            <tr key={r.rowNumber}>
                              <td className="py-2 px-3 font-mono">{r.rowNumber}</td>
                              <td className="py-2 px-3 font-mono font-medium">{r.sku}</td>
                              <td className="py-2 px-3">{r.name}</td>
                              <td className="py-2 px-3 font-mono">
                                {r.baseUnit} / {r.purchaseUnit} (x{r.conversionFactor})
                              </td>
                              <td className="py-2 px-3">{r.existsInMaster ? 'Update Master' : 'Baru'}</td>
                              <td className="py-2 px-3">
                                {r.errors.length === 0 ? (
                                  <span className="text-emerald-700 font-medium">Siap Impor</span>
                                ) : (
                                  <span className="text-red-600">{r.errors.join(', ')}</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
