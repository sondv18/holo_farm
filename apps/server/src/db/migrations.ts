// SPDX-License-Identifier: GPL-3.0-or-later
// Migration chỉ THÊM MỚI, không sửa migration đã phát hành. Thời gian lưu mili-giây UTC.
// Mô hình trang trại: vật tư / sản phẩm theo lô (fa_items, fa_lots, fa_moves) — khu / chuồng / ruộng (fa_areas) —
// giống và định mức (fa_breeds, fa_breed_norms, fa_breed_tasks) — lứa nuôi trồng (fa_batches, fa_batch_norms,
// fa_logs, fa_harvests, fa_batch_events) — lịch công việc (fa_tasks) — chi phí chung và phân bổ (fa_overheads,
// fa_overhead_allocs) — đơn bán & xuất bán (fa_sales_orders, fa_so_lines, fa_so_payments, fa_deliveries,
// fa_so_events) — trả nợ nhà cung cấp (fa_supplier_payments) — ca thu tiền (cash_shifts). Xem docs/02-dac-ta.md.

export interface Migration {
  name: string;
  sql: string;
}

export const MIGRATIONS: Migration[] = [
  {
    name: '0001_init',
    sql: `
CREATE TABLE app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE settings (key TEXT PRIMARY KEY, value_json TEXT NOT NULL, updated_at INTEGER NOT NULL);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  full_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('owner','manager','tech','storekeeper','worker','sales','accountant')),
  active INTEGER NOT NULL DEFAULT 1,
  last_login_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  csrf TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  meta_json TEXT,
  ip TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_audit_time ON audit_log(created_at);
`,
  },
  {
    // Trang trại (bản 0.1). Số lượng kho: số nguyên phần nghìn đơn vị (milli). Tiền: số nguyên đồng.
    name: '0002_farm',
    sql: `
CREATE TABLE fa_items (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('material','product')),
  category TEXT NOT NULL DEFAULT 'other',
  unit TEXT NOT NULL,
  min_milli INTEGER NOT NULL DEFAULT 0,
  std_cost INTEGER NOT NULL DEFAULT 0,
  sale_price INTEGER NOT NULL DEFAULT 0,
  shelf_days INTEGER NOT NULL DEFAULT 0,
  withdrawal_days INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX idx_fa_items_kind ON fa_items(kind, active);

CREATE TABLE fa_areas (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'barn',
  area_m2 INTEGER NOT NULL DEFAULT 0,
  capacity INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE fa_breeds (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('livestock','crop')),
  unit TEXT NOT NULL,
  cycle_days INTEGER NOT NULL DEFAULT 90,
  seed_item_id TEXT REFERENCES fa_items(id),
  seed_per_unit_milli INTEGER NOT NULL DEFAULT 0,
  product_item_id TEXT REFERENCES fa_items(id),
  yield_per_unit_milli INTEGER NOT NULL DEFAULT 0,
  loss_permille INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE fa_breed_norms (
  breed_id TEXT NOT NULL REFERENCES fa_breeds(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES fa_items(id),
  qty_milli INTEGER NOT NULL,
  PRIMARY KEY (breed_id, item_id)
);
CREATE TABLE fa_breed_tasks (
  breed_id TEXT NOT NULL REFERENCES fa_breeds(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  day INTEGER NOT NULL,
  title TEXT NOT NULL,
  PRIMARY KEY (breed_id, seq)
);

-- Lứa: định mức chốt vào lứa lúc mở (fa_batch_norms, năng suất, hao hụt định mức)
CREATE TABLE fa_batches (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  breed_id TEXT NOT NULL REFERENCES fa_breeds(id),
  area_id TEXT NOT NULL REFERENCES fa_areas(id),
  kind TEXT NOT NULL CHECK (kind IN ('livestock','crop')),
  unit TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed','cancelled')),
  start_at INTEGER NOT NULL,
  expected_end_at INTEGER NOT NULL,
  initial_qty INTEGER NOT NULL,
  product_item_id TEXT REFERENCES fa_items(id),
  yield_per_unit_milli INTEGER NOT NULL DEFAULT 0,
  loss_permille INTEGER NOT NULL DEFAULT 0,
  seed_std_cost INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  close_note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  closed_at INTEGER,
  cancelled_at INTEGER,
  cancel_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_fa_batches_status ON fa_batches(status, start_at);
CREATE INDEX idx_fa_batches_area ON fa_batches(area_id, status);

CREATE TABLE fa_batch_norms (
  batch_id TEXT NOT NULL REFERENCES fa_batches(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES fa_items(id),
  per_unit_milli INTEGER NOT NULL,
  std_unit_cost INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (batch_id, item_id)
);

CREATE TABLE fa_batch_events (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES fa_batches(id),
  kind TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  client_key TEXT UNIQUE,
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_fa_batch_events ON fa_batch_events(batch_id, created_at);

-- Nhật ký lứa: thức ăn, vật tư (xuất theo lô), nước, công, chi phí khác, tăng trưởng, hao hụt, sự cố, chăm sóc.
-- Không sửa đè: hủy dòng có lý do (voided_at) và trả vật tư về đúng lô.
CREATE TABLE fa_logs (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL REFERENCES fa_batches(id),
  kind TEXT NOT NULL CHECK (kind IN ('seed','feed','material','water','labor','cost','growth','loss','incident','care')),
  at INTEGER NOT NULL,
  item_id TEXT REFERENCES fa_items(id),
  qty_milli INTEGER NOT NULL DEFAULT 0,
  heads INTEGER NOT NULL DEFAULT 0,
  minutes INTEGER NOT NULL DEFAULT 0,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL DEFAULT '',
  severity TEXT NOT NULL DEFAULT 'low',
  text TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  client_key TEXT UNIQUE,
  user_id TEXT,
  created_at INTEGER NOT NULL,
  voided_at INTEGER,
  voided_by TEXT,
  void_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_fa_logs_batch ON fa_logs(batch_id, at);
CREATE INDEX idx_fa_logs_time ON fa_logs(created_at);

-- Kho theo lô: không lô nào âm; lô thu hoạch gắn lứa và phân loại, giá tạm khi thu, giá thực tế khi quyết toán
CREATE TABLE fa_lots (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  item_id TEXT NOT NULL REFERENCES fa_items(id),
  qty_in_milli INTEGER NOT NULL,
  qty_left_milli INTEGER NOT NULL CHECK (qty_left_milli >= 0),
  unit_cost INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL CHECK (source IN ('purchase','harvest','opening')),
  grade TEXT NOT NULL DEFAULT '',
  batch_id TEXT REFERENCES fa_batches(id),
  supplier TEXT NOT NULL DEFAULT '',
  supplier_lot TEXT NOT NULL DEFAULT '',
  received_at INTEGER NOT NULL,
  expires_at INTEGER,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT
);
CREATE INDEX idx_fa_lots_item ON fa_lots(item_id, qty_left_milli, received_at);
CREATE INDEX idx_fa_lots_batch ON fa_lots(batch_id);
CREATE INDEX idx_fa_lots_supplier ON fa_lots(supplier);

CREATE TABLE fa_harvests (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  batch_id TEXT NOT NULL REFERENCES fa_batches(id),
  item_id TEXT NOT NULL REFERENCES fa_items(id),
  lot_id TEXT NOT NULL REFERENCES fa_lots(id),
  grade TEXT NOT NULL DEFAULT '',
  qty_milli INTEGER NOT NULL,
  heads INTEGER NOT NULL DEFAULT 0,
  at INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_fa_harvests_batch ON fa_harvests(batch_id, at);
CREATE INDEX idx_fa_harvests_time ON fa_harvests(at);

CREATE TABLE fa_tasks (
  id TEXT PRIMARY KEY,
  client_key TEXT UNIQUE,
  batch_id TEXT REFERENCES fa_batches(id),
  area_id TEXT REFERENCES fa_areas(id),
  title TEXT NOT NULL,
  due_at INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','skipped')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('template','manual')),
  assignee_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  done_by TEXT,
  done_at INTEGER,
  created_by TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_fa_tasks_due ON fa_tasks(status, due_at);
CREATE INDEX idx_fa_tasks_batch ON fa_tasks(batch_id);

CREATE TABLE fa_overheads (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  name TEXT NOT NULL,
  amount INTEGER NOT NULL,
  from_at INTEGER NOT NULL,
  to_at INTEGER NOT NULL,
  basis TEXT NOT NULL CHECK (basis IN ('unit_days','direct_cost','equal')),
  kind TEXT NOT NULL DEFAULT 'all',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','allocated','cancelled')),
  note TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  created_at INTEGER NOT NULL,
  allocated_at INTEGER
);
CREATE TABLE fa_overhead_allocs (
  overhead_id TEXT NOT NULL REFERENCES fa_overheads(id),
  batch_id TEXT NOT NULL REFERENCES fa_batches(id),
  weight INTEGER NOT NULL,
  amount INTEGER NOT NULL,
  PRIMARY KEY (overhead_id, batch_id)
);
CREATE INDEX idx_fa_alloc_batch ON fa_overhead_allocs(batch_id);

-- Đơn bán của khách
CREATE TABLE fa_sales_orders (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  client_key TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new','confirmed','delivered','cancelled')),
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  due_at INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  discount_reason TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  confirmed_at INTEGER,
  delivered_at INTEGER,
  cancelled_at INTEGER,
  cancel_reason TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_fa_so_status ON fa_sales_orders(status, due_at);

CREATE TABLE fa_so_lines (
  id TEXT PRIMARY KEY,
  so_id TEXT NOT NULL REFERENCES fa_sales_orders(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL REFERENCES fa_items(id),
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  grade TEXT NOT NULL DEFAULT '',
  qty_milli INTEGER NOT NULL,
  unit_price INTEGER NOT NULL,
  delivered_milli INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_fa_so_lines_so ON fa_so_lines(so_id);

CREATE TABLE fa_so_payments (
  id TEXT PRIMARY KEY,
  so_id TEXT NOT NULL REFERENCES fa_sales_orders(id),
  kind TEXT NOT NULL CHECK (kind IN ('payment','refund')),
  method TEXT NOT NULL,
  amount INTEGER NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  client_key TEXT UNIQUE,
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_fa_so_pay_time ON fa_so_payments(created_at);

CREATE TABLE fa_deliveries (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  so_id TEXT NOT NULL REFERENCES fa_sales_orders(id),
  client_key TEXT UNIQUE,
  receiver TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 0,
  cogs INTEGER NOT NULL DEFAULT 0,
  lines_json TEXT NOT NULL DEFAULT '[]',
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_fa_deliveries_so ON fa_deliveries(so_id);
CREATE INDEX idx_fa_deliveries_time ON fa_deliveries(created_at);

CREATE TABLE fa_so_events (
  id TEXT PRIMARY KEY,
  so_id TEXT NOT NULL REFERENCES fa_sales_orders(id),
  action TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_fa_so_events ON fa_so_events(so_id, created_at);

-- Sổ kho: mỗi dòng một lô; xuất bán ghi thêm doanh thu của phần xuất (sale_amount) để tính lãi từng lứa
CREATE TABLE fa_moves (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL REFERENCES fa_items(id),
  lot_id TEXT NOT NULL REFERENCES fa_lots(id),
  kind TEXT NOT NULL CHECK (kind IN ('in','issue','return','harvest','deliver','scrap','count')),
  qty_milli INTEGER NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0,
  sale_amount INTEGER NOT NULL DEFAULT 0,
  batch_id TEXT REFERENCES fa_batches(id),
  log_id TEXT REFERENCES fa_logs(id),
  delivery_id TEXT REFERENCES fa_deliveries(id),
  reason TEXT NOT NULL DEFAULT '',
  client_key TEXT UNIQUE,
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_fa_moves_item ON fa_moves(item_id, created_at);
CREATE INDEX idx_fa_moves_lot ON fa_moves(lot_id);
CREATE INDEX idx_fa_moves_batch ON fa_moves(batch_id);
CREATE INDEX idx_fa_moves_log ON fa_moves(log_id);
CREATE INDEX idx_fa_moves_delivery ON fa_moves(delivery_id);
CREATE INDEX idx_fa_moves_time ON fa_moves(created_at);

CREATE TABLE fa_supplier_payments (
  id TEXT PRIMARY KEY,
  supplier TEXT NOT NULL COLLATE NOCASE,
  amount INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT 'cash',
  note TEXT NOT NULL DEFAULT '',
  lot_id TEXT REFERENCES fa_lots(id),
  client_key TEXT UNIQUE,
  user_id TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX idx_fa_supplier_pay ON fa_supplier_payments(supplier, created_at);

-- Ca thu tiền & đối soát
CREATE TABLE cash_shifts (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opening_cash INTEGER NOT NULL DEFAULT 0,
  counted_cash INTEGER,
  expected_cash INTEGER,
  summary_json TEXT,
  note TEXT NOT NULL DEFAULT '',
  opened_by TEXT,
  opened_at INTEGER NOT NULL,
  closed_by TEXT,
  closed_at INTEGER
);
CREATE INDEX idx_shifts_status ON cash_shifts(status, opened_at);
`,
  },
];
