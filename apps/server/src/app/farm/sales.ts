// SPDX-License-Identifier: GPL-3.0-or-later
// Đơn bán của khách, xuất bán từ kho sản phẩm theo lô (đúng phân loại), thu tiền / hoàn tiền, công nợ phải thu
// (docs/02-dac-ta.md A7). Giá chốt vào dòng đơn ở máy chủ; sửa / hủy / giảm giá / hoàn tiền bắt buộc lý do. Mỗi dòng
// sổ kho xuất bán ghi doanh thu của phần xuất để tính lãi từng lứa.
import type { z } from 'zod';
import type { DeliverInput, DeliveryDto, SoCancelInput, SoDto, SoEditInput, SoInput, SoPaymentInput, SoQuery, SoRowDto } from '@farm/shared';
import { roleCan } from '@farm/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Param, Row } from '../../db/database.ts';
import { badRequest, conflict, forbidden, notFound } from '../../core/errors.ts';
import { uuidv7 } from '../../core/ids.ts';
import { requirePerm } from '../perm.ts';
import { getShop, shopDay } from '../shop.ts';
import { genCode, nextDailySeq, userName, valueOf } from '../common.ts';
import { dayStartMs } from '../reports.ts';
import { moveLotTx, pickLots, requireItem, usableStock } from './stock.ts';

export function requireSo(ctx: AppContext, id: string): Row {
  const s = ctx.db.get<Row>('SELECT * FROM fa_sales_orders WHERE id = ?', id);
  if (!s) throw notFound('Đơn bán');
  return s;
}

function soEvent(ctx: AppContext, actor: Actor, soId: string, action: string, reason = '', detail = ''): void {
  ctx.db.run('INSERT INTO fa_so_events(id, so_id, action, reason, detail, user_id, created_at) VALUES (?,?,?,?,?,?,?)', uuidv7(), soId, action, reason, detail, actor.userId, ctx.now());
}

function money(ctx: AppContext, s: Row): { subtotal: number; total: number; paid: number; due: number } {
  const subtotal = ctx.db.all<Row>('SELECT qty_milli, unit_price FROM fa_so_lines WHERE so_id = ?', s.id).reduce((n, l) => n + valueOf(l.qty_milli, l.unit_price), 0);
  const total = Math.max(0, subtotal - s.discount);
  const pay = ctx.db.get<Row>("SELECT COALESCE(SUM(CASE WHEN kind = 'payment' THEN amount ELSE -amount END), 0) AS s FROM fa_so_payments WHERE so_id = ?", s.id)!.s as number;
  return { subtotal, total, paid: pay, due: s.status === 'cancelled' ? 0 : Math.max(0, total - pay) };
}

const isLate = (ctx: AppContext, s: Row) => (s.status === 'new' || s.status === 'confirmed' ? ctx.now() > s.due_at : s.status === 'delivered' && s.delivered_at > s.due_at);

export function deliveryDto(ctx: AppContext, d: Row, so?: Row): DeliveryDto {
  const s = so ?? requireSo(ctx, d.so_id);
  const lines = JSON.parse(d.lines_json) as DeliveryDto['lines'];
  return {
    id: d.id,
    code: d.code,
    soId: s.id,
    soCode: s.code,
    customerName: s.customer_name,
    customerPhone: s.customer_phone,
    address: s.address,
    receiver: d.receiver,
    note: d.note,
    amount: d.amount,
    cogs: d.cogs,
    lines,
    user: userName(ctx, d.user_id),
    createdAt: d.created_at,
  };
}

export function soDto(ctx: AppContext, s: Row, actor?: Actor): SoDto {
  const m = money(ctx, s);
  const showCost = !actor || roleCan(actor.role, 'cost.view');
  const lines = ctx.db.all<Row>('SELECT l.*, i.code FROM fa_so_lines l JOIN fa_items i ON i.id = l.item_id WHERE l.so_id = ? ORDER BY l.sort', s.id).map((l) => ({
    id: l.id,
    itemId: l.item_id,
    code: l.code,
    name: l.name,
    unit: l.unit,
    grade: l.grade,
    qtyMilli: l.qty_milli,
    unitPrice: l.unit_price,
    amount: valueOf(l.qty_milli, l.unit_price),
    deliveredMilli: l.delivered_milli,
    stockMilli: usableStock(ctx, l.item_id, l.grade || undefined),
  }));
  const deliveries = ctx.db.all<Row>('SELECT * FROM fa_deliveries WHERE so_id = ? ORDER BY created_at', s.id).map((d) => deliveryDto(ctx, d, s));
  return {
    id: s.id,
    code: s.code,
    status: s.status,
    customerName: s.customer_name,
    customerPhone: s.customer_phone,
    address: s.address,
    dueAt: s.due_at,
    late: isLate(ctx, s),
    note: s.note,
    lines,
    subtotal: m.subtotal,
    discount: s.discount,
    discountReason: s.discount_reason,
    total: m.total,
    paid: m.paid,
    due: m.due,
    deliveredValue: deliveries.reduce((n, d) => n + d.amount, 0),
    cogs: showCost ? deliveries.reduce((n, d) => n + d.cogs, 0) : 0,
    payments: ctx.db.all<Row>('SELECT * FROM fa_so_payments WHERE so_id = ? ORDER BY created_at', s.id).map((p) => ({ id: p.id, kind: p.kind, method: p.method, amount: p.amount, ref: p.ref, reason: p.reason, user: userName(ctx, p.user_id), createdAt: p.created_at })),
    deliveries: deliveries.map((d) => ({ ...d, cogs: showCost ? d.cogs : 0 })),
    events: ctx.db.all<Row>('SELECT * FROM fa_so_events WHERE so_id = ? ORDER BY created_at', s.id).map((e) => ({ action: e.action, reason: e.reason, detail: e.detail, user: userName(ctx, e.user_id), createdAt: e.created_at })),
    createdBy: userName(ctx, s.created_by),
    createdAt: s.created_at,
    confirmedAt: s.confirmed_at ?? null,
    deliveredAt: s.delivered_at ?? null,
    cancelReason: s.cancel_reason,
  };
}

function soRow(ctx: AppContext, s: Row): SoRowDto {
  const m = money(ctx, s);
  const lines = ctx.db.all<Row>('SELECT l.name, l.grade, l.qty_milli, l.delivered_milli, i.unit FROM fa_so_lines l JOIN fa_items i ON i.id = l.item_id WHERE l.so_id = ? ORDER BY l.sort', s.id);
  const q = lines.reduce((n, l) => n + l.qty_milli, 0);
  const d = lines.reduce((n, l) => n + l.delivered_milli, 0);
  return {
    id: s.id,
    code: s.code,
    status: s.status,
    customerName: s.customer_name,
    customerPhone: s.customer_phone,
    dueAt: s.due_at,
    late: isLate(ctx, s),
    summary: lines.map((l) => `${l.name}${l.grade ? ` ${l.grade}` : ''} ${l.qty_milli / 1000} ${l.unit}`).join(', '),
    total: m.total,
    paid: m.paid,
    due: m.due,
    deliveredPct: q > 0 ? Math.round((d * 100) / q) : 0,
  };
}

export function listSos(ctx: AppContext, actor: Actor, q: z.infer<typeof SoQuery>): SoRowDto[] {
  requirePerm(actor, 'order.view');
  const where: string[] = [];
  const args: Param[] = [];
  const tz = getShop(ctx).timezone || undefined;
  if (q.status === 'open' || q.status === 'late') where.push("status IN ('new','confirmed')");
  else if (q.status === 'debt') where.push("status <> 'cancelled'");
  else if (q.status !== 'all') {
    where.push('status = ?');
    args.push(q.status);
  }
  if (q.status === 'late') {
    where.push('due_at < ?');
    args.push(ctx.now());
  }
  if (q.from) {
    where.push('due_at >= ?');
    args.push(dayStartMs(q.from, tz));
  }
  if (q.to) {
    where.push('due_at < ?');
    args.push(dayStartMs(q.to, tz) + 86_400_000);
  }
  if (q.q) {
    where.push('(code LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?)');
    args.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`);
  }
  const rows = ctx.db.all<Row>(`SELECT * FROM fa_sales_orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY due_at, code LIMIT ?`, ...args, q.limit).map((s) => soRow(ctx, s));
  return q.status === 'debt' ? rows.filter((r) => r.due > 0) : rows;
}

export function getSo(ctx: AppContext, actor: Actor, id: string): SoDto {
  requirePerm(actor, 'order.view');
  return soDto(ctx, requireSo(ctx, id), actor);
}

/** Dòng đơn: chỉ sản phẩm đang dùng; giá = giá bán, khác giá bán cần quyền order.price (BR-F22). */
function resolveLines(ctx: AppContext, actor: Actor, lines: z.infer<typeof SoInput>['lines']) {
  return lines.map((l, n) => {
    const it = requireItem(ctx, l.itemId);
    if (it.kind !== 'product') throw badRequest(`${it.name} không phải sản phẩm`);
    if (!it.active) throw badRequest(`${it.name} đã ngừng dùng`);
    const price = l.unitPrice ?? it.sale_price;
    if (price !== it.sale_price && !roleCan(actor.role, 'order.price')) throw forbidden('Cần quyền đổi đơn giá');
    return { id: l.id, itemId: it.id, name: it.name, unit: it.unit, grade: l.grade, qtyMilli: l.qtyMilli, unitPrice: price, sort: n };
  });
}

function checkDiscount(ctx: AppContext, actor: Actor, i: { discount: number; discountReason: string }, subtotal: number): void {
  if (i.discount <= 0) return;
  if (!roleCan(actor.role, 'order.price')) throw forbidden('Cần quyền giảm giá');
  if (!i.discountReason.trim()) throw badRequest('Nhập lý do giảm giá');
  if (i.discount > subtotal) throw badRequest('Giảm giá lớn hơn giá trị đơn');
}

export function createSo(ctx: AppContext, actor: Actor, i: z.infer<typeof SoInput>): SoDto {
  requirePerm(actor, 'order.create');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM fa_sales_orders WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    const lines = resolveLines(ctx, actor, i.lines);
    checkDiscount(ctx, actor, i, lines.reduce((n, l) => n + valueOf(l.qtyMilli, l.unitPrice), 0));
    const day = shopDay(ctx);
    const now = ctx.now();
    id = uuidv7();
    ctx.db.run(
      `INSERT INTO fa_sales_orders(id, code, client_key, status, customer_name, customer_phone, address, due_at, discount, discount_reason, note, created_by, created_at, updated_at)
       VALUES (?,?,?,'new',?,?,?,?,?,?,?,?,?,?)`,
      id,
      genCode('DH', day, nextDailySeq(ctx, 'so', day)),
      i.clientKey,
      i.customerName,
      i.customerPhone,
      i.address,
      i.dueAt,
      i.discount,
      i.discountReason,
      i.note,
      actor.userId,
      now,
      now,
    );
    for (const l of lines) ctx.db.run('INSERT INTO fa_so_lines(id, so_id, item_id, name, unit, grade, qty_milli, unit_price, sort) VALUES (?,?,?,?,?,?,?,?,?)', uuidv7(), id, l.itemId, l.name, l.unit, l.grade, l.qtyMilli, l.unitPrice, l.sort);
    soEvent(ctx, actor, id, 'create');
    if (i.discount > 0) ctx.audit(actor, 'so.discount', 'so', id, { discount: i.discount, reason: i.discountReason });
  });
  ctx.notify('orders');
  return soDto(ctx, requireSo(ctx, id), actor);
}

/** Sửa đơn khi chưa xuất (BR-F22): bắt buộc lý do. */
export function editSo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof SoEditInput>): SoDto {
  requirePerm(actor, 'order.edit');
  ctx.db.tx(() => {
    const s = requireSo(ctx, id);
    if (s.status === 'cancelled' || s.status === 'delivered') throw conflict('SO_CLOSED', 'Đơn đã đóng');
    if (ctx.db.get('SELECT 1 FROM fa_deliveries WHERE so_id = ?', id)) throw conflict('SO_DELIVERED', 'Đơn đã xuất một phần, không sửa được');
    const lines = resolveLines(ctx, actor, i.lines);
    const old = ctx.db.all<Row>('SELECT * FROM fa_so_lines WHERE so_id = ?', id);
    const subtotal = lines.reduce((n, l) => n + valueOf(l.qtyMilli, l.unitPrice), 0);
    if (i.discount !== s.discount) checkDiscount(ctx, actor, i, subtotal);
    for (const o of old) if (!lines.some((l) => l.id === o.id)) ctx.db.run('DELETE FROM fa_so_lines WHERE id = ?', o.id);
    for (const l of lines) {
      if (l.id && old.some((o) => o.id === l.id))
        ctx.db.run('UPDATE fa_so_lines SET item_id = ?, name = ?, unit = ?, grade = ?, qty_milli = ?, unit_price = ?, sort = ? WHERE id = ?', l.itemId, l.name, l.unit, l.grade, l.qtyMilli, l.unitPrice, l.sort, l.id);
      else ctx.db.run('INSERT INTO fa_so_lines(id, so_id, item_id, name, unit, grade, qty_milli, unit_price, sort) VALUES (?,?,?,?,?,?,?,?,?)', uuidv7(), id, l.itemId, l.name, l.unit, l.grade, l.qtyMilli, l.unitPrice, l.sort);
    }
    ctx.db.run(
      'UPDATE fa_sales_orders SET customer_name = ?, customer_phone = ?, address = ?, due_at = ?, discount = ?, discount_reason = ?, note = ?, updated_at = ? WHERE id = ?',
      i.customerName,
      i.customerPhone,
      i.address,
      i.dueAt,
      i.discount,
      i.discountReason,
      i.note,
      ctx.now(),
      id,
    );
    const paid = money(ctx, requireSo(ctx, id));
    if (paid.paid > paid.total) throw conflict('OVERPAID', 'Đã thu nhiều hơn giá trị đơn mới, hãy hoàn tiền trước');
    soEvent(ctx, actor, id, 'edit', i.reason);
    ctx.audit(actor, 'so.edit', 'so', id, { before: old.map((o) => ({ name: o.name, qty: o.qty_milli, price: o.unit_price })), after: lines.map((l) => ({ name: l.name, qty: l.qtyMilli, price: l.unitPrice })), discount: i.discount, reason: i.reason });
  });
  ctx.notify('orders');
  return soDto(ctx, requireSo(ctx, id), actor);
}

export function confirmSo(ctx: AppContext, actor: Actor, id: string): SoDto {
  requirePerm(actor, 'order.edit');
  ctx.db.tx(() => {
    const s = requireSo(ctx, id);
    if (s.status !== 'new') return;
    const now = ctx.now();
    ctx.db.run("UPDATE fa_sales_orders SET status = 'confirmed', confirmed_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    soEvent(ctx, actor, id, 'confirm');
  });
  ctx.notify('orders');
  return soDto(ctx, requireSo(ctx, id), actor);
}

/** Thu tiền / hoàn tiền (BR-F24): không thu quá giá trị đơn; hoàn cần quyền + lý do, không hoàn quá số đã thu. */
export function paySo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof SoPaymentInput>): SoDto {
  requirePerm(actor, i.kind === 'refund' ? 'payment.refund' : 'payment.process');
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM fa_so_payments WHERE client_key = ?', i.clientKey)) return;
    const s = requireSo(ctx, id);
    const m = money(ctx, s);
    if (i.kind === 'payment') {
      if (s.status === 'cancelled') throw conflict('SO_CANCELLED', 'Đơn đã hủy');
      if (i.amount > m.due) throw conflict('OVERPAY', `Số thu vượt số còn phải thu (${m.due})`);
    } else {
      if (!i.reason.trim()) throw badRequest('Nhập lý do hoàn tiền');
      if (i.amount > m.paid) throw conflict('OVER_REFUND', 'Số hoàn lớn hơn số đã thu');
    }
    ctx.db.run(
      'INSERT INTO fa_so_payments(id, so_id, kind, method, amount, ref, reason, client_key, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
      uuidv7(),
      id,
      i.kind,
      i.method,
      i.amount,
      i.ref,
      i.reason,
      i.clientKey,
      actor.userId,
      ctx.now(),
    );
    ctx.audit(actor, i.kind === 'refund' ? 'so.refund' : 'so.payment', 'so', id, { amount: i.amount, method: i.method, reason: i.reason });
  });
  ctx.notify('orders', 'shift');
  return soDto(ctx, requireSo(ctx, id), actor);
}

/**
 * Xuất bán (BR-F23): lấy sản phẩm theo lô (hạn trước, nhập trước; đúng phân loại của dòng; hoặc đúng lô chọn), không
 * xuất quá số còn phải xuất, không xuất khi kho không đủ. Mỗi dòng sổ kho ghi doanh thu của phần xuất (để tính lãi
 * từng lứa); phiếu ghi lô và lứa để truy xuất. Xuất đủ mọi dòng thì đơn chuyển Đã xuất đủ.
 */
export function deliverSo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof DeliverInput>): { so: SoDto; delivery: DeliveryDto } {
  requirePerm(actor, 'order.deliver');
  let did = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM fa_deliveries WHERE client_key = ?', i.clientKey);
    if (dup) {
      did = dup.id;
      return;
    }
    const s = requireSo(ctx, id);
    if (s.status !== 'confirmed') throw conflict('SO_NOT_CONFIRMED', s.status === 'new' ? 'Xác nhận đơn trước khi xuất' : 'Đơn đã đóng');
    const day = shopDay(ctx);
    did = uuidv7();
    const now = ctx.now();
    ctx.db.run(
      'INSERT INTO fa_deliveries(id, code, so_id, client_key, receiver, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)',
      did,
      genCode('PX', day, nextDailySeq(ctx, 'delivery', day)),
      id,
      i.clientKey,
      i.receiver,
      i.note,
      actor.userId,
      now,
    );
    let amount = 0;
    let cogs = 0;
    const out: DeliveryDto['lines'] = [];
    for (const dl of i.lines) {
      const l = ctx.db.get<Row>('SELECT * FROM fa_so_lines WHERE id = ? AND so_id = ?', dl.lineId, id);
      if (!l) throw notFound('Dòng đơn bán');
      const rest = l.qty_milli - l.delivered_milli;
      if (dl.qtyMilli > rest) throw conflict('OVER_DELIVER', `${l.name}: chỉ còn ${rest / 1000} ${l.unit} phải xuất`);
      const lots: { code: string; batchCode: string; qtyMilli: number }[] = [];
      const lineValue = valueOf(dl.qtyMilli, l.unit_price);
      let lineLeft = lineValue;
      const picks = pickLots(ctx, l.item_id, dl.qtyMilli, dl.lotId, l.grade || undefined);
      picks.forEach((p, n) => {
        const sale = n === picks.length - 1 ? lineLeft : valueOf(p.qty, l.unit_price);
        lineLeft -= sale;
        cogs += -moveLotTx(ctx, actor, p.lot, -p.qty, { kind: 'deliver', deliveryId: did, saleAmount: sale, reason: s.code });
        const bc = p.lot.batch_id ? (ctx.db.get<Row>('SELECT code FROM fa_batches WHERE id = ?', p.lot.batch_id)?.code as string) : '';
        lots.push({ code: p.lot.code, batchCode: bc ?? '', qtyMilli: p.qty });
      });
      ctx.db.run('UPDATE fa_so_lines SET delivered_milli = delivered_milli + ? WHERE id = ?', dl.qtyMilli, l.id);
      amount += lineValue;
      out.push({ name: l.name, unit: l.unit, grade: l.grade, qtyMilli: dl.qtyMilli, unitPrice: l.unit_price, lots });
    }
    ctx.db.run('UPDATE fa_deliveries SET amount = ?, cogs = ?, lines_json = ? WHERE id = ?', amount, cogs, JSON.stringify(out), did);
    const left = ctx.db.get<Row>('SELECT COALESCE(SUM(qty_milli - delivered_milli), 0) AS n FROM fa_so_lines WHERE so_id = ?', id)!.n as number;
    if (left === 0) ctx.db.run("UPDATE fa_sales_orders SET status = 'delivered', delivered_at = ?, updated_at = ? WHERE id = ?", now, now, id);
    soEvent(ctx, actor, id, 'deliver', '', out.map((o) => `${o.name} ${o.qtyMilli / 1000} ${o.unit}`).join(', '));
    ctx.audit(actor, 'so.deliver', 'so', id, { delivery: did, amount, receiver: i.receiver });
  });
  ctx.notify('orders', 'stock', 'shift', 'production');
  const d = ctx.db.get<Row>('SELECT * FROM fa_deliveries WHERE id = ?', did)!;
  return { so: soDto(ctx, requireSo(ctx, id), actor), delivery: deliveryDto(ctx, d) };
}

export function getDelivery(ctx: AppContext, actor: Actor, id: string): DeliveryDto {
  requirePerm(actor, 'order.view');
  const d = ctx.db.get<Row>('SELECT * FROM fa_deliveries WHERE id = ?', id);
  if (!d) throw notFound('Phiếu xuất bán');
  const dto = deliveryDto(ctx, d);
  return roleCan(actor.role, 'cost.view') ? dto : { ...dto, cogs: 0 };
}

/** Hủy đơn (BR-F25): chưa xuất; đã thu thì hoàn trước. */
export function cancelSo(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof SoCancelInput>): SoDto {
  requirePerm(actor, 'order.cancel');
  ctx.db.tx(() => {
    const s = requireSo(ctx, id);
    if (s.status === 'cancelled') return;
    if (s.status === 'delivered' || ctx.db.get('SELECT 1 FROM fa_deliveries WHERE so_id = ?', id)) throw conflict('SO_DELIVERED', 'Đơn đã xuất, không hủy được');
    if (money(ctx, s).paid > 0) throw conflict('SO_PAID', 'Đơn đã thu tiền, hãy hoàn tiền trước khi hủy');
    const now = ctx.now();
    ctx.db.run("UPDATE fa_sales_orders SET status = 'cancelled', cancelled_at = ?, cancel_reason = ?, updated_at = ? WHERE id = ?", now, i.reason, now, id);
    soEvent(ctx, actor, id, 'cancel', i.reason);
    ctx.audit(actor, 'so.cancel', 'so', id, { code: s.code, reason: i.reason });
  });
  ctx.notify('orders');
  return soDto(ctx, requireSo(ctx, id), actor);
}
