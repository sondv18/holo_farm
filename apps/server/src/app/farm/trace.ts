// SPDX-License-Identifier: GPL-3.0-or-later
// TRUY XUẤT LỨA (docs/02-dac-ta.md A8, BR-F27): từ mã lứa, mã thu hoạch, mã lô (sản phẩm hoặc vật tư), mã phiếu xuất
// bán hoặc số lô nhà cung cấp, tìm các lứa liên quan rồi cho mỗi lứa:
//   NGƯỢC — con giống / hạt giống, thức ăn, thuốc, phân bón… đã dùng theo lô, kèm nhà cung cấp, số lô nhà cung cấp,
//           hạn dùng; thuốc đã dùng và thời gian ngưng thuốc; sự cố đã ghi;
//   XUÔI  — các lô thu hoạch (phân loại, sản lượng) → phiếu xuất bán → khách hàng đã nhận.
import type { TraceBatchDto, TraceDto } from '@farm/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Row } from '../../db/database.ts';
import { badRequest } from '../../core/errors.ts';
import { requirePerm } from '../perm.ts';

function batchesUsingLots(ctx: AppContext, lotIds: string[]): string[] {
  const out = new Set<string>();
  for (const id of lotIds) {
    const lot = ctx.db.get<Row>('SELECT batch_id FROM fa_lots WHERE id = ?', id);
    if (lot?.batch_id) out.add(lot.batch_id);
    for (const r of ctx.db.all<Row>("SELECT batch_id, -SUM(qty_milli) AS q FROM fa_moves WHERE lot_id = ? AND kind IN ('issue','return') AND batch_id IS NOT NULL GROUP BY batch_id HAVING q > 0", id)) out.add(r.batch_id);
  }
  return [...out];
}

function traceBatch(ctx: AppContext, id: string): TraceBatchDto {
  const b = ctx.db.get<Row>('SELECT b.*, r.name AS breed, a.name AS area FROM fa_batches b JOIN fa_breeds r ON r.id = b.breed_id JOIN fa_areas a ON a.id = b.area_id WHERE b.id = ?', id)!;
  const inputs = ctx.db
    .all<Row>(
      `SELECT l.id, l.code, l.supplier, l.supplier_lot, l.received_at, l.expires_at, i.name, i.category, i.unit, -SUM(m.qty_milli) AS q
       FROM fa_moves m JOIN fa_lots l ON l.id = m.lot_id JOIN fa_items i ON i.id = m.item_id
       WHERE m.batch_id = ? AND m.kind IN ('issue','return') GROUP BY l.id HAVING q > 0 ORDER BY i.category, i.name, l.received_at`,
      id,
    )
    .map((r) => ({
      lotId: r.id,
      lotCode: r.code,
      itemName: r.name,
      category: r.category,
      unit: r.unit,
      qtyMilli: r.q,
      supplier: r.supplier,
      supplierLot: r.supplier_lot,
      receivedAt: r.received_at,
      expiresAt: r.expires_at ?? null,
    }));
  const treatments = ctx.db
    .all<Row>(
      "SELECT g.at, g.qty_milli, i.name, i.unit, i.withdrawal_days FROM fa_logs g JOIN fa_items i ON i.id = g.item_id WHERE g.batch_id = ? AND g.kind = 'material' AND g.voided_at IS NULL AND i.category IN ('medicine','pesticide') ORDER BY g.at",
      id,
    )
    .map((t) => ({ at: t.at, itemName: t.name, qtyMilli: t.qty_milli, unit: t.unit, withdrawalDays: t.withdrawal_days }));
  const incidents = ctx.db
    .all<Row>("SELECT at, severity, text FROM fa_logs WHERE batch_id = ? AND kind = 'incident' AND voided_at IS NULL ORDER BY at", id)
    .map((x) => ({ at: x.at, severity: x.severity, text: x.text }));
  const outputs = ctx.db
    .all<Row>('SELECT h.code AS hcode, h.at, h.grade, h.qty_milli, l.id AS lot_id, l.code AS lot_code, i.name, i.unit FROM fa_harvests h JOIN fa_lots l ON l.id = h.lot_id JOIN fa_items i ON i.id = h.item_id WHERE h.batch_id = ? ORDER BY h.at', id)
    .map((o) => ({
      lotId: o.lot_id,
      lotCode: o.lot_code,
      harvestCode: o.hcode,
      itemName: o.name,
      grade: o.grade,
      unit: o.unit,
      qtyMilli: o.qty_milli,
      at: o.at,
      deliveries: ctx.db
        .all<Row>(
          "SELECT d.code, s.code AS so_code, s.customer_name, -SUM(m.qty_milli) AS q, d.created_at FROM fa_moves m JOIN fa_deliveries d ON d.id = m.delivery_id JOIN fa_sales_orders s ON s.id = d.so_id WHERE m.lot_id = ? AND m.kind = 'deliver' GROUP BY d.id ORDER BY d.created_at",
          o.lot_id,
        )
        .map((d) => ({ deliveryCode: d.code, soCode: d.so_code, customerName: d.customer_name, qtyMilli: d.q, at: d.created_at })),
    }));
  return { batchId: b.id, batchCode: b.code, breedName: b.breed, areaName: b.area, startAt: b.start_at, status: b.status, inputs, treatments, incidents, outputs };
}

export function trace(ctx: AppContext, actor: Actor, code: string): TraceDto {
  requirePerm(actor, 'batch.view');
  const q = code.trim();
  if (!q) throw badRequest('Nhập mã lứa, mã lô, mã thu hoạch hoặc mã phiếu xuất');
  let ids: string[] = ctx.db.all<Row>('SELECT id FROM fa_batches WHERE code = ? COLLATE NOCASE', q).map((r) => r.id);
  if (!ids.length) ids = ctx.db.all<Row>('SELECT batch_id AS id FROM fa_harvests WHERE code = ? COLLATE NOCASE', q).map((r) => r.id);
  if (!ids.length) ids = batchesUsingLots(ctx, ctx.db.all<Row>('SELECT id FROM fa_lots WHERE code = ? COLLATE NOCASE', q).map((r) => r.id));
  if (!ids.length)
    ids = batchesUsingLots(
      ctx,
      ctx.db.all<Row>("SELECT DISTINCT m.lot_id AS id FROM fa_moves m JOIN fa_deliveries d ON d.id = m.delivery_id WHERE d.code = ? COLLATE NOCASE AND m.kind = 'deliver'", q).map((r) => r.id),
    );
  if (!ids.length) ids = batchesUsingLots(ctx, ctx.db.all<Row>('SELECT id FROM fa_lots WHERE supplier_lot = ? COLLATE NOCASE', q).map((r) => r.id));
  return { query: q, batches: ids.slice(0, 20).map((id) => traceBatch(ctx, id)) };
}
