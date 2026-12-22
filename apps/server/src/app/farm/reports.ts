// SPDX-License-Identifier: GPL-3.0-or-later
// BÁO CÁO trang trại (docs/02-dac-ta.md A9, BR-F28): năng suất, tỷ lệ hao hụt, tiêu tốn thức ăn, giá thành và lãi
// từng lứa; chi phí theo loại; sản lượng theo phân loại; bán hàng, công nợ; xuất Excel. Tổng quan trong ngày.
import ExcelJS from 'exceljs';
import { LOG_KIND_LABELS, translate, type BatchReportRowDto, type FarmReportDto, type FarmTodayDto, type Lang } from '@farm/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Row } from '../../db/database.ts';
import { requirePerm } from '../perm.ts';
import { getShop } from '../shop.ts';
import { dayStartMs, sheet } from '../reports.ts';
import { batchDto, batchRow, withdrawalOf } from './batches.ts';
import { listTasks } from './tasks.ts';
import { totalPayable } from './costs.ts';

const DAY = 86_400_000;

function range(ctx: AppContext, from: string, to: string): { a: number; b: number } {
  const tz = getShop(ctx).timezone || undefined;
  return { a: dayStartMs(from, tz), b: dayStartMs(to, tz) + DAY };
}

function receivable(ctx: AppContext): number {
  let debt = 0;
  for (const s of ctx.db.all<Row>("SELECT id, discount FROM fa_sales_orders WHERE status <> 'cancelled'")) {
    const sub = ctx.db.all<Row>('SELECT qty_milli, unit_price FROM fa_so_lines WHERE so_id = ?', s.id).reduce((n, l) => n + Math.round((l.qty_milli * l.unit_price) / 1000), 0);
    const paid = ctx.db.get<Row>("SELECT COALESCE(SUM(CASE WHEN kind = 'payment' THEN amount ELSE -amount END), 0) AS s FROM fa_so_payments WHERE so_id = ?", s.id)!.s as number;
    debt += Math.max(0, Math.max(0, sub - s.discount) - paid);
  }
  return debt;
}

export function farmReport(ctx: AppContext, actor: Actor, from: string, to: string): FarmReportDto {
  requirePerm(actor, 'report.view');
  const { a, b } = range(ctx, from, to);
  const rows = ctx.db.all<Row>(
    "SELECT * FROM fa_batches WHERE status = 'active' OR (status = 'closed' AND closed_at >= ? AND closed_at < ?) OR (status = 'cancelled' AND cancelled_at >= ? AND cancelled_at < ?) ORDER BY start_at",
    a,
    b,
    a,
    b,
  );
  const batches: BatchReportRowDto[] = rows.map((r) => {
    const d = batchDto(ctx, r);
    const prod = r.product_item_id ? ctx.db.get<Row>('SELECT unit FROM fa_items WHERE id = ?', r.product_item_id) : null;
    return {
      id: d.id,
      code: d.code,
      breedName: d.breedName,
      areaName: d.areaName,
      status: d.status,
      unit: d.unit,
      productUnit: prod?.unit ?? '',
      initialQty: d.initialQty,
      lossQty: d.lossQty,
      lossRate: d.lossRate,
      lossNormRate: d.lossNormRate,
      harvestMilli: d.harvestMilli,
      yieldPerUnitMilli: d.yieldPerUnitMilli,
      yieldNormMilli: d.yieldNormMilli,
      feedMilli: d.feedMilli,
      feedUnit: d.feedUnit,
      feedItems: d.feedItems,
      feedPerOutputMilli: d.feedPerOutputMilli,
      cost: d.cost,
    };
  });
  const init = batches.reduce((n, x) => n + x.initialQty, 0);
  const loss = batches.reduce((n, x) => n + x.lossQty, 0);
  const harvestValue = Math.round(
    (ctx.db.get<Row>('SELECT COALESCE(SUM(h.qty_milli * i.sale_price), 0) AS v FROM fa_harvests h JOIN fa_items i ON i.id = h.item_id WHERE h.at >= ? AND h.at < ?', a, b)!.v as number) / 1000,
  );
  const costByKind = ctx.db
    .all<Row>('SELECT kind, SUM(amount) AS s FROM fa_logs WHERE voided_at IS NULL AND at >= ? AND at < ? AND amount > 0 GROUP BY kind ORDER BY s DESC', a, b)
    .map((r) => ({ kind: r.kind as string, amount: r.s as number }));
  const oh = ctx.db.get<Row>("SELECT COALESCE(SUM(amount), 0) AS s FROM fa_overheads WHERE status = 'allocated' AND allocated_at >= ? AND allocated_at < ?", a, b)!.s as number;
  if (oh) costByKind.push({ kind: 'overhead', amount: oh });
  const harvestByGrade = ctx.db
    .all<Row>('SELECT i.name, i.unit, h.grade, SUM(h.qty_milli) AS q FROM fa_harvests h JOIN fa_items i ON i.id = h.item_id WHERE h.at >= ? AND h.at < ? GROUP BY h.item_id, h.grade ORDER BY i.name, h.grade', a, b)
    .map((r) => ({ itemName: r.name, unit: r.unit, grade: r.grade, qtyMilli: r.q }));
  const sold = ctx.db.get<Row>(
    "SELECT COUNT(DISTINCT m.delivery_id) AS n, COALESCE(SUM(m.sale_amount), 0) AS rev, COALESCE(SUM(-m.qty_milli * l.unit_cost), 0) AS cogs FROM fa_moves m JOIN fa_lots l ON l.id = m.lot_id WHERE m.kind = 'deliver' AND m.created_at >= ? AND m.created_at < ?",
    a,
    b,
  )!;
  const pay = (k: string) => ctx.db.get<Row>('SELECT COALESCE(SUM(amount), 0) AS s FROM fa_so_payments WHERE kind = ? AND created_at >= ? AND created_at < ?', k, a, b)!.s as number;
  const discount = ctx.db.get<Row>("SELECT COALESCE(SUM(discount), 0) AS s FROM fa_sales_orders WHERE status <> 'cancelled' AND created_at >= ? AND created_at < ?", a, b)!.s as number;
  const cogs = Math.round(sold.cogs / 1000);
  const revenue = batches.reduce((n, x) => n + x.cost.revenue, 0);
  const bcogs = batches.reduce((n, x) => n + x.cost.cogs, 0);
  return {
    from,
    to,
    batches,
    totals: { cost: batches.reduce((n, x) => n + x.cost.total, 0), harvestValue, revenue, cogs: bcogs, profit: revenue - bcogs, lossRate: init > 0 ? Math.round((loss * 1000) / init) / 10 : 0 },
    costByKind,
    harvestByGrade,
    sales: { deliveries: sold.n, revenue: sold.rev, cogs, profit: sold.rev - cogs, discount, payments: pay('payment'), refunds: pay('refund'), debt: receivable(ctx) },
    payables: totalPayable(ctx),
    scrapValue: -(ctx.db.get<Row>("SELECT COALESCE(SUM(amount), 0) AS s FROM fa_moves WHERE kind = 'scrap' AND created_at >= ? AND created_at < ?", a, b)!.s as number),
  };
}

export function farmToday(ctx: AppContext, actor: Actor): FarmTodayDto {
  requirePerm(actor, 'report.view');
  const now = ctx.now();
  const active = ctx.db.all<Row>("SELECT * FROM fa_batches WHERE status = 'active' ORDER BY start_at");
  const rows = active.map((b) => batchRow(ctx, b));
  const today = listTasks(ctx, actor, { view: 'today', mine: false, limit: 200 });
  const low = ctx.db.all<Row>(
    "SELECT i.min_milli, COALESCE((SELECT SUM(qty_left_milli) FROM fa_lots l WHERE l.item_id = i.id), 0) AS s FROM fa_items i WHERE i.active = 1 AND i.min_milli > 0",
  ).filter((r) => r.s < r.min_milli).length;
  return {
    activeBatches: active.length,
    heads: rows.filter((r) => r.kind === 'livestock').reduce((n, r) => n + r.currentQty, 0),
    cropM2: rows.filter((r) => r.kind === 'crop').reduce((n, r) => n + r.currentQty, 0),
    tasksToday: today.length,
    tasksOverdue: today.filter((t) => t.overdue).length,
    lowItems: low,
    expiringLots: ctx.db.get<Row>("SELECT COUNT(*) AS n FROM fa_lots l JOIN fa_items i ON i.id = l.item_id WHERE i.kind = 'material' AND l.qty_left_milli > 0 AND l.expires_at IS NOT NULL AND l.expires_at < ?", now + 14 * DAY)!.n as number,
    soOpen: ctx.db.get<Row>("SELECT COUNT(*) AS n FROM fa_sales_orders WHERE status IN ('new','confirmed')")!.n as number,
    receivable: receivable(ctx),
    payable: totalPayable(ctx),
    withdrawal: active
      .map((b) => ({ b, w: withdrawalOf(ctx, b.id) }))
      .filter((x) => x.w && x.w.until > now)
      .map((x) => ({ id: x.b.id, code: x.b.code, breedName: rows.find((r) => r.id === x.b.id)!.breedName, until: x.w!.until, itemName: x.w!.itemName })),
    incidents: ctx.db
      .all<Row>("SELECT g.batch_id, b.code, g.at, g.severity, g.text FROM fa_logs g JOIN fa_batches b ON b.id = g.batch_id WHERE g.kind = 'incident' AND g.voided_at IS NULL AND g.at >= ? ORDER BY g.at DESC LIMIT 8", now - 7 * DAY)
      .map((r) => ({ batchId: r.batch_id, batchCode: r.code, at: r.at, severity: r.severity, text: r.text })),
    dueTasks: today.slice(0, 12),
    batches: rows,
  };
}

export async function farmReportXlsx(ctx: AppContext, actor: Actor, from: string, to: string, lang: Lang): Promise<Buffer> {
  const r = farmReport(ctx, actor, from, to);
  const tr = (s: string) => translate(lang, s);
  const shop = getShop(ctx).name;
  const wb = new ExcelJS.Workbook();
  const m = (x: number) => x / 1000;
  sheet(
    wb,
    tr('Lứa'),
    `${tr('Năng suất, hao hụt, giá thành và lãi từng lứa')} · ${shop} · ${from} → ${to}`,
    [
      tr('Lứa'),
      tr('Giống'),
      tr('Khu'),
      tr('Số đầu'),
      tr('Hao hụt'),
      tr('% hao hụt'),
      tr('% định mức'),
      tr('Sản lượng'),
      tr('Năng suất / đơn vị'),
      tr('Định mức năng suất'),
      tr('Thức ăn'),
      tr('Thức ăn / sản phẩm'),
      tr('Chi phí trực tiếp'),
      tr('Chi phí chung'),
      tr('Tổng chi phí'),
      tr('Giá thành / đơn vị'),
      tr('Doanh thu'),
      tr('Giá vốn đã bán'),
      tr('Lãi gộp'),
      tr('Tồn chưa bán'),
    ],
    r.batches.map((x) => [
      x.code,
      x.breedName,
      x.areaName,
      x.initialQty,
      x.lossQty,
      x.lossRate,
      x.lossNormRate,
      m(x.harvestMilli),
      m(x.yieldPerUnitMilli),
      m(x.yieldNormMilli),
      x.feedUnit || !x.feedItems.length ? m(x.feedMilli) : x.feedItems.map((f) => `${m(f.qtyMilli)} ${f.unit} ${f.name}`).join('; '),
      m(x.feedPerOutputMilli),
      x.cost.direct,
      x.cost.overhead,
      x.cost.total,
      x.cost.unitCost,
      x.cost.revenue,
      x.cost.cogs,
      x.cost.profit,
      x.cost.stockValue,
    ]),
    [12, 13, 14, 15, 16, 17, 18, 19],
  );
  sheet(
    wb,
    tr('Chi phí'),
    `${tr('Chi phí theo loại')} · ${from} → ${to}`,
    [tr('Loại'), tr('Số tiền')],
    r.costByKind.map((c) => [tr(c.kind === 'overhead' ? 'Chi phí chung' : (LOG_KIND_LABELS[c.kind as keyof typeof LOG_KIND_LABELS] ?? c.kind)), c.amount]),
    [1],
  );
  sheet(
    wb,
    tr('Sản lượng'),
    `${tr('Sản lượng theo phân loại')} · ${from} → ${to}`,
    [tr('Sản phẩm'), tr('Phân loại'), tr('Sản lượng'), tr('Đơn vị')],
    r.harvestByGrade.map((h) => [h.itemName, h.grade, m(h.qtyMilli), h.unit]),
    [],
  );
  sheet(
    wb,
    tr('Bán hàng'),
    `${tr('Bán hàng và công nợ')} · ${from} → ${to}`,
    [tr('Chỉ tiêu'), tr('Số tiền')],
    [
      [tr('Doanh thu xuất bán'), r.sales.revenue],
      [tr('Giá vốn'), r.sales.cogs],
      [tr('Lãi gộp'), r.sales.profit],
      [tr('Giảm giá'), r.sales.discount],
      [tr('Đã thu'), r.sales.payments],
      [tr('Đã hoàn'), r.sales.refunds],
      [tr('Còn phải thu'), r.sales.debt],
      [tr('Còn nợ nhà cung cấp'), r.payables],
      [tr('Giá trị hủy hàng'), r.scrapValue],
    ],
    [1],
  );
  return Buffer.from(await wb.xlsx.writeBuffer());
}
