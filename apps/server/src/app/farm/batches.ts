// SPDX-License-Identifier: GPL-3.0-or-later
// LỨA NUÔI TRỒNG (docs/02-dac-ta.md A4) — đơn vị theo dõi dài ngày của trang trại:
//   mở lứa (chốt định mức của giống, cấp con giống / hạt giống theo lô, sinh lịch công việc) → ghi nhật ký hằng ngày
//   (thức ăn, vật tư xuất theo lô, nước, công, chi phí khác, tăng trưởng, hao hụt, sự cố, chăm sóc) → thu hoạch từng
//   phần có phân loại (sinh lô sản phẩm gắn lứa) → quyết toán: giá thành thực tế = chi phí trực tiếp + chi phí chung
//   phân bổ, chia cho các lô thu hoạch theo giá trị bán → khóa lứa. Hủy cần lý do.
// Không sửa đè nhật ký: hủy một dòng phải có lý do, vật tư trả về đúng lô (chứng từ liên kết).
import type { z } from 'zod';
import type { BatchCostDto, BatchDetailDto, BatchDto, BatchEditInput, BatchNormDto, BatchQuery, BatchRowDto, CloseBatchInput, CreateBatchInput, HarvestDto, HarvestInput, LogDto, LogInput } from '@farm/shared';
import { roleCan } from '@farm/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Param, Row } from '../../db/database.ts';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.ts';
import { uuidv7 } from '../../core/ids.ts';
import { requirePerm } from '../perm.ts';
import { getShop, shopDay } from '../shop.ts';
import { genCode, nextDailySeq, userName, valueOf } from '../common.ts';
import { insertLotTx, insertMoveTx, moveLotTx, pickLots, requireItem } from './stock.ts';
import { occupiedHeads, requireArea, requireBreed } from './catalog.ts';
import { insertTaskTx, skipOpenTasksTx, taskDto } from './tasks.ts';

const DAY = 86_400_000;
/** Cho phép lệch đồng hồ giữa máy nhập và máy chủ khi ghi thời điểm. */
const CLOCK_SKEW = 10 * 60_000;

export function requireBatch(ctx: AppContext, id: string): Row {
  const b = ctx.db.get<Row>('SELECT * FROM fa_batches WHERE id = ?', id);
  if (!b) throw notFound('Lứa');
  return b;
}

function seenEvent(ctx: AppContext, key: string): boolean {
  return !!ctx.db.get('SELECT 1 FROM fa_batch_events WHERE client_key = ?', key);
}

function batchEvent(ctx: AppContext, actor: Actor, batchId: string, e: { kind: string; detail?: string; amount?: number; reason?: string; clientKey?: string | null }): void {
  ctx.db.run(
    'INSERT INTO fa_batch_events(id, batch_id, kind, detail, amount, reason, client_key, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?)',
    uuidv7(),
    batchId,
    e.kind,
    e.detail ?? '',
    e.amount ?? 0,
    e.reason ?? '',
    e.clientKey ?? null,
    actor.userId,
    ctx.now(),
  );
}

function assertActive(b: Row): void {
  if (b.status === 'closed') throw conflict('BATCH_CLOSED', 'Lứa đã quyết toán, không ghi thêm được');
  if (b.status === 'cancelled') throw conflict('BATCH_CANCELLED', 'Lứa đã hủy');
}

/** Thời điểm ghi phải trong thời gian lứa: không trước ngày bắt đầu, không sau hiện tại (BR-F15). */
function assertAt(ctx: AppContext, b: Row, at: number): void {
  if (at < b.start_at) throw badRequest('Thời điểm ghi trước ngày bắt đầu lứa');
  if (at > ctx.now() + CLOCK_SKEW) throw badRequest('Không ghi trước cho thời điểm chưa tới');
}

// ---------------------------------------------------------------- số liệu của lứa

interface Counts {
  loss: number;
  harvestedHeads: number;
  current: number;
}

export function batchCounts(ctx: AppContext, b: Row): Counts {
  const loss = ctx.db.get<Row>("SELECT COALESCE(SUM(heads), 0) AS n FROM fa_logs WHERE batch_id = ? AND kind = 'loss' AND voided_at IS NULL", b.id)!.n as number;
  const harvestedHeads = ctx.db.get<Row>('SELECT COALESCE(SUM(heads), 0) AS n FROM fa_harvests WHERE batch_id = ?', b.id)!.n as number;
  return { loss, harvestedHeads, current: Math.max(0, b.initial_qty - loss - harvestedHeads) };
}

/** Thời gian ngưng thuốc còn hiệu lực: lần dùng thuốc có ngày ngưng muộn nhất (BR-F18). */
export function withdrawalOf(ctx: AppContext, batchId: string): { until: number; itemName: string } | null {
  const r = ctx.db.get<Row>(
    `SELECT g.at + i.withdrawal_days * ${DAY} AS until, i.name FROM fa_logs g JOIN fa_items i ON i.id = g.item_id
     WHERE g.batch_id = ? AND g.kind = 'material' AND g.voided_at IS NULL AND i.withdrawal_days > 0 ORDER BY until DESC LIMIT 1`,
    batchId,
  );
  return r ? { until: r.until as number, itemName: r.name as string } : null;
}

function batchNorms(ctx: AppContext, b: Row): BatchNormDto[] {
  return ctx.db.all<Row>('SELECT n.*, i.code, i.name, i.unit, i.category FROM fa_batch_norms n JOIN fa_items i ON i.id = n.item_id WHERE n.batch_id = ? ORDER BY i.category, i.code', b.id).map((n) => ({
    itemId: n.item_id,
    code: n.code,
    name: n.name,
    unit: n.unit,
    category: n.category,
    perUnitMilli: n.per_unit_milli,
    requiredMilli: n.per_unit_milli * b.initial_qty,
    usedMilli: ctx.db.get<Row>("SELECT COALESCE(SUM(qty_milli), 0) AS s FROM fa_logs WHERE batch_id = ? AND item_id = ? AND kind IN ('feed','material') AND voided_at IS NULL", b.id, n.item_id)!.s as number,
    stdUnitCost: n.std_unit_cost,
  }));
}

/** Chi phí lứa (BR-F19): trực tiếp theo nhật ký (đã trừ dòng hủy) + chi phí chung đã phân bổ; doanh thu và giá vốn đã bán. */
export function batchCost(ctx: AppContext, b: Row, norms?: BatchNormDto[]): BatchCostDto {
  const sums = new Map<string, number>();
  for (const r of ctx.db.all<Row>('SELECT kind, COALESCE(SUM(amount), 0) AS s FROM fa_logs WHERE batch_id = ? AND voided_at IS NULL GROUP BY kind', b.id)) sums.set(r.kind, r.s);
  const g = (k: string) => sums.get(k) ?? 0;
  const direct = g('seed') + g('feed') + g('material') + g('water') + g('labor') + g('cost');
  const overhead = ctx.db.get<Row>('SELECT COALESCE(SUM(a.amount), 0) AS s FROM fa_overhead_allocs a JOIN fa_overheads o ON o.id = a.overhead_id WHERE a.batch_id = ? AND o.status = ?', b.id, 'allocated')!.s as number;
  const total = direct + overhead;
  const ns = norms ?? batchNorms(ctx, b);
  const std = b.seed_std_cost * b.initial_qty + ns.reduce((n, m) => n + valueOf(m.requiredMilli, m.stdUnitCost), 0);
  const main = b.product_item_id
    ? (ctx.db.get<Row>('SELECT COALESCE(SUM(qty_milli), 0) AS s FROM fa_harvests WHERE batch_id = ? AND item_id = ?', b.id, b.product_item_id)!.s as number)
    : (ctx.db.get<Row>('SELECT COALESCE(SUM(qty_milli), 0) AS s FROM fa_harvests WHERE batch_id = ?', b.id)!.s as number);
  const sold = ctx.db.get<Row>(
    "SELECT COALESCE(SUM(m.sale_amount), 0) AS rev, COALESCE(SUM(-m.qty_milli * l.unit_cost), 0) AS cogs FROM fa_moves m JOIN fa_lots l ON l.id = m.lot_id WHERE l.batch_id = ? AND m.kind = 'deliver'",
    b.id,
  )!;
  const stockValue = ctx.db.get<Row>('SELECT COALESCE(SUM(qty_left_milli * unit_cost), 0) AS v FROM fa_lots WHERE batch_id = ?', b.id)!.v as number;
  const cogs = Math.round(sold.cogs / 1000);
  return {
    seed: g('seed'),
    feed: g('feed'),
    material: g('material'),
    water: g('water'),
    labor: g('labor'),
    other: g('cost'),
    direct,
    overhead,
    total,
    std,
    unitCost: main > 0 ? Math.round((total * 1000) / main) : 0,
    revenue: sold.rev,
    cogs,
    profit: sold.rev - cogs,
    stockValue: Math.round(stockValue / 1000),
  };
}

const ZERO_COST: BatchCostDto = { seed: 0, feed: 0, material: 0, water: 0, labor: 0, other: 0, direct: 0, overhead: 0, total: 0, std: 0, unitCost: 0, revenue: 0, cogs: 0, profit: 0, stockValue: 0 };

const pct1 = (a: number, b: number) => (b > 0 ? Math.round((a * 1000) / b) / 10 : 0);

export function batchDto(ctx: AppContext, b: Row): BatchDto {
  const now = ctx.now();
  const breed = ctx.db.get<Row>('SELECT name FROM fa_breeds WHERE id = ?', b.breed_id)!;
  const area = ctx.db.get<Row>('SELECT name FROM fa_areas WHERE id = ?', b.area_id)!;
  const c = batchCounts(ctx, b);
  const norms = batchNorms(ctx, b);
  const main = b.product_item_id ? 'AND item_id = ?' : '';
  const harvestMilli = ctx.db.get<Row>(`SELECT COALESCE(SUM(qty_milli), 0) AS s FROM fa_harvests WHERE batch_id = ? ${main}`, ...(b.product_item_id ? [b.id, b.product_item_id] : [b.id]))!.s as number;
  // Thức ăn theo từng loại (mỗi loại một đơn vị); chỉ cộng tổng khi mọi loại cùng đơn vị (BR-F10)
  const feedItems = ctx.db
    .all<Row>(
      "SELECT l.item_id, i.name, i.unit, SUM(l.qty_milli) AS q FROM fa_logs l JOIN fa_items i ON i.id = l.item_id WHERE l.batch_id = ? AND l.kind = 'feed' AND l.voided_at IS NULL GROUP BY l.item_id, i.name, i.unit ORDER BY q DESC, i.name",
      b.id,
    )
    .map((r) => ({ itemId: r.item_id as string, name: r.name as string, unit: r.unit as string, qtyMilli: r.q as number }));
  const units = new Set(feedItems.map((x) => x.unit.trim().toLowerCase()));
  const feedUnit = units.size === 1 ? feedItems[0]!.unit : '';
  const feedMilli = feedItems.reduce((s, x) => s + x.qtyMilli, 0);
  const growth = ctx.db.get<Row>("SELECT qty_milli, at FROM fa_logs WHERE batch_id = ? AND kind = 'growth' AND voided_at IS NULL ORDER BY at DESC, created_at DESC LIMIT 1", b.id);
  const wd = withdrawalOf(ctx, b.id);
  const tasks = ctx.db.get<Row>("SELECT COUNT(*) AS n, COALESCE(SUM(CASE WHEN due_at < ? THEN 1 ELSE 0 END), 0) AS late FROM fa_tasks WHERE batch_id = ? AND status = 'open'", now, b.id)!;
  const end = b.status === 'active' ? now : (b.closed_at ?? b.cancelled_at ?? now);
  return {
    id: b.id,
    code: b.code,
    status: b.status,
    breedId: b.breed_id,
    breedName: breed.name,
    kind: b.kind,
    unit: b.unit,
    areaId: b.area_id,
    areaName: area.name,
    startAt: b.start_at,
    expectedEndAt: b.expected_end_at,
    ageDays: Math.max(0, Math.floor((end - b.start_at) / DAY)),
    initialQty: b.initial_qty,
    lossQty: c.loss,
    harvestedHeads: c.harvestedHeads,
    currentQty: c.current,
    lossRate: pct1(c.loss, b.initial_qty),
    lossNormRate: b.loss_permille / 10,
    harvestMilli,
    yieldPerUnitMilli: b.initial_qty > 0 ? Math.round(harvestMilli / b.initial_qty) : 0,
    yieldNormMilli: b.yield_per_unit_milli,
    feedMilli,
    feedUnit,
    feedItems,
    feedPerOutputMilli: harvestMilli > 0 && feedUnit ? Math.round((feedMilli * 1000) / harvestMilli) : 0,
    lastWeightMilli: growth?.qty_milli ?? 0,
    lastWeightAt: growth?.at ?? null,
    biomassMilli: b.kind === 'livestock' && growth ? growth.qty_milli * c.current : 0,
    withdrawalUntil: wd && wd.until > now && b.status === 'active' ? wd.until : null,
    withdrawalItem: wd && wd.until > now ? wd.itemName : '',
    openTasks: tasks.n,
    overdueTasks: tasks.late,
    late: b.status === 'active' && now > b.expected_end_at,
    note: b.note,
    closeNote: b.close_note,
    cancelReason: b.cancel_reason,
    closedAt: b.closed_at ?? null,
    createdBy: userName(ctx, b.created_by),
    createdAt: b.created_at,
    norms,
    cost: batchCost(ctx, b, norms),
  };
}

export function batchRow(ctx: AppContext, b: Row): BatchRowDto {
  const d = batchDto(ctx, b);
  const prod = b.product_item_id ? ctx.db.get<Row>('SELECT unit FROM fa_items WHERE id = ?', b.product_item_id) : null;
  return {
    id: d.id,
    code: d.code,
    status: d.status,
    breedName: d.breedName,
    kind: d.kind,
    unit: d.unit,
    areaName: d.areaName,
    startAt: d.startAt,
    expectedEndAt: d.expectedEndAt,
    ageDays: d.ageDays,
    initialQty: d.initialQty,
    currentQty: d.currentQty,
    lossRate: d.lossRate,
    harvestMilli: d.harvestMilli,
    productUnit: prod?.unit ?? '',
    withdrawalUntil: d.withdrawalUntil,
    overdueTasks: d.overdueTasks,
    late: d.late,
  };
}

function logDto(ctx: AppContext, r: Row, showCost: boolean): LogDto {
  const item = r.item_id ? ctx.db.get<Row>('SELECT name, unit FROM fa_items WHERE id = ?', r.item_id) : null;
  const lots = r.item_id
    ? ctx.db
        .all<Row>("SELECT l.id, l.code, -SUM(m.qty_milli) AS q FROM fa_moves m JOIN fa_lots l ON l.id = m.lot_id WHERE m.log_id = ? AND m.kind = 'issue' GROUP BY l.id ORDER BY l.code", r.id)
        .map((l) => ({ lotId: l.id, lotCode: l.code, qtyMilli: l.q }))
    : [];
  return {
    id: r.id,
    batchId: r.batch_id,
    kind: r.kind,
    at: r.at,
    itemId: r.item_id ?? null,
    itemName: item?.name ?? '',
    unit: item?.unit ?? (r.kind === 'water' ? 'm³' : ''),
    qtyMilli: r.qty_milli,
    heads: r.heads,
    minutes: r.minutes,
    unitCost: showCost ? r.unit_cost : 0,
    amount: showCost ? r.amount : 0,
    category: r.category,
    severity: r.severity,
    text: r.text,
    reason: r.reason,
    lots,
    user: userName(ctx, r.user_id),
    createdAt: r.created_at,
    voided: !!r.voided_at,
    voidReason: r.void_reason,
    voidedBy: userName(ctx, r.voided_by),
    voidedAt: r.voided_at ?? null,
  };
}

export function harvestDto(ctx: AppContext, h: Row, showCost = true): HarvestDto {
  const item = ctx.db.get<Row>('SELECT name, unit FROM fa_items WHERE id = ?', h.item_id)!;
  const lot = ctx.db.get<Row>('SELECT code, qty_left_milli, unit_cost FROM fa_lots WHERE id = ?', h.lot_id)!;
  return {
    id: h.id,
    code: h.code,
    batchId: h.batch_id,
    itemId: h.item_id,
    itemName: item.name,
    unit: item.unit,
    grade: h.grade,
    qtyMilli: h.qty_milli,
    heads: h.heads,
    at: h.at,
    lotId: h.lot_id,
    lotCode: lot.code,
    lotLeftMilli: lot.qty_left_milli,
    unitCost: showCost ? lot.unit_cost : 0,
    reason: h.reason,
    note: h.note,
    user: userName(ctx, h.user_id),
  };
}

// ---------------------------------------------------------------- mở / sửa lứa

/** Sức chứa / diện tích khu (BR-F07): vượt thì phải ghi lý do. */
function checkCapacity(ctx: AppContext, area: Row, kind: string, qty: number, exceptBatch = ''): string | null {
  if (kind === 'livestock' && area.capacity > 0) {
    const used = occupiedHeads(ctx, area.id, exceptBatch);
    if (used + qty > area.capacity) return `${area.name}: ${used} + ${qty} > ${area.capacity}`;
  }
  if (kind === 'crop' && area.area_m2 > 0) {
    const used = ctx.db.get<Row>("SELECT COALESCE(SUM(initial_qty), 0) AS n FROM fa_batches WHERE area_id = ? AND status = 'active' AND kind = 'crop' AND id <> ?", area.id, exceptBatch)!.n as number;
    if (used + qty > area.area_m2) return `${area.name}: ${used} + ${qty} > ${area.area_m2} m²`;
  }
  return null;
}

/**
 * Mở lứa (BR-F06, F07, F08, F09): chốt định mức của giống vào lứa, kiểm sức chứa khu, cấp con giống / hạt giống
 * theo lô (giá vào chi phí lứa), sinh lịch công việc theo ngày tuổi.
 */
export function createBatch(ctx: AppContext, actor: Actor, i: z.infer<typeof CreateBatchInput>): BatchDto {
  requirePerm(actor, 'batch.manage');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM fa_batches WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    const breed = requireBreed(ctx, i.breedId);
    if (!breed.active) throw badRequest(`${breed.name} đã ngừng dùng`);
    const area = requireArea(ctx, i.areaId);
    if (!area.active) throw badRequest(`${area.name} đã ngừng dùng`);
    if (i.startAt > ctx.now() + CLOCK_SKEW) throw badRequest('Ngày bắt đầu không được sau hôm nay');
    const over = checkCapacity(ctx, area, breed.kind, i.qty);
    if (over) {
      if (!i.reason.trim()) throw conflict('AREA_FULL', `Vượt sức chứa ${over}. Nhập lý do để vẫn mở lứa`);
      ctx.audit(actor, 'batch.over_capacity', 'area', area.id, { over, reason: i.reason });
    }
    const seed = breed.seed_item_id ? requireItem(ctx, breed.seed_item_id) : null;
    const now = ctx.now();
    const day = shopDay(ctx);
    id = uuidv7();
    const end = i.expectedEndAt ?? i.startAt + breed.cycle_days * DAY;
    if (end <= i.startAt) throw badRequest('Ngày kết thúc dự kiến phải sau ngày bắt đầu');
    ctx.db.run(
      `INSERT INTO fa_batches(id, code, client_key, breed_id, area_id, kind, unit, status, start_at, expected_end_at, initial_qty, product_item_id, yield_per_unit_milli, loss_permille, seed_std_cost, note, created_by, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,'active',?,?,?,?,?,?,?,?,?,?,?)`,
      id,
      genCode('LU', day, nextDailySeq(ctx, 'batch', day)),
      i.clientKey,
      breed.id,
      area.id,
      breed.kind,
      breed.unit,
      i.startAt,
      end,
      i.qty,
      breed.product_item_id ?? null,
      breed.yield_per_unit_milli,
      breed.loss_permille,
      seed ? valueOf(breed.seed_per_unit_milli, seed.std_cost) : 0,
      i.note,
      actor.userId,
      now,
      now,
    );
    for (const n of ctx.db.all<Row>('SELECT n.item_id, n.qty_milli, i.std_cost FROM fa_breed_norms n JOIN fa_items i ON i.id = n.item_id WHERE n.breed_id = ?', breed.id))
      ctx.db.run('INSERT INTO fa_batch_norms(batch_id, item_id, per_unit_milli, std_unit_cost) VALUES (?,?,?,?)', id, n.item_id, n.qty_milli, n.std_cost);
    batchEvent(ctx, actor, id, { kind: 'create', detail: `${breed.name} × ${i.qty} ${breed.unit} · ${area.name}` });
    // Cấp con giống / hạt giống theo lô
    if (seed && i.issueSeed && breed.seed_per_unit_milli > 0) {
      const need = breed.seed_per_unit_milli * i.qty;
      const logId = uuidv7();
      ctx.db.run(
        "INSERT INTO fa_logs(id, batch_id, kind, at, item_id, qty_milli, user_id, created_at) VALUES (?,?,'seed',?,?,?,?,?)",
        logId,
        id,
        i.startAt,
        seed.id,
        need,
        actor.userId,
        now,
      );
      let amount = 0;
      for (const p of pickLots(ctx, seed.id, need, i.seedLotId)) amount += -moveLotTx(ctx, actor, p.lot, -p.qty, { kind: 'issue', batchId: id, logId, reason: 'seed' });
      ctx.db.run('UPDATE fa_logs SET amount = ?, unit_cost = ? WHERE id = ?', amount, need > 0 ? Math.round((amount * 1000) / need) : 0, logId);
      batchEvent(ctx, actor, id, { kind: 'seed', detail: `${seed.name} ${need / 1000} ${seed.unit}`, amount });
    }
    // Lịch công việc theo ngày tuổi
    for (const t of ctx.db.all<Row>('SELECT day, title FROM fa_breed_tasks WHERE breed_id = ? ORDER BY day, seq', breed.id))
      insertTaskTx(ctx, actor, { batchId: id, areaId: area.id, title: t.title, dueAt: i.startAt + t.day * DAY, source: 'template' });
    ctx.audit(actor, 'batch.create', 'batch', id, { breed: breed.name, qty: i.qty, area: area.name });
  });
  ctx.notify('production', 'stock');
  return viewOf(actor, batchDto(ctx, requireBatch(ctx, id)));
}

/** Sửa lứa đang nuôi trồng: chuyển khu, ngày kết thúc dự kiến, ghi chú — bắt buộc lý do. */
export function editBatch(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof BatchEditInput>): BatchDto {
  requirePerm(actor, 'batch.manage');
  ctx.db.tx(() => {
    const b = requireBatch(ctx, id);
    assertActive(b);
    const area = requireArea(ctx, i.areaId);
    if (area.id !== b.area_id) {
      if (!area.active) throw badRequest(`${area.name} đã ngừng dùng`);
      const over = checkCapacity(ctx, area, b.kind, batchCounts(ctx, b).current, b.id);
      if (over) ctx.audit(actor, 'batch.over_capacity', 'area', area.id, { over, reason: i.reason });
    }
    const end = i.expectedEndAt ?? b.expected_end_at;
    if (end <= b.start_at) throw badRequest('Ngày kết thúc dự kiến phải sau ngày bắt đầu');
    ctx.db.run('UPDATE fa_batches SET area_id = ?, expected_end_at = ?, note = ?, updated_at = ? WHERE id = ?', area.id, end, i.note, ctx.now(), id);
    if (area.id !== b.area_id) ctx.db.run("UPDATE fa_tasks SET area_id = ? WHERE batch_id = ? AND status = 'open'", area.id, id);
    batchEvent(ctx, actor, id, { kind: 'edit', detail: area.id !== b.area_id ? area.name : '', reason: i.reason });
    ctx.audit(actor, 'batch.edit', 'batch', id, { code: b.code, before: { area: b.area_id, end: b.expected_end_at }, after: { area: area.id, end }, reason: i.reason });
  });
  ctx.notify('production');
  return viewOf(actor, batchDto(ctx, requireBatch(ctx, id)));
}

export function listBatches(ctx: AppContext, actor: Actor, q: z.infer<typeof BatchQuery>): BatchRowDto[] {
  requirePerm(actor, 'batch.view');
  const where: string[] = [];
  const args: Param[] = [];
  if (q.status !== 'all') {
    where.push('b.status = ?');
    args.push(q.status);
  }
  if (q.areaId) {
    where.push('b.area_id = ?');
    args.push(q.areaId);
  }
  if (q.q) {
    where.push('(b.code LIKE ? OR r.name LIKE ? OR a.name LIKE ?)');
    args.push(...Array<string>(3).fill(`%${q.q}%`));
  }
  return ctx.db
    .all<Row>(
      `SELECT b.* FROM fa_batches b JOIN fa_breeds r ON r.id = b.breed_id JOIN fa_areas a ON a.id = b.area_id
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY CASE b.status WHEN 'active' THEN 0 ELSE 1 END, b.start_at DESC, b.code DESC LIMIT ?`,
      ...args,
      q.limit,
    )
    .map((b) => batchRow(ctx, b));
}

/** Người không có quyền xem giá thành (BR-F02) không nhận số tiền của lứa. */
function viewOf(actor: Actor, d: BatchDto): BatchDto {
  if (roleCan(actor.role, 'cost.view')) return d;
  return { ...d, cost: { ...ZERO_COST }, norms: d.norms.map((n) => ({ ...n, stdUnitCost: 0 })) };
}

export function getBatch(ctx: AppContext, actor: Actor, id: string): BatchDetailDto {
  requirePerm(actor, 'batch.view');
  const b = requireBatch(ctx, id);
  const showCost = roleCan(actor.role, 'cost.view');
  const batch = viewOf(actor, batchDto(ctx, b));
  return {
    batch,
    logs: ctx.db.all<Row>('SELECT * FROM fa_logs WHERE batch_id = ? ORDER BY at DESC, created_at DESC', id).map((r) => logDto(ctx, r, showCost)),
    harvests: ctx.db.all<Row>('SELECT * FROM fa_harvests WHERE batch_id = ? ORDER BY at DESC, created_at DESC', id).map((h) => harvestDto(ctx, h, showCost)),
    tasks: ctx.db.all<Row>('SELECT * FROM fa_tasks WHERE batch_id = ? ORDER BY due_at, created_at', id).map((t) => taskDto(ctx, t)),
    overheads: showCost
      ? ctx.db
          .all<Row>("SELECT o.id, o.code, o.name, a.amount FROM fa_overhead_allocs a JOIN fa_overheads o ON o.id = a.overhead_id WHERE a.batch_id = ? AND o.status = 'allocated' ORDER BY o.from_at", id)
          .map((o) => ({ overheadId: o.id, code: o.code, name: o.name, amount: o.amount }))
      : [],
    events: ctx.db
      .all<Row>('SELECT * FROM fa_batch_events WHERE batch_id = ? ORDER BY created_at', id)
      .map((e) => ({ kind: e.kind, detail: e.detail, amount: showCost ? e.amount : 0, reason: e.reason, user: userName(ctx, e.user_id), createdAt: e.created_at })),
  };
}

// ---------------------------------------------------------------- nhật ký lứa

/**
 * Ghi một dòng nhật ký (BR-F10..F15): thức ăn / vật tư xuất kho theo lô (vượt định mức cần lý do); nước, công theo
 * đơn giá (mặc định trong cài đặt); chi phí khác; tăng trưởng; hao hụt (lý do, không vượt số đang có); sự cố; chăm sóc.
 */
export function addLog(ctx: AppContext, actor: Actor, batchId: string, i: z.infer<typeof LogInput>): BatchDto {
  requirePerm(actor, 'batch.log');
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM fa_logs WHERE client_key = ?', i.clientKey)) return;
    const b = requireBatch(ctx, batchId);
    assertActive(b);
    assertAt(ctx, b, i.at);
    const shop = getShop(ctx);
    const id = uuidv7();
    const now = ctx.now();
    let itemId: string | null = null;
    let qtyMilli = 0;
    let heads = 0;
    let minutes = 0;
    let unitCost = 0;
    let amount = 0;
    let text = i.text;
    let category = i.category;
    switch (i.kind) {
      case 'feed':
      case 'material': {
        if (!i.itemId) throw badRequest('Chọn vật tư');
        if (i.qtyMilli <= 0) throw badRequest('Nhập số lượng');
        const item = requireItem(ctx, i.itemId);
        if (item.kind !== 'material') throw badRequest('Chỉ xuất vật tư cho lứa');
        if (i.kind === 'feed' && item.category !== 'feed') throw badRequest(`${item.name} không phải thức ăn`);
        itemId = item.id;
        qtyMilli = i.qtyMilli;
        const norm = ctx.db.get<Row>('SELECT per_unit_milli FROM fa_batch_norms WHERE batch_id = ? AND item_id = ?', b.id, item.id);
        if (norm) {
          const used = ctx.db.get<Row>("SELECT COALESCE(SUM(qty_milli), 0) AS s FROM fa_logs WHERE batch_id = ? AND item_id = ? AND kind IN ('feed','material') AND voided_at IS NULL", b.id, item.id)!.s as number;
          const limit = norm.per_unit_milli * b.initial_qty;
          if (used + qtyMilli > limit) {
            if (!i.reason.trim()) throw conflict('OVER_NORM', `${item.name} vượt định mức: đã dùng ${used / 1000} + ${qtyMilli / 1000} > ${limit / 1000} ${item.unit}. Nhập lý do`);
            ctx.audit(actor, 'log.over_norm', 'batch', b.id, { item: item.name, used, qty: qtyMilli, norm: limit, reason: i.reason });
          }
        }
        ctx.db.run('INSERT INTO fa_logs(id, batch_id, kind, at, item_id, qty_milli, reason, text, client_key, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, b.id, i.kind, i.at, itemId, qtyMilli, i.reason, i.text, i.clientKey, actor.userId, now);
        for (const p of pickLots(ctx, item.id, qtyMilli, i.lotId)) amount += -moveLotTx(ctx, actor, p.lot, -p.qty, { kind: 'issue', batchId: b.id, logId: id, reason: b.code });
        unitCost = Math.round((amount * 1000) / qtyMilli);
        ctx.db.run('UPDATE fa_logs SET amount = ?, unit_cost = ? WHERE id = ?', amount, unitCost, id);
        ctx.notify('stock');
        return;
      }
      case 'water':
        if (i.qtyMilli <= 0) throw badRequest('Nhập số m³ nước');
        qtyMilli = i.qtyMilli;
        unitCost = i.unitCost ?? shop.waterRate;
        amount = valueOf(qtyMilli, unitCost);
        break;
      case 'labor':
        if (i.minutes <= 0) throw badRequest('Nhập số giờ công');
        minutes = i.minutes;
        unitCost = i.unitCost ?? shop.laborRate;
        amount = Math.round((minutes * unitCost) / 60);
        break;
      case 'cost':
        if (i.amount <= 0) throw badRequest('Nhập số tiền');
        if (!i.category.trim()) throw badRequest('Nhập loại chi phí');
        amount = i.amount;
        break;
      case 'growth':
        if (i.qtyMilli <= 0) throw badRequest('Nhập số đo bình quân');
        qtyMilli = i.qtyMilli;
        heads = i.heads;
        break;
      case 'loss': {
        if (i.heads <= 0) throw badRequest('Nhập số hao hụt');
        if (!i.reason.trim()) throw badRequest('Nhập lý do hao hụt');
        const cur = batchCounts(ctx, b).current;
        if (i.heads > cur) throw conflict('OVER_LOSS', `Lứa chỉ còn ${cur} ${b.unit}`);
        heads = i.heads;
        break;
      }
      case 'incident':
      case 'care':
        if (!i.text.trim()) throw badRequest(i.kind === 'incident' ? 'Nhập mô tả sự cố' : 'Nhập nội dung chăm sóc');
        text = i.text;
        break;
    }
    if (i.kind !== 'cost' && i.kind !== 'labor') category = '';
    ctx.db.run(
      'INSERT INTO fa_logs(id, batch_id, kind, at, item_id, qty_milli, heads, minutes, unit_cost, amount, category, severity, text, reason, client_key, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id,
      b.id,
      i.kind,
      i.at,
      itemId,
      qtyMilli,
      heads,
      minutes,
      unitCost,
      amount,
      category,
      i.kind === 'incident' ? i.severity : 'low',
      text,
      i.reason,
      i.clientKey,
      actor.userId,
      now,
    );
    if (i.kind === 'loss') ctx.audit(actor, 'log.loss', 'batch', b.id, { code: b.code, qty: heads, reason: i.reason });
    if (i.kind === 'incident' && i.severity === 'high') ctx.audit(actor, 'log.incident', 'batch', b.id, { code: b.code, reason: text });
  });
  ctx.notify('production');
  return viewOf(actor, batchDto(ctx, requireBatch(ctx, batchId)));
}

/** Hủy một dòng nhật ký (BR-F16): lý do bắt buộc, vật tư trả về đúng lô đã xuất; không sửa đè, dòng cũ vẫn còn. */
export function voidLog(ctx: AppContext, actor: Actor, logId: string, reason: string): BatchDto {
  requirePerm(actor, 'log.void');
  let batchId = '';
  ctx.db.tx(() => {
    const g = ctx.db.get<Row>('SELECT * FROM fa_logs WHERE id = ?', logId);
    if (!g) throw notFound('Dòng nhật ký');
    batchId = g.batch_id;
    if (g.voided_at) return;
    const b = requireBatch(ctx, g.batch_id);
    assertActive(b);
    if (g.kind === 'seed') throw conflict('SEED_LOG', 'Không hủy dòng cấp giống; hãy hủy lứa nếu mở nhầm');
    let returned = 0;
    for (const m of ctx.db.all<Row>("SELECT lot_id, -SUM(qty_milli) AS q FROM fa_moves WHERE log_id = ? AND kind IN ('issue','return') GROUP BY lot_id HAVING q > 0", logId)) {
      const lot = ctx.db.get<Row>('SELECT * FROM fa_lots WHERE id = ?', m.lot_id)!;
      returned += moveLotTx(ctx, actor, lot, m.q, { kind: 'return', batchId: b.id, logId, reason });
    }
    const now = ctx.now();
    ctx.db.run('UPDATE fa_logs SET voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?', now, actor.userId, reason, logId);
    batchEvent(ctx, actor, b.id, { kind: 'void', detail: g.kind, amount: g.amount, reason });
    ctx.audit(actor, 'log.void', 'batch', b.id, { code: b.code, name: g.kind, amount: g.amount, returned, reason });
  });
  ctx.notify('production', 'stock');
  return viewOf(actor, batchDto(ctx, requireBatch(ctx, batchId)));
}

// ---------------------------------------------------------------- thu hoạch

/**
 * Thu hoạch từng phần (BR-F17, F18): sản phẩm × phân loại × sản lượng, số con xuất khỏi lứa (không vượt số đang có).
 * Sinh lô sản phẩm gắn lứa, giá tạm = giá định mức của sản phẩm (giá thực tế khi quyết toán). Còn trong thời gian
 * ngưng thuốc thì chặn; người có quyền ghi lý do mới thu được.
 */
export function harvest(ctx: AppContext, actor: Actor, batchId: string, i: z.infer<typeof HarvestInput>): { batch: BatchDto; harvest: HarvestDto } {
  requirePerm(actor, 'harvest.record');
  let hid = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM fa_harvests WHERE client_key = ?', i.clientKey);
    if (dup) {
      hid = dup.id;
      return;
    }
    const b = requireBatch(ctx, batchId);
    assertActive(b);
    assertAt(ctx, b, i.at);
    const item = requireItem(ctx, i.itemId);
    if (item.kind !== 'product') throw badRequest(`${item.name} không phải sản phẩm`);
    if (i.heads > 0) {
      if (b.kind !== 'livestock') throw badRequest('Cây trồng không ghi số con xuất');
      const cur = batchCounts(ctx, b).current;
      if (i.heads > cur) throw conflict('OVER_HEADS', `Lứa chỉ còn ${cur} ${b.unit}`);
    }
    const wd = withdrawalOf(ctx, b.id);
    if (wd && i.at < wd.until) {
      const left = Math.ceil((wd.until - i.at) / DAY);
      if (!i.override) throw conflict('WITHDRAWAL', `Còn ${left} ngày ngưng thuốc (${wd.itemName}). Chưa nên thu hoạch`, { until: wd.until, itemName: wd.itemName });
      if (!roleCan(actor.role, 'harvest.override')) throw forbidden('Cần quyền thu hoạch trong thời gian ngưng thuốc');
      if (!i.reason.trim()) throw badRequest('Nhập lý do thu hoạch trong thời gian ngưng thuốc');
      ctx.audit(actor, 'harvest.withdrawal', 'batch', b.id, { code: b.code, item: wd.itemName, until: wd.until, reason: i.reason });
    }
    const day = shopDay(ctx);
    const lotId = insertLotTx(ctx, actor, { itemId: item.id, qtyMilli: i.qtyMilli, unitCost: item.std_cost, source: 'harvest', batchId: b.id, grade: i.grade, receivedAt: i.at, note: b.code });
    insertMoveTx(ctx, actor, { itemId: item.id, lotId, kind: 'harvest', qtyMilli: i.qtyMilli, unitCost: item.std_cost, batchId: b.id, reason: b.code });
    hid = uuidv7();
    const code = genCode('TH', day, nextDailySeq(ctx, 'harvest', day));
    ctx.db.run(
      'INSERT INTO fa_harvests(id, code, client_key, batch_id, item_id, lot_id, grade, qty_milli, heads, at, reason, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      hid,
      code,
      i.clientKey,
      b.id,
      item.id,
      lotId,
      i.grade,
      i.qtyMilli,
      i.heads,
      i.at,
      i.reason,
      i.note,
      actor.userId,
      ctx.now(),
    );
    ctx.db.run('UPDATE fa_batches SET updated_at = ? WHERE id = ?', ctx.now(), b.id);
    batchEvent(ctx, actor, b.id, { kind: 'harvest', detail: `${code} · ${item.name}${i.grade ? ` ${i.grade}` : ''} ${i.qtyMilli / 1000} ${item.unit}${i.heads ? ` · ${i.heads} ${b.unit}` : ''}` });
    ctx.audit(actor, 'harvest.create', 'batch', b.id, { code, item: item.name, qty: i.qtyMilli, reason: i.reason });
  });
  ctx.notify('production', 'stock', 'orders');
  const h = ctx.db.get<Row>('SELECT * FROM fa_harvests WHERE id = ?', hid)!;
  return { batch: viewOf(actor, batchDto(ctx, requireBatch(ctx, h.batch_id))), harvest: harvestDto(ctx, h, roleCan(actor.role, 'cost.view')) };
}

// ---------------------------------------------------------------- quyết toán, hủy

/**
 * Quyết toán lứa (BR-F19): tổng chi phí = trực tiếp + chi phí chung đã phân bổ; chia cho các lô thu hoạch theo giá
 * trị bán (sản lượng × giá bán của sản phẩm; không có giá thì theo sản lượng) → giá thực tế của từng lô. Còn con /
 * chưa thu hoạch thì bắt buộc lý do. Việc còn mở chuyển bỏ qua. Sau quyết toán lứa khóa.
 */
export function closeBatch(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof CloseBatchInput>): BatchDto {
  requirePerm(actor, 'batch.manage');
  ctx.db.tx(() => {
    if (seenEvent(ctx, i.clientKey)) return;
    const b = requireBatch(ctx, id);
    assertActive(b);
    const c = batchCounts(ctx, b);
    const lots = ctx.db.all<Row>('SELECT h.qty_milli, h.lot_id, i.sale_price FROM fa_harvests h JOIN fa_items i ON i.id = h.item_id WHERE h.batch_id = ?', id);
    if (!lots.length && !i.reason.trim()) throw badRequest('Lứa chưa thu hoạch. Nhập lý do quyết toán (ví dụ mất trắng)');
    if (b.kind === 'livestock' && c.current > 0 && !i.reason.trim()) throw badRequest(`Lứa còn ${c.current} ${b.unit}. Nhập lý do quyết toán`);
    const cost = batchCost(ctx, b);
    if (lots.length) {
      const byValue = lots.some((l) => l.sale_price > 0);
      const w = lots.map((l) => (byValue ? l.qty_milli * l.sale_price : l.qty_milli));
      const sum = w.reduce((n, x) => n + x, 0);
      lots.forEach((l, n) => {
        const share = sum > 0 ? (cost.total * w[n]!) / sum : 0;
        ctx.db.run('UPDATE fa_lots SET unit_cost = ? WHERE id = ?', Math.round((share * 1000) / l.qty_milli), l.lot_id);
      });
    }
    const now = ctx.now();
    skipOpenTasksTx(ctx, actor, id, 'Lứa đã quyết toán');
    ctx.db.run("UPDATE fa_batches SET status = 'closed', close_note = ?, closed_at = ?, updated_at = ? WHERE id = ?", i.reason, now, now, id);
    batchEvent(ctx, actor, id, { kind: 'close', detail: `${c.current} ${b.unit}`, amount: cost.total, reason: i.reason, clientKey: i.clientKey });
    ctx.audit(actor, 'batch.close', 'batch', id, { code: b.code, std: cost.std, actual: cost.total, variance: cost.total - cost.std, reason: i.reason });
  });
  ctx.notify('production', 'stock');
  return viewOf(actor, batchDto(ctx, requireBatch(ctx, id)));
}

/** Hủy lứa (BR-F20): chỉ khi chưa thu hoạch; lý do bắt buộc. Vật tư đã xuất là hao phí, không tự trả về kho. */
export function cancelBatch(ctx: AppContext, actor: Actor, id: string, reason: string): BatchDto {
  requirePerm(actor, 'batch.manage');
  ctx.db.tx(() => {
    const b = requireBatch(ctx, id);
    if (b.status === 'cancelled') return;
    assertActive(b);
    if (ctx.db.get('SELECT 1 FROM fa_harvests WHERE batch_id = ?', id)) throw conflict('BATCH_HARVESTED', 'Lứa đã thu hoạch, hãy quyết toán thay vì hủy');
    const cost = batchCost(ctx, b);
    const now = ctx.now();
    skipOpenTasksTx(ctx, actor, id, 'Lứa đã hủy');
    ctx.db.run("UPDATE fa_batches SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, updated_at = ? WHERE id = ?", now, reason, now, id);
    batchEvent(ctx, actor, id, { kind: 'cancel', amount: cost.total, reason });
    ctx.audit(actor, 'batch.cancel', 'batch', id, { code: b.code, amount: cost.total, reason });
  });
  ctx.notify('production');
  return viewOf(actor, batchDto(ctx, requireBatch(ctx, id)));
}
