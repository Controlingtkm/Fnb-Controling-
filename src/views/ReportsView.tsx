import React, { useEffect, useState, useCallback } from 'react';
import { Download, FileSpreadsheet, FileText, HardDriveDownload } from 'lucide-react';
import { api } from '../lib/api';
import {
  exportFullBackupJson,
  exportFullBackupXlsx,
  exportRowsToPdf,
  exportRowsToXlsx,
} from '../lib/exportUtils';
import { formatCurrencyID, formatDateID, formatDateTimeID, formatNumberID, todayJakartaISO } from '../lib/inventoryMath';
import type {
  ChickenStockCount,
  GoodsReceipt,
  IngredientItem,
  InventoryBalance,
  StockMovement,
  StocktakeSession,
  StorageLocation,
  TransferHeader,
  UserRole,
  WasteTransaction,
} from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Label, Select } from '../components/ui/input';

interface ReportsViewProps {
  userRole: UserRole;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

type ReportKey =
  | 'stock_balance'
  | 'stock_card'
  | 'goods_receiving'
  | 'transfer_kitchen'
  | 'kitchen_consumption'
  | 'waste_report'
  | 'daily_so'
  | 'weekly_so'
  | 'chicken_onhand'
  | 'variance_analysis'
  | 'inventory_valuation'
  | 'transaction_history';

const REPORT_MENU: Array<{ key: ReportKey; label: string }> = [
  { key: 'stock_balance', label: '1. Stock Balance Report' },
  { key: 'stock_card', label: '2. Stock Card' },
  { key: 'goods_receiving', label: '3. Goods Receiving Report' },
  { key: 'transfer_kitchen', label: '4. Transfer to Kitchen Report' },
  { key: 'kitchen_consumption', label: '5. Kitchen Consumption Report' },
  { key: 'waste_report', label: '6. Waste Report' },
  { key: 'daily_so', label: '7. Daily SO Report' },
  { key: 'weekly_so', label: '8. Weekly SO Report' },
  { key: 'chicken_onhand', label: '9. Chicken Onhand Report' },
  { key: 'variance_analysis', label: '10. Variance Analysis' },
  { key: 'inventory_valuation', label: '11. Inventory Valuation' },
  { key: 'transaction_history', label: '12. Transaction History' },
];

export function ReportsView({ userRole, onToast }: ReportsViewProps) {
  const canBackup = ['super_admin', 'store_manager', 'auditor'].includes(userRole);
  const [selectedReport, setSelectedReport] = useState<ReportKey>('stock_balance');

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [itemId, setItemId] = useState('');
  const [locationId, setLocationId] = useState('');

  const [balances, setBalances] = useState<InventoryBalance[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [receipts, setReceipts] = useState<GoodsReceipt[]>([]);
  const [transfers, setTransfers] = useState<TransferHeader[]>([]);
  const [waste, setWaste] = useState<WasteTransaction[]>([]);
  const [stocktakes, setStocktakes] = useState<StocktakeSession[]>([]);
  const [chicken, setChicken] = useState<ChickenStockCount[]>([]);
  const [items, setItems] = useState<IngredientItem[]>([]);
  const [locations, setLocations] = useState<StorageLocation[]>([]);

  const loadReports = useCallback(async () => {
    const [bRes, mRes, rRes, tRes, wRes, sRes, cRes, masterRes] = await Promise.all([
      api.getBalances({ location_id: locationId ? Number(locationId) : undefined }),
      api.getMovements({
        item_id: itemId ? Number(itemId) : undefined,
        location_id: locationId ? Number(locationId) : undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
      api.getReceipts(),
      api.getTransfers(),
      api.getWaste(),
      api.getStocktakes(),
      api.getChickenCounts(),
      api.getMasterAll(),
    ]);
    setBalances(bRes.balances);
    setMovements(mRes.movements);
    setReceipts(rRes.receipts);
    setTransfers(tRes.transfers);
    setWaste(wRes.waste);
    setStocktakes(sRes.sessions);
    setChicken(cRes.records);
    setItems(masterRes.items);
    setLocations(masterRes.locations);
  }, [dateFrom, dateTo, itemId, locationId]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  const inDateRange = (d: string) => {
    if (dateFrom && d < dateFrom) return false;
    if (dateTo && d > dateTo) return false;
    return true;
  };

  // Compute current report headers & rows consistently from ledger/db
  const buildReportTable = (): {
    title: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  } => {
    const itemNum = itemId ? Number(itemId) : null;
    const locNum = locationId ? Number(locationId) : null;

    switch (selectedReport) {
      case 'stock_balance': {
        const filtered = balances.filter((b) => (!itemNum || b.item_id === itemNum) && (!locNum || b.location_id === locNum));
        return {
          title: 'Laporan Saldo Stok (Stock Balance)',
          headers: ['SKU', 'Nama Bahan', 'Kategori', 'Lokasi', 'Stok On Hand', 'Satuan', 'Min Stok', 'Status'],
          rows: filtered.map((b) => [
            b.sku,
            b.item_name,
            b.category_name,
            b.location_name,
            formatNumberID(b.qty_on_hand),
            b.base_unit_code,
            formatNumberID(b.min_stock),
            b.qty_on_hand <= b.min_stock ? 'STOK RENDAH' : 'AMAN',
          ]),
        };
      }
      case 'inventory_valuation': {
        const filtered = balances.filter((b) => (!itemNum || b.item_id === itemNum) && (!locNum || b.location_id === locNum));
        return {
          title: 'Laporan Valuasi Inventory (Inventory Valuation)',
          headers: ['SKU', 'Nama Bahan', 'Lokasi', 'Qty', 'Satuan', 'Harga Rata-Rata', 'Total Nilai (IDR)'],
          rows: filtered.map((b) => [
            b.sku,
            b.item_name,
            b.location_name,
            formatNumberID(b.qty_on_hand),
            b.base_unit_code,
            formatCurrencyID(b.avg_unit_cost),
            formatCurrencyID(b.total_value),
          ]),
        };
      }
      case 'stock_card':
      case 'transaction_history':
      case 'kitchen_consumption': {
        const filtered = movements.filter((m) =>
          selectedReport === 'kitchen_consumption' ? m.movement_type === 'CONSUMPTION' : true
        );
        return {
          title:
            selectedReport === 'stock_card'
              ? 'Kartu Stok (Stock Card)'
              : selectedReport === 'kitchen_consumption'
                ? 'Laporan Pemakaian Bahan Kitchen'
                : 'Histori Seluruh Transaksi Ledger',
          headers: ['No Transaksi', 'Tanggal', 'SKU & Bahan', 'Lokasi', 'Tipe', 'Masuk', 'Keluar', 'Saldo Akhir', 'Nilai (IDR)'],
          rows: filtered.map((m) => [
            m.transaction_no,
            formatDateID(m.transaction_date),
            `${m.sku} - ${m.item_name}`,
            m.location_name ?? '',
            m.movement_type,
            m.qty_in > 0 ? formatNumberID(m.qty_in) : '-',
            m.qty_out > 0 ? formatNumberID(m.qty_out) : '-',
            `${formatNumberID(m.balance_after)} ${m.base_unit_code ?? ''}`,
            formatCurrencyID(m.total_cost),
          ]),
        };
      }
      case 'goods_receiving': {
        const filtered = receipts.filter(
          (r) => inDateRange(r.receipt_date) && (!locNum || r.destination_location_id === locNum)
        );
        return {
          title: 'Laporan Penerimaan Barang (Goods Receiving)',
          headers: ['No Receiving', 'Tanggal', 'Invoice', 'Supplier', 'Lokasi Tujuan', 'Status', 'Total Nilai (IDR)'],
          rows: filtered.map((r) => [
            r.receipt_no,
            formatDateID(r.receipt_date),
            r.invoice_no,
            r.supplier_name ?? '',
            r.destination_location_name ?? '',
            r.status,
            formatCurrencyID(r.total_amount),
          ]),
        };
      }
      case 'transfer_kitchen': {
        const filtered = transfers.filter(
          (t) =>
            inDateRange(t.transfer_date) &&
            (!locNum || t.source_location_id === locNum || t.destination_location_id === locNum)
        );
        return {
          title: 'Laporan Transfer ke Kitchen',
          headers: ['No Transfer', 'Tanggal', 'Sumber', 'Tujuan', 'Rincian Item', 'Status', 'Petugas'],
          rows: filtered.map((t) => [
            t.transfer_no,
            formatDateID(t.transfer_date),
            t.source_location_name ?? '',
            t.destination_location_name ?? '',
            (t.items ?? []).map((i) => `${i.item_name} (${formatNumberID(i.qty)} ${i.unit_code})`).join('; '),
            t.status,
            t.created_by_name ?? '',
          ]),
        };
      }
      case 'waste_report': {
        const filtered = waste.filter(
          (w) =>
            inDateRange(w.waste_date) &&
            (!itemNum || w.item_id === itemNum) &&
            (!locNum || w.location_id === locNum)
        );
        return {
          title: 'Laporan Waste Bahan Baku',
          headers: ['No Waste', 'Tanggal', 'Bahan', 'Lokasi', 'Qty (Base)', 'Alasan', 'Nilai Kerugian', 'Pelapor'],
          rows: filtered.map((w) => [
            w.waste_no,
            formatDateID(w.waste_date),
            w.item_name ?? '',
            w.location_name ?? '',
            `${formatNumberID(w.base_qty)} ${w.base_unit_code ?? ''}`,
            w.reason,
            formatCurrencyID(w.total_cost),
            w.created_by_name ?? '',
          ]),
        };
      }
      case 'daily_so':
      case 'weekly_so':
      case 'variance_analysis': {
        const rows: Array<Array<string | number>> = [];
        for (const s of stocktakes) {
          if (selectedReport === 'daily_so' && s.so_type !== 'DAILY') continue;
          if (selectedReport === 'weekly_so' && s.so_type !== 'WEEKLY') continue;
          if (!inDateRange(s.so_date)) continue;
          if (locNum && s.location_id !== locNum) continue;
          for (const ln of s.lines ?? []) {
            if (itemNum && ln.item_id !== itemNum) continue;
            if (selectedReport === 'variance_analysis' && (ln.variance_qty === null || ln.variance_qty === 0)) continue;
            rows.push([
              s.session_no,
              formatDateID(s.so_date),
              s.location_name ?? '',
              `${ln.sku} - ${ln.item_name}`,
              ln.system_qty === null ? 'Blind' : formatNumberID(ln.system_qty),
              formatNumberID(ln.physical_qty),
              ln.variance_qty === null ? '-' : formatNumberID(ln.variance_qty),
              ln.variance_pct === null ? 'N/A' : `${formatNumberID(ln.variance_pct)}%`,
              ln.line_status,
            ]);
          }
        }
        return {
          title:
            selectedReport === 'daily_so'
              ? 'Laporan Daily Stock Opname'
              : selectedReport === 'weekly_so'
                ? 'Laporan Weekly Stock Opname'
                : 'Laporan Analisis Selisih (Variance Analysis)',
          headers: ['No Sesi', 'Tanggal', 'Lokasi', 'SKU & Bahan', 'Stok Sistem', 'Stok Fisik', 'Selisih', '% Selisih', 'Status'],
          rows,
        };
      }
      case 'chicken_onhand': {
        const filtered = chicken.filter((c) => inDateRange(c.count_date));
        return {
          title: 'Laporan Chicken Onhand Harian (Shift 1 & Shift 2)',
          headers: ['Tanggal', 'Shift', 'Jenis Ayam', 'Lokasi', 'Fisik', 'Kedatangan', 'Pemakaian', 'Waste', 'Petugas'],
          rows: filtered.map((c) => [
            formatDateID(c.count_date),
            `Shift ${c.shift}`,
            c.chicken_type === 'AYAM_KECIL' ? 'Ayam Kecil' : 'Ayam Besar',
            c.location,
            formatNumberID(c.physical_qty, 0),
            formatNumberID(c.arrival_qty, 0),
            formatNumberID(c.consumption_qty, 0),
            formatNumberID(c.waste_qty, 0),
            `${c.counted_by_name ?? ''} (${formatDateTimeID(c.created_at)})`,
          ]),
        };
      }
    }
  };

  const report = buildReportTable();

  const handleBackupXlsx = async () => {
    try {
      const data = await api.getFullBackup();
      exportFullBackupXlsx(data, `Backup_FnB_Inventory_${todayJakartaISO()}.xlsx`);
      onToast('Backup lengkap Excel (.xlsx) berhasil diunduh.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengunduh backup', 'error');
    }
  };

  const handleBackupJson = async () => {
    try {
      const data = await api.getFullBackup();
      exportFullBackupJson(data, `Backup_FnB_Inventory_${todayJakartaISO()}.json`);
      onToast('Backup lengkap JSON berhasil diunduh.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengunduh backup', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Backup Mandiri & Free Tier Data Portability */}
      {canBackup && (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <HardDriveDownload className="h-4 w-4 text-blue-600" />
                <span>Backup Mandiri &amp; Portabilitas Data (Gratis Tanpa Layanan Berbayar)</span>
              </CardTitle>
              <CardDescription>
                Unduh seluruh Master Data, Stock Ledger, Transaksi, SO, dan Chicken Onhand secara berkala untuk pemulihan mandiri.
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" size="sm" onClick={handleBackupXlsx}>
                <FileSpreadsheet className="h-4 w-4" />
                <span>Backup Full XLSX</span>
              </Button>
              <Button variant="primary" size="sm" onClick={handleBackupJson}>
                <Download className="h-4 w-4" />
                <span>Backup Full JSON</span>
              </Button>
            </div>
          </CardHeader>
        </Card>
      )}

      {/* Report Selector & Filters */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle>Daftar Laporan (12 Modul)</CardTitle>
          </CardHeader>
          <CardContent className="p-2 space-y-1">
            {REPORT_MENU.map((rm) => (
              <button
                key={rm.key}
                type="button"
                onClick={() => setSelectedReport(rm.key)}
                className={`w-full text-left px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  selectedReport === rm.key
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {rm.label}
              </button>
            ))}
          </CardContent>
        </Card>

        <div className="lg:col-span-9 space-y-4">
          <Card>
            <CardContent className="p-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                <div>
                  <Label htmlFor="rep-from">Dari Tanggal</Label>
                  <Input id="rep-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="rep-to">Sampai Tanggal</Label>
                  <Input id="rep-to" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="rep-item">Filter Bahan</Label>
                  <Select id="rep-item" value={itemId} onChange={(e) => setItemId(e.target.value)}>
                    <option value="">Semua Bahan</option>
                    {items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.sku} - {it.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="rep-loc">Filter Lokasi</Label>
                  <Select id="rep-loc" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                    <option value="">Semua Lokasi</option>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <CardTitle>{report.title}</CardTitle>
                <CardDescription>Total {report.rows.length} baris · Konsisten dengan Stock Ledger</CardDescription>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() =>
                    exportRowsToXlsx(
                      `${selectedReport}_${todayJakartaISO()}.xlsx`,
                      selectedReport,
                      report.headers,
                      report.rows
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
                      `${selectedReport}_${todayJakartaISO()}.pdf`,
                      report.title,
                      `Outlet F&B · Filter: ${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'}`,
                      report.headers,
                      report.rows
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
                      {report.headers.map((h) => (
                        <th key={h} className="py-2.5 px-3 font-semibold whitespace-nowrap">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.rows.length === 0 ? (
                      <tr>
                        <td colSpan={report.headers.length} className="py-8 text-center text-slate-500">
                          Tidak ada data untuk filter yang dipilih.
                        </td>
                      </tr>
                    ) : (
                      report.rows.map((r, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/80">
                          {r.map((cell, cIdx) => (
                            <td key={cIdx} className="py-2 px-3 font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
