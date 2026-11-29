import React, { useEffect, useState } from 'react';
import { ShieldCheck, Lock, ArrowRight } from 'lucide-react';
import { api, setAuthToken } from '../lib/api';
import type { UserProfile, UserRole } from '../types/inventory';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { Input, Label } from '../components/ui/input';

interface LoginViewProps {
  onSuccess: (user: UserProfile) => void;
}

const ROLE_LABELS: Record<UserRole, { label: string; summary: string }> = {
  super_admin: {
    label: 'Super Admin',
    summary: 'Akses seluruh modul, kelola user & role, master data, jadwal SO, approval, dan backup.',
  },
  store_manager: {
    label: 'Store Manager',
    summary: 'Dashboard lengkap, kelola inventory, approval Stock Opname & Adjustment, laporan.',
  },
  supervisor: {
    label: 'Asisten Store Manager',
    summary: 'Penerimaan barang, transfer ke kitchen, pencatatan waste, stock opname, dan chicken onhand.',
  },
  crew: {
    label: 'Crew',
    summary: 'Pencatatan stok harian sesuai izin, Chicken Onhand Shift 1/2, transaksi sendiri.',
  },
  auditor: {
    label: 'Auditor',
    summary: 'Akses baca penuh seluruh laporan & audit log tanpa hak ubah transaksi.',
  },
};

export function LoginView({ onSuccess }: LoginViewProps) {
  const [status, setStatus] = useState<{
    adminClaimed: boolean;
    demoModeAvailable: boolean;
    demoUsers: Array<{ id: number; email: string; full_name: string; role: UserRole; job_title?: string | null }>;
  } | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [claimPassword, setClaimPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.authStatus().then(setStatus).catch((e) => setError(e.message));
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.login(email, password);
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk');
    } finally {
      setLoading(false);
    }
  };

  const handleClaimAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.claimAdmin(claimPassword);
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal aktivasi admin');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickLogin = async (userId: number, role: UserRole) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.demoLogin({ userId, role });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk ke akun operator');
    } finally {
      setLoading(false);
    }
  };

  // Order outlet personnel first (Manda, Hilmi, Andy, Rafi, Razan, Savio), then Admin & Auditor
  const priorityOrder = ['Manda', 'Hilmi', 'Andy', 'Rafi', 'Razan', 'Savio', 'Admin Outlet', 'Auditor Outlet'];
  const sortedUsers = [...(status?.demoUsers ?? [])].sort((a, b) => {
    const ia = priorityOrder.indexOf(a.full_name);
    const ib = priorityOrder.indexOf(b.full_name);
    if (ia === -1 && ib === -1) return a.id - b.id;
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center py-8 px-4">
      <div className="mx-auto w-full max-w-6xl grid grid-cols-1 lg:grid-cols-12 gap-7 items-stretch">
        {/* Left: Brand & Sign In */}
        <div className="lg:col-span-5 flex flex-col justify-between bg-slate-900 text-white rounded-xl p-7">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-medium text-blue-300">
              <ShieldCheck className="h-4 w-4" />
              <span>Outlet F&amp;B · Timezone Asia/Jakarta</span>
            </div>
            <h1 className="mt-4 text-2xl font-bold tracking-tight text-balance">
              F&amp;B Inventory Control System
            </h1>
            <p className="mt-2 text-sm text-slate-300 leading-relaxed">
              Sistem manajemen stok bahan baku berbasis Stock Ledger atomik, kontrol transfer gudang ke kitchen, blind stock opname, dan pencatatan chicken onhand.
            </p>
          </div>

          <div className="mt-8 pt-6 border-t border-slate-800">
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="text-xs font-medium text-slate-300">Masuk dengan Email &amp; Password</div>
              <div>
                <Label htmlFor="login-email" className="text-slate-300">
                  Email Operator
                </Label>
                <Input
                  id="login-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="manda@outlet-fnb.id"
                  className="bg-slate-800 border-slate-700 text-white placeholder:text-slate-400"
                />
              </div>
              <div>
                <Label htmlFor="login-password" className="text-slate-300">
                  Password
                </Label>
                <Input
                  id="login-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="bg-slate-800 border-slate-700 text-white placeholder:text-slate-400"
                />
              </div>
              {error && (
                <div role="alert" className="rounded-lg bg-red-950/70 border border-red-800 px-3 py-2 text-xs text-red-200">
                  {error}
                </div>
              )}
              <Button type="submit" variant="primary" className="w-full" disabled={loading}>
                <Lock className="h-4 w-4" />
                <span>{loading ? 'Memverifikasi...' : 'Masuk ke Sistem'}</span>
              </Button>
              <p className="text-[11px] text-slate-400">
                Registrasi publik ditutup. Akun &amp; password dikelola oleh Super Admin.
              </p>
            </form>
          </div>
        </div>

        {/* Right: First-run admin setup & Outlet Operator Accounts */}
        <div className="lg:col-span-7 flex flex-col gap-5">
          {status && !status.adminClaimed && (
            <Card>
              <CardHeader>
                <CardTitle>Aktivasi Password Super Admin (Setup Awal)</CardTitle>
                <CardDescription>
                  Tetapkan password permanen untuk akun Super Admin sebelum digunakan operasional.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleClaimAdmin} className="flex flex-col sm:flex-row gap-3 items-end">
                  <div className="flex-1 w-full">
                    <Label htmlFor="claim-pass">Password Super Admin Baru (min. 8 karakter)</Label>
                    <Input
                      id="claim-pass"
                      type="password"
                      minLength={8}
                      required
                      value={claimPassword}
                      onChange={(e) => setClaimPassword(e.target.value)}
                      placeholder="Masukkan password admin yang kuat"
                    />
                  </div>
                  <Button type="submit" variant="default" disabled={loading} className="w-full sm:w-auto">
                    Tetapkan Password
                  </Button>
                </form>
              </CardContent>
            </Card>
          )}

          {status?.demoModeAvailable && (
            <Card className="flex-1">
              <CardHeader>
                <CardTitle>Akun Operator Outlet (Akses Cepat)</CardTitle>
                <CardDescription>
                  Pilih akun operator terdaftar (Manda, Hilmi, Andy, Rafi, Razan, Savio, Admin, Auditor) sesuai hak akses masing-masing.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {sortedUsers.map((u) => {
                    const meta = ROLE_LABELS[u.role];
                    const titleLabel = u.job_title || meta.label;
                    return (
                      <div
                        key={u.id}
                        className="flex flex-col justify-between gap-3 rounded-lg border border-slate-200 p-3.5 hover:bg-slate-50 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-slate-900">
                            <span>{u.full_name}</span>
                            <span className="text-slate-300" aria-hidden="true">·</span>
                            <span className="text-xs font-medium text-blue-700 whitespace-nowrap">{titleLabel}</span>
                          </div>
                          <div className="mt-0.5 text-[11px] font-mono text-slate-400 truncate">{u.email}</div>
                          <p className="mt-1.5 text-xs text-slate-500 line-clamp-2">{meta.summary}</p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={loading}
                          onClick={() => handleQuickLogin(u.id, u.role)}
                          className="w-full justify-between"
                        >
                          <span>Masuk sebagai {u.full_name}</span>
                          <ArrowRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
