import React, { useEffect, useState, useCallback } from 'react';
import { Flame, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatCurrencyID, formatDateID, formatNumberID, todayJakartaISO } from '../lib/inventoryMath';
import type {
  IngredientItem,
  InventoryBalance,
  StockMovement,
  StorageLocation,
  Unit,
  UserRole,
  WasteReason,
  WasteTransaction,
} from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Label, Select } from '../components/ui/input';

interface KitchenViewProps {
  userRole: UserRole;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

const WASTE_REASONS: Array<{ value: WasteReason; label: string }> = [
  { value: 'EXPIRED', label: 'Expired (Kedaluwarsa)' },
  { value: 'SPOILED', label: 'Spoiled (Rusak / Basi)' },
  { value: 'PREPARATION_ERROR', label: 'Preparation Error (Salah Olah)' },
  { value: 'OVERPRODUCTION', label: 'Overproduction (Kelebihan Produksi)' },
  { value: 'QUALITY_ISSUE', label: 'Quality Issue (Kualitas Turun)' },
  { value: 'OTHER', label: 'Other (Lainnya)' },
];

export function KitchenView({ userRole, onToast }: KitchenViewProps) {
  const canMutate = userRole !== 'auditor';
  const [subTab, setSubTab] = useState<'stock' | 'consume' | 'waste' | 'stockcard'>('stock');

  const [kitchenBalances, setKitchenBalances] = useState<InventoryBalance[]>([]);
  const [kitchenMovements, setKitchenMovements] = useState<StockMovement[]>([]);
  const [wasteList, setWasteList] = useState<WasteTransaction[]>([]);
  const [items, setItems] = useState<IngredientItem[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [kitchenLocations, setKitchenLocations] = useState<StorageLocation[]>([]);

  const [cItemId, setCItemId] = useState('');
  const [cUnitId, setCUnitId] = useState('');
  const [cQty, setCQty] = useState('1');
  const [cDate, setCDate] = useState(todayJakartaISO());
  const [cNotes, setCNotes] = useState('');

  const [wItemId, setWItemId] = useState('');
  const [wUnitId, setWUnitId] = useState('');
  const [wLocId, setWLocId] = useState('3');
  const [wQty, setWQty] = useState('1');
  const [wDate, setWDate] = useState(todayJakartaISO());
  const [wReason, setWReason] = useState<WasteReason>('SPOILED');
  const [wNotes, setWNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    const [bRes, mRes, wRes, masterRes] = await Promise.all([
      api.getBalances({ location_id: 3 }),
      api.getMovements({ location_id: 3 }),
      api.getWaste(),
      api.getMasterAll(),
    ]);
    setKitchenBalances(bRes.balances);
    setKitchenMovements(mRes.movements);
    setWasteList(wRes.waste);
    setItems(masterRes.items.filter((i) => i.is_active));
    setUnits(masterRes.units);
    setKitchenLocations(masterRes.locations);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleConsume = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.logConsumption({
        tx_date: cDate,
        location_id: 3,
        item_id: Number(cItemId),
        unit_id: Number(cUnitId),
        qty: Number(cQty),
        notes: cNotes,
      });
      setCQty('1');
      setCNotes('');
      await loadAll();
      onToast(`Pemakaian ${res.refNo} tercatat. Sisa stok kitchen: ${formatNumberID(res.balanceAfter)}.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mencatat pemakaian', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleWaste = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.logWaste({
        waste_date: wDate,
        location_id: Number(wLocId),
        item_id: Number(wItemId),
        unit_id: Number(wUnitId),
        qty: Number(wQty),
        reason: wReason,
        notes: wNotes,
      });
      setWQty('1');
      setWNotes('');
      await loadAll();
      onToast(`Waste ${res.refNo} berhasil di-POST. Saldo stok berkurang.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mencatat waste', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        {(
          [
            ['stock', 'Kitchen Stock On Hand'],
            ['consume', 'Catat Pemakaian'],
            ['waste', 'Catat & Riwayat Waste'],
            ['stockcard', 'Stock Card Kitchen'],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setSubTab(k)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === k ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {subTab === 'stock' && (
        <Card>
          <CardHeader>
            <CardTitle>Stok Kitchen Saat Ini (Kitchen Stock On Hand)</CardTitle>
            <CardDescription>Saldo langsung hasil transfer masuk dikurangi pemakaian dan waste melalui stock ledger</CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">SKU</th>
                    <th className="py-3 px-4 font-semibold">Nama Bahan</th>
                    <th className="py-3 px-4 font-semibold">Kategori</th>
                    <th className="py-3 px-4 font-semibold text-right">Stok Kitchen</th>
                    <th className="py-3 px-4 font-semibold text-right">Avg Cost / Unit</th>
                    <th className="py-3 px-4 font-semibold text-right">Nilai Stok</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {kitchenBalances.map((b) => (
                    <tr key={b.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{b.sku}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{b.item_name}</td>
                      <td className="py-2.5 px-4 text-slate-600">{b.category_name}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatNumberID(b.qty_on_hand)} {b.base_unit_code}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                        {formatCurrencyID(b.avg_unit_cost)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatCurrencyID(b.total_value)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {subTab === 'consume' && (
        <Card>
          <CardHeader>
            <CardTitle>Pencatatan Pemakaian Bahan Kitchen (Consumption)</CardTitle>
            <CardDescription>Mengurangi stok kitchen melalui ledger agar saldo kitchen selalu terkontrol</CardDescription>
          </CardHeader>
          <CardContent>
            {!canMutate ? (
              <p className="text-xs text-slate-500">Role Auditor hanya memiliki akses baca.</p>
            ) : (
              <form onSubmit={handleConsume} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
                <div>
                  <Label htmlFor="c-item">Bahan Baku</Label>
                  <Select
                    id="c-item"
                    required
                    value={cItemId}
                    onChange={(e) => {
                      setCItemId(e.target.value);
                      const it = items.find((i) => String(i.id) === e.target.value);
                      if (it) setCUnitId(String(it.base_unit_id));
                    }}
                  >
                    <option value="">Pilih bahan...</option>
                    {items.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.sku} - {it.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="c-unit">Satuan</Label>
                  <Select id="c-unit" required value={cUnitId} onChange={(e) => setCUnitId(e.target.value)}>
                    <option value="">Satuan...</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.code}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="c-qty">Qty Terpakai</Label>
                  <Input id="c-qty" type="number" step="0.01" min="0.01" required value={cQty} onChange={(e) => setCQty(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="c-date">Tanggal</Label>
                  <Input id="c-date" type="date" required value={cDate} onChange={(e) => setCDate(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="c-notes">Catatan Produksi</Label>
                  <Input id="c-notes" value={cNotes} onChange={(e) => setCNotes(e.target.value)} placeholder="Shift 1 masak" />
                </div>
                <div className="sm:col-span-2 lg:col-span-5 flex justify-end">
                  <Button type="submit" variant="primary" disabled={submitting}>
                    <Flame className="h-4 w-4" />
                    <span>Catat Pemakaian Bahan</span>
                  </Button>
                </div>
              </form>
            )}
          </CardContent>
        </Card>
      )}

      {subTab === 'waste' && (
        <div className="space-y-6">
          {canMutate && (
            <Card>
              <CardHeader>
                <CardTitle>Catat Waste / Kerusakan Bahan</CardTitle>
                <CardDescription>Setiap pencatatan waste wajib mencantumkan alasan dan mengurangi stok melalui ledger</CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleWaste} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
                  <div>
                    <Label htmlFor="w-item">Bahan Baku</Label>
                    <Select
                      id="w-item"
                      required
                      value={wItemId}
                      onChange={(e) => {
                        setWItemId(e.target.value);
                        const it = items.find((i) => String(i.id) === e.target.value);
                        if (it) setWUnitId(String(it.base_unit_id));
                      }}
                    >
                      <option value="">Pilih bahan...</option>
                      {items.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.sku} - {it.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="w-loc">Lokasi</Label>
                    <Select id="w-loc" value={wLocId} onChange={(e) => setWLocId(e.target.value)}>
                      {kitchenLocations.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="w-unit">Satuan</Label>
                    <Select id="w-unit" required value={wUnitId} onChange={(e) => setWUnitId(e.target.value)}>
                      <option value="">Satuan...</option>
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="w-qty">Qty Waste</Label>
                    <Input id="w-qty" type="number" step="0.01" min="0.01" required value={wQty} onChange={(e) => setWQty(e.target.value)} />
                  </div>
                  <div>
                    <Label htmlFor="w-reason">Alasan Waste</Label>
                    <Select id="w-reason" value={wReason} onChange={(e) => setWReason(e.target.value as WasteReason)}>
                      {WASTE_REASONS.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <Label htmlFor="w-date">Tanggal</Label>
                    <Input id="w-date" type="date" required value={wDate} onChange={(e) => setWDate(e.target.value)} />
                  </div>
                  <div className="sm:col-span-2">
                    <Label htmlFor="w-notes">Keterangan Tambahan</Label>
                    <Input id="w-notes" value={wNotes} onChange={(e) => setWNotes(e.target.value)} placeholder="Kronologi singkat" />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                    <Button type="submit" variant="destructive" disabled={submitting}>
                      <Trash2 className="h-4 w-4" />
                      <span>POST Transaksi Waste</span>
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>Daftar Transaksi Waste</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4 font-semibold">No Waste</th>
                      <th className="py-2.5 px-4 font-semibold">Tanggal</th>
                      <th className="py-2.5 px-4 font-semibold">Bahan</th>
                      <th className="py-2.5 px-4 font-semibold">Lokasi</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Qty (Base)</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Nilai Kerugian</th>
                      <th className="py-2.5 px-4 font-semibold">Alasan</th>
                      <th className="py-2.5 px-4 font-semibold">Pelapor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {wasteList.map((w) => (
                      <tr key={w.id}>
                        <td className="py-2.5 px-4 font-mono font-medium">{w.waste_no}</td>
                        <td className="py-2.5 px-4 font-mono">{formatDateID(w.waste_date)}</td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{w.item_name}</td>
                        <td className="py-2.5 px-4 text-slate-600">{w.location_name}</td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-600">
                          -{formatNumberID(w.base_qty)} {w.base_unit_code}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">{formatCurrencyID(w.total_cost)}</td>
                        <td className="py-2.5 px-4 text-slate-700">{w.reason}</td>
                        <td className="py-2.5 px-4 text-slate-600">{w.created_by_name}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {subTab === 'stockcard' && (
        <Card>
          <CardHeader>
            <CardTitle>Stock Card Kitchen (Kartu Stok Dapur)</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Tanggal</th>
                    <th className="py-2.5 px-4 font-semibold">No Transaksi</th>
                    <th className="py-2.5 px-4 font-semibold">Bahan</th>
                    <th className="py-2.5 px-4 font-semibold">Tipe</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Masuk</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Keluar</th>
                    <th className="py-2.5 px-4 font-semibold text-right">Saldo Akhir</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {kitchenMovements.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 px-4 font-mono">{formatDateID(m.transaction_date)}</td>
                      <td className="py-2.5 px-4 font-mono">{m.transaction_no}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{m.item_name}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{m.movement_type}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                        {m.qty_in > 0 ? `+${formatNumberID(m.qty_in)}` : '-'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-red-600">
                        {m.qty_out > 0 ? `-${formatNumberID(m.qty_out)}` : '-'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatNumberID(m.balance_after)} {m.base_unit_code}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
