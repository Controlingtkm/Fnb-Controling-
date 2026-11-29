import React, { useEffect, useState, useCallback } from 'react';
import { KeyRound, ShieldAlert, UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { formatDateTimeID } from '../lib/inventoryMath';
import type { UserProfile, UserRole } from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Label, Select } from '../components/ui/input';
import { Modal } from '../components/ui/dialog';

interface UsersAuditViewProps {
  userRole: UserRole;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export function UsersAuditView({ userRole, onToast }: UsersAuditViewProps) {
  const isSuperAdmin = userRole === 'super_admin';
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [logs, setLogs] = useState<
    Array<{
      id: number;
      actor_name: string | null;
      actor_role: string;
      action: string;
      entity_type: string;
      entity_id: string;
      details: string;
      created_at: string;
    }>
  >([]);

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [role, setRole] = useState<UserRole>('crew');
  const [password, setPassword] = useState('');

  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null);
  const [newPassword, setNewPassword] = useState('');

  const loadAll = useCallback(async () => {
    const [uRes, lRes] = await Promise.all([api.getUsers(), api.getAuditLogs()]);
    setUsers(uRes.users);
    setLogs(lRes.logs);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createUser({
        email,
        full_name: fullName,
        role,
        job_title: jobTitle || undefined,
        password,
      });
      setEmail('');
      setFullName('');
      setJobTitle('');
      setPassword('');
      await loadAll();
      onToast('Pengguna baru berhasil dibuat oleh Super Admin.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal membuat pengguna', 'error');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await api.resetUserPassword(resetTarget.id, newPassword);
      onToast(`Password untuk ${resetTarget.full_name} (${resetTarget.email}) berhasil ditetapkan.`, 'success');
      setResetTarget(null);
      setNewPassword('');
      await loadAll();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Gagal mengatur password', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Free-tier & Security notice */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-blue-600" />
            <span>Konfigurasi Free Tier &amp; Keamanan Akses Outlet (&lt; 50 Pengguna)</span>
          </CardTitle>
          <CardDescription>
            Registrasi publik dimatikan. Akun hanya dibuat atau diatur oleh Super Admin. Batas Free Tier: Supabase Free (500 MB DB, 5 GB egress, pause jika tidak aktif 7 hari) &amp; Cloudflare Pages Free (500 build/bln, subdomain gratis *.pages.dev).
          </CardDescription>
        </CardHeader>
      </Card>

      {isSuperAdmin && (
        <Card>
          <CardHeader>
            <CardTitle>Tambah Pengguna Baru (Khusus Super Admin)</CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
              <div>
                <Label htmlFor="u-name">Nama Lengkap</Label>
                <Input id="u-name" required value={fullName} onChange={(e) => setFullName(e.target.value)} placeholder="Contoh: Razan" />
              </div>
              <div>
                <Label htmlFor="u-title">Jabatan</Label>
                <Input id="u-title" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} placeholder="Crew / Asisten SM" />
              </div>
              <div>
                <Label htmlFor="u-email">Email</Label>
                <Input id="u-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nama@outlet-fnb.id" />
              </div>
              <div>
                <Label htmlFor="u-role">Role RBAC</Label>
                <Select id="u-role" value={role} onChange={(e) => setRole(e.target.value as UserRole)}>
                  <option value="crew">Crew</option>
                  <option value="supervisor">Asisten SM / Supervisor</option>
                  <option value="store_manager">Store Manager</option>
                  <option value="auditor">Auditor</option>
                  <option value="super_admin">Super Admin</option>
                </Select>
              </div>
              <div>
                <Label htmlFor="u-pass">Password (min 8 kar.)</Label>
                <Input id="u-pass" type="password" minLength={8} required value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              <Button type="submit" variant="primary">
                <UserPlus className="h-4 w-4" />
                <span>Buat Akun</span>
              </Button>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Daftar Pengguna Terdaftar ({users.length} / 50 Maksimal)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Nama</th>
                  <th className="py-2.5 px-4 font-semibold">Jabatan</th>
                  <th className="py-2.5 px-4 font-semibold">Email</th>
                  <th className="py-2.5 px-4 font-semibold">Role RBAC</th>
                  <th className="py-2.5 px-4 font-semibold">Status</th>
                  {isSuperAdmin && <th className="py-2.5 px-4 font-semibold text-right">Keamanan</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{u.full_name}</td>
                    <td className="py-2.5 px-4 text-blue-700 font-medium">{u.job_title || u.role}</td>
                    <td className="py-2.5 px-4 font-mono text-slate-700">{u.email}</td>
                    <td className="py-2.5 px-4">
                      {isSuperAdmin ? (
                        <Select
                          aria-label={`Role untuk ${u.full_name}`}
                          value={u.role}
                          onChange={async (e) => {
                            await api.updateUser(u.id, { role: e.target.value as UserRole });
                            await loadAll();
                            onToast(`Role ${u.full_name} diperbarui.`, 'success');
                          }}
                          className="h-8 w-44 text-xs"
                        >
                          <option value="super_admin">super_admin</option>
                          <option value="store_manager">store_manager</option>
                          <option value="supervisor">supervisor (Asisten SM)</option>
                          <option value="crew">crew</option>
                          <option value="auditor">auditor</option>
                        </Select>
                      ) : (
                        <span className="font-mono">{u.role}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-4">
                      {isSuperAdmin && u.id !== 1 ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await api.updateUser(u.id, { is_active: u.is_active ? 0 : 1 });
                            await loadAll();
                            onToast('Status pengguna diperbarui.', 'success');
                          }}
                          className={`font-medium underline-offset-2 hover:underline cursor-pointer ${
                            u.is_active ? 'text-emerald-700' : 'text-red-600'
                          }`}
                        >
                          {u.is_active ? 'Aktif' : 'Nonaktif'}
                        </button>
                      ) : (
                        <span className={u.is_active ? 'text-emerald-700' : 'text-red-600'}>
                          {u.is_active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      )}
                    </td>
                    {isSuperAdmin && (
                      <td className="py-2.5 px-4 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setResetTarget(u);
                            setNewPassword('');
                          }}
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                          <span>Atur Password</span>
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Audit Log Aktivitas Sistem (Append-Only)</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Waktu (WIB)</th>
                  <th className="py-2.5 px-4 font-semibold">Operator</th>
                  <th className="py-2.5 px-4 font-semibold">Aksi</th>
                  <th className="py-2.5 px-4 font-semibold">Entitas</th>
                  <th className="py-2.5 px-4 font-semibold">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="py-2 px-4 font-mono text-slate-600 whitespace-nowrap">{formatDateTimeID(l.created_at)}</td>
                    <td className="py-2 px-4 text-slate-900">
                      {l.actor_name ?? 'Sistem'} <span className="text-slate-400">({l.actor_role})</span>
                    </td>
                    <td className="py-2 px-4 font-mono font-semibold text-blue-700">{l.action}</td>
                    <td className="py-2 px-4 font-mono text-slate-700">
                      {l.entity_type} #{l.entity_id}
                    </td>
                    <td className="py-2 px-4 font-mono text-[11px] text-slate-500 max-w-md truncate">{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title={`Atur Password · ${resetTarget?.full_name ?? ''}`}
        subtitle={resetTarget ? `Email login: ${resetTarget.email}` : undefined}
        maxWidthClass="max-w-md"
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div>
            <Label htmlFor="reset-pass">Password Baru (min. 8 karakter)</Label>
            <Input
              id="reset-pass"
              type="password"
              minLength={8}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Masukkan password baru"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setResetTarget(null)}>
              Batal
            </Button>
            <Button type="submit" variant="primary">
              Simpan Password
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
