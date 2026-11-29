import React, { useState } from 'react';
import {
  ArrowRightLeft,
  Boxes,
  ClipboardCheck,
  Database,
  Drumstick,
  FileBarChart2,
  Flame,
  LayoutDashboard,
  LogOut,
  Menu,
  PackagePlus,
  Scale,
  ShieldCheck,
  X,
} from 'lucide-react';
import { setAuthToken } from './lib/api';
import type { UserProfile, UserRole } from './types/inventory';
import { LoginView } from './views/LoginView';
import { DashboardView } from './views/DashboardView';
import { CurrentStockView } from './views/CurrentStockView';
import { MasterDataView } from './views/MasterDataView';
import { ReceivingView } from './views/ReceivingView';
import { TransferView } from './views/TransferView';
import { KitchenView } from './views/KitchenView';
import { StockOpnameView } from './views/StockOpnameView';
import { ChickenOnhandView } from './views/ChickenOnhandView';
import { AdjustmentView } from './views/AdjustmentView';
import { ReportsView } from './views/ReportsView';
import { UsersAuditView } from './views/UsersAuditView';
import { Button } from './components/ui/button';

type NavKey =
  | 'dashboard'
  | 'current_stock'
  | 'master'
  | 'receiving'
  | 'transfer'
  | 'kitchen'
  | 'stocktake'
  | 'chicken'
  | 'adjustment'
  | 'reports'
  | 'users';

interface NavItem {
  key: NavKey;
  label: string;
  icon: React.ReactNode;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    key: 'dashboard',
    label: 'Dashboard',
    icon: <LayoutDashboard className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'supervisor', 'crew', 'auditor'],
  },
  {
    key: 'current_stock',
    label: 'Current Stock',
    icon: <Boxes className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'supervisor', 'crew', 'auditor'],
  },
  {
    key: 'receiving',
    label: 'Penerimaan Barang',
    icon: <PackagePlus className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'supervisor', 'auditor'],
  },
  {
    key: 'transfer',
    label: 'Transfer ke Kitchen',
    icon: <ArrowRightLeft className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'supervisor', 'auditor'],
  },
  {
    key: 'kitchen',
    label: 'Kitchen & Waste',
    icon: <Flame className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'supervisor', 'crew', 'auditor'],
  },
  {
    key: 'stocktake',
    label: 'Stock Opname',
    icon: <ClipboardCheck className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'supervisor', 'crew', 'auditor'],
  },
  {
    key: 'chicken',
    label: 'Chicken Onhand',
    icon: <Drumstick className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'supervisor', 'crew', 'auditor'],
  },
  {
    key: 'adjustment',
    label: 'Adjustment & Ledger',
    icon: <Scale className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'supervisor', 'auditor'],
  },
  {
    key: 'master',
    label: 'Master Data',
    icon: <Database className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'supervisor', 'auditor'],
  },
  {
    key: 'reports',
    label: 'Laporan & Backup',
    icon: <FileBarChart2 className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'supervisor', 'auditor'],
  },
  {
    key: 'users',
    label: 'Pengguna & Audit',
    icon: <ShieldCheck className="h-4 w-4" />,
    roles: ['super_admin', 'store_manager', 'auditor'],
  },
];

const ROLE_DISPLAY: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  store_manager: 'Store Manager',
  supervisor: 'Supervisor',
  crew: 'Crew',
  auditor: 'Auditor (Read-Only)',
};

export default function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [activeTab, setActiveTab] = useState<NavKey>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const showToast = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => {
      setToast((cur) => (cur?.msg === msg ? null : cur));
    }, 5000);
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setActiveTab('dashboard');
  };

  if (!user) {
    return <LoginView onSuccess={(u) => setUser(u)} />;
  }

  const allowedNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const currentNav = allowedNav.find((n) => n.key === activeTab) ?? allowedNav[0];

  const renderContent = () => {
    switch (currentNav.key) {
      case 'dashboard':
        return <DashboardView onNavigate={(k) => setActiveTab(k as NavKey)} />;
      case 'current_stock':
        return <CurrentStockView />;
      case 'master':
        return <MasterDataView userRole={user.role} onToast={showToast} />;
      case 'receiving':
        return <ReceivingView userRole={user.role} onToast={showToast} />;
      case 'transfer':
        return <TransferView userRole={user.role} onToast={showToast} />;
      case 'kitchen':
        return <KitchenView userRole={user.role} onToast={showToast} />;
      case 'stocktake':
        return <StockOpnameView userRole={user.role} onToast={showToast} />;
      case 'chicken':
        return <ChickenOnhandView userRole={user.role} onToast={showToast} />;
      case 'adjustment':
        return <AdjustmentView userRole={user.role} onToast={showToast} />;
      case 'reports':
        return <ReportsView userRole={user.role} onToast={showToast} />;
      case 'users':
        return <UsersAuditView userRole={user.role} onToast={showToast} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Navy Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-slate-900 text-slate-100 shrink-0">
        <div className="px-5 py-5 border-b border-slate-800">
          <div className="text-sm font-bold tracking-tight text-white">F&amp;B Inventory Control</div>
          <div className="mt-1 text-[11px] text-slate-400">Stock Ledger · Asia/Jakarta</div>
        </div>
        <nav className="flex-1 px-3 py-4 space-y-1" aria-label="Menu Utama">
          {allowedNav.map((item) => {
            const active = currentNav.key === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setActiveTab(item.key)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="p-4 border-t border-slate-800 text-[11px] text-slate-400">
          <div>{user.full_name}</div>
          <div className="text-blue-300 font-medium mt-0.5">{user.job_title || ROLE_DISPLAY[user.role]}</div>
          <div className="mt-1 text-slate-400">Outlet F&amp;B · 29-11-2026</div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/50"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 bg-slate-900 text-slate-100 flex flex-col h-full">
            <div className="px-4 py-4 border-b border-slate-800 flex items-center justify-between">
              <span className="text-sm font-bold text-white">F&amp;B Inventory</span>
              <button
                type="button"
                aria-label="Tutup navigasi"
                onClick={() => setMobileNavOpen(false)}
                className="p-2 rounded-lg text-slate-300 hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
              {allowedNav.map((item) => {
                const active = currentNav.key === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.key);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-3 rounded-lg text-xs font-medium cursor-pointer ${
                      active ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar (3 zones) */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 lg:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Buka menu navigasi"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700"
            >
              <Menu className="h-4 w-4" />
            </button>
            <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">{currentNav.label}</h1>
          </div>

          <div className="hidden md:flex items-center gap-2 text-xs text-slate-500 whitespace-nowrap">
            <span className="font-medium text-slate-800">{user.full_name}</span>
            <span aria-hidden="true">·</span>
            <span className="text-blue-700 font-medium">{user.job_title || ROLE_DISPLAY[user.role]}</span>
          </div>

          <Button variant="outline" size="sm" onClick={handleLogout}>
            <LogOut className="h-3.5 w-3.5" />
            <span>Keluar / Ganti Role</span>
          </Button>
        </header>

        {/* Feedback Toast */}
        {toast && (
          <div className="px-4 lg:px-6 pt-4">
            <div
              role="status"
              className={`rounded-lg border px-4 py-2.5 text-xs font-medium flex items-center justify-between ${
                toast.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-800'
              }`}
            >
              <span>{toast.msg}</span>
              <button type="button" onClick={() => setToast(null)} aria-label="Tutup notifikasi" className="ml-4 cursor-pointer">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">{renderContent()}</main>
      </div>
    </div>
  );
}
