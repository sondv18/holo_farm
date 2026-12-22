// SPDX-License-Identifier: GPL-3.0-or-later
// Khu / chuồng / ruộng và GIỐNG + ĐỊNH MỨC (docs/02-dac-ta.md A2, A3).
// - Mã không trùng (BR-F01).
// - Định mức của giống (con giống / hạt giống, vật tư cả chu kỳ, năng suất, hao hụt, lịch công việc theo ngày tuổi)
//   chỉ áp cho lứa mở SAU khi sửa: lứa đã mở giữ định mức đã chốt (BR-F06).
import type { z } from 'zod';
import type { AreaDto, AreaInput, BreedDto, BreedInput } from '@farm/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Row } from '../../db/database.ts';
import { badRequest, conflict, notFound } from '../../core/errors.ts';
import { uuidv7 } from '../../core/ids.ts';
import { requireAny, requirePerm } from '../perm.ts';
import { valueOf } from '../common.ts';
import { requireItem } from './stock.ts';

// ---------------------------------------------------------------- khu / chuồng / ruộng

function areaDto(ctx: AppContext, r: Row): AreaDto {
  const use = ctx.db.get<Row>(
    `SELECT COUNT(*) AS n,
       COALESCE(SUM(CASE WHEN kind = 'livestock' THEN initial_qty ELSE 0 END), 0) AS heads0,
       COALESCE(SUM(CASE WHEN kind = 'crop' THEN initial_qty ELSE 0 END), 0) AS m2
     FROM fa_batches WHERE area_id = ? AND status = 'active'`,
    r.id,
  )!;
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    areaM2: r.area_m2,
    capacity: r.capacity,
    note: r.note,
    active: !!r.active,
    activeBatches: use.n,
    heads: occupiedHeads(ctx, r.id),
    usedM2: use.m2,
  };
}

/** Số con đang nuôi trong khu = Σ (đầu − hao hụt − đã xuất) của các lứa vật nuôi đang mở. */
export function occupiedHeads(ctx: AppContext, areaId: string, exceptBatch = ''): number {
  return ctx.db.get<Row>(
    `SELECT COALESCE(SUM(b.initial_qty
        - COALESCE((SELECT SUM(heads) FROM fa_logs g WHERE g.batch_id = b.id AND g.kind = 'loss' AND g.voided_at IS NULL), 0)
        - COALESCE((SELECT SUM(heads) FROM fa_harvests h WHERE h.batch_id = b.id), 0)), 0) AS n
     FROM fa_batches b WHERE b.area_id = ? AND b.status = 'active' AND b.kind = 'livestock' AND b.id <> ?`,
    areaId,
    exceptBatch,
  )!.n as number;
}

export function requireArea(ctx: AppContext, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM fa_areas WHERE id = ?', id);
  if (!r) throw notFound('Khu');
  return r;
}

export function listAreas(ctx: AppContext, actor: Actor): AreaDto[] {
  requireAny(actor, ['batch.view', 'catalog.manage']);
  return ctx.db.all<Row>('SELECT * FROM fa_areas ORDER BY active DESC, code COLLATE NOCASE').map((r) => areaDto(ctx, r));
}

export function saveArea(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof AreaInput>): AreaDto {
  requirePerm(actor, 'catalog.manage');
  const aid = id ?? uuidv7();
  const now = ctx.now();
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM fa_areas WHERE code = ? COLLATE NOCASE AND id <> ?', i.code, aid)) throw conflict('DUPLICATE', 'Đã có khu cùng mã');
    if (id) {
      const cur = requireArea(ctx, id);
      if (!i.active && ctx.db.get("SELECT 1 FROM fa_batches WHERE area_id = ? AND status = 'active'", id)) throw conflict('AREA_IN_USE', 'Khu đang có lứa, không ngừng dùng được');
      ctx.db.run('UPDATE fa_areas SET code = ?, name = ?, kind = ?, area_m2 = ?, capacity = ?, note = ?, active = ?, updated_at = ? WHERE id = ?', i.code, i.name, i.kind, i.areaM2, i.capacity, i.note, i.active ? 1 : 0, now, id);
      ctx.audit(actor, 'area.update', 'area', id, { before: { name: cur.name, capacity: cur.capacity, areaM2: cur.area_m2 }, after: { name: i.name, capacity: i.capacity, areaM2: i.areaM2 } });
    } else {
      ctx.db.run('INSERT INTO fa_areas(id, code, name, kind, area_m2, capacity, note, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)', aid, i.code, i.name, i.kind, i.areaM2, i.capacity, i.note, i.active ? 1 : 0, now, now);
      ctx.audit(actor, 'area.create', 'area', aid, { code: i.code, name: i.name });
    }
  });
  ctx.notify('catalog');
  return areaDto(ctx, requireArea(ctx, aid));
}

// ---------------------------------------------------------------- giống & định mức

export function requireBreed(ctx: AppContext, id: string): Row {
  const r = ctx.db.get<Row>('SELECT * FROM fa_breeds WHERE id = ?', id);
  if (!r) throw notFound('Giống');
  return r;
}

export function breedDto(ctx: AppContext, r: Row): BreedDto {
  const seed = r.seed_item_id ? ctx.db.get<Row>('SELECT name, std_cost FROM fa_items WHERE id = ?', r.seed_item_id) : null;
  const prod = r.product_item_id ? ctx.db.get<Row>('SELECT name, unit FROM fa_items WHERE id = ?', r.product_item_id) : null;
  const norms = ctx.db
    .all<Row>('SELECT n.*, i.code, i.name, i.unit, i.category, i.std_cost FROM fa_breed_norms n JOIN fa_items i ON i.id = n.item_id WHERE n.breed_id = ? ORDER BY i.category, i.code', r.id)
    .map((n) => ({ itemId: n.item_id, code: n.code, name: n.name, unit: n.unit, category: n.category, qtyMilli: n.qty_milli, stdCost: n.std_cost }));
  const std = valueOf(r.seed_per_unit_milli, seed?.std_cost ?? 0) + norms.reduce((s, n) => s + valueOf(n.qtyMilli, n.stdCost), 0);
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    kind: r.kind,
    unit: r.unit,
    cycleDays: r.cycle_days,
    seedItemId: r.seed_item_id ?? null,
    seedItemName: seed?.name ?? '',
    seedPerUnitMilli: r.seed_per_unit_milli,
    productItemId: r.product_item_id ?? null,
    productItemName: prod?.name ?? '',
    productUnit: prod?.unit ?? '',
    yieldPerUnitMilli: r.yield_per_unit_milli,
    lossPermille: r.loss_permille,
    note: r.note,
    active: !!r.active,
    norms,
    tasks: ctx.db.all<Row>('SELECT day, title FROM fa_breed_tasks WHERE breed_id = ? ORDER BY day, seq', r.id).map((t) => ({ day: t.day, title: t.title })),
    stdCostPerUnit: std,
  };
}

export function listBreeds(ctx: AppContext, actor: Actor): BreedDto[] {
  requireAny(actor, ['batch.view', 'catalog.manage']);
  return ctx.db.all<Row>('SELECT * FROM fa_breeds ORDER BY active DESC, kind, code COLLATE NOCASE').map((r) => breedDto(ctx, r));
}

export function getBreed(ctx: AppContext, actor: Actor, id: string): BreedDto {
  requireAny(actor, ['batch.view', 'catalog.manage']);
  return breedDto(ctx, requireBreed(ctx, id));
}

export function saveBreed(ctx: AppContext, actor: Actor, id: string | null, i: z.infer<typeof BreedInput>): BreedDto {
  requirePerm(actor, 'catalog.manage');
  const bid = id ?? uuidv7();
  const now = ctx.now();
  ctx.db.tx(() => {
    if (ctx.db.get('SELECT 1 FROM fa_breeds WHERE code = ? COLLATE NOCASE AND id <> ?', i.code, bid)) throw conflict('DUPLICATE', 'Đã có giống cùng mã');
    if (i.seedItemId && requireItem(ctx, i.seedItemId).kind !== 'material') throw badRequest('Con giống / hạt giống phải là vật tư trong kho');
    if (i.productItemId && requireItem(ctx, i.productItemId).kind !== 'product') throw badRequest('Sản phẩm thu hoạch phải là sản phẩm');
    const seen = new Set<string>();
    for (const n of i.norms) {
      if (seen.has(n.itemId)) throw badRequest('Một vật tư chỉ ghi một dòng định mức');
      seen.add(n.itemId);
      if (requireItem(ctx, n.itemId).kind !== 'material') throw badRequest('Định mức chỉ gồm vật tư');
    }
    const cols = [i.code, i.name, i.kind, i.unit, i.cycleDays, i.seedItemId, i.seedPerUnitMilli, i.productItemId, i.yieldPerUnitMilli, i.lossPermille, i.note, i.active ? 1 : 0] as const;
    if (id) {
      const cur = requireBreed(ctx, id);
      if (cur.kind !== i.kind && ctx.db.get('SELECT 1 FROM fa_batches WHERE breed_id = ?', id)) throw conflict('BREED_USED', 'Giống đã có lứa, không đổi vật nuôi / cây trồng được');
      ctx.db.run(
        'UPDATE fa_breeds SET code = ?, name = ?, kind = ?, unit = ?, cycle_days = ?, seed_item_id = ?, seed_per_unit_milli = ?, product_item_id = ?, yield_per_unit_milli = ?, loss_permille = ?, note = ?, active = ?, updated_at = ? WHERE id = ?',
        ...cols,
        now,
        id,
      );
      ctx.db.run('DELETE FROM fa_breed_norms WHERE breed_id = ?', id);
      ctx.db.run('DELETE FROM fa_breed_tasks WHERE breed_id = ?', id);
      ctx.audit(actor, 'breed.update', 'breed', id, { name: i.name, norms: i.norms.length, tasks: i.tasks.length });
    } else {
      ctx.db.run(
        'INSERT INTO fa_breeds(code, name, kind, unit, cycle_days, seed_item_id, seed_per_unit_milli, product_item_id, yield_per_unit_milli, loss_permille, note, active, created_at, updated_at, id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        ...cols,
        now,
        now,
        bid,
      );
      ctx.audit(actor, 'breed.create', 'breed', bid, { code: i.code, name: i.name });
    }
    for (const n of i.norms) ctx.db.run('INSERT INTO fa_breed_norms(breed_id, item_id, qty_milli) VALUES (?,?,?)', bid, n.itemId, n.qtyMilli);
    i.tasks.forEach((t, n) => ctx.db.run('INSERT INTO fa_breed_tasks(breed_id, seq, day, title) VALUES (?,?,?,?)', bid, n + 1, t.day, t.title));
  });
  ctx.notify('catalog');
  return breedDto(ctx, requireBreed(ctx, bid));
}
