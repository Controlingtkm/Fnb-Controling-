import type {
  Category,
  ChickenStockCount,
  CurrentStockRow,
  GoodsReceipt,
  IngredientItem,
  InventoryBalance,
  ItemConversion,
  StockAdjustment,
  StockMovement,
  StocktakeSession,
  StorageLocation,
  Supplier,
  TransferHeader,
  Unit,
  UserProfile,
  UserRole,
  WasteTransaction,
} from '../types/inventory';

// Session token held strictly in React/JS memory (never localStorage or sessionStorage)
let memoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (memoryToken) {
    headers.Authorization = `Bearer ${memoryToken}`;
  }

  const res = await fetch(path, { ...options, headers });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Permintaan gagal (${res.status})`);
  }
  return data;
}

export const api = {
  authStatus: () =>
    request<{
      adminClaimed: boolean;
      demoModeAvailable: boolean;
      demoUsers: Array<{ id: number; email: string; full_name: string; role: UserRole; job_title?: string | null }>;
    }>('/api/auth/status'),

  claimAdmin: (password: string) =>
    request<{ token: string; user: UserProfile }>('/api/auth/claim-admin', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),

  login: (email: string, password: string) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  demoLogin: (target: UserRole | { userId?: number; role?: UserRole }) =>
    request<{ token: string; user: UserProfile }>('/api/auth/demo-login', {
      method: 'POST',
      body: JSON.stringify(typeof target === 'string' ? { role: target } : target),
    }),

  me: () => request<{ user: UserProfile }>('/api/auth/me'),

  getUsers: () => request<{ users: UserProfile[] }>('/api/users'),
  createUser: (payload: { email: string; full_name: string; role: UserRole; job_title?: string; password: string }) =>
    request<{ id: number }>('/api/users', { method: 'POST', body: JSON.stringify(payload) }),
  updateUser: (id: number, payload: { role?: UserRole; job_title?: string; is_active?: number }) =>
    request<{ ok: boolean }>(`/api/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  resetUserPassword: (id: number, password: string) =>
    request<{ ok: boolean }>(`/api/users/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ password }) }),

  getMasterAll: () =>
    request<{
      categories: Category[];
      units: Unit[];
      locations: StorageLocation[];
      suppliers: Supplier[];
      items: IngredientItem[];
      conversions: ItemConversion[];
      schedules: Array<{
        id: number;
        item_id: number;
        location_id: number;
        frequency: string;
        sku: string;
        item_name: string;
        location_name: string;
      }>;
    }>('/api/master/all'),

  createItem: (payload: Record<string, unknown>) =>
    request<{ id: number }>('/api/master/items', { method: 'POST', body: JSON.stringify(payload) }),
  updateItem: (id: number, payload: Record<string, unknown>) =>
    request<{ ok: boolean }>(`/api/master/items/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  createCategory: (payload: { name: string; description?: string }) =>
    request<{ id: number }>('/api/master/categories', { method: 'POST', body: JSON.stringify(payload) }),
  createUnit: (payload: { code: string; name: string }) =>
    request<{ id: number }>('/api/master/units', { method: 'POST', body: JSON.stringify(payload) }),
  createLocation: (payload: { code: string; name: string; location_type: string; parent_id?: number | null }) =>
    request<{ id: number }>('/api/master/locations', { method: 'POST', body: JSON.stringify(payload) }),
  createSupplier: (payload: { name: string; contact?: string; address?: string; notes?: string }) =>
    request<{ id: number }>('/api/master/suppliers', { method: 'POST', body: JSON.stringify(payload) }),
  importWeeklyItems: (rows: unknown[]) =>
    request<{ inserted: number; updated: number }>('/api/master/import-weekly', {
      method: 'POST',
      body: JSON.stringify({ rows }),
    }),

  getCurrentStock: (params?: { location_id?: number; category_id?: number }) => {
    const q = new URLSearchParams();
    if (params?.location_id) q.set('location_id', String(params.location_id));
    if (params?.category_id) q.set('category_id', String(params.category_id));
    const qs = q.toString();
    return request<{ incharge: string; snapshot_date: string; items: CurrentStockRow[] }>(
      `/api/inventory/current-stock${qs ? `?${qs}` : ''}`
    );
  },

  getBalances: (params?: { location_id?: number; category_id?: number }) => {
    const q = new URLSearchParams();
    if (params?.location_id) q.set('location_id', String(params.location_id));
    if (params?.category_id) q.set('category_id', String(params.category_id));
    const qs = q.toString();
    return request<{ balances: InventoryBalance[] }>(`/api/inventory/balances${qs ? `?${qs}` : ''}`);
  },

  getBatches: () =>
    request<{
      batches: Array<{
        id: number;
        item_id: number;
        sku: string;
        item_name: string;
        base_unit_code: string;
        location_name: string;
        batch_number: string;
        expiry_date: string | null;
        qty_remaining: number;
        unit_cost: number;
      }>;
    }>('/api/inventory/batches'),

  getMovements: (params?: {
    item_id?: number;
    location_id?: number;
    movement_type?: string;
    date_from?: string;
    date_to?: string;
  }) => {
    const q = new URLSearchParams();
    if (params?.item_id) q.set('item_id', String(params.item_id));
    if (params?.location_id) q.set('location_id', String(params.location_id));
    if (params?.movement_type) q.set('movement_type', params.movement_type);
    if (params?.date_from) q.set('date_from', params.date_from);
    if (params?.date_to) q.set('date_to', params.date_to);
    const qs = q.toString();
    return request<{ movements: StockMovement[] }>(`/api/inventory/movements${qs ? `?${qs}` : ''}`);
  },

  reverseMovement: (id: number, reason: string) =>
    request<{ reversalNo: string; balanceAfter: number }>(`/api/movements/${id}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),

  getReceipts: () => request<{ receipts: GoodsReceipt[] }>('/api/receipts'),
  createReceipt: (payload: Record<string, unknown>) =>
    request<{ id: number }>('/api/receipts', { method: 'POST', body: JSON.stringify(payload) }),
  postReceipt: (id: number) =>
    request<{ receiptNo: string; totalAmount: number }>(`/api/receipts/${id}/post`, { method: 'POST' }),
  deleteReceipt: (id: number) => request<{ ok: boolean }>(`/api/receipts/${id}`, { method: 'DELETE' }),

  getTransfers: () => request<{ transfers: TransferHeader[] }>('/api/transfers'),
  createTransfer: (payload: Record<string, unknown>) =>
    request<{ id: number; status: string; transferNo?: string }>('/api/transfers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  postTransfer: (id: number) =>
    request<{ transferNo: string }>(`/api/transfers/${id}/post`, { method: 'POST' }),
  deleteTransfer: (id: number) => request<{ ok: boolean }>(`/api/transfers/${id}`, { method: 'DELETE' }),

  getWaste: () => request<{ waste: WasteTransaction[] }>('/api/kitchen/waste'),
  logConsumption: (payload: Record<string, unknown>) =>
    request<{ refNo: string; baseQty: number; balanceAfter: number }>('/api/kitchen/consume', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  logWaste: (payload: Record<string, unknown>) =>
    request<{ refNo: string; baseQty: number; balanceAfter: number }>('/api/kitchen/waste', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getStocktakes: () => request<{ sessions: StocktakeSession[] }>('/api/stocktakes'),
  generateStocktake: (payload: Record<string, unknown>) =>
    request<{ id: number }>('/api/stocktakes/generate', { method: 'POST', body: JSON.stringify(payload) }),
  submitStocktakeCount: (
    id: number,
    counts: Array<{ lineId: number; physicalQty: number; expiryDate?: string | null; notes?: string | null }>,
    finalize: boolean
  ) =>
    request<{ updated: number }>(`/api/stocktakes/${id}/count`, {
      method: 'POST',
      body: JSON.stringify({ counts, finalize }),
    }),
  approveStocktake: (id: number, create_adjustments: boolean) =>
    request<{ ok: boolean; adjustmentsCreated: number }>(`/api/stocktakes/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ create_adjustments }),
    }),

  getAdjustments: () => request<{ adjustments: StockAdjustment[] }>('/api/adjustments'),
  createAdjustment: (payload: Record<string, unknown>) =>
    request<{ id: number; adjustment_no: string }>('/api/adjustments', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  decideAdjustment: (id: number, decision: 'APPROVED' | 'REJECTED') =>
    request<{ status: string; balanceAfter?: number }>(`/api/adjustments/${id}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),

  getChickenCounts: (date?: string) =>
    request<{ records: ChickenStockCount[] }>(`/api/chicken${date ? `?date=${encodeURIComponent(date)}` : ''}`),
  createChickenCount: (payload: Record<string, unknown>) =>
    request<{ id: number }>('/api/chicken', { method: 'POST', body: JSON.stringify(payload) }),
  createChickenBatch: (payload: Record<string, unknown>) =>
    request<{ ok: boolean }>('/api/chicken/batch', { method: 'POST', body: JSON.stringify(payload) }),

  getDashboard: (params?: { date_from?: string; date_to?: string; location_id?: number; category_id?: number; item_id?: number }) => {
    const q = new URLSearchParams();
    if (params?.date_from) q.set('date_from', params.date_from);
    if (params?.date_to) q.set('date_to', params.date_to);
    if (params?.location_id) q.set('location_id', String(params.location_id));
    if (params?.category_id) q.set('category_id', String(params.category_id));
    if (params?.item_id) q.set('item_id', String(params.item_id));
    const qs = q.toString();
    return request<{
      kpis: {
        totalInventoryValue: number;
        totalItems: number;
        lowStockCount: number;
        criticalItemsCount: number;
        pendingSoCount: number;
        pendingApprovalCount: number;
        todayReceiving: number;
        todayTransferQty: number;
        todayWasteValue: number;
        totalVarianceValue: number;
      };
      charts: {
        valueByCategory: Array<{ category: string; value: number }>;
        movementTrend: Array<{
          date: string;
          receiving_val: number;
          transfer_val: number;
          waste_val: number;
          total_in: number;
          total_out: number;
        }>;
        topVarianceItems: Array<{ sku: string; item_name: string; variance_qty: number; variance_value: number }>;
        chickenTrend: Array<{ date: string; shift: number; chicken_type: string; total_qty: number }>;
      };
      notifications: {
        lowStock: Array<{ id: number; sku: string; name: string; min_stock: number; total_on_hand: number; base_unit_code: string }>;
        expiringOrExpired: Array<{
          id: number;
          sku: string;
          item_name: string;
          location_name: string;
          batch_number: string;
          expiry_date: string;
          qty_remaining: number;
          base_unit_code: string;
        }>;
        pendingSoCount: number;
        pendingApprovalCount: number;
      };
    }>(`/api/dashboard${qs ? `?${qs}` : ''}`);
  },

  getAuditLogs: () =>
    request<{
      logs: Array<{
        id: number;
        actor_id: number;
        actor_name: string | null;
        actor_role: string;
        action: string;
        entity_type: string;
        entity_id: string;
        details: string;
        created_at: string;
      }>;
    }>('/api/audit-logs'),

  getFullBackup: () => request<Record<string, unknown>>('/api/backup/full'),
};
