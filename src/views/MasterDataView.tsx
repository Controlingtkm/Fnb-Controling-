import React, { useEffect, useState, useCallback } from 'react';
import { Plus, Search } from 'lucide-react';
import { api } from '../lib/api';
import { formatNumberID } from '../lib/inventoryMath';
import type {
  Category,
  IngredientItem,
  SoFrequency,
  StorageLocation,
  Supplier,
  Unit,
  UserRole,
} from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Label, Select } from '../components/ui/input';
import { Modal } from '../components/ui/dialog';

interface MasterDataViewProps {
  userRole: UserRole;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function MasterDataView({ userRole, onToast }: MasterDataViewProps) {
  const canEdit = userRole === 'super_admin' || userRole === 'store_manager';
  const [subTab, setSubTab] = useState<'items' | 'categories' | 'units' | 'locations' | 'suppliers' | 'schedules'>('items');
  const [search, setSearch] = useState('');
  const [sortAsc, setSortAsc] = useState(true);

  const [items, setItems] = useState<IngredientItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [units, setUnits] = useState<Unit[]>([]);
  const [locations, setLocations] = useState<StorageLocation[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [schedules, setSchedules] = useState<
    Array<{ id: number; sku: string; item_name: string; location_name: string; frequency: string }>
  >([]);

  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [newItem, setNewItem] = useState({
    sku: '',
    name: '',
    category_id: '',
    base_unit_id: '',
    purchase_unit_id: '',
    purchase_to_base_factor: '1',
    min_stock: '0',
    max_stock: '100',
    is_critical: false,
    so_frequency: 'WEEKLY' as SoFrequency,
  });

  const [catName, setCatName] = useState('');
  const [unitCode, setUnitCode] = useState('');
  const [unitName, setUnitName] = useState('');
  const [locCode, setLocCode] = useState('');
  const [locName, setLocName] = useState('');
  const [locType, setLocType] = useState<'WAREHOUSE_DRY' | 'WAREHOUSE_COLD' | 'KITCHEN' | 'SUBLOCATION'>('SUBLOCATION');
  const [supName, setSupName] = useState('');
  const [supContact, setSupContact] = useState('');
  const [supAddress, setSupAddress] = useState('');

  const loadMaster = useCallback(async () => {
    const data = await api.getMasterAll();
    setItems(data.items);
    setCategories(data.categories);
    setUnits(data.units);
    setLocations(data.locations);
    setSuppliers(data.suppliers);
    setSchedules(data.schedules);
  }, []);

  useEffect(() => {
    void loadMaster();
  }, [loadMaster]);

  const filteredItems = items
    .filter((it) => {
      const q = search.toLowerCase();
      return (
        it.sku.toLowerCase().includes(q) ||
        it.name.toLowerCase().includes(q) ||
        (it.category_name ?? '').toLowerCase().includes(q)
      );
    })
    .sort((a, b) => (sortAsc ? a.sku.localeCompare(b.sku) : b.sku.localeCompare(a.sku)));

  const handleCreateItem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createItem({
        ...newItem,
        category_id: Number(newItem.category_id),
        base_unit_id: Number(newItem.base_unit_id),
        purchase_unit_id: Number(newItem.purchase_unit_id),
        purchase_to_base_factor: Number(newItem.purchase_to_base_factor),
        min_stock: Number(newItem.min_stock),
        max_stock: Number(newItem.max_stock),
      });
      setItemModalOpen(false);
      setNewItem({
        sku: '',
        name: '',
        category_id: '',
        base_unit_id: '',
        purchase_unit_id: '',
        purchase_to_base_factor: '1',
        min_stock: '0',
        max_stock: '100',
        is_critical: false,
        so_frequency: 'WEEKLY',
      });
      await loadMaster();
      onToast('Bahan baku berhasil ditambahkan ke Master Data.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal menyimpan bahan', 'error');
    }
  };

  const handleToggleItemStatus = async (item: IngredientItem) => {
    try {
      await api.updateItem(item.id, { is_active: item.is_active ? 0 : 1 });
      await loadMaster();
      onToast(`Status ${item.name} diperbarui.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memperbarui status', 'error');
    }
  };

  const handleChangeFrequency = async (item: IngredientItem, freq: SoFrequency) => {
    try {
      await api.updateItem(item.id, { so_frequency: freq });
      await loadMaster();
      onToast(`Jadwal SO ${item.sku} diubah menjadi ${freq}.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal memperbarui jadwal SO', 'error');
    }
  };

  return (
    <div className="space-y-5">
      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        {(
          [
            ['items', 'Bahan Baku'],
            ['categories', 'Kategori'],
            ['units', 'Satuan & Konversi'],
            ['locations', 'Lokasi Penyimpanan'],
            ['suppliers', 'Supplier'],
            ['schedules', 'Jadwal SO'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSubTab(key)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              subTab === key ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'items' && (
        <Card>
          <CardHeader className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <CardTitle>Master Ingredients ({filteredItems.length})</CardTitle>
              <CardDescription>
                Seluruh perhitungan stok dikonversi otomatis ke Base Unit agar akurat
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative w-60">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari SKU / nama / kategori..."
                  className="pl-9"
                />
              </div>
              <Button variant="outline" size="sm" onClick={() => setSortAsc((v) => !v)}>
                Urut SKU {sortAsc ? 'A-Z' : 'Z-A'}
              </Button>
              {canEdit && (
                <Button variant="primary" size="sm" onClick={() => setItemModalOpen(true)}>
                  <Plus className="h-4 w-4" />
                  <span>Tambah Bahan</span>
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4 font-semibold">SKU</th>
                    <th className="py-3 px-4 font-semibold">Nama Bahan</th>
                    <th className="py-3 px-4 font-semibold">Kategori</th>
                    <th className="py-3 px-4 font-semibold">Base / Beli (Konversi)</th>
                    <th className="py-3 px-4 font-semibold text-right">Min / Max</th>
                    <th className="py-3 px-4 font-semibold">Kritis</th>
                    <th className="py-3 px-4 font-semibold">Jadwal SO</th>
                    <th className="py-3 px-4 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredItems.map((it) => (
                    <tr key={it.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-4 font-mono font-medium text-slate-900">{it.sku}</td>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{it.name}</td>
                      <td className="py-2.5 px-4 text-slate-600">{it.category_name}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700">
                        {it.base_unit_code} · 1 {it.purchase_unit_code} = {formatNumberID(it.purchase_to_base_factor)} {it.base_unit_code}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700">
                        {formatNumberID(it.min_stock)} / {formatNumberID(it.max_stock)}
                      </td>
                      <td className="py-2.5 px-4">
                        {it.is_critical ? (
                          <span className="font-medium text-red-600">Kritis</span>
                        ) : (
                          <span className="text-slate-500">Standar</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {canEdit ? (
                          <Select
                            aria-label={`Jadwal SO ${it.name}`}
                            value={it.so_frequency}
                            onChange={(e) => handleChangeFrequency(it, e.target.value as SoFrequency)}
                            className="h-8 text-xs w-28"
                          >
                            <option value="DAILY">DAILY</option>
                            <option value="WEEKLY">WEEKLY</option>
                            <option value="CRITICAL">CRITICAL</option>
                            <option value="NONE">NONE</option>
                          </Select>
                        ) : (
                          <span className="font-mono text-slate-700">{it.so_frequency}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-4">
                        {canEdit ? (
                          <button
                            type="button"
                            onClick={() => handleToggleItemStatus(it)}
                            className={`text-xs font-medium underline-offset-2 hover:underline cursor-pointer ${
                              it.is_active ? 'text-emerald-700' : 'text-slate-400'
                            }`}
                          >
                            {it.is_active ? 'Aktif' : 'Nonaktif'}
                          </button>
                        ) : (
                          <span className={it.is_active ? 'text-emerald-700' : 'text-slate-400'}>
                            {it.is_active ? 'Aktif' : 'Nonaktif'}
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
      )}

      {subTab === 'categories' && (
        <Card>
          <CardHeader>
            <CardTitle>Master Kategori Bahan</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canEdit && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api.createCategory({ name: catName });
                    setCatName('');
                    await loadMaster();
                    onToast('Kategori ditambahkan.', 'success');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Gagal menambah kategori', 'error');
                  }
                }}
                className="flex flex-col sm:flex-row gap-3 items-end max-w-md"
              >
                <div className="flex-1 w-full">
                  <Label htmlFor="cat-name">Nama Kategori Baru</Label>
                  <Input id="cat-name" required value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Contoh: Frozen Pastry" />
                </div>
                <Button type="submit" variant="primary">Simpan</Button>
              </form>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {categories.map((c) => (
                <div key={c.id} className="rounded-lg border border-slate-200 px-3.5 py-2.5 text-sm font-medium text-slate-800">
                  {c.name}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {subTab === 'units' && (
        <Card>
          <CardHeader>
            <CardTitle>Master Satuan &amp; Aturan Konversi</CardTitle>
            <CardDescription>Contoh standar: 1 Kg = 1.000 Gram · 1 Liter = 1.000 Ml</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {canEdit && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api.createUnit({ code: unitCode, name: unitName });
                    setUnitCode('');
                    setUnitName('');
                    await loadMaster();
                    onToast('Satuan ditambahkan.', 'success');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Gagal menambah satuan', 'error');
                  }
                }}
                className="flex flex-col sm:flex-row gap-3 items-end max-w-xl"
              >
                <div className="w-full sm:w-32">
                  <Label htmlFor="unit-code">Kode</Label>
                  <Input id="unit-code" required value={unitCode} onChange={(e) => setUnitCode(e.target.value)} placeholder="Galon" />
                </div>
                <div className="flex-1 w-full">
                  <Label htmlFor="unit-name">Nama Satuan</Label>
                  <Input id="unit-name" required value={unitName} onChange={(e) => setUnitName(e.target.value)} placeholder="Galon 19 Liter" />
                </div>
                <Button type="submit" variant="primary">Tambah Satuan</Button>
              </form>
            )}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              {units.map((u) => (
                <div key={u.id} className="rounded-lg border border-slate-200 px-3.5 py-2.5 text-xs">
                  <div className="font-mono font-semibold text-slate-900">{u.code}</div>
                  <div className="text-slate-500 mt-0.5">{u.name}</div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {subTab === 'locations' && (
        <Card>
          <CardHeader>
            <CardTitle>Lokasi Penyimpanan (Storage Locations)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {userRole === 'super_admin' && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api.createLocation({ code: locCode, name: locName, location_type: locType });
                    setLocCode('');
                    setLocName('');
                    await loadMaster();
                    onToast('Lokasi penyimpanan ditambahkan.', 'success');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Gagal menambah lokasi', 'error');
                  }
                }}
                className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <Label htmlFor="loc-code">Kode Lokasi</Label>
                  <Input id="loc-code" required value={locCode} onChange={(e) => setLocCode(e.target.value)} placeholder="KIT-BAR" />
                </div>
                <div>
                  <Label htmlFor="loc-name">Nama Lokasi</Label>
                  <Input id="loc-name" required value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="Bar Beverage Station" />
                </div>
                <div>
                  <Label htmlFor="loc-type">Tipe</Label>
                  <Select id="loc-type" value={locType} onChange={(e) => setLocType(e.target.value as typeof locType)}>
                    <option value="WAREHOUSE_DRY">Dry Storage</option>
                    <option value="WAREHOUSE_COLD">Cold Storage</option>
                    <option value="KITCHEN">Kitchen</option>
                    <option value="SUBLOCATION">Sublokasi</option>
                  </Select>
                </div>
                <Button type="submit" variant="primary">Tambah Lokasi</Button>
              </form>
            )}
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {locations.map((l) => (
                <div key={l.id} className="px-4 py-3 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-mono font-semibold text-slate-900">{l.code}</span>
                    <span className="mx-2 text-slate-300">·</span>
                    <span className="font-medium text-slate-800">{l.name}</span>
                  </div>
                  <span className="text-slate-500">{l.location_type}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {subTab === 'suppliers' && (
        <Card>
          <CardHeader>
            <CardTitle>Master Supplier</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {canEdit && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await api.createSupplier({ name: supName, contact: supContact, address: supAddress });
                    setSupName('');
                    setSupContact('');
                    setSupAddress('');
                    await loadMaster();
                    onToast('Supplier berhasil disimpan.', 'success');
                  } catch (err) {
                    onToast(err instanceof Error ? err.message : 'Gagal menambah supplier', 'error');
                  }
                }}
                className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end"
              >
                <div>
                  <Label htmlFor="sup-name">Nama Supplier</Label>
                  <Input id="sup-name" required value={supName} onChange={(e) => setSupName(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="sup-contact">Kontak</Label>
                  <Input id="sup-contact" value={supContact} onChange={(e) => setSupContact(e.target.value)} />
                </div>
                <div>
                  <Label htmlFor="sup-addr">Alamat</Label>
                  <Input id="sup-addr" value={supAddress} onChange={(e) => setSupAddress(e.target.value)} />
                </div>
                <Button type="submit" variant="primary">Tambah Supplier</Button>
              </form>
            )}
            <div className="overflow-x-auto border border-slate-200 rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">Nama Supplier</th>
                    <th className="py-2.5 px-4 font-semibold">Kontak</th>
                    <th className="py-2.5 px-4 font-semibold">Alamat</th>
                    <th className="py-2.5 px-4 font-semibold">Catatan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {suppliers.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{s.name}</td>
                      <td className="py-2.5 px-4 text-slate-700">{s.contact ?? '-'}</td>
                      <td className="py-2.5 px-4 text-slate-600">{s.address ?? '-'}</td>
                      <td className="py-2.5 px-4 text-slate-500">{s.notes ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {subTab === 'schedules' && (
        <Card>
          <CardHeader>
            <CardTitle>Daftar Jadwal Stock Opname Terkonfigurasi</CardTitle>
            <CardDescription>
              Admin/Manager dapat mengubah frekuensi SO langsung pada tab Bahan Baku tanpa mengubah kode
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-2.5 px-4 font-semibold">SKU</th>
                    <th className="py-2.5 px-4 font-semibold">Nama Bahan</th>
                    <th className="py-2.5 px-4 font-semibold">Lokasi</th>
                    <th className="py-2.5 px-4 font-semibold">Frekuensi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {schedules.map((sc) => (
                    <tr key={sc.id}>
                      <td className="py-2 px-4 font-mono">{sc.sku}</td>
                      <td className="py-2 px-4 font-medium text-slate-900">{sc.item_name}</td>
                      <td className="py-2 px-4 text-slate-600">{sc.location_name}</td>
                      <td className="py-2 px-4 font-mono text-blue-700">{sc.frequency}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      <Modal open={itemModalOpen} onClose={() => setItemModalOpen(false)} title="Tambah Bahan Baku Baru">
        <form onSubmit={handleCreateItem} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <Label htmlFor="ni-sku">Kode Item / SKU</Label>
              <Input
                id="ni-sku"
                required
                value={newItem.sku}
                onChange={(e) => setNewItem({ ...newItem, sku: e.target.value })}
                placeholder="SEA-002"
              />
            </div>
            <div>
              <Label htmlFor="ni-name">Nama Bahan</Label>
              <Input
                id="ni-name"
                required
                value={newItem.name}
                onChange={(e) => setNewItem({ ...newItem, name: e.target.value })}
                placeholder="Saos Tiram Botol"
              />
            </div>
            <div>
              <Label htmlFor="ni-cat">Kategori</Label>
              <Select
                id="ni-cat"
                required
                value={newItem.category_id}
                onChange={(e) => setNewItem({ ...newItem, category_id: e.target.value })}
              >
                <option value="">Pilih kategori...</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="ni-freq">Frekuensi SO</Label>
              <Select
                id="ni-freq"
                value={newItem.so_frequency}
                onChange={(e) => setNewItem({ ...newItem, so_frequency: e.target.value as SoFrequency })}
              >
                <option value="DAILY">Daily SO</option>
                <option value="WEEKLY">Weekly SO</option>
                <option value="CRITICAL">Critical SO</option>
                <option value="NONE">Tidak Dijadwalkan</option>
              </Select>
            </div>
            <div>
              <Label htmlFor="ni-base">Base Unit (Satuan Hitung Stok)</Label>
              <Select
                id="ni-base"
                required
                value={newItem.base_unit_id}
                onChange={(e) => setNewItem({ ...newItem, base_unit_id: e.target.value })}
              >
                <option value="">Pilih satuan...</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} - {u.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="ni-purch">Satuan Pembelian</Label>
              <Select
                id="ni-purch"
                required
                value={newItem.purchase_unit_id}
                onChange={(e) => setNewItem({ ...newItem, purchase_unit_id: e.target.value })}
              >
                <option value="">Pilih satuan beli...</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} - {u.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="ni-conv">Konversi (1 Satuan Beli = ? Base Unit)</Label>
              <Input
                id="ni-conv"
                type="number"
                step="0.0001"
                min="0.0001"
                required
                value={newItem.purchase_to_base_factor}
                onChange={(e) => setNewItem({ ...newItem, purchase_to_base_factor: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <Label htmlFor="ni-min">Min Stok</Label>
                <Input
                  id="ni-min"
                  type="number"
                  step="0.01"
                  min="0"
                  value={newItem.min_stock}
                  onChange={(e) => setNewItem({ ...newItem, min_stock: e.target.value })}
                />
              </div>
              <div>
                <Label htmlFor="ni-max">Max Stok</Label>
                <Input
                  id="ni-max"
                  type="number"
                  step="0.01"
                  min="0"
                  value={newItem.max_stock}
                  onChange={(e) => setNewItem({ ...newItem, max_stock: e.target.value })}
                />
              </div>
            </div>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={newItem.is_critical}
              onChange={(e) => setNewItem({ ...newItem, is_critical: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300"
            />
            <span>Tandai sebagai Item Kritis (Critical Item)</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setItemModalOpen(false)}>
              Batal
            </Button>
            <Button type="submit" variant="primary">
              Simpan Bahan
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
