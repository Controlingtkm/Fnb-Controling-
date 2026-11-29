import React, { useEffect, useState, useCallback } from 'react';
import { ArrowRightLeft, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateID, formatNumberID, todayJakartaISO } from '../lib/inventoryMath';
import type { IngredientItem, InventoryBalance, StorageLocation, TransferHeader, Unit, UserRole } from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Label, Select } from '../components/ui/input';

interface TransferViewProps {
  userRole: UserRole;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function TransferView({ userRole, onToast }: TransferViewProps) {
  const canCreate = ['super_admin', 'store_manager', 'supervisor'].includes(userRole);
  const [transfers, setTransfers] = useState<TransferHeader[]>([]);
  const [locations, setLocations] = useState<StorageLocation[]>([]);
  const [items, setItems] = useState<IngredientItem[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [balances, setBalances] = useState<InventoryBalance[]>([]);

  const [sourceLocId, setSourceLocId] = useState('1');
  const [destLocId, setDestLocId] = useState('3');
  const [transferDate, setTransferDate] = useState(todayJakartaISO());
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Array<{ item_id: string; unit_id: string; qty: string }>>([
    { item_id: '', unit_id: '', qty: '1' },
  ]);
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    const [tRes, mRes, bRes] = await Promise.all([api.getTransfers(), api.getMasterAll(), api.getBalances()]);
    setTransfers(tRes.transfers);
    setLocations(mRes.locations);
    setItems(mRes.items.filter((i) => i.is_active));
    setUnits(mRes.units);
    setBalances(bRes.balances);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleItemChange = (idx: number, itemId: string) => {
    const found = items.find((i) => String(i.id) === itemId);
    setLines((p) =>
      p.map((x, i) => (i === idx ? { ...x, item_id: itemId, unit_id: found ? String(found.base_unit_id) : x.unit_id } : x))
    );
  };

  const getAvailableStock = (itemId: string) => {
    if (!itemId || !sourceLocId) return null;
    const b = balances.find((bal) => String(bal.item_id) === itemId && String(bal.location_id) === sourceLocId);
    return b ? `${formatNumberID(b.qty_on_hand)} ${b.base_unit_code}` : '0';
  };

  const handleCreateAndPost = async (e: React.FormEvent, postNow: boolean) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await api.createTransfer({
        transfer_date: transferDate,
        source_location_id: Number(sourceLocId),
        destination_location_id: Number(destLocId),
        notes,
        post_now: postNow,
        items: lines.map((l) => ({
          item_id: Number(l.item_id),
          unit_id: Number(l.unit_id),
          qty: Number(l.qty),
        })),
      });
      setNotes('');
      setLines([{ item_id: '', unit_id: '', qty: '1' }]);
      await loadAll();
      onToast(
        postNow
          ? `Transfer ${res.transferNo ?? ''} berhasil di-POST! Stok sumber berkurang & stok tujuan bertambah atomik.`
          : 'Draft transfer disimpan.',
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Transfer gagal', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostDraft = async (id: number) => {
    setSubmitting(true);
    try {
      const res = await api.postTransfer(id);
      await loadAll();
      onToast(`Transfer ${res.transferNo} berhasil di-POST.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal posting transfer', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Summary by item across posted transfers
  const itemSummary = new Map<string, { name: string; totalBaseQty: number; unit: string }>();
  for (const t of transfers.filter((x) => x.status === 'POSTED')) {
    for (const ln of t.items ?? []) {
      const key = ln.sku ?? String(ln.item_id);
      const cur = itemSummary.get(key) ?? {
        name: ln.item_name ?? key,
        totalBaseQty: 0,
        unit: ln.base_unit_code ?? '',
      };
      cur.totalBaseQty += ln.base_qty;
      itemSummary.set(key, cur);
    }
  }

  return (
    <div className="space-y-6">
      {canCreate && (
        <Card>
          <CardHeader>
            <CardTitle>Transfer Bahan ke Kitchen (1-Step Konfirmasi Atomik)</CardTitle>
            <CardDescription>
              Stok gudang berkurang dan stok kitchen bertambah dalam 1 transaksi database. Stok negatif ditolak otomatis.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => handleCreateAndPost(e, true)} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                <div>
                  <Label htmlFor="trf-src">Lokasi Sumber (Gudang)</Label>
                  <Select id="trf-src" value={sourceLocId} onChange={(e) => setSourceLocId(e.target.value)}>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="trf-dst">Lokasi Tujuan (Kitchen)</Label>
                  <Select id="trf-dst" value={destLocId} onChange={(e) => setDestLocId(e.target.value)}>
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="trf-date">Tanggal Transfer</Label>
                  <Input id="trf-date" type="date" required value={transferDate} onChange={(e) => setTransferDate(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="trf-notes">Catatan</Label>
                  <Input id="trf-notes" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Permintaan shift pagi" />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Item yang Ditransfer</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setLines((p) => [...p, { item_id: '', unit_id: '', qty: '1' }])}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Item</span>
                  </Button>
                </div>
                {lines.map((ln, idx) => (
                  <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end rounded-lg border border-slate-200 p-3 bg-slate-50/50">
                    <div className="sm:col-span-5">
                      <Label>Bahan Baku</Label>
                      <Select required value={ln.item_id} onChange={(e) => handleItemChange(idx, e.target.value)}>
                        <option value="">Pilih bahan...</option>
                        {items.map((it) => {
                          const bal = balances.find(
                            (b) => b.item_id === it.id && String(b.location_id) === sourceLocId
                          );
                          const qtyAvail = bal ? formatNumberID(bal.qty_on_hand) : '0';
                          return (
                            <option key={it.id} value={it.id}>
                              {it.sku} - {it.name} (Tersedia: {qtyAvail} {it.base_unit_code})
                            </option>
                          );
                        })}
                      </Select>
                    </div>
                    <div className="sm:col-span-2">
                      <Label>Stok Tersedia</Label>
                      <div className="h-10 flex items-center px-3 rounded-lg border border-slate-200 bg-white font-mono text-xs text-slate-700">
                        {getAvailableStock(ln.item_id) ?? '-'}
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <Label>Satuan</Label>
                      <Select
                        required
                        value={ln.unit_id}
                        onChange={(e) =>
                          setLines((p) => p.map((x, i) => (i === idx ? { ...x, unit_id: e.target.value } : x)))
                        }
                      >
                        <option value="">Satuan...</option>
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.code}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div className="sm:col-span-3 flex gap-2 items-end">
                      <div className="flex-1">
                        <Label>Qty Transfer</Label>
                        <Input
                          type="number"
                          step="0.01"
                          min="0.01"
                          required
                          value={ln.qty}
                          onChange={(e) =>
                            setLines((p) => p.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))
                          }
                        />
                      </div>
                      {lines.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label="Hapus baris transfer"
                          onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}
                        >
                          <Trash2 className="h-4 w-4 text-red-600" />
                        </Button>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <Button type="button" variant="outline" disabled={submitting} onClick={(e) => handleCreateAndPost(e, false)}>
                  Simpan Draft
                </Button>
                <Button type="submit" variant="primary" disabled={submitting}>
                  <ArrowRightLeft className="h-4 w-4" />
                  <span>Konfirmasi &amp; POST Transfer</span>
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Rekap Total Transfer per Item */}
      <Card>
        <CardHeader>
          <CardTitle>Rekap Total Transfer per Bahan (Posted)</CardTitle>
        </CardHeader>
        <CardContent>
          {itemSummary.size === 0 ? (
            <p className="text-xs text-slate-500">Belum ada transfer yang di-POST.</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {[...itemSummary.entries()].map(([sku, info]) => (
                <div key={sku} className="rounded-lg border border-slate-200 p-3 text-xs">
                  <div className="font-mono text-slate-500">{sku}</div>
                  <div className="font-medium text-slate-900 truncate">{info.name}</div>
                  <div className="mt-1 font-mono font-bold text-blue-700 tabular-nums">
                    {formatNumberID(info.totalBaseQty)} {info.unit}
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Histori Transfer */}
      <Card>
        <CardHeader>
          <CardTitle>Histori Transfer ke Kitchen</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">No Transfer</th>
                  <th className="py-3 px-4 font-semibold">Tanggal</th>
                  <th className="py-3 px-4 font-semibold">Dari → Ke</th>
                  <th className="py-3 px-4 font-semibold">Item &amp; Qty</th>
                  <th className="py-3 px-4 font-semibold">Dibuat Oleh</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {transfers.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">{t.transfer_no}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{formatDateID(t.transfer_date)}</td>
                    <td className="py-3 px-4 text-slate-800">
                      {t.source_location_name} → {t.destination_location_name}
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {t.items?.map((i) => (
                        <div key={i.id}>
                          {i.item_name}: <span className="font-mono">{formatNumberID(i.qty)} {i.unit_code}</span>
                        </div>
                      ))}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{t.created_by_name}</td>
                    <td className="py-3 px-4">
                      <span className={`font-mono font-semibold ${t.status === 'POSTED' ? 'text-emerald-700' : 'text-amber-700'}`}>
                        {t.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {t.status === 'DRAFT' && canCreate ? (
                        <Button size="sm" variant="success" disabled={submitting} onClick={() => handlePostDraft(t.id)}>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>POST</span>
                        </Button>
                      ) : (
                        <span className="text-slate-400">Terkunci</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
