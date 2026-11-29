import React, { useEffect, useState, useCallback } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  CalendarClock,
  ClipboardCheck,
  Package,
  PackagePlus,
  Trash2,
  Wallet,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrencyID, formatDateID, formatNumberID } from '../lib/inventoryMath';
import type { Category, IngredientItem, StorageLocation } from '../types/inventory';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Select } from '../components/ui/input';
import { Button } from '../components/ui/button';
import {
  CategoryValueBarChart,
  ChickenTrendChart,
  ReceivingVsTransferChart,
  TopVarianceChart,
  WasteAndMovementTrendChart,
} from '../components/charts/InventoryCharts';

interface DashboardViewProps {
  onNavigate: (tab: string) => void;
}

export function DashboardView({ onNavigate }: DashboardViewProps) {
  const [data, setData] = useState<Awaited<ReturnType<typeof api.getDashboard>> | null>(null);
  const [locations, setLocations] = useState<StorageLocation[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<IngredientItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [locationId, setLocationId] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [itemId, setItemId] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dash, master] = await Promise.all([
        api.getDashboard({
          date_from: dateFrom || undefined,
          date_to: dateTo || undefined,
          location_id: locationId ? Number(locationId) : undefined,
          category_id: categoryId ? Number(categoryId) : undefined,
          item_id: itemId ? Number(itemId) : undefined,
        }),
        api.getMasterAll(),
      ]);
      setData(dash);
      setLocations(master.locations);
      setCategories(master.categories);
      setItems(master.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat dashboard');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, locationId, categoryId, itemId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const resetFilters = () => {
    setDateFrom('');
    setDateTo('');
    setLocationId('');
    setCategoryId('');
    setItemId('');
  };

  if (loading && !data) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse" />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-5 text-sm text-red-800">
        {error}
      </div>
    );
  }

  if (!data) return null;
  const { kpis, charts, notifications } = data;

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <Card>
        <CardContent className="p-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
            <div>
              <label htmlFor="dash-from" className="block text-xs font-medium text-slate-600 mb-1">
                Dari Tanggal
              </label>
              <Input id="dash-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            </div>
            <div>
              <label htmlFor="dash-to" className="block text-xs font-medium text-slate-600 mb-1">
                Sampai Tanggal
              </label>
              <Input id="dash-to" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
            </div>
            <div>
              <label htmlFor="dash-loc" className="block text-xs font-medium text-slate-600 mb-1">
                Lokasi
              </label>
              <Select id="dash-loc" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                <option value="">Semua Lokasi</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label htmlFor="dash-cat" className="block text-xs font-medium text-slate-600 mb-1">
                Kategori
              </label>
              <Select id="dash-cat" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">Semua Kategori</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <label htmlFor="dash-item" className="block text-xs font-medium text-slate-600 mb-1">
                Bahan Baku
              </label>
              <Select id="dash-item" value={itemId} onChange={(e) => setItemId(e.target.value)}>
                <option value="">Semua Bahan</option>
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.sku} - {it.name}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={resetFilters} className="w-full">
                Reset Filter
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 9 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-4">
        <KpiCard
          title="Total Nilai Inventory"
          value={formatCurrencyID(kpis.totalInventoryValue)}
          subtitle="Valuasi saldo aktif"
          icon={<Wallet className="h-4 w-4 text-blue-600" />}
        />
        <KpiCard
          title="Total Item Aktif"
          value={formatNumberID(kpis.totalItems, 0)}
          subtitle={`Item kritis: ${formatNumberID(kpis.criticalItemsCount, 0)}`}
          icon={<Package className="h-4 w-4 text-slate-700" />}
        />
        <KpiCard
          title="Stok Rendah (Low Stock)"
          value={formatNumberID(kpis.lowStockCount, 0)}
          subtitle="Di bawah minimum stok"
          accent={kpis.lowStockCount > 0 ? 'red' : 'green'}
          icon={<AlertTriangle className="h-4 w-4 text-red-600" />}
        />
        <KpiCard
          title="SO & Approval Pending"
          value={`${kpis.pendingSoCount} / ${kpis.pendingApprovalCount}`}
          subtitle="SO terbuka · Adjustment pending"
          accent={kpis.pendingSoCount + kpis.pendingApprovalCount > 0 ? 'amber' : 'green'}
          icon={<ClipboardCheck className="h-4 w-4 text-amber-600" />}
        />
        <KpiCard
          title="Penerimaan Hari Ini"
          value={formatCurrencyID(kpis.todayReceiving)}
          subtitle={`Transfer: ${formatNumberID(kpis.todayTransferQty)} unit · Waste: ${formatCurrencyID(kpis.todayWasteValue)}`}
          icon={<PackagePlus className="h-4 w-4 text-emerald-600" />}
        />
      </div>

      {/* Secondary Operational KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard
          title="Transfer ke Kitchen Hari Ini"
          value={`${formatNumberID(kpis.todayTransferQty)} unit`}
          subtitle="Total kuantitas base unit"
          icon={<ArrowRightLeft className="h-4 w-4 text-blue-600" />}
        />
        <KpiCard
          title="Waste Hari Ini"
          value={formatCurrencyID(kpis.todayWasteValue)}
          subtitle="Kerugian bahan tercatat"
          accent={kpis.todayWasteValue > 0 ? 'red' : 'default'}
          icon={<Trash2 className="h-4 w-4 text-red-600" />}
        />
        <KpiCard
          title="Total Selisih SO (Variance)"
          value={formatCurrencyID(kpis.totalVarianceValue)}
          subtitle="Akumulasi nilai selisih opname"
          accent={kpis.totalVarianceValue > 0 ? 'red' : 'default'}
          icon={<AlertTriangle className="h-4 w-4 text-red-600" />}
        />
        <KpiCard
          title="Batch Mendekati Expired"
          value={formatNumberID(notifications.expiringOrExpired.length, 0)}
          subtitle="Batas <= 7 hari ke depan"
          accent={notifications.expiringOrExpired.length > 0 ? 'amber' : 'green'}
          icon={<CalendarClock className="h-4 w-4 text-amber-600" />}
        />
      </div>

      {/* Alerts & Notifications Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Peringatan Stok Rendah &amp; Item Kritis</CardTitle>
              <CardDescription>Bahan dengan total stok di bawah batas minimum</CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => onNavigate('receiving')}>
              Buat Penerimaan
            </Button>
          </CardHeader>
          <CardContent>
            {notifications.lowStock.length === 0 ? (
              <p className="text-xs text-emerald-700 py-3">Seluruh bahan berada di atas stok minimum.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {notifications.lowStock.slice(0, 6).map((item) => (
                  <div key={item.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <span className="font-mono text-slate-500">{item.sku}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="font-medium text-slate-900">{item.name}</span>
                    </div>
                    <div className="font-mono tabular-nums text-red-600 shrink-0">
                      {formatNumberID(item.total_on_hand)} / min {formatNumberID(item.min_stock)} {item.base_unit_code}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Peringatan Kedaluwarsa &amp; Tugas Tertunda</CardTitle>
              <CardDescription>Batch mendekati expired (&le; 7 hari), SO aktif, dan approval</CardDescription>
            </div>
            <Button size="sm" variant="outline" onClick={() => onNavigate('stocktake')}>
              Buka Stock Opname
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-4 text-xs pb-2 border-b border-slate-100">
              <span>
                SO Belum Selesai: <strong className="font-mono tabular-nums text-amber-700">{notifications.pendingSoCount}</strong>
              </span>
              <span className="text-slate-300">|</span>
              <span>
                Pending Approval Adjustment:{' '}
                <strong className="font-mono tabular-nums text-blue-700">{notifications.pendingApprovalCount}</strong>
              </span>
            </div>
            {notifications.expiringOrExpired.length === 0 ? (
              <p className="text-xs text-slate-500">Tidak ada batch mendekati kedaluwarsa dalam 7 hari ke depan.</p>
            ) : (
              <div className="divide-y divide-slate-100">
                {notifications.expiringOrExpired.slice(0, 5).map((b) => (
                  <div key={b.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 truncate">
                      <span className="font-medium text-slate-900">{b.item_name}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="text-slate-500">{b.location_name} ({b.batch_number})</span>
                    </div>
                    <span className="font-mono tabular-nums text-amber-700 shrink-0">
                      Exp {formatDateID(b.expiry_date)} ({formatNumberID(b.qty_remaining)} {b.base_unit_code})
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* 6 Analytics Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Nilai Stok per Kategori</CardTitle>
            <CardDescription>Distribusi valuasi inventory berdasarkan kategori bahan</CardDescription>
          </CardHeader>
          <CardContent>
            <CategoryValueBarChart data={charts.valueByCategory} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Penerimaan vs Transfer Harian</CardTitle>
            <CardDescription>Perbandingan nilai barang masuk gudang dan transfer ke kitchen</CardDescription>
          </CardHeader>
          <CardContent>
            <ReceivingVsTransferChart data={charts.movementTrend} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tren Pergerakan Stok (Masuk vs Keluar)</CardTitle>
            <CardDescription>Volume total mutasi masuk dan keluar pada stock ledger</CardDescription>
          </CardHeader>
          <CardContent>
            <WasteAndMovementTrendChart data={charts.movementTrend} mode="movement" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tren Nilai Waste Harian</CardTitle>
            <CardDescription>Pemantauan kerugian bahan baku di area penyimpanan dan kitchen</CardDescription>
          </CardHeader>
          <CardContent>
            <WasteAndMovementTrendChart data={charts.movementTrend} mode="waste" />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Top 10 Item Selisih (Variance)</CardTitle>
            <CardDescription>Bahan dengan nilai selisih tertinggi dari hasil Stock Opname</CardDescription>
          </CardHeader>
          <CardContent>
            <TopVarianceChart data={charts.topVarianceItems} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tren Chicken Onhand (Shift 1 vs Shift 2)</CardTitle>
            <CardDescription>Ayam Kecil dan Ayam Besar dipisahkan secara ketat</CardDescription>
          </CardHeader>
          <CardContent>
            <ChickenTrendChart data={charts.chickenTrend} />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function KpiCard({
  title,
  value,
  subtitle,
  icon,
  accent = 'default',
}: {
  title: string;
  value: string;
  subtitle: string;
  icon: React.ReactNode;
  accent?: 'default' | 'green' | 'amber' | 'red';
}) {
  const valueColor =
    accent === 'red'
      ? 'text-red-600'
      : accent === 'amber'
        ? 'text-amber-700'
        : accent === 'green'
          ? 'text-emerald-700'
          : 'text-slate-900';
  return (
    <Card>
      <CardContent className="p-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-slate-500">{title}</span>
          {icon}
        </div>
        <div className={`mt-2 text-xl font-bold font-mono tabular-nums tracking-tight ${valueColor}`}>{value}</div>
        <div className="mt-1 text-[11px] text-slate-500 truncate">{subtitle}</div>
      </CardContent>
    </Card>
  );
}
