import React, { useEffect, useState, useCallback } from 'react';
import { Check, RotateCcw, X } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateID, formatDateTimeID, formatNumberID, todayJakartaISO } from '../lib/inventoryMath';
import type {
  IngredientItem,
  StockAdjustment,
  StockMovement,
  StocktakeSession,
  StorageLocation,
  UserRole,
} from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Label, Select } from '../components/ui/input';
import { Modal } from '../components/ui/dialog';

interface AdjustmentViewProps {
  userRole: UserRole;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function AdjustmentView({ userRole, onToast }: AdjustmentViewProps) {
  const canRequest = ['super_admin', 'store_manager', 'supervisor'].includes(userRole);
  const canApprove = ['super_admin', 'store_manager'].includes(userRole);

  const [adjustments, setAdjustments] = useState<StockAdjustment[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [items, setItems] = useState<IngredientItem[]>([]);
  const [locations, setLocations] = useState<StorageLocation[]>([]);
  const [sessions, setSessions] = useState<StocktakeSession[]>([]);

  const [itemId, setItemId] = useState('');
  const [locationId, setLocationId] = useState('3');
  const [adjDate, setAdjDate] = useState(todayJakartaISO());
  const [qtyChange, setQtyChange] = useState('');
  const [refSoId, setRefSoId] = useState('');
  const [invRef, setInvRef] = useState('');
  const [reason, setReason] = useState('');

  const [reverseTarget, setReverseTarget] = useState<StockMovement | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const loadAll = useCallback(async () => {
    const [aRes, mRes, masterRes, soRes] = await Promise.all([
      api.getAdjustments(),
      api.getMovements(),
      api.getMasterAll(),
      api.getStocktakes(),
    ]);
    setAdjustments(aRes.adjustments);
    setMovements(mRes.movements);
    setItems(masterRes.items);
    setLocations(masterRes.locations);
    setSessions(soRes.sessions);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.createAdjustment({
        adjustment_date: adjDate,
        location_id: Number(locationId),
        item_id: Number(itemId),
        reference_so_id: refSoId ? Number(refSoId) : null,
        investigation_ref: invRef || undefined,
        reason,
        qty_change: Number(qtyChange),
      });
      setQtyChange('');
      setReason('');
      setInvRef('');
      await loadAll();
      onToast(`Usulan adjustment ${res.adjustment_no} diajukan (menunggu approval Manager/Admin).`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal membuat adjustment', 'error');
    }
  };

  const handleDecision = async (id: number, decision: 'APPROVED' | 'REJECTED') => {
    try {
      await api.decideAdjustment(id, decision);
      await loadAll();
      onToast(
        decision === 'APPROVED'
          ? 'Adjustment disetujui! Saldo stok dan Stock Ledger telah diperbarui.'
          : 'Adjustment ditolak.',
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memproses approval', 'error');
    }
  };

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    try {
      const res = await api.reverseMovement(reverseTarget.id, reverseReason);
      setReverseTarget(null);
      setReverseReason('');
      await loadAll();
      onToast(`Reversal ${res.reversalNo} berhasil diposting. Saldo akhir: ${formatNumberID(res.balanceAfter)}.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal melakukan reversal', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {canRequest && (
        <Card>
          <CardHeader>
            <CardTitle>Ajukan Stock Adjustment (Koreksi Selisih)</CardTitle>
            <CardDescription>
              Wajib menyertakan alasan dan referensi SO atau nomor investigasi. Adjustment baru berlaku setelah di-approve Store Manager / Super Admin.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateAdjustment} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
              <div>
                <Label htmlFor="adj-item">Bahan Baku</Label>
                <Select id="adj-item" required value={itemId} onChange={(e) => setItemId(e.target.value)}>
                  <option value="">Pilih bahan...</option>
                  {items.map((it) => (
                    <option key={it.id} value={it.id}>
                      {it.sku} - {it.name} ({it.base_unit_code})
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="adj-loc">Lokasi</Label>
                <Select id="adj-loc" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="adj-qty">Perubahan Qty (+/- Base Unit)</Label>
                <Input
                  id="adj-qty"
                  type="number"
                  step="0.01"
                  required
                  value={qtyChange}
                  onChange={(e) => setQtyChange(e.target.value)}
                  placeholder="Contoh: -1.5 atau 2"
                />
              </div>
              <div>
                <Label htmlFor="adj-date">Tanggal</Label>
                <Input id="adj-date" type="date" required value={adjDate} onChange={(e) => setAdjDate(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="adj-so">Referensi Sesi SO (Opsional)</Label>
                <Select id="adj-so" value={refSoId} onChange={(e) => setRefSoId(e.target.value)}>
                  <option value="">-- Pilih jika dari SO --</option>
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.session_no}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <Label htmlFor="adj-inv">Ref Investigasi (Wajib jika tanpa SO)</Label>
                <Input id="adj-inv" value={invRef} onChange={(e) => setInvRef(e.target.value)} placeholder="INV-SELISIH-01" />
              </div>
              <div className="sm:col-span-2">
                <Label htmlFor="adj-reason">Alasan Adjustment (Wajib)</Label>
                <Input
                  id="adj-reason"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Jelaskan hasil investigasi selisih"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                <Button type="submit" variant="primary">
                  Ajukan Adjustment untuk Approval
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Adjustment Queue */}
      <Card>
        <CardHeader>
          <CardTitle>Daftar Stock Adjustment &amp; Approval</CardTitle>
          <CardDescription>
            Setelah berstatus APPROVED atau REJECTED, dokumen terkunci permanen
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">No Adjustment</th>
                  <th className="py-2.5 px-4 font-semibold">Bahan &amp; Lokasi</th>
                  <th className="py-2.5 px-4 font-semibold">Referensi &amp; Alasan</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Sebelum → Sesudah</th>
                  <th className="py-2.5 px-4 font-semibold">Pembuat / Approver</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {adjustments.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 px-4 font-mono font-medium">
                      <div>{a.adjustment_no}</div>
                      <div className="text-[11px] text-slate-500">{formatDateID(a.adjustment_date)}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{a.item_name}</div>
                      <div className="text-slate-500">{a.location_name}</div>
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-mono text-[11px] text-blue-700">
                        {a.reference_so_no ?? a.investigation_ref ?? '-'}
                      </div>
                      <div className="text-slate-700">{a.reason}</div>
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      <div>
                        {formatNumberID(a.qty_before)} → <strong>{formatNumberID(a.qty_after)}</strong> {a.base_unit_code}
                      </div>
                      <div className={a.qty_change < 0 ? 'text-red-600' : 'text-emerald-700'}>
                        ({a.qty_change > 0 ? `+${formatNumberID(a.qty_change)}` : formatNumberID(a.qty_change)})
                      </div>
                    </td>
                    <td className="py-2.5 px-4 text-slate-600">
                      <div>Buat: {a.created_by_name}</div>
                      {a.approved_by_name && (
                        <div className="text-[11px] text-slate-500">
                          App: {a.approved_by_name} · {formatDateTimeID(a.approved_at)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-4 font-mono font-semibold">
                      <span
                        className={
                          a.status === 'APPROVED'
                            ? 'text-emerald-700'
                            : a.status === 'REJECTED'
                              ? 'text-red-600'
                              : 'text-amber-700'
                        }
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      {a.status === 'PENDING' && canApprove ? (
                        <div className="flex justify-end gap-1.5">
                          <Button size="sm" variant="success" onClick={() => handleDecision(a.id, 'APPROVED')}>
                            <Check className="h-3.5 w-3.5" />
                            <span>Approve</span>
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => handleDecision(a.id, 'REJECTED')}>
                            <X className="h-3.5 w-3.5 text-red-600" />
                            <span>Tolak</span>
                          </Button>
                        </div>
                      ) : (
                        <span className="text-slate-400">
                          {a.status === 'PENDING' ? 'Menunggu Manager' : 'Final'}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Immutable Ledger & Reversal */}
      <Card>
        <CardHeader>
          <CardTitle>Stock Ledger &amp; Reversal Koreksi Transaksi POSTED</CardTitle>
          <CardDescription>
            Mutasi yang sudah POSTED tidak boleh diedit atau dihapus. Gunakan Reversal untuk membuat jurnal pembalik resmi.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">No Transaksi</th>
                  <th className="py-2.5 px-4 font-semibold">Tanggal</th>
                  <th className="py-2.5 px-4 font-semibold">Bahan &amp; Lokasi</th>
                  <th className="py-2.5 px-4 font-semibold">Movement</th>
                  <th className="py-2.5 px-4 font-semibold text-right">In / Out</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Saldo Setelah</th>
                  <th className="py-2.5 px-4 font-semibold text-right">Reversal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {movements.slice(0, 40).map((m) => (
                  <tr key={m.id}>
                    <td className="py-2 px-4 font-mono text-slate-900">{m.transaction_no}</td>
                    <td className="py-2 px-4 font-mono text-slate-600">{formatDateID(m.transaction_date)}</td>
                    <td className="py-2 px-4">
                      <span className="font-medium text-slate-900">{m.item_name}</span>
                      <span className="mx-1.5 text-slate-300">·</span>
                      <span className="text-slate-500">{m.location_name}</span>
                    </td>
                    <td className="py-2 px-4 font-mono text-slate-700">{m.movement_type}</td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums">
                      {m.qty_in > 0 && <span className="text-emerald-700">+{formatNumberID(m.qty_in)}</span>}
                      {m.qty_out > 0 && <span className="text-red-600">-{formatNumberID(m.qty_out)}</span>}
                    </td>
                    <td className="py-2 px-4 text-right font-mono tabular-nums font-semibold">
                      {formatNumberID(m.balance_after)} {m.base_unit_code}
                    </td>
                    <td className="py-2 px-4 text-right">
                      {canApprove && m.movement_type !== 'REVERSAL' && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setReverseTarget(m);
                            setReverseReason('');
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reverse</span>
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Modal
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        title={`Reversal Mutasi ${reverseTarget?.transaction_no ?? ''}`}
        subtitle="Sistem akan membuat mutasi pembalik resmi tanpa mengubah atau menghapus catatan lama."
      >
        <form onSubmit={handleConfirmReverse} className="space-y-4">
          <div>
            <Label htmlFor="rev-reason">Alasan Reversal (Wajib)</Label>
            <Input
              id="rev-reason"
              required
              value={reverseReason}
              onChange={(e) => setReverseReason(e.target.value)}
              placeholder="Contoh: Salah input jumlah faktur"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReverseTarget(null)}>
              Batal
            </Button>
            <Button type="submit" variant="destructive">
              Eksekusi Reversal
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
