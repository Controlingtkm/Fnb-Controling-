-- ============================================================================
-- F&B INVENTORY CONTROL SYSTEM — SUPABASE POSTGRESQL SCHEMA (FREE TIER)
-- Timezone: Asia/Jakarta
-- Numeric Policy: STRICT NUMERIC(18,4) for quantities, NUMERIC(18,2) for money
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Roles
CREATE TABLE IF NOT EXISTS public.roles (
  code TEXT PRIMARY KEY CHECK (code IN ('super_admin', 'store_manager', 'supervisor', 'crew', 'auditor')),
  name TEXT NOT NULL,
  description TEXT
);

INSERT INTO public.roles (code, name, description) VALUES
  ('super_admin', 'Super Admin', 'Akses penuh seluruh modul, user, master data, jadwal SO, approval, dan laporan'),
  ('store_manager', 'Store Manager', 'Melihat seluruh dashboard, mengelola inventory, approval SO & adjustment, laporan'),
  ('supervisor', 'Supervisor', 'Penerimaan barang, transfer ke kitchen, waste, stock opname, laporan operasional'),
  ('crew', 'Crew', 'Pencatatan stok harian, chicken onhand Shift 1/2, melihat transaksi sendiri'),
  ('auditor', 'Auditor', 'Hanya melihat data dan laporan tanpa hak ubah transaksi')
ON CONFLICT (code) DO NOTHING;

-- 2. Profiles (linked to auth.users, no public self-registration)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  role_code TEXT NOT NULL REFERENCES public.roles(code) DEFAULT 'crew',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Categories
CREATE TABLE IF NOT EXISTS public.categories (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Units
CREATE TABLE IF NOT EXISTS public.units (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Items (Master Ingredients)
CREATE TABLE IF NOT EXISTS public.items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  category_id BIGINT NOT NULL REFERENCES public.categories(id),
  base_unit_id BIGINT NOT NULL REFERENCES public.units(id),
  purchase_unit_id BIGINT NOT NULL REFERENCES public.units(id),
  purchase_to_base_factor NUMERIC(18,4) NOT NULL CHECK (purchase_to_base_factor > 0),
  min_stock NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  max_stock NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (max_stock >= min_stock),
  is_critical BOOLEAN NOT NULL DEFAULT FALSE,
  so_frequency TEXT NOT NULL DEFAULT 'WEEKLY' CHECK (so_frequency IN ('DAILY', 'WEEKLY', 'CRITICAL', 'NONE')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Item Unit Conversions
CREATE TABLE IF NOT EXISTS public.item_conversions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id BIGINT NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  from_unit_id BIGINT NOT NULL REFERENCES public.units(id),
  to_base_factor NUMERIC(18,4) NOT NULL CHECK (to_base_factor > 0),
  UNIQUE (item_id, from_unit_id)
);

-- 7. Suppliers
CREATE TABLE IF NOT EXISTS public.suppliers (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  contact TEXT,
  address TEXT,
  notes TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 8. Storage Locations (Dry Storage, Cold Storage, Kitchen, Sublocations)
CREATE TABLE IF NOT EXISTS public.storage_locations (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  location_type TEXT NOT NULL CHECK (location_type IN ('WAREHOUSE_DRY', 'WAREHOUSE_COLD', 'KITCHEN', 'SUBLOCATION')),
  parent_id BIGINT REFERENCES public.storage_locations(id),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Stock Policies
CREATE TABLE IF NOT EXISTS public.stock_policies (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id BIGINT NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  location_id BIGINT NOT NULL REFERENCES public.storage_locations(id) ON DELETE CASCADE,
  min_qty NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (min_qty >= 0),
  max_qty NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (max_qty >= min_qty),
  allow_negative BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (item_id, location_id)
);

-- 10. Item Batches (supports multiple batches & expiry dates per item)
CREATE TABLE IF NOT EXISTS public.item_batches (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id BIGINT NOT NULL REFERENCES public.items(id),
  location_id BIGINT NOT NULL REFERENCES public.storage_locations(id),
  batch_number TEXT NOT NULL,
  expiry_date DATE,
  qty_remaining NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (qty_remaining >= 0),
  unit_cost NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (item_id, location_id, batch_number)
);

-- 11. Goods Receiving Headers
CREATE TABLE IF NOT EXISTS public.stock_receipts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  receipt_no TEXT NOT NULL UNIQUE,
  invoice_no TEXT NOT NULL,
  supplier_id BIGINT NOT NULL REFERENCES public.suppliers(id),
  destination_location_id BIGINT NOT NULL REFERENCES public.storage_locations(id),
  receipt_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED', 'CANCELLED')),
  total_amount NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  notes TEXT,
  proof_note TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  posted_by UUID REFERENCES public.profiles(id),
  posted_at TIMESTAMPTZ,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Goods Receiving Line Items
CREATE TABLE IF NOT EXISTS public.stock_receipt_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  receipt_id BIGINT NOT NULL REFERENCES public.stock_receipts(id) ON DELETE CASCADE,
  item_id BIGINT NOT NULL REFERENCES public.items(id),
  unit_id BIGINT NOT NULL REFERENCES public.units(id),
  conversion_factor NUMERIC(18,4) NOT NULL CHECK (conversion_factor > 0),
  qty NUMERIC(18,4) NOT NULL CHECK (qty > 0),
  base_qty NUMERIC(18,4) NOT NULL CHECK (base_qty > 0),
  unit_cost NUMERIC(18,2) NOT NULL CHECK (unit_cost >= 0),
  subtotal NUMERIC(18,2) NOT NULL CHECK (subtotal >= 0),
  batch_number TEXT,
  expiry_date DATE
);

-- 13. Transfer Headers
CREATE TABLE IF NOT EXISTS public.transfer_headers (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_no TEXT NOT NULL UNIQUE,
  transfer_date DATE NOT NULL,
  source_location_id BIGINT NOT NULL REFERENCES public.storage_locations(id),
  destination_location_id BIGINT NOT NULL REFERENCES public.storage_locations(id),
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED', 'CANCELLED')),
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  posted_by UUID REFERENCES public.profiles(id),
  posted_at TIMESTAMPTZ,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (source_location_id <> destination_location_id)
);

-- 14. Transfer Items
CREATE TABLE IF NOT EXISTS public.transfer_items (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transfer_id BIGINT NOT NULL REFERENCES public.transfer_headers(id) ON DELETE CASCADE,
  item_id BIGINT NOT NULL REFERENCES public.items(id),
  unit_id BIGINT NOT NULL REFERENCES public.units(id),
  conversion_factor NUMERIC(18,4) NOT NULL CHECK (conversion_factor > 0),
  qty NUMERIC(18,4) NOT NULL CHECK (qty > 0),
  base_qty NUMERIC(18,4) NOT NULL CHECK (base_qty > 0)
);

-- 15. Inventory Balances (Derived atomically by ledger RPCs ONLY)
CREATE TABLE IF NOT EXISTS public.inventory_balances (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id BIGINT NOT NULL REFERENCES public.items(id),
  location_id BIGINT NOT NULL REFERENCES public.storage_locations(id),
  qty_on_hand NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (qty_on_hand >= 0),
  avg_unit_cost NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (avg_unit_cost >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (item_id, location_id)
);

-- 16. Stock Movements (Immutable Ledger)
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  transaction_no TEXT NOT NULL UNIQUE,
  item_id BIGINT NOT NULL REFERENCES public.items(id),
  location_id BIGINT NOT NULL REFERENCES public.storage_locations(id),
  source_location_id BIGINT REFERENCES public.storage_locations(id),
  destination_location_id BIGINT REFERENCES public.storage_locations(id),
  batch_id BIGINT REFERENCES public.item_batches(id),
  movement_type TEXT NOT NULL CHECK (
    movement_type IN ('OPENING', 'RECEIVING', 'TRANSFER_OUT', 'TRANSFER_IN', 'CONSUMPTION', 'WASTE', 'STOCK_ADJUSTMENT', 'REVERSAL')
  ),
  qty_in NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (qty_in >= 0),
  qty_out NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (qty_out >= 0),
  balance_after NUMERIC(18,4) NOT NULL CHECK (balance_after >= 0),
  unit_cost NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0),
  total_cost NUMERIC(18,2) NOT NULL DEFAULT 0 CHECK (total_cost >= 0),
  reference_type TEXT NOT NULL,
  reference_id BIGINT,
  reference_no TEXT NOT NULL,
  transaction_date DATE NOT NULL,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  posted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE
);

-- 17. Waste & Kitchen Consumption Transactions
CREATE TABLE IF NOT EXISTS public.waste_transactions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  waste_no TEXT NOT NULL UNIQUE,
  waste_date DATE NOT NULL,
  location_id BIGINT NOT NULL REFERENCES public.storage_locations(id),
  item_id BIGINT NOT NULL REFERENCES public.items(id),
  unit_id BIGINT NOT NULL REFERENCES public.units(id),
  conversion_factor NUMERIC(18,4) NOT NULL CHECK (conversion_factor > 0),
  qty NUMERIC(18,4) NOT NULL CHECK (qty > 0),
  base_qty NUMERIC(18,4) NOT NULL CHECK (base_qty > 0),
  unit_cost NUMERIC(18,2) NOT NULL DEFAULT 0,
  total_cost NUMERIC(18,2) NOT NULL DEFAULT 0,
  reason TEXT NOT NULL CHECK (reason IN ('EXPIRED', 'SPOILED', 'PREPARATION_ERROR', 'OVERPRODUCTION', 'QUALITY_ISSUE', 'OTHER')),
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'POSTED', 'REVERSED')),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  posted_at TIMESTAMPTZ,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 18. Stock Opname Schedules
CREATE TABLE IF NOT EXISTS public.stocktake_schedules (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  item_id BIGINT NOT NULL REFERENCES public.items(id) ON DELETE CASCADE,
  location_id BIGINT NOT NULL REFERENCES public.storage_locations(id) ON DELETE CASCADE,
  frequency TEXT NOT NULL CHECK (frequency IN ('DAILY', 'WEEKLY', 'CRITICAL')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (item_id, location_id, frequency)
);

-- 19. Stocktake Sessions
CREATE TABLE IF NOT EXISTS public.stocktake_sessions (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_no TEXT NOT NULL UNIQUE,
  so_type TEXT NOT NULL CHECK (so_type IN ('DAILY', 'WEEKLY', 'CRITICAL')),
  so_date DATE NOT NULL,
  location_id BIGINT NOT NULL REFERENCES public.storage_locations(id),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'SUBMITTED', 'APPROVED', 'CANCELLED')),
  blind_count BOOLEAN NOT NULL DEFAULT TRUE,
  notes TEXT,
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  submitted_by UUID REFERENCES public.profiles(id),
  submitted_at TIMESTAMPTZ,
  approved_by UUID REFERENCES public.profiles(id),
  approved_at TIMESTAMPTZ,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 20. Stocktake Lines
CREATE TABLE IF NOT EXISTS public.stocktake_lines (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES public.stocktake_sessions(id) ON DELETE CASCADE,
  item_id BIGINT NOT NULL REFERENCES public.items(id),
  system_qty NUMERIC(18,4) NOT NULL DEFAULT 0,
  physical_qty NUMERIC(18,4) CHECK (physical_qty >= 0),
  variance_qty NUMERIC(18,4),
  variance_pct NUMERIC(18,2),
  line_status TEXT NOT NULL DEFAULT 'NOT_COUNTED' CHECK (line_status IN ('MATCH', 'SURPLUS', 'SHORTAGE', 'NOT_COUNTED', 'RECOUNT_REQUIRED')),
  expiry_date DATE,
  notes TEXT,
  counted_by UUID REFERENCES public.profiles(id),
  counted_at TIMESTAMPTZ,
  UNIQUE (session_id, item_id)
);

-- 21. Stocktake Counts History (raw count audit trail)
CREATE TABLE IF NOT EXISTS public.stocktake_counts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  line_id BIGINT NOT NULL REFERENCES public.stocktake_lines(id) ON DELETE CASCADE,
  counted_qty NUMERIC(18,4) NOT NULL CHECK (counted_qty >= 0),
  expiry_date DATE,
  notes TEXT,
  counted_by UUID NOT NULL REFERENCES public.profiles(id),
  counted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 22. Stocktake Approvals
CREATE TABLE IF NOT EXISTS public.stocktake_approvals (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES public.stocktake_sessions(id) ON DELETE CASCADE,
  decision TEXT NOT NULL CHECK (decision IN ('APPROVED', 'RECOUNT_REQUESTED', 'REJECTED')),
  notes TEXT,
  decided_by UUID NOT NULL REFERENCES public.profiles(id),
  decided_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 23. Stock Adjustments
CREATE TABLE IF NOT EXISTS public.stock_adjustments (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  adjustment_no TEXT NOT NULL UNIQUE,
  adjustment_date DATE NOT NULL,
  location_id BIGINT NOT NULL REFERENCES public.storage_locations(id),
  item_id BIGINT NOT NULL REFERENCES public.items(id),
  reference_so_id BIGINT REFERENCES public.stocktake_sessions(id),
  investigation_ref TEXT,
  reason TEXT NOT NULL,
  qty_before NUMERIC(18,4) NOT NULL,
  qty_change NUMERIC(18,4) NOT NULL,
  qty_after NUMERIC(18,4) NOT NULL CHECK (qty_after >= 0),
  unit_cost NUMERIC(18,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
  created_by UUID NOT NULL REFERENCES public.profiles(id),
  approved_by UUID REFERENCES public.profiles(id),
  approved_at TIMESTAMPTZ,
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 24. Chicken Stock Counts (Shift 1 & Shift 2 strictly isolated, Ayam Kecil & Ayam Besar separate)
CREATE TABLE IF NOT EXISTS public.chicken_stock_counts (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  count_date DATE NOT NULL,
  shift SMALLINT NOT NULL CHECK (shift IN (1, 2)),
  location TEXT NOT NULL CHECK (location IN ('Freezer 1', 'Freezer 2', 'Chiller', 'Thawing', 'Tiang', 'Potongan')),
  chicken_type TEXT NOT NULL CHECK (chicken_type IN ('AYAM_KECIL', 'AYAM_BESAR')),
  physical_qty NUMERIC(18,4) NOT NULL CHECK (physical_qty >= 0),
  arrival_qty NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (arrival_qty >= 0),
  consumption_qty NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (consumption_qty >= 0),
  waste_qty NUMERIC(18,4) NOT NULL DEFAULT 0 CHECK (waste_qty >= 0),
  notes TEXT,
  counted_by UUID NOT NULL REFERENCES public.profiles(id),
  is_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (count_date, shift, location, chicken_type)
);

-- 25. Audit Logs (Append-only)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id UUID REFERENCES public.profiles(id),
  actor_role TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Performance Indexes
CREATE INDEX IF NOT EXISTS idx_stock_movements_item_loc_date ON public.stock_movements (item_id, location_id, transaction_date DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_ref ON public.stock_movements (reference_type, reference_id);
CREATE INDEX IF NOT EXISTS idx_inventory_balances_item_loc ON public.inventory_balances (item_id, location_id);
CREATE INDEX IF NOT EXISTS idx_item_batches_expiry ON public.item_batches (expiry_date) WHERE qty_remaining > 0;
CREATE INDEX IF NOT EXISTS idx_chicken_date_shift ON public.chicken_stock_counts (count_date DESC, shift, chicken_type);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);
