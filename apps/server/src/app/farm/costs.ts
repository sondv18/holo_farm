// SPDX-License-Identifier: GPL-3.0-or-later
// CHI PHÍ CHUNG & PHÂN BỔ (docs/02-dac-ta.md A6, BR-F21) và CÔNG NỢ NHÀ CUNG CẤP (BR-F26).
// - Khoản chi chung (điện, khấu hao, lương quản lý…) trong một khoảng ngày được phân bổ cho các lứa CHƯA quyết toán
//   có thời gian nuôi trồng giao với khoảng đó: theo số lượng × số ngày giao nhau, theo chi phí trực tiếp hoặc chia
//   đều. Tổng phân bổ đúng bằng số tiền (phần lẻ dồn vào lứa cuối). Hủy phân bổ cần lý do, chỉ khi các lứa còn mở.
// - Công nợ nhà cung cấp = giá trị các lô nhập mua − số đã trả; trả không vượt số còn nợ.
import type { z } from 'zod';
import type { OverheadDto, OverheadInput, SupplierDebtDto, SupplierPaymentDto, SupplierPaymentInput } from '@farm/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Row } from '../../db/database.ts';
import { badRequest, conflict, notFound } from '../../core/errors.ts';
import { uuidv7 } from '../../core/ids.ts';
import { requirePerm } from '../perm.ts';
import { shopDay } from '../shop.ts';
import { genCode, nextDailySeq, userName } from '../common.ts';
import { batchCost } from './batches.ts';

const DAY = 86_400_000;

function requireOverhead(ctx: AppContext, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM fa_overheads WHERE id = ?', id);
  if (!r) throw notFound('Khoản chi phí chung');
  return r;
}

function overheadDto(ctx: AppContext, r: Row): OverheadDto {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    amount: r.amount,
    fromAt: r.from_at,
    toAt: r.to_at,
    basis: r.basis,
    kind: r.kind,
    status: r.status,
    note: r.note,
    reason: r.reason,
    allocations: ctx.db
      .all<Row>('SELECT a.*, b.code, r.name AS breed FROM fa_overhead_allocs a JOIN fa_batches b ON b.id = a.batch_id JOIN fa_breeds r ON r.id = b.breed_id WHERE a.overhead_id = ? ORDER BY b.code', r.id)
      .map((a) => ({ batchId: a.batch_id, batchCode: a.code, breedName: a.breed, weight: a.weight, amount: a.amount })),
    user: userName(ctx, r.user_id),
    createdAt: r.created_at,
  };
}

export function listOverheads(ctx: AppContext, actor: Actor): OverheadDto[] {
  requirePerm(actor, 'cost.view');
  return ctx.db.all<Row>('SELECT * FROM fa_overheads ORDER BY created_at DESC LIMIT 500').map((r) => overheadDto(ctx, r));
}

export function createOverhead(ctx: AppContext, actor: Actor, i: z.infer<typeof OverheadInput>): OverheadDto {
  requirePerm(actor, 'cost.manage');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM fa_overheads WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    if (i.toAt < i.fromAt) throw badRequest('Đến ngày phải sau từ ngày');
    const day = shopDay(ctx);
    id = uuidv7();
    ctx.db.run(
      'INSERT INTO fa_overheads(id, code, client_key, name, amount, from_at, to_at, basis, kind, status, note, user_id, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id,
      genCode('CP', day, nextDailySeq(ctx, 'overhead', day)),
      i.clientKey,
      i.name,
      i.amount,
      i.fromAt,
      i.toAt,
      i.basis,
      i.kind,
      'open',
      i.note,
      actor.userId,
      ctx.now(),
    );
  });
  ctx.notify('production');
  return overheadDto(ctx, requireOverhead(ctx, id));
}

/** Phân bổ một khoản chi chung cho các lứa đang mở giao với khoảng ngày (BR-F21). */
export function allocateOverhead(ctx: AppContext, actor: Actor, id: string): OverheadDto {
  requirePerm(actor, 'cost.manage');
  ctx.db.tx(() => {
    const o = requireOverhead(ctx, id);
    if (o.status === 'allocated') return;
    if (o.status === 'cancelled') throw conflict('OVERHEAD_CANCELLED', 'Khoản chi đã hủy');
    const to = o.to_at + DAY; // tính hết ngày cuối
    const batches = ctx.db.all<Row>(
      `SELECT * FROM fa_batches WHERE status = 'active' AND start_at < ? ${o.kind === 'all' ? '' : 'AND kind = ?'} ORDER BY code`,
      ...(o.kind === 'all' ? [to] : [to, o.kind]),
    );
    const now = ctx.now();
    const rows = batches
      .map((b) => {
        const days = Math.max(0, Math.min(to, now) - Math.max(o.from_at, b.start_at)) / DAY;
        const weight = o.basis === 'equal' ? 1 : o.basis === 'direct_cost' ? batchCost(ctx, b).direct : Math.round(b.initial_qty * days);
        return { b, weight, overlap: days > 0 };
      })
      .filter((r) => r.overlap && r.weight > 0);
    if (!rows.length) throw conflict('NO_BATCH', 'Không có lứa đang nuôi trồng nào trong khoảng ngày này để phân bổ');
    const sum = rows.reduce((n, r) => n + r.weight, 0);
    let left = o.amount;
    rows.forEach((r, n) => {
      const amt = n === rows.length - 1 ? left : Math.round((o.amount * r.weight) / sum);
      left -= amt;
      ctx.db.run('INSERT INTO fa_overhead_allocs(overhead_id, batch_id, weight, amount) VALUES (?,?,?,?)', id, r.b.id, r.weight, amt);
      ctx.db.run('INSERT INTO fa_batch_events(id, batch_id, kind, detail, amount, user_id, created_at) VALUES (?,?,?,?,?,?,?)', uuidv7(), r.b.id, 'overhead', `${o.code} · ${o.name}`, amt, actor.userId, now);
    });
    ctx.db.run("UPDATE fa_overheads SET status = 'allocated', allocated_at = ? WHERE id = ?", now, id);
    ctx.audit(actor, 'overhead.allocate', 'overhead', id, { code: o.code, amount: o.amount, items: rows.map((r) => r.b.code) });
  });
  ctx.notify('production');
  return overheadDto(ctx, requireOverhead(ctx, id));
}

/** Hủy phân bổ (lý do bắt buộc): chỉ khi mọi lứa nhận phân bổ còn mở. Khoản chi chưa phân bổ thì hủy luôn khoản chi. */
export function cancelOverhead(ctx: AppContext, actor: Actor, id: string, reason: string): OverheadDto {
  requirePerm(actor, 'cost.manage');
  ctx.db.tx(() => {
    const o = requireOverhead(ctx, id);
    if (o.status === 'cancelled') return;
    const now = ctx.now();
    if (o.status === 'allocated') {
      const closed = ctx.db.get<Row>("SELECT b.code FROM fa_overhead_allocs a JOIN fa_batches b ON b.id = a.batch_id WHERE a.overhead_id = ? AND b.status <> 'active' LIMIT 1", id);
      if (closed) throw conflict('BATCH_CLOSED', `Lứa ${closed.code} đã quyết toán, không hủy phân bổ được`);
      for (const a of ctx.db.all<Row>('SELECT * FROM fa_overhead_allocs WHERE overhead_id = ?', id))
        ctx.db.run('INSERT INTO fa_batch_events(id, batch_id, kind, detail, amount, reason, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)', uuidv7(), a.batch_id, 'unallocate', o.code, -a.amount, reason, actor.userId, now);
      ctx.db.run('DELETE FROM fa_overhead_allocs WHERE overhead_id = ?', id);
      ctx.db.run("UPDATE fa_overheads SET status = 'open', allocated_at = NULL, reason = ? WHERE id = ?", reason, id);
      ctx.audit(actor, 'overhead.unallocate', 'overhead', id, { code: o.code, amount: o.amount, reason });
    } else {
      ctx.db.run("UPDATE fa_overheads SET status = 'cancelled', reason = ? WHERE id = ?", reason, id);
      ctx.audit(actor, 'overhead.unallocate', 'overhead', id, { code: o.code, amount: o.amount, reason });
    }
  });
  ctx.notify('production');
  return overheadDto(ctx, requireOverhead(ctx, id));
}

// ---------------------------------------------------------------- công nợ nhà cung cấp

export function supplierDebts(ctx: AppContext, actor: Actor): SupplierDebtDto[] {
  requirePerm(actor, 'cost.view');
  const map = new Map<string, SupplierDebtDto>();
  const keyOf = (s: string) => s.trim().toLocaleLowerCase('vi');
  for (const r of ctx.db.all<Row>("SELECT supplier, SUM(qty_in_milli * unit_cost) AS v, MAX(received_at) AS last FROM fa_lots WHERE source = 'purchase' AND supplier <> '' GROUP BY supplier COLLATE NOCASE")) {
    map.set(keyOf(r.supplier), { supplier: r.supplier, purchased: Math.round(r.v / 1000), paid: 0, debt: 0, lastAt: r.last });
  }
  for (const r of ctx.db.all<Row>('SELECT supplier, SUM(amount) AS s, MAX(created_at) AS last FROM fa_supplier_payments GROUP BY supplier COLLATE NOCASE')) {
    const d = map.get(keyOf(r.supplier)) ?? { supplier: r.supplier, purchased: 0, paid: 0, debt: 0, lastAt: 0 };
    d.paid += r.s;
    d.lastAt = Math.max(d.lastAt, r.last);
    map.set(keyOf(r.supplier), d);
  }
  return [...map.values()].map((d) => ({ ...d, debt: d.purchased - d.paid })).sort((a, b) => b.debt - a.debt || a.supplier.localeCompare(b.supplier, 'vi'));
}

export function totalPayable(ctx: AppContext): number {
  const p = ctx.db.get<Row>("SELECT COALESCE(SUM(qty_in_milli * unit_cost), 0) AS v FROM fa_lots WHERE source = 'purchase' AND supplier <> ''")!.v as number;
  const paid = ctx.db.get<Row>('SELECT COALESCE(SUM(amount), 0) AS s FROM fa_supplier_payments')!.s as number;
  return Math.max(0, Math.round(p / 1000) - paid);
}

export function listSupplierPayments(ctx: AppContext, actor: Actor): SupplierPaymentDto[] {
  requirePerm(actor, 'cost.view');
  return ctx.db
    .all<Row>('SELECT p.*, l.code AS lot_code FROM fa_supplier_payments p LEFT JOIN fa_lots l ON l.id = p.lot_id ORDER BY p.created_at DESC LIMIT 500')
    .map((p) => ({ id: p.id, supplier: p.supplier, amount: p.amount, method: p.method, note: p.note, lotCode: p.lot_code ?? '', user: userName(ctx, p.user_id), createdAt: p.created_at }));
}

/** Trả nợ nhà cung cấp (BR-F26): không trả quá số còn nợ. */
export function paySupplier(ctx: AppContext, actor: Actor, i: z.infer<typeof SupplierPaymentInput>): SupplierDebtDto {
  requirePerm(actor, 'supplier.pay');
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM fa_supplier_payments WHERE client_key = ?', i.clientKey)) return;
    const d = supplierDebts(ctx, actor).find((x) => x.supplier.toLocaleLowerCase('vi') === i.supplier.trim().toLocaleLowerCase('vi'));
    if (!d) throw notFound('Nhà cung cấp');
    if (i.amount > d.debt) throw conflict('OVERPAY', `Số trả vượt số còn nợ (${d.debt})`);
    ctx.db.run('INSERT INTO fa_supplier_payments(id, supplier, amount, method, note, client_key, user_id, created_at) VALUES (?,?,?,?,?,?,?,?)', uuidv7(), d.supplier, i.amount, i.method, i.note, i.clientKey, actor.userId, ctx.now());
    ctx.audit(actor, 'supplier.payment', 'supplier', null, { name: d.supplier, amount: i.amount, method: i.method, reason: i.note });
  });
  ctx.notify('stock', 'shift');
  return supplierDebts(ctx, actor).find((x) => x.supplier.toLocaleLowerCase('vi') === i.supplier.trim().toLocaleLowerCase('vi'))!;
}
