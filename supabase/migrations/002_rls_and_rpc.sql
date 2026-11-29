-- ============================================================================
-- F&B INVENTORY CONTROL SYSTEM — RLS POLICIES & ATOMIC LEDGER RPCs
-- Security Model:
--   - No public signup; profiles created by Super Admin via Edge/Admin API
--   - Direct client mutations on stock_movements & inventory_balances DENIED
--   - All inventory balance mutations happen atomically via SECURITY DEFINER RPC
--   - POSTED transactions are immutable (UPDATE/DELETE blocked)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_user_role()
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
AS $$
  SELECT role_code FROM public.profiles WHERE id = auth.uid() AND is_active = TRUE;
$$;

-- Enable RLS across all 25 tables
ALTER TABLE public.roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.units ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_conversions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.storage_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_policies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.item_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_receipt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfer_headers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.transfer_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_balances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.waste_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stocktake_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stocktake_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stocktake_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stocktake_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stocktake_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chicken_stock_counts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Read access for active authenticated users
CREATE POLICY "read_authenticated_roles" ON public.roles FOR SELECT USING (public.current_user_role() IS NOT NULL);
CREATE POLICY "read_profiles" ON public.profiles FOR SELECT USING (
  id = auth.uid() OR public.current_user_role() IN ('super_admin', 'store_manager', 'auditor')
);
CREATE POLICY "super_admin_manage_profiles" ON public.profiles FOR ALL USING (
  public.current_user_role() = 'super_admin'
) WITH CHECK (public.current_user_role() = 'super_admin');

-- Master data read for all active roles, write for Super Admin / Store Manager
CREATE POLICY "read_master_categories" ON public.categories FOR SELECT USING (public.current_user_role() IS NOT NULL);
CREATE POLICY "write_master_categories" ON public.categories FOR ALL USING (
  public.current_user_role() IN ('super_admin', 'store_manager')
) WITH CHECK (public.current_user_role() IN ('super_admin', 'store_manager'));

CREATE POLICY "read_master_units" ON public.units FOR SELECT USING (public.current_user_role() IS NOT NULL);
CREATE POLICY "write_master_units" ON public.units FOR ALL USING (
  public.current_user_role() IN ('super_admin', 'store_manager')
) WITH CHECK (public.current_user_role() IN ('super_admin', 'store_manager'));

CREATE POLICY "read_master_items" ON public.items FOR SELECT USING (public.current_user_role() IS NOT NULL);
CREATE POLICY "write_master_items" ON public.items FOR ALL USING (
  public.current_user_role() IN ('super_admin', 'store_manager')
) WITH CHECK (public.current_user_role() IN ('super_admin', 'store_manager'));

CREATE POLICY "read_master_suppliers" ON public.suppliers FOR SELECT USING (public.current_user_role() IS NOT NULL);
CREATE POLICY "write_master_suppliers" ON public.suppliers FOR ALL USING (
  public.current_user_role() IN ('super_admin', 'store_manager')
) WITH CHECK (public.current_user_role() IN ('super_admin', 'store_manager'));

CREATE POLICY "read_master_locations" ON public.storage_locations FOR SELECT USING (public.current_user_role() IS NOT NULL);
CREATE POLICY "write_master_locations" ON public.storage_locations FOR ALL USING (
  public.current_user_role() = 'super_admin'
) WITH CHECK (public.current_user_role() = 'super_admin');

-- Balances & Stock Ledger: READ-ONLY via RLS; ONLY RPC functions may mutate
CREATE POLICY "read_balances" ON public.inventory_balances FOR SELECT USING (public.current_user_role() IS NOT NULL);
CREATE POLICY "read_movements" ON public.stock_movements FOR SELECT USING (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor', 'auditor')
  OR (public.current_user_role() = 'crew' AND created_by = auth.uid())
);

-- Receiving, Transfer, Waste: Crew sees own; Supervisor/Manager/Admin see all; Auditor read-only
CREATE POLICY "read_receipts" ON public.stock_receipts FOR SELECT USING (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor', 'auditor')
  OR (public.current_user_role() = 'crew' AND created_by = auth.uid())
);
CREATE POLICY "insert_receipts" ON public.stock_receipts FOR INSERT WITH CHECK (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor')
  AND created_by = auth.uid()
);
CREATE POLICY "update_draft_receipts" ON public.stock_receipts FOR UPDATE USING (
  status = 'DRAFT' AND public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor')
);

CREATE POLICY "read_transfers" ON public.transfer_headers FOR SELECT USING (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor', 'auditor')
  OR (public.current_user_role() = 'crew' AND created_by = auth.uid())
);
CREATE POLICY "insert_transfers" ON public.transfer_headers FOR INSERT WITH CHECK (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor')
  AND created_by = auth.uid()
);

CREATE POLICY "read_waste" ON public.waste_transactions FOR SELECT USING (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor', 'auditor')
  OR (public.current_user_role() = 'crew' AND created_by = auth.uid())
);
CREATE POLICY "insert_waste" ON public.waste_transactions FOR INSERT WITH CHECK (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor', 'crew')
  AND created_by = auth.uid()
);

-- Chicken Onhand: Crew can insert/view own shift; Supervisor+ view all; Shift 2 cannot overwrite Shift 1
CREATE POLICY "read_chicken" ON public.chicken_stock_counts FOR SELECT USING (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor', 'auditor')
  OR (public.current_user_role() = 'crew' AND counted_by = auth.uid())
);
CREATE POLICY "insert_chicken" ON public.chicken_stock_counts FOR INSERT WITH CHECK (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor', 'crew')
  AND counted_by = auth.uid()
);

-- Adjustments: Only Store Manager / Super Admin can approve
CREATE POLICY "read_adjustments" ON public.stock_adjustments FOR SELECT USING (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor', 'auditor')
);
CREATE POLICY "insert_adjustments" ON public.stock_adjustments FOR INSERT WITH CHECK (
  public.current_user_role() IN ('super_admin', 'store_manager', 'supervisor')
  AND created_by = auth.uid()
);

-- ============================================================================
-- ATOMIC POSTGRESQL RPC: POST TRANSFER TO KITCHEN (Double-entry in 1 TX)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.post_transfer_to_kitchen(p_transfer_id BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_role TEXT := public.current_user_role();
  v_hdr public.transfer_headers%ROWTYPE;
  v_line RECORD;
  v_src_bal public.inventory_balances%ROWTYPE;
  v_dst_bal public.inventory_balances%ROWTYPE;
  v_new_src NUMERIC(18,4);
  v_new_dst NUMERIC(18,4);
  v_new_dst_cost NUMERIC(18,2);
BEGIN
  IF v_role NOT IN ('super_admin', 'store_manager', 'supervisor') THEN
    RAISE EXCEPTION 'Akses ditolak: role % tidak berhak melakukan transfer', v_role;
  END IF;

  SELECT * INTO v_hdr FROM public.transfer_headers WHERE id = p_transfer_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Dokumen transfer tidak ditemukan';
  END IF;
  IF v_hdr.status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Double-posting dicegah: dokumen berstatus %', v_hdr.status;
  END IF;

  FOR v_line IN SELECT * FROM public.transfer_items WHERE transfer_id = p_transfer_id LOOP
    SELECT * INTO v_src_bal
      FROM public.inventory_balances
      WHERE item_id = v_line.item_id AND location_id = v_hdr.source_location_id
      FOR UPDATE;

    IF NOT FOUND OR v_src_bal.qty_on_hand < v_line.base_qty THEN
      RAISE EXCEPTION 'Stok gudang sumber tidak mencukupi untuk item_id %', v_line.item_id;
    END IF;

    v_new_src := v_src_bal.qty_on_hand - v_line.base_qty;
    UPDATE public.inventory_balances
      SET qty_on_hand = v_new_src, updated_at = NOW()
      WHERE id = v_src_bal.id;

    INSERT INTO public.stock_movements (
      transaction_no, item_id, location_id, source_location_id, destination_location_id,
      movement_type, qty_in, qty_out, balance_after, unit_cost, total_cost,
      reference_type, reference_id, reference_no, transaction_date, created_by
    ) VALUES (
      v_hdr.transfer_no || '-OUT-' || v_line.id, v_line.item_id, v_hdr.source_location_id,
      v_hdr.source_location_id, v_hdr.destination_location_id, 'TRANSFER_OUT',
      0, v_line.base_qty, v_new_src, v_src_bal.avg_unit_cost,
      ROUND(v_line.base_qty * v_src_bal.avg_unit_cost, 2),
      'TRANSFER', v_hdr.id, v_hdr.transfer_no, v_hdr.transfer_date, auth.uid()
    );

    INSERT INTO public.inventory_balances (item_id, location_id, qty_on_hand, avg_unit_cost)
      VALUES (v_line.item_id, v_hdr.destination_location_id, 0, v_src_bal.avg_unit_cost)
      ON CONFLICT (item_id, location_id) DO NOTHING;

    SELECT * INTO v_dst_bal
      FROM public.inventory_balances
      WHERE item_id = v_line.item_id AND location_id = v_hdr.destination_location_id
      FOR UPDATE;

    v_new_dst := v_dst_bal.qty_on_hand + v_line.base_qty;
    v_new_dst_cost := CASE
      WHEN v_new_dst > 0 THEN ROUND(((v_dst_bal.qty_on_hand * v_dst_bal.avg_unit_cost) + (v_line.base_qty * v_src_bal.avg_unit_cost)) / v_new_dst, 2)
      ELSE v_src_bal.avg_unit_cost
    END;

    UPDATE public.inventory_balances
      SET qty_on_hand = v_new_dst, avg_unit_cost = v_new_dst_cost, updated_at = NOW()
      WHERE id = v_dst_bal.id;

    INSERT INTO public.stock_movements (
      transaction_no, item_id, location_id, source_location_id, destination_location_id,
      movement_type, qty_in, qty_out, balance_after, unit_cost, total_cost,
      reference_type, reference_id, reference_no, transaction_date, created_by
    ) VALUES (
      v_hdr.transfer_no || '-IN-' || v_line.id, v_line.item_id, v_hdr.destination_location_id,
      v_hdr.source_location_id, v_hdr.destination_location_id, 'TRANSFER_IN',
      v_line.base_qty, 0, v_new_dst, v_src_bal.avg_unit_cost,
      ROUND(v_line.base_qty * v_src_bal.avg_unit_cost, 2),
      'TRANSFER', v_hdr.id, v_hdr.transfer_no, v_hdr.transfer_date, auth.uid()
    );
  END LOOP;

  UPDATE public.transfer_headers
    SET status = 'POSTED', posted_by = auth.uid(), posted_at = NOW()
    WHERE id = p_transfer_id;

  INSERT INTO public.audit_logs (actor_id, actor_role, action, entity_type, entity_id, details)
    VALUES (auth.uid(), v_role, 'POST_TRANSFER', 'transfer_headers', p_transfer_id::TEXT, jsonb_build_object('transfer_no', v_hdr.transfer_no));

  RETURN jsonb_build_object('ok', TRUE, 'transfer_no', v_hdr.transfer_no);
END;
$$;
