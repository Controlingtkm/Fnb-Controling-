import React, { useEffect, useState, useCallback } from 'react';
import { FileSpreadsheet, FileText, Search } from 'lucide-react';
import { api } from '../lib/api';
import { exportRowsToPdf, exportRowsToXlsx } from '../lib/exportUtils';
import { formatCurrencyID, formatDateID, formatNumberID, todayJakartaISO } from '../lib/inventoryMath';
import type { Category, CurrentStockRow, StorageLocation } from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Select } from '../components/ui/input';

export function CurrentStockView() {
  const [rows, setRows] = useState<CurrentStockRow[]>([]);
  const [incharge, setIncharge] = useState('RAPPI & ANDYY');
  const [snapshotDate, setSnapshotDate] = useState('2026-11-29');
  const [categories, setCategories] = useState<Category[]>([]);
  const [locations, setLocations] = useState<StorageLocation[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [locationId, setLocationId] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'zero' | 'low' | 'expiring'>('all');
  const [sortBy, setSortBy] = useState<'default' | 'name' | 'qty_desc' | 'qty_asc'>('default');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [csRes, mRes] = await Promise.all([
        api.getCurrentStock({
          location_id: locationId ? Number(locationId) : undefined,
          category_id: categoryId ? Number(categoryId) : undefined,
        }),
        api.getMasterAll(),
      ]);
      setRows(csRes.items);
      setIncharge(csRes.incharge);
      setSnapshotDate(csRes.snapshot_date);
      setCategories(mRes.categories);
      setLocations(mRes.locations);
    } finally {
      setLoading(false);
    }
  }, [locationId, categoryId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const refToday = todayJakartaISO();
  const isExpiredOrSoon = (exp: string | null) => {
    if (!exp) return false;
    const diffDays = Math.ceil((new Date(`${exp}T00:00:00Z`).getTime() - new Date(`${refToday}T00:00:00Z`).getTime()) / 86400000);
    return diffDays <= 7;
  };

  const getExpiryLabel = (exp: string | null) => {
    if (!exp) return null;
    const diffDays = Math.ceil((new Date(`${exp}T00:00:00Z`).getTime() - new Date(`${refToday}T00:00:00Z`).getTime()) / 86400000);
    if (diffDays < 0) return { text: 'Expired', tone: 'text-red-600' };
    if (diffDays <= 7) return { text: `Exp ${diffDays} hr`, tone: 'text-amber-700' };
    return { text: 'Aman', tone: 'text-slate-500' };
  };

  const filtered = rows
    .filter((r) => {
      const q = search.trim().toLowerCase();
      if (q && !r.name.toLowerCase().includes(q) && !r.sku.toLowerCase().includes(q) && !r.category_name.toLowerCase().includes(q)) {
        return false;
      }
      if (statusFilter === 'zero' && r.current_stock !== 0) return false;
      if (statusFilter === 'low' && r.current_stock > r.min_stock) return false;
      if (statusFilter === 'expiring' && !r.exp_dates.some((d) => isExpiredOrSoon(d))) return false;
      return true;
    })
    .sort((a, b) => {
      if (sortBy === 'name') return a.name.localeCompare(b.name);
      if (sortBy === 'qty_desc') return b.current_stock - a.current_stock;
      if (sortBy === 'qty_asc') return a.current_stock - b.current_stock;
      return a.item_id - b.item_id;
    });

  const zeroCount = rows.filter((r) => r.current_stock === 0).length;
  const lowCount = rows.filter((r) => r.current_stock > 0 && r.current_stock <= r.min_stock).length;
  const expiringCount = rows.filter((r) => r.current_stock > 0 && r.exp_dates.some((d) => isExpiredOrSoon(d))).length;
  const totalVal = rows.reduce((acc, r) => acc + r.total_value, 0);

  const exportHeaders = ['No', 'SKU', 'Nama Produk', 'Kategori', 'Lokasi', 'Satuan', 'Current Stok', 'Min Stok', 'Exp Date', 'Status'];
  const exportData = filtered.map((r, idx) => [
    idx + 1,
    r.sku,
    r.name,
    r.category_name,
    r.locations_text ?? '-',
    r.unit_code,
    formatNumberID(r.current_stock),
    formatNumberID(r.min_stock),
    r.exp_dates.length > 0 ? r.exp_dates.map((d) => formatDateID(d)).join(' / ') : '-',
    r.current_stock === 0 ? 'HABIS (0)' : r.current_stock <= r.min_stock ? 'STOK RENDAH' : 'TERSEDIA',
  ]);

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4">
            <div className="text-xs font-medium text-slate-500">Total Produk Terdaftar</div>
            <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">{rows.length} Item</div>
            <div className="mt-1 text-[11px] text-slate-500">
              Tanggal {formatDateID(snapshotDate)} · Incharge {incharge}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs font-medium text-slate-500">Stok Habis (0)</div>
            <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-red-600">{zeroCount} Item</div>
            <div className="mt-1 text-[11px] text-slate-500">Perlu restock / penerimaan segera</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs font-medium text-slate-500">Stok Rendah &amp; Mendekati Exp</div>
            <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-amber-700">
              {lowCount} / {expiringCount}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">Di bawah min stok · Exp &le; 7 hari</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs font-medium text-slate-500">Total Estimasi Nilai Stok</div>
            <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-slate-900">{formatCurrencyID(totalVal)}</div>
            <div className="mt-1 text-[11px] text-slate-500">Berdasarkan saldo Stock Ledger</div>
          </CardContent>
        </Card>
      </div>

      {/* Filters & Actions */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div className="lg:col-span-2">
              <label htmlFor="cs-search" className="block text-xs font-medium text-slate-600 mb-1">
                Cari Produk / SKU
              </label>
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                <Input
                  id="cs-search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari Whole AK, Sambal, Basmathi..."
                  className="pl-9"
                />
              </div>
            </div>
            <div>
              <label htmlFor="cs-cat" className="block text-xs font-medium text-slate-600 mb-1">
                Kategori
              </label>
              <Select id="cs-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Semua Kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label htmlFor="cs-loc" className="block text-xs font-medium text-slate-600 mb-1">
                Lokasi
              </label>
              <Select id="cs-loc" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="">Semua Lokasi</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label htmlFor="cs-status" className="block text-xs font-medium text-slate-600 mb-1">
                Filter Kondisi
              </label>
              <Select id="cs-status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}>
                <option value="all">Semua Status</option>
                <option value="zero">Stok Habis (0)</option>
                <option value="low">Stok Rendah (&le; Min)</option>
                <option value="expiring">Expired / &le; 7 Hari</option>
              </Select>
            </div>
            <div>
              <label htmlFor="cs-sort" className="block text-xs font-medium text-slate-600 mb-1">
                Urutan
              </label>
              <Select id="cs-sort" value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
                <option value="default">Urutan Utama</option>
                <option value="name">Nama A - Z</option>
                <option value="qty_desc">Stok Terbanyak</option>
                <option value="qty_asc">Stok Tersedikit</option>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Main Current Stock Table */}
      <Card>
        <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <CardTitle>Daftar Current Stock ({filtered.length} Item)</CardTitle>
            <CardDescription>
              Data stok terkini per {formatDateID(snapshotDate)} · Incharge: {incharge} · Terhubung langsung ke Stock Ledger
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => exportRowsToXlsx(`Current_Stock_${snapshotDate}.xlsx`, 'Current Stock', exportHeaders, exportData)}
            >
              <FileSpreadsheet className="h-4 w-4" />
              <span>Export XLSX</span>
            </Button>
            <Button
              size="sm"
              variant="primary"
              onClick={() =>
                exportRowsToPdf(
                  `Current_Stock_${snapshotDate}.pdf`,
                  'Laporan Current Stock Bahan Baku',
                  `Tanggal: ${formatDateID(snapshotDate)} · Incharge: ${incharge}`,
                  exportHeaders,
                  exportData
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
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold w-10">No</th>
                  <th className="py-3 px-3 font-semibold">SKU</th>
                  <th className="py-3 px-4 font-semibold">Nama Produk</th>
                  <th className="py-3 px-3 font-semibold">Kategori</th>
                  <th className="py-3 px-3 font-semibold">Lokasi</th>
                  <th className="py-3 px-3 font-semibold">Satuan</th>
                  <th className="py-3 px-4 font-semibold text-right">Current Stok</th>
                  <th className="py-3 px-3 font-semibold text-right">Min Stok</th>
                  <th className="py-3 px-4 font-semibold">Exp Date</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && rows.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-500">
                      Memuat current stock...
                    </td>
                  </tr>
                ) : filtered.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-500">
                      Tidak ada produk yang cocok dengan filter.
                    </td>
                  </tr>
                ) : (
                  filtered.map((r, idx) => {
                    const isZero = r.current_stock === 0;
                    const isLow = r.current_stock > 0 && r.current_stock <= r.min_stock;
                    const expBadge = getExpiryLabel(r.nearest_expiry);
                    return (
                      <tr key={r.item_id} className="hover:bg-slate-50/80">
                        <td className="py-2.5 px-4 font-mono text-slate-400 tabular-nums">{idx + 1}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-600">{r.sku}</td>
                        <td className="py-2.5 px-4 font-semibold text-slate-900">{r.name}</td>
                        <td className="py-2.5 px-3 text-slate-600">{r.category_name}</td>
                        <td className="py-2.5 px-3 text-slate-600">{r.locations_text ?? '-'}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-700">{r.unit_code}</td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                            isZero ? 'text-red-600' : isLow ? 'text-amber-700' : 'text-slate-900'
                          }`}
                        >
                          {formatNumberID(r.current_stock)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-500">
                          {formatNumberID(r.min_stock)}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                          {r.exp_dates.length > 0 ? (
                            <div className="flex flex-col">
                              <span>{r.exp_dates.map((d) => formatDateID(d)).join(' / ')}</span>
                              {expBadge && !isZero && (
                                <span className={`text-[10px] font-sans font-medium ${expBadge.tone}`}>
                                  {expBadge.text}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-400">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-medium">
                          {isZero ? (
                            <span className="text-red-600">Habis (0)</span>
                          ) : isLow ? (
                            <span className="text-amber-700">Stok Rendah</span>
                          ) : (
                            <span className="text-emerald-700">Tersedia</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
