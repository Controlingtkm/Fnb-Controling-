import React, { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import { computeLineSubtotal, formatCurrencyID, formatDateID, formatNumberID, todayJakartaISO } from '../lib/inventoryMath';
import type { GoodsReceipt, IngredientItem, StorageLocation, Supplier, Unit, UserRole } from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Label, Select } from '../components/ui/input';

interface ReceivingViewProps {
  userRole: UserRole;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

interface DraftLine {
  item_id: string;
  unit_id: string;
  qty: string;
  unit_cost: string;
  batch_number: string;
  expiry_date: string;
}

export function ReceivingView({ userRole, onToast }: ReceivingViewProps) {
  const canCreate = ['super_admin', 'store_manager', 'supervisor'].includes(userRole);
  const [receipts, setReceipts] = useState<GoodsReceipt[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [locations, setLocations] = useState<StorageLocation[]>([]);
  const [items, setItems] = useState<IngredientItem[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);

  const [supplierId, setSupplierId] = useState('');
  const [invoiceNo, setInvoiceNo] = useState('');
  const [destLocationId, setDestLocationId] = useState('');
  const [receiptDate, setReceiptDate] = useState(todayJakartaISO());
  const [notes, setNotes] = useState('');
  const [proofNote, setProofNote] = useState('');
  const [lines, setLines] = useState<DraftLine[]>([
    { item_id: '', unit_id: '', qty: '1', unit_cost: '0', batch_number: '', expiry_date: '' },
  ]);
  const [submitting, setSubmitting] = useState(false);

  const loadAll = useCallback(async () => {
    const [rRes, mRes] = await Promise.all([api.getReceipts(), api.getMasterAll()]);
    setReceipts(rRes.receipts);
    setSuppliers(mRes.suppliers);
    const whLocs = mRes.locations.filter((l) => l.location_type === 'WAREHOUSE_DRY' || l.location_type === 'WAREHOUSE_COLD');
    setLocations(whLocs);
    if (!destLocationId && whLocs[0]) setDestLocationId(String(whLocs[0].id));
    setItems(mRes.items.filter((i) => i.is_active));
    setUnits(mRes.units);
  }, [destLocationId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleItemChange = (idx: number, itemId: string) => {
    const found = items.find((i) => String(i.id) === itemId);
    setLines((prev) =>
      prev.map((ln, i) =>
        i === idx
          ? {
              ...ln,
              item_id: itemId,
              unit_id: found ? String(found.purchase_unit_id) : ln.unit_id,
            }
          : ln
      )
    );
  };

  const draftTotal = lines.reduce((acc, ln) => {
    const q = Number(ln.qty || 0);
    const c = Number(ln.unit_cost || 0);
    return acc + (q > 0 && c >= 0 ? computeLineSubtotal(q, c) : 0);
  }, 0);

  const handleSaveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const validLines = lines.map((ln) => ({
        item_id: Number(ln.item_id),
        unit_id: Number(ln.unit_id),
        qty: Number(ln.qty),
        unit_cost: Number(ln.unit_cost),
        batch_number: ln.batch_number || undefined,
        expiry_date: ln.expiry_date || undefined,
      }));
      await api.createReceipt({
        supplier_id: Number(supplierId),
        invoice_no: invoiceNo,
        destination_location_id: Number(destLocationId),
        receipt_date: receiptDate,
        notes,
        proof_note: proofNote,
        items: validLines,
      });
      setInvoiceNo('');
      setNotes('');
      setProofNote('');
      setLines([{ item_id: '', unit_id: '', qty: '1', unit_cost: '0', batch_number: '', expiry_date: '' }]);
      await loadAll();
      onToast('Draft penerimaan barang tersimpan. Silakan cek lalu klik POST.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menyimpan draft penerimaan', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePost = async (id: number) => {
    setSubmitting(true);
    try {
      const res = await api.postReceipt(id);
      await loadAll();
      onToast(`Penerimaan ${res.receiptNo} berhasil di-POST (${formatCurrencyID(res.totalAmount)}). Stok gudang bertambah.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal posting penerimaan', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteDraft = async (id: number) => {
    try {
      await api.deleteReceipt(id);
      await loadAll();
      onToast('Draft penerimaan dihapus.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menghapus draft', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {canCreate && (
        <Card>
          <CardHeader>
            <CardTitle>Buat Draft Penerimaan Barang (Goods Receiving)</CardTitle>
            <CardDescription>
              Pilih Dry Storage atau Cold Storage, masukkan batch &amp; expiry date, periksa subtotal lalu POST ke Stock Ledger
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSaveDraft} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <Label htmlFor="rcv-sup">Supplier</Label>
                  <Select id="rcv-sup" required value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                    <option value="">Pilih supplier...</option>
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="rcv-inv">Nomor Invoice</Label>
                  <Input
                    id="rcv-inv"
                    required
                    value={invoiceNo}
                    onChange={(e) => setInvoiceNo(e.target.value)}
                    placeholder="INV-2026-001"
                  />
                </div>
                <div>
                  <Label htmlFor="rcv-loc">Lokasi Gudang Tujuan</Label>
                  <Select
                    id="rcv-loc"
                    required
                    value={destLocationId}
                    onChange={(e) => setDestLocationId(e.target.value)}
                  >
                    {locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div>
                  <Label htmlFor="rcv-date">Tanggal Penerimaan</Label>
                  <Input id="rcv-date" type="date" required value={receiptDate} onChange={(e) => setReceiptDate(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="rcv-proof">Ref Bukti Terima (Opsional)</Label>
                  <Input
                    id="rcv-proof"
                    value={proofNote}
                    onChange={(e) => setProofNote(e.target.value)}
                    placeholder="Surat Jalan #..."
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700">Daftar Item Diterima</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() =>
                      setLines((p) => [
                        ...p,
                        { item_id: '', unit_id: '', qty: '1', unit_cost: '0', batch_number: '', expiry_date: '' },
                      ])
                    }
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Baris</span>
                  </Button>
                </div>

                <div className="space-y-2">
                  {lines.map((ln, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end rounded-lg border border-slate-200 p-3 bg-slate-50/50"
                    >
                      <div className="sm:col-span-3">
                        <Label>Bahan Baku</Label>
                        <Select required value={ln.item_id} onChange={(e) => handleItemChange(idx, e.target.value)}>
                          <option value="">Pilih bahan...</option>
                          {items.map((it) => (
                            <option key={it.id} value={it.id}>
                              {it.sku} - {it.name}
                            </option>
                          ))}
                        </Select>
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
                      <div className="sm:col-span-1">
                        <Label>Qty</Label>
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
                      <div className="sm:col-span-2">
                        <Label>Harga Satuan (Rp)</Label>
                        <Input
                          type="number"
                          step="1"
                          min="0"
                          required
                          value={ln.unit_cost}
                          onChange={(e) =>
                            setLines((p) => p.map((x, i) => (i === idx ? { ...x, unit_cost: e.target.value } : x)))
                          }
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <Label>Batch No</Label>
                        <Input
                          value={ln.batch_number}
                          onChange={(e) =>
                            setLines((p) => p.map((x, i) => (i === idx ? { ...x, batch_number: e.target.value } : x)))
                          }
                          placeholder="BATCH-01"
                        />
                      </div>
                      <div className="sm:col-span-2 flex gap-1.5 items-end">
                        <div className="flex-1">
                          <Label>Expired</Label>
                          <Input
                            type="date"
                            value={ln.expiry_date}
                            onChange={(e) =>
                              setLines((p) => p.map((x, i) => (i === idx ? { ...x, expiry_date: e.target.value } : x)))
                            }
                          />
                        </div>
                        {lines.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label="Hapus baris"
                            onClick={() => setLines((p) => p.filter((_, i) => i !== idx))}
                          >
                            <Trash2 className="h-4 w-4 text-red-600" />
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
                <div className="flex-1 max-w-md">
                  <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Catatan penerimaan (opsional)" />
                </div>
                <div className="flex items-center gap-4">
                  <div className="text-right">
                    <div className="text-[11px] text-slate-500">Estimasi Subtotal</div>
                    <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                      {formatCurrencyID(draftTotal)}
                    </div>
                  </div>
                  <Button type="submit" variant="primary" disabled={submitting}>
                    Simpan Draft Penerimaan
                  </Button>
                </div>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {/* Receipts List */}
      <Card>
        <CardHeader>
          <CardTitle>Riwayat Dokumen Penerimaan Barang</CardTitle>
          <CardDescription>
            Transaksi berstatus POSTED bersifat permanen (tidak dapat diedit atau dihapus)
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">No Receiving</th>
                  <th className="py-3 px-4 font-semibold">Tanggal</th>
                  <th className="py-3 px-4 font-semibold">Invoice</th>
                  <th className="py-3 px-4 font-semibold">Supplier</th>
                  <th className="py-3 px-4 font-semibold">Gudang Tujuan</th>
                  <th className="py-3 px-4 font-semibold">Detail Item</th>
                  <th className="py-3 px-4 font-semibold text-right">Total</th>
                  <th className="py-3 px-4 font-semibold">Status</th>
                  <th className="py-3 px-4 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {receipts.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/80">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900">{r.receipt_no}</td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-600">{formatDateID(r.receipt_date)}</td>
                    <td className="py-3 px-4 font-mono text-slate-700">{r.invoice_no}</td>
                    <td className="py-3 px-4 text-slate-900">{r.supplier_name}</td>
                    <td className="py-3 px-4 text-slate-700">{r.destination_location_name}</td>
                    <td className="py-3 px-4 text-slate-600">
                      {r.items?.map((it) => (
                        <div key={it.id}>
                          {it.item_name}: <span className="font-mono">{formatNumberID(it.qty)} {it.unit_code}</span>
                          {it.expiry_date ? ` · Exp ${formatDateID(it.expiry_date)}` : ''}
                        </div>
                      ))}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-medium text-slate-900">
                      {formatCurrencyID(r.total_amount)}
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`font-mono font-semibold ${
                          r.status === 'POSTED' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {r.status === 'DRAFT' && canCreate ? (
                        <div className="flex justify-end gap-1.5">
                          <Button size="sm" variant="success" disabled={submitting} onClick={() => handlePost(r.id)}>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            <span>POST</span>
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            aria-label={`Hapus draft ${r.receipt_no}`}
                            onClick={() => handleDeleteDraft(r.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-red-600" />
                          </Button>
                        </div>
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
