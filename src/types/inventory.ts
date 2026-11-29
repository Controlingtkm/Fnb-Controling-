export type UserRole =
  | 'super_admin'
  | 'store_manager'
  | 'supervisor'
  | 'crew'
  | 'auditor';

export type MovementType =
  | 'OPENING'
  | 'RECEIVING'
  | 'TRANSFER_OUT'
  | 'TRANSFER_IN'
  | 'CONSUMPTION'
  | 'WASTE'
  | 'STOCK_ADJUSTMENT'
  | 'REVERSAL';

export type DocumentStatus = 'DRAFT' | 'POSTED' | 'REVERSED' | 'CANCELLED';

export type SoFrequency = 'DAILY' | 'WEEKLY' | 'CRITICAL' | 'NONE';

export type SoLineStatus =
  | 'MATCH'
  | 'SURPLUS'
  | 'SHORTAGE'
  | 'NOT_COUNTED'
  | 'RECOUNT_REQUIRED';

export type WasteReason =
  | 'EXPIRED'
  | 'SPOILED'
  | 'PREPARATION_ERROR'
  | 'OVERPRODUCTION'
  | 'QUALITY_ISSUE'
  | 'OTHER';

export type ChickenType = 'AYAM_KECIL' | 'AYAM_BESAR';

export type ChickenLocation =
  | 'Freezer 1'
  | 'Freezer 2'
  | 'Chiller'
  | 'Thawing'
  | 'Tiang'
  | 'Potongan';

export interface UserProfile {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  job_title?: string | null;
  is_active: number;
  is_demo: number;
  created_at: string;
}

export interface Category {
  id: number;
  name: string;
  description: string | null;
  is_active: number;
}

export interface Unit {
  id: number;
  code: string;
  name: string;
  is_active: number;
}

export interface StorageLocation {
  id: number;
  code: string;
  name: string;
  location_type: 'WAREHOUSE_DRY' | 'WAREHOUSE_COLD' | 'KITCHEN' | 'SUBLOCATION';
  parent_id: number | null;
  is_active: number;
}

export interface Supplier {
  id: number;
  name: string;
  contact: string | null;
  address: string | null;
  notes: string | null;
  is_active: number;
}

export interface ItemConversion {
  id: number;
  item_id: number;
  from_unit_id: number;
  from_unit_code?: string;
  to_base_factor: number;
}

export interface IngredientItem {
  id: number;
  sku: string;
  name: string;
  category_id: number;
  category_name?: string;
  base_unit_id: number;
  base_unit_code?: string;
  purchase_unit_id: number;
  purchase_unit_code?: string;
  purchase_to_base_factor: number;
  min_stock: number;
  max_stock: number;
  is_critical: number;
  so_frequency: SoFrequency;
  is_active: number;
  is_demo: number;
  created_at: string;
}

export interface InventoryBalance {
  id: number;
  item_id: number;
  sku: string;
  item_name: string;
  category_name: string;
  base_unit_code: string;
  location_id: number;
  location_name: string;
  location_type: string;
  qty_on_hand: number;
  avg_unit_cost: number;
  total_value: number;
  min_stock: number;
  max_stock: number;
  is_critical: number;
  updated_at: string;
}

export interface CurrentStockRow {
  item_id: number;
  sku: string;
  name: string;
  category_id: number;
  category_name: string;
  unit_code: string;
  min_stock: number;
  max_stock: number;
  is_critical: number;
  so_frequency: SoFrequency;
  current_stock: number;
  avg_unit_cost: number;
  total_value: number;
  locations_text: string | null;
  exp_dates: string[];
  nearest_expiry: string | null;
}

export interface StockMovement {
  id: number;
  transaction_no: string;
  item_id: number;
  sku?: string;
  item_name?: string;
  base_unit_code?: string;
  source_location_id: number | null;
  source_location_name?: string | null;
  destination_location_id: number | null;
  destination_location_name?: string | null;
  location_id: number;
  location_name?: string;
  batch_id: number | null;
  batch_number?: string | null;
  movement_type: MovementType;
  qty_in: number;
  qty_out: number;
  balance_after: number;
  unit_cost: number;
  total_cost: number;
  reference_type: string;
  reference_id: number | null;
  reference_no: string;
  transaction_date: string;
  notes: string | null;
  created_by: number;
  created_by_name?: string;
  posted_at: string;
  is_demo: number;
}

export interface GoodsReceipt {
  id: number;
  receipt_no: string;
  invoice_no: string;
  supplier_id: number;
  supplier_name?: string;
  destination_location_id: number;
  destination_location_name?: string;
  receipt_date: string;
  status: DocumentStatus;
  total_amount: number;
  notes: string | null;
  proof_note: string | null;
  created_by: number;
  created_by_name?: string;
  posted_at: string | null;
  created_at: string;
  is_demo: number;
  items?: GoodsReceiptItem[];
}

export interface GoodsReceiptItem {
  id: number;
  receipt_id: number;
  item_id: number;
  sku?: string;
  item_name?: string;
  unit_id: number;
  unit_code?: string;
  base_unit_code?: string;
  conversion_factor: number;
  qty: number;
  base_qty: number;
  unit_cost: number;
  subtotal: number;
  batch_number: string | null;
  expiry_date: string | null;
}

export interface TransferHeader {
  id: number;
  transfer_no: string;
  transfer_date: string;
  source_location_id: number;
  source_location_name?: string;
  destination_location_id: number;
  destination_location_name?: string;
  status: DocumentStatus;
  notes: string | null;
  created_by: number;
  created_by_name?: string;
  posted_at: string | null;
  created_at: string;
  is_demo: number;
  items?: TransferItem[];
}

export interface TransferItem {
  id: number;
  transfer_id: number;
  item_id: number;
  sku?: string;
  item_name?: string;
  unit_id: number;
  unit_code?: string;
  base_unit_code?: string;
  conversion_factor: number;
  qty: number;
  base_qty: number;
}

export interface WasteTransaction {
  id: number;
  waste_no: string;
  waste_date: string;
  location_id: number;
  location_name?: string;
  item_id: number;
  sku?: string;
  item_name?: string;
  unit_id: number;
  unit_code?: string;
  base_unit_code?: string;
  conversion_factor: number;
  qty: number;
  base_qty: number;
  unit_cost: number;
  total_cost: number;
  reason: WasteReason;
  notes: string | null;
  status: DocumentStatus;
  created_by: number;
  created_by_name?: string;
  posted_at: string | null;
  is_demo: number;
}

export interface StocktakeSession {
  id: number;
  session_no: string;
  so_type: 'DAILY' | 'WEEKLY' | 'CRITICAL';
  so_date: string;
  location_id: number;
  location_name?: string;
  status: 'OPEN' | 'SUBMITTED' | 'APPROVED' | 'CANCELLED';
  blind_count: number;
  notes: string | null;
  created_by: number;
  created_by_name?: string;
  submitted_by: number | null;
  submitted_by_name?: string | null;
  submitted_at: string | null;
  approved_by: number | null;
  approved_by_name?: string | null;
  approved_at: string | null;
  is_demo: number;
  lines?: StocktakeLine[];
}

export interface StocktakeLine {
  id: number;
  session_id: number;
  item_id: number;
  sku?: string;
  item_name?: string;
  base_unit_code?: string;
  is_critical?: number;
  system_qty: number | null; // null while blind count is open for non-approvers
  physical_qty: number | null;
  variance_qty: number | null;
  variance_pct: number | null;
  zero_system_note?: string | null;
  line_status: SoLineStatus;
  expiry_date: string | null;
  notes: string | null;
  counted_by: number | null;
  counted_by_name?: string | null;
  counted_at: string | null;
}

export interface StockAdjustment {
  id: number;
  adjustment_no: string;
  adjustment_date: string;
  location_id: number;
  location_name?: string;
  item_id: number;
  sku?: string;
  item_name?: string;
  base_unit_code?: string;
  reference_so_id: number | null;
  reference_so_no?: string | null;
  investigation_ref: string | null;
  reason: string;
  qty_before: number;
  qty_change: number;
  qty_after: number;
  unit_cost: number;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  created_by: number;
  created_by_name?: string;
  approved_by: number | null;
  approved_by_name?: string | null;
  approved_at: string | null;
  created_at: string;
  is_demo: number;
}

export interface ChickenStockCount {
  id: number;
  count_date: string;
  shift: 1 | 2;
  location: ChickenLocation;
  chicken_type: ChickenType;
  physical_qty: number;
  arrival_qty: number;
  consumption_qty: number;
  waste_qty: number;
  notes: string | null;
  operator_name?: string | null;
  counted_by: number;
  counted_by_name?: string;
  created_at: string;
  is_demo: number;
}
