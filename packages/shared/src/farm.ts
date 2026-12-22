// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ trang trại (docs/02-dac-ta.md phần A):
//   vật tư & sản phẩm theo lô (fa_items, fa_lots, fa_moves) — khu / chuồng / ruộng (fa_areas) — giống và định mức
//   (fa_breeds, fa_breed_norms, fa_breed_tasks) — LỨA nuôi trồng (fa_batches + fa_batch_norms) với nhật ký
//   (fa_logs), lịch công việc (fa_tasks), thu hoạch từng phần có phân loại (fa_harvests) — chi phí chung và phân bổ
//   (fa_overheads, fa_overhead_allocs) — đơn bán, xuất bán theo lô, công nợ (fa_sales_orders…, fa_supplier_payments)
//   — truy xuất lứa.
// Tiền: số nguyên đồng. Số lượng kho: số nguyên phần nghìn đơn vị (milli, 1,5 kg = 1500). Số lượng lứa (con / m²):
// số nguyên. Thời gian: mili-giây UTC, hiển thị theo giờ máy.
import { z } from 'zod';
import { PAY_METHODS } from './common.ts';

const str = (max: number) => z.string().trim().max(max);
const money = z.coerce.number().int().min(0).max(100_000_000_000);
const qty = z.coerce.number().int().min(1).max(10_000_000);
const qty0 = z.coerce.number().int().min(0).max(10_000_000);
const milli = z.coerce.number().int().min(0).max(1_000_000_000_000);
const ms = z.coerce.number().int().min(0).max(32_503_680_000_000); // trước năm 3000
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const key = str(64).min(1);

// ======================================================================== vật tư & sản phẩm
export const ITEM_KINDS = ['material', 'product'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const ITEM_KIND_LABELS: Record<ItemKind, string> = { material: 'Vật tư', product: 'Sản phẩm' };
export const ITEM_CATEGORIES = ['feed', 'medicine', 'fertilizer', 'pesticide', 'seed', 'breeding', 'fuel', 'other', 'produce'] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];
export const ITEM_CATEGORY_LABELS: Record<ItemCategory, string> = {
  feed: 'Thức ăn',
  medicine: 'Thuốc thú y',
  fertilizer: 'Phân bón',
  pesticide: 'Thuốc bảo vệ thực vật',
  seed: 'Hạt giống / cây giống',
  breeding: 'Con giống',
  fuel: 'Nhiên liệu',
  other: 'Vật tư khác',
  produce: 'Nông sản',
};

export const ItemInput = z.object({
  code: str(30).min(1, 'Nhập mã'),
  name: str(120).min(1, 'Nhập tên'),
  kind: z.enum(ITEM_KINDS),
  category: z.enum(ITEM_CATEGORIES).default('other'),
  unit: str(20).min(1, 'Nhập đơn vị'),
  minMilli: milli.default(0), // tồn tối thiểu (cảnh báo)
  stdCost: money.default(0), // giá định mức / 1 đơn vị; sản phẩm: giá tạm của lô thu hoạch trước khi quyết toán
  salePrice: money.default(0), // giá bán / 1 đơn vị (sản phẩm) — cũng là trọng số chia giá thành theo giá trị
  shelfDays: z.coerce.number().int().min(0).max(3650).default(0), // hạn dùng của lô (ngày), 0 = không theo dõi hạn
  withdrawalDays: z.coerce.number().int().min(0).max(365).default(0), // thời gian ngưng thuốc trước thu hoạch (ngày)
  note: str(300).default(''),
  active: z.boolean().default(true),
});
export interface ItemDto {
  id: string;
  code: string;
  name: string;
  kind: ItemKind;
  category: ItemCategory;
  unit: string;
  stockMilli: number; // tổng còn của các lô
  value: number; // giá trị tồn theo giá lô
  avgCost: number; // đồng / 1 đơn vị (giá trị / tồn)
  minMilli: number;
  low: boolean;
  stdCost: number;
  salePrice: number;
  shelfDays: number;
  withdrawalDays: number;
  note: string;
  active: boolean;
}

// ======================================================================== kho theo lô
export const LOT_SOURCES = ['purchase', 'harvest', 'opening'] as const;
export type LotSource = (typeof LOT_SOURCES)[number];
export const LOT_SOURCE_LABELS: Record<LotSource, string> = { purchase: 'Nhập mua', harvest: 'Thu hoạch', opening: 'Tồn đầu kỳ' };

/** Nhập kho một lô (mua về hoặc tồn đầu kỳ). paidAmount = số đã trả ngay cho nhà cung cấp, phần còn lại là công nợ. */
export const ReceiptInput = z.object({
  clientKey: key,
  itemId: key,
  qtyMilli: milli.refine((n) => n > 0, 'Số lượng phải lớn hơn 0'),
  unitCost: money, // đồng / 1 đơn vị
  source: z.enum(['purchase', 'opening']).default('purchase'),
  supplier: str(120).default(''),
  supplierLot: str(60).default(''), // số lô của nhà cung cấp
  expiresAt: ms.nullable().default(null),
  paidAmount: money.default(0),
  payMethod: z.enum(PAY_METHODS).default('cash'),
  note: str(200).default(''),
});
/** Hủy (trừ đi) hoặc kiểm kê (đặt lại theo số đếm) một lô — bắt buộc lý do. */
export const LotAdjustInput = z.object({
  clientKey: key,
  kind: z.enum(['scrap', 'count']),
  qtyMilli: milli, // scrap: số hủy; count: số đếm được
  reason: str(200).min(1, 'Nhập lý do'),
});
export const LotQuery = z.object({
  itemId: str(64).optional(),
  kind: z.enum(ITEM_KINDS).optional(),
  all: z.coerce.boolean().default(false), // cả lô đã hết
  q: str(60).optional(),
});
export interface LotDto {
  id: string;
  code: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  itemKind: ItemKind;
  unit: string;
  qtyInMilli: number;
  qtyLeftMilli: number;
  unitCost: number;
  source: LotSource;
  grade: string; // phân loại (lô thu hoạch)
  batchId: string | null;
  batchCode: string;
  supplier: string;
  supplierLot: string;
  receivedAt: number;
  expiresAt: number | null;
  expired: boolean;
  note: string;
}

export const MOVE_KINDS = ['in', 'issue', 'return', 'harvest', 'deliver', 'scrap', 'count'] as const;
export type MoveKind = (typeof MOVE_KINDS)[number];
export const MOVE_KIND_LABELS: Record<MoveKind, string> = {
  in: 'Nhập kho',
  issue: 'Xuất dùng cho lứa',
  return: 'Trả lại kho',
  harvest: 'Nhập thu hoạch',
  deliver: 'Xuất bán',
  scrap: 'Hủy hàng',
  count: 'Kiểm kê',
};
export const MoveQuery = z.object({
  itemId: str(64).optional(),
  kind: z.enum(MOVE_KINDS).optional(),
  from: day.optional(),
  to: day.optional(),
  limit: z.coerce.number().int().min(1).max(5000).default(300),
});
export interface MoveDto {
  id: string;
  itemId: string;
  itemName: string;
  unit: string;
  lotId: string;
  lotCode: string;
  kind: MoveKind;
  qtyMilli: number; // có dấu: + vào kho, − ra kho
  unitCost: number;
  amount: number; // có dấu
  refCode: string; // mã lứa / phiếu xuất bán / nhà cung cấp
  reason: string;
  user: string;
  createdAt: number;
}

// ======================================================================== khu / chuồng / ruộng
export const AREA_KINDS = ['barn', 'pond', 'field', 'greenhouse', 'other'] as const;
export type AreaKind = (typeof AREA_KINDS)[number];
export const AREA_KIND_LABELS: Record<AreaKind, string> = { barn: 'Chuồng trại', pond: 'Ao / bể', field: 'Ruộng / vườn', greenhouse: 'Nhà màng', other: 'Khu khác' };
export const AreaInput = z.object({
  code: str(20).min(1, 'Nhập mã'),
  name: str(80).min(1, 'Nhập tên khu'),
  kind: z.enum(AREA_KINDS).default('barn'),
  areaM2: qty0.default(0), // diện tích (m²)
  capacity: qty0.default(0), // sức chứa (con), 0 = không giới hạn
  note: str(200).default(''),
  active: z.boolean().default(true),
});
export interface AreaDto {
  id: string;
  code: string;
  name: string;
  kind: AreaKind;
  areaM2: number;
  capacity: number;
  note: string;
  active: boolean;
  activeBatches: number;
  heads: number; // số con đang nuôi
  usedM2: number; // diện tích đang trồng
}

// ======================================================================== giống & định mức
export const BREED_KINDS = ['livestock', 'crop'] as const;
export type BreedKind = (typeof BREED_KINDS)[number];
export const BREED_KIND_LABELS: Record<BreedKind, string> = { livestock: 'Vật nuôi', crop: 'Cây trồng' };
/**
 * Giống + định mức cho 1 đơn vị lứa (1 con hoặc 1 m²) trong cả chu kỳ: con giống / hạt giống cấp lúc mở lứa, vật tư
 * dùng cả chu kỳ, năng suất và hao hụt định mức, lịch công việc theo ngày tuổi.
 */
export const BreedInput = z.object({
  code: str(20).min(1, 'Nhập mã'),
  name: str(80).min(1, 'Nhập tên giống'),
  kind: z.enum(BREED_KINDS),
  unit: str(20).min(1, 'Nhập đơn vị'), // con, m²
  cycleDays: z.coerce.number().int().min(1).max(3650).default(90),
  seedItemId: str(64).nullable().default(null), // con giống / hạt giống trong kho
  seedPerUnitMilli: milli.default(0), // số con giống / hạt giống cho 1 đơn vị lứa
  productItemId: str(64).nullable().default(null), // sản phẩm thu hoạch chính
  yieldPerUnitMilli: milli.default(0), // năng suất định mức / 1 đơn vị lứa (kg / con, kg / m²)
  lossPermille: z.coerce.number().int().min(0).max(1000).default(0), // hao hụt định mức (phần nghìn)
  note: str(300).default(''),
  active: z.boolean().default(true),
  norms: z.array(z.object({ itemId: key, qtyMilli: milli.refine((n) => n > 0, 'Định mức phải lớn hơn 0') })).max(40).default([]),
  tasks: z.array(z.object({ day: z.coerce.number().int().min(0).max(3650), title: str(120).min(1, 'Nhập tên việc') })).max(80).default([]),
});
export interface BreedDto {
  id: string;
  code: string;
  name: string;
  kind: BreedKind;
  unit: string;
  cycleDays: number;
  seedItemId: string | null;
  seedItemName: string;
  seedPerUnitMilli: number;
  productItemId: string | null;
  productItemName: string;
  productUnit: string;
  yieldPerUnitMilli: number;
  lossPermille: number;
  note: string;
  active: boolean;
  norms: { itemId: string; code: string; name: string; unit: string; category: ItemCategory; qtyMilli: number; stdCost: number }[];
  tasks: { day: number; title: string }[];
  stdCostPerUnit: number; // giá thành định mức / 1 đơn vị lứa (giống + vật tư theo giá định mức)
}

// ======================================================================== lứa
export const BATCH_STATUSES = ['active', 'closed', 'cancelled'] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];
export const BATCH_STATUS_LABELS: Record<BatchStatus, string> = { active: 'Đang nuôi trồng', closed: 'Đã quyết toán', cancelled: 'Đã hủy' };

export const CreateBatchInput = z.object({
  clientKey: key,
  breedId: key,
  areaId: key,
  startAt: ms.refine((n) => n > 0, 'Chọn ngày bắt đầu'),
  qty, // số con / số m²
  expectedEndAt: ms.nullable().default(null), // trống = ngày bắt đầu + chu kỳ của giống
  issueSeed: z.boolean().default(true), // cấp con giống / hạt giống từ kho
  seedLotId: str(64).nullable().default(null), // chọn đúng lô giống (trống = tự chọn)
  reason: str(200).default(''), // bắt buộc khi vượt sức chứa / diện tích khu
  note: str(300).default(''),
});
export const BatchEditInput = z.object({
  areaId: key,
  expectedEndAt: ms.nullable().default(null),
  note: str(300).default(''),
  reason: str(200).min(1, 'Nhập lý do sửa'),
});
export const CloseBatchInput = z.object({ clientKey: key, reason: str(200).default('') });
export const CancelBatchInput = z.object({ reason: str(200).min(1, 'Nhập lý do hủy') });
export const BatchQuery = z.object({
  status: z.enum([...BATCH_STATUSES, 'all']).default('active'),
  areaId: str(64).optional(),
  q: str(60).optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(300),
});

// ---------- nhật ký lứa
export const LOG_KINDS = ['feed', 'material', 'water', 'labor', 'cost', 'growth', 'loss', 'incident', 'care'] as const;
export type LogKind = (typeof LOG_KINDS)[number];
export const LOG_KIND_LABELS: Record<LogKind | 'seed', string> = {
  seed: 'Con giống / hạt giống',
  feed: 'Thức ăn',
  material: 'Vật tư, thuốc, phân bón',
  water: 'Nước',
  labor: 'Công lao động',
  cost: 'Chi phí trực tiếp khác',
  growth: 'Tăng trưởng',
  loss: 'Hao hụt',
  incident: 'Sự cố',
  care: 'Chăm sóc',
};
export const SEVERITIES = ['low', 'medium', 'high'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_LABELS: Record<Severity, string> = { low: 'Nhẹ', medium: 'Vừa', high: 'Nặng' };

export const LogInput = z.object({
  clientKey: key,
  kind: z.enum(LOG_KINDS),
  at: ms.refine((n) => n > 0, 'Chọn thời điểm'),
  itemId: str(64).nullable().default(null), // feed / material
  lotId: str(64).nullable().default(null), // chọn đúng lô (trống = tự chọn)
  qtyMilli: milli.default(0), // feed / material: số dùng; water: m³; growth: trọng lượng bình quân (kg / con) hoặc chiều cao (cm)
  heads: qty0.default(0), // loss: số con / m² hao hụt; growth: số mẫu cân
  minutes: qty0.default(0), // labor
  unitCost: money.nullable().default(null), // water: đồng / m³; labor: đồng / giờ (trống = theo cài đặt)
  amount: money.default(0), // cost: số tiền
  category: str(60).default(''), // cost: loại chi phí; labor: người làm
  severity: z.enum(SEVERITIES).default('low'), // incident
  text: str(500).default(''), // nội dung (sự cố, chăm sóc, ghi chú)
  reason: str(200).default(''), // bắt buộc khi hao hụt, dùng vượt định mức
});
export const VoidLogInput = z.object({ reason: str(200).min(1, 'Nhập lý do hủy') });
export interface LogDto {
  id: string;
  batchId: string;
  kind: LogKind | 'seed';
  at: number;
  itemId: string | null;
  itemName: string;
  unit: string;
  qtyMilli: number;
  heads: number;
  minutes: number;
  unitCost: number;
  amount: number;
  category: string;
  severity: Severity;
  text: string;
  reason: string;
  lots: { lotId: string; lotCode: string; qtyMilli: number }[];
  user: string;
  createdAt: number;
  voided: boolean;
  voidReason: string;
  voidedBy: string;
  voidedAt: number | null;
}

// ---------- thu hoạch
export const HarvestInput = z.object({
  clientKey: key,
  itemId: key, // sản phẩm
  grade: str(40).default(''), // phân loại: Loại 1, Loại 2…
  qtyMilli: milli.refine((n) => n > 0, 'Nhập sản lượng'),
  heads: qty0.default(0), // số con xuất khỏi lứa (vật nuôi bán thịt); 0 = thu sản phẩm, đàn vẫn nuôi (trứng, sữa)
  at: ms.refine((n) => n > 0, 'Chọn thời điểm'),
  override: z.boolean().default(false), // thu hoạch khi còn trong thời gian ngưng thuốc
  reason: str(200).default(''),
  note: str(200).default(''),
});
export interface HarvestDto {
  id: string;
  code: string;
  batchId: string;
  itemId: string;
  itemName: string;
  unit: string;
  grade: string;
  qtyMilli: number;
  heads: number;
  at: number;
  lotId: string;
  lotCode: string;
  lotLeftMilli: number;
  unitCost: number;
  reason: string;
  note: string;
  user: string;
}

// ---------- chi phí & chỉ số lứa
export interface BatchCostDto {
  seed: number;
  feed: number;
  material: number;
  water: number;
  labor: number;
  other: number;
  direct: number;
  overhead: number;
  total: number;
  std: number; // chi phí định mức (giống + vật tư theo định mức × số lượng đầu)
  unitCost: number; // giá thành thực tế / 1 đơn vị sản phẩm thu hoạch (0 nếu chưa thu)
  revenue: number; // doanh thu xuất bán từ các lô của lứa
  cogs: number; // giá vốn của phần đã bán (theo giá lô hiện tại)
  profit: number; // doanh thu − giá vốn đã bán
  stockValue: number; // giá trị sản phẩm còn tồn (theo giá lô)
}
export interface BatchNormDto {
  itemId: string;
  code: string;
  name: string;
  unit: string;
  category: ItemCategory;
  perUnitMilli: number;
  requiredMilli: number; // định mức × số lượng đầu
  usedMilli: number; // đã dùng (thức ăn / vật tư, đã trừ phần hủy nhật ký)
  stdUnitCost: number;
}
export interface BatchDto {
  id: string;
  code: string;
  status: BatchStatus;
  breedId: string;
  breedName: string;
  kind: BreedKind;
  unit: string;
  areaId: string;
  areaName: string;
  startAt: number;
  expectedEndAt: number;
  ageDays: number; // ngày tuổi / ngày sau gieo trồng
  initialQty: number;
  lossQty: number;
  harvestedHeads: number;
  currentQty: number; // số đang có = đầu − hao hụt − đã xuất
  lossRate: number; // % hao hụt / số đầu (1 chữ số thập phân)
  lossNormRate: number; // % hao hụt định mức
  harvestMilli: number; // tổng sản lượng thu hoạch (đơn vị sản phẩm)
  yieldPerUnitMilli: number; // sản lượng / 1 đơn vị đầu
  yieldNormMilli: number; // định mức năng suất / 1 đơn vị
  feedMilli: number; // tổng thức ăn đã dùng (chỉ có nghĩa khi feedUnit khác rỗng)
  feedUnit: string; // đơn vị chung của mọi loại thức ăn đã dùng; '' = nhiều đơn vị khác nhau
  feedItems: { itemId: string; name: string; unit: string; qtyMilli: number }[]; // thức ăn đã dùng theo từng loại, nhiều trước
  feedPerOutputMilli: number; // thức ăn / 1 đơn vị sản phẩm (hệ số tiêu tốn thức ăn ×1000)
  lastWeightMilli: number; // lần cân / đo gần nhất (bình quân)
  lastWeightAt: number | null;
  biomassMilli: number; // ước tổng khối lượng = bình quân × số con đang có
  withdrawalUntil: number | null; // còn trong thời gian ngưng thuốc tới
  withdrawalItem: string;
  openTasks: number;
  overdueTasks: number;
  late: boolean; // quá ngày dự kiến kết thúc mà chưa quyết toán
  note: string;
  closeNote: string;
  cancelReason: string;
  closedAt: number | null;
  createdBy: string;
  createdAt: number;
  norms: BatchNormDto[];
  cost: BatchCostDto;
}
export interface BatchRowDto {
  id: string;
  code: string;
  status: BatchStatus;
  breedName: string;
  kind: BreedKind;
  unit: string;
  areaName: string;
  startAt: number;
  expectedEndAt: number;
  ageDays: number;
  initialQty: number;
  currentQty: number;
  lossRate: number;
  harvestMilli: number;
  productUnit: string;
  withdrawalUntil: number | null;
  overdueTasks: number;
  late: boolean;
}
export interface BatchEventDto {
  kind: string;
  detail: string;
  amount: number;
  reason: string;
  user: string;
  createdAt: number;
}
export interface BatchDetailDto {
  batch: BatchDto;
  logs: LogDto[];
  harvests: HarvestDto[];
  tasks: TaskDto[];
  overheads: { overheadId: string; code: string; name: string; amount: number }[];
  events: BatchEventDto[];
}

// ======================================================================== lịch công việc
export const TASK_STATUSES = ['open', 'done', 'skipped'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];
export const TASK_STATUS_LABELS: Record<TaskStatus, string> = { open: 'Chưa làm', done: 'Đã xong', skipped: 'Bỏ qua' };
export const TaskInput = z.object({
  clientKey: key,
  batchId: str(64).nullable().default(null),
  areaId: str(64).nullable().default(null),
  title: str(120).min(1, 'Nhập tên việc'),
  dueAt: ms.refine((n) => n > 0, 'Chọn ngày'),
  assigneeId: str(64).nullable().default(null),
  note: str(300).default(''),
});
export const TaskDoneInput = z.object({ status: z.enum(['done', 'skipped']), note: str(300).default('') });
export const TaskQuery = z.object({
  view: z.enum(['today', 'overdue', 'upcoming', 'open', 'done', 'all']).default('open'),
  batchId: str(64).optional(),
  mine: z.coerce.boolean().default(false),
  limit: z.coerce.number().int().min(1).max(2000).default(500),
});
export interface TaskDto {
  id: string;
  batchId: string | null;
  batchCode: string;
  areaName: string;
  title: string;
  dueAt: number;
  status: TaskStatus;
  overdue: boolean;
  source: 'template' | 'manual';
  assignee: string;
  assigneeId: string | null;
  note: string;
  doneBy: string;
  doneAt: number | null;
}

// ======================================================================== chi phí chung & phân bổ
export const ALLOC_BASES = ['unit_days', 'direct_cost', 'equal'] as const;
export type AllocBasis = (typeof ALLOC_BASES)[number];
export const ALLOC_BASIS_LABELS: Record<AllocBasis, string> = { unit_days: 'Số lượng × ngày nuôi trồng', direct_cost: 'Theo chi phí trực tiếp', equal: 'Chia đều' };
export const OVERHEAD_STATUSES = ['open', 'allocated', 'cancelled'] as const;
export type OverheadStatus = (typeof OVERHEAD_STATUSES)[number];
export const OVERHEAD_STATUS_LABELS: Record<OverheadStatus, string> = { open: 'Chưa phân bổ', allocated: 'Đã phân bổ', cancelled: 'Đã hủy' };
export const OverheadInput = z.object({
  clientKey: key,
  name: str(120).min(1, 'Nhập tên khoản chi'), // điện chung, khấu hao, lương quản lý…
  amount: money.refine((n) => n > 0, 'Số tiền phải lớn hơn 0'),
  fromAt: ms.refine((n) => n > 0, 'Chọn từ ngày'),
  toAt: ms.refine((n) => n > 0, 'Chọn đến ngày'),
  basis: z.enum(ALLOC_BASES).default('unit_days'),
  kind: z.enum([...BREED_KINDS, 'all']).default('all'), // chỉ phân bổ cho vật nuôi / cây trồng / tất cả
  note: str(300).default(''),
});
export const OverheadCancelInput = z.object({ reason: str(200).min(1, 'Nhập lý do') });
export interface OverheadDto {
  id: string;
  code: string;
  name: string;
  amount: number;
  fromAt: number;
  toAt: number;
  basis: AllocBasis;
  kind: BreedKind | 'all';
  status: OverheadStatus;
  note: string;
  allocations: { batchId: string; batchCode: string; breedName: string; weight: number; amount: number }[];
  user: string;
  createdAt: number;
  reason: string;
}

// ======================================================================== công nợ nhà cung cấp
export const SupplierPaymentInput = z.object({
  clientKey: key,
  supplier: str(120).min(1, 'Chọn nhà cung cấp'),
  amount: money.refine((n) => n > 0, 'Số tiền phải lớn hơn 0'),
  method: z.enum(PAY_METHODS).default('cash'),
  note: str(200).default(''),
});
export interface SupplierDebtDto {
  supplier: string;
  purchased: number;
  paid: number;
  debt: number;
  lastAt: number;
}
export interface SupplierPaymentDto {
  id: string;
  supplier: string;
  amount: number;
  method: string;
  note: string;
  lotCode: string;
  user: string;
  createdAt: number;
}

// ======================================================================== đơn bán & xuất bán
export const SO_STATUSES = ['new', 'confirmed', 'delivered', 'cancelled'] as const;
export type SoStatus = (typeof SO_STATUSES)[number];
export const SO_STATUS_LABELS: Record<SoStatus, string> = { new: 'Mới', confirmed: 'Đã xác nhận', delivered: 'Đã xuất đủ', cancelled: 'Đã hủy' };
export const SoLineInput = z.object({
  id: str(64).optional(), // dòng đã có (khi sửa)
  itemId: key,
  grade: str(40).default(''), // xuất từ lô đúng phân loại (trống = loại bất kỳ)
  qtyMilli: milli.refine((n) => n > 0, 'Nhập số lượng'),
  unitPrice: money.optional(), // trống = giá bán của sản phẩm; khác giá bán cần quyền order.price
});
export const SoInput = z.object({
  clientKey: key,
  customerName: str(120).min(1, 'Nhập tên khách'),
  customerPhone: str(30).default(''),
  address: str(300).default(''),
  dueAt: ms.refine((n) => n > 0, 'Chọn ngày giao'),
  discount: money.default(0),
  discountReason: str(200).default(''),
  note: str(500).default(''),
  lines: z.array(SoLineInput).min(1, 'Chưa chọn sản phẩm').max(60),
});
export const SoEditInput = SoInput.omit({ clientKey: true }).extend({ reason: str(200).min(1, 'Nhập lý do sửa') });
export const SoPaymentInput = z.object({
  clientKey: key,
  kind: z.enum(['payment', 'refund']).default('payment'),
  method: z.enum(PAY_METHODS),
  amount: money.refine((n) => n > 0, 'Số tiền phải lớn hơn 0'),
  ref: str(80).default(''),
  reason: str(200).default(''), // bắt buộc khi hoàn
});
export const DeliverInput = z.object({
  clientKey: key,
  lines: z.array(z.object({ lineId: key, qtyMilli: milli.refine((n) => n > 0, 'Nhập số lượng'), lotId: str(64).nullable().default(null) })).min(1, 'Chưa chọn hàng xuất').max(60),
  receiver: str(120).default(''),
  note: str(200).default(''),
});
export const SoCancelInput = z.object({ reason: str(200).min(1, 'Nhập lý do hủy') });
export const SoQuery = z.object({
  status: z.enum([...SO_STATUSES, 'open', 'late', 'debt', 'all']).default('open'),
  from: day.optional(), // theo ngày giao hẹn
  to: day.optional(),
  q: str(60).optional(),
  limit: z.coerce.number().int().min(1).max(2000).default(300),
});
export interface SoLineDto {
  id: string;
  itemId: string;
  code: string;
  name: string;
  unit: string;
  grade: string;
  qtyMilli: number;
  unitPrice: number;
  amount: number;
  deliveredMilli: number;
  stockMilli: number; // tồn sản phẩm hiện có (đúng phân loại nếu có)
}
export interface SoPaymentDto {
  id: string;
  kind: 'payment' | 'refund';
  method: string;
  amount: number;
  ref: string;
  reason: string;
  user: string;
  createdAt: number;
}
export interface DeliveryDto {
  id: string;
  code: string;
  soId: string;
  soCode: string;
  customerName: string;
  customerPhone: string;
  address: string;
  receiver: string;
  note: string;
  amount: number; // giá trị hàng theo giá bán
  cogs: number; // giá vốn theo lô lúc xuất
  lines: { name: string; unit: string; grade: string; qtyMilli: number; unitPrice: number; lots: { code: string; batchCode: string; qtyMilli: number }[] }[];
  user: string;
  createdAt: number;
}
export interface SoEventDto {
  action: string;
  reason: string;
  detail: string;
  user: string;
  createdAt: number;
}
export interface SoDto {
  id: string;
  code: string;
  status: SoStatus;
  customerName: string;
  customerPhone: string;
  address: string;
  dueAt: number;
  late: boolean;
  note: string;
  lines: SoLineDto[];
  subtotal: number;
  discount: number;
  discountReason: string;
  total: number;
  paid: number; // đã thu − đã hoàn
  due: number; // còn phải thu (công nợ)
  deliveredValue: number;
  cogs: number;
  payments: SoPaymentDto[];
  deliveries: DeliveryDto[];
  events: SoEventDto[];
  createdBy: string;
  createdAt: number;
  confirmedAt: number | null;
  deliveredAt: number | null;
  cancelReason: string;
}
export interface SoRowDto {
  id: string;
  code: string;
  status: SoStatus;
  customerName: string;
  customerPhone: string;
  dueAt: number;
  late: boolean;
  summary: string;
  total: number;
  paid: number;
  due: number;
  deliveredPct: number;
}

// ======================================================================== truy xuất lứa
export interface TraceInputDto {
  lotId: string;
  lotCode: string;
  itemName: string;
  category: ItemCategory;
  unit: string;
  qtyMilli: number; // số đã dùng cho lứa
  supplier: string;
  supplierLot: string;
  receivedAt: number;
  expiresAt: number | null;
}
export interface TraceBatchDto {
  batchId: string;
  batchCode: string;
  breedName: string;
  areaName: string;
  startAt: number;
  status: BatchStatus;
  inputs: TraceInputDto[]; // con giống, hạt giống, thức ăn, thuốc, phân bón… theo lô
  treatments: { at: number; itemName: string; qtyMilli: number; unit: string; withdrawalDays: number }[]; // thuốc đã dùng
  incidents: { at: number; severity: Severity; text: string }[];
  outputs: { lotId: string; lotCode: string; harvestCode: string; itemName: string; grade: string; unit: string; qtyMilli: number; at: number; deliveries: { deliveryCode: string; soCode: string; customerName: string; qtyMilli: number; at: number }[] }[];
}
export interface TraceDto {
  query: string;
  batches: TraceBatchDto[];
}

// ======================================================================== báo cáo
export interface BatchReportRowDto {
  id: string;
  code: string;
  breedName: string;
  areaName: string;
  status: BatchStatus;
  unit: string;
  productUnit: string;
  initialQty: number;
  lossQty: number;
  lossRate: number;
  lossNormRate: number;
  harvestMilli: number;
  yieldPerUnitMilli: number;
  yieldNormMilli: number;
  feedMilli: number;
  feedUnit: string;
  feedItems: { itemId: string; name: string; unit: string; qtyMilli: number }[];
  feedPerOutputMilli: number;
  cost: BatchCostDto;
}
export interface FarmReportDto {
  from: string;
  to: string;
  batches: BatchReportRowDto[]; // lứa quyết toán trong kỳ + lứa đang nuôi trồng
  totals: { cost: number; harvestValue: number; revenue: number; cogs: number; profit: number; lossRate: number };
  costByKind: { kind: string; amount: number }[]; // chi phí ghi trong kỳ theo loại
  harvestByGrade: { itemName: string; unit: string; grade: string; qtyMilli: number }[];
  sales: { deliveries: number; revenue: number; cogs: number; profit: number; discount: number; payments: number; refunds: number; debt: number };
  payables: number; // còn nợ nhà cung cấp
  scrapValue: number; // giá trị hủy hàng theo lô trong kỳ
}
export interface FarmTodayDto {
  activeBatches: number;
  heads: number; // số con đang nuôi
  cropM2: number; // diện tích đang trồng
  tasksToday: number;
  tasksOverdue: number;
  lowItems: number;
  expiringLots: number; // lô vật tư hết hạn trong 14 ngày
  soOpen: number;
  receivable: number;
  payable: number;
  withdrawal: { id: string; code: string; breedName: string; until: number; itemName: string }[];
  incidents: { batchId: string; batchCode: string; at: number; severity: Severity; text: string }[];
  dueTasks: TaskDto[];
  batches: BatchRowDto[];
}

// ======================================================================== nhãn diễn biến
export const SO_EVENT_LABELS: Record<string, string> = {
  create: 'Lập đơn',
  edit: 'Sửa đơn',
  confirm: 'Xác nhận đơn',
  deliver: 'Xuất bán',
  cancel: 'Hủy đơn',
};
export const BATCH_EVENT_LABELS: Record<string, string> = {
  create: 'Mở lứa',
  edit: 'Sửa lứa',
  seed: 'Cấp giống',
  void: 'Hủy nhật ký',
  harvest: 'Thu hoạch',
  overhead: 'Phân bổ chi phí chung',
  unallocate: 'Hủy phân bổ',
  close: 'Quyết toán',
  cancel: 'Hủy lứa',
};
