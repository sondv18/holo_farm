// SPDX-License-Identifier: GPL-3.0-or-later
// LỊCH CÔNG VIỆC (docs/02-dac-ta.md A5, BR-F09): việc sinh từ mẫu của giống theo ngày tuổi khi mở lứa, hoặc lập tay
// (gắn lứa / khu hoặc việc chung). Quá hạn hiện cảnh báo. Đánh dấu xong; bỏ qua phải ghi lý do.
import type { z } from 'zod';
import type { TaskDoneInput, TaskDto, TaskInput, TaskQuery } from '@farm/shared';
import type { Actor, AppContext } from '../../core/context.ts';
import type { Param, Row } from '../../db/database.ts';
import { badRequest, conflict, notFound } from '../../core/errors.ts';
import { uuidv7 } from '../../core/ids.ts';
import { requirePerm } from '../perm.ts';
import { getShop } from '../shop.ts';
import { userName } from '../common.ts';
import { dayStartMs } from '../reports.ts';
import { dayOf } from '@farm/shared';

export function taskDto(ctx: AppContext, r: Row): TaskDto {
  const batch = r.batch_id ? ctx.db.get<Row>('SELECT code FROM fa_batches WHERE id = ?', r.batch_id) : null;
  const area = r.area_id ? ctx.db.get<Row>('SELECT name FROM fa_areas WHERE id = ?', r.area_id) : null;
  return {
    id: r.id,
    batchId: r.batch_id ?? null,
    batchCode: batch?.code ?? '',
    areaName: area?.name ?? '',
    title: r.title,
    dueAt: r.due_at,
    status: r.status,
    overdue: r.status === 'open' && r.due_at < todayStart(ctx),
    source: r.source,
    assignee: userName(ctx, r.assignee_id),
    assigneeId: r.assignee_id ?? null,
    note: r.note,
    doneBy: userName(ctx, r.done_by),
    doneAt: r.done_at ?? null,
  };
}

/** Nửa đêm hôm nay theo múi giờ của trang trại: việc hạn trước mốc này mà chưa làm là quá hạn. */
function todayStart(ctx: AppContext): number {
  const tz = getShop(ctx).timezone || undefined;
  return dayStartMs(dayOf(ctx.now(), tz), tz);
}

export function insertTaskTx(ctx: AppContext, actor: Actor, t: { batchId?: string | null; areaId?: string | null; title: string; dueAt: number; source: 'template' | 'manual'; assigneeId?: string | null; note?: string; clientKey?: string | null }): string {
  const id = uuidv7();
  ctx.db.run(
    'INSERT INTO fa_tasks(id, client_key, batch_id, area_id, title, due_at, status, source, assignee_id, note, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    t.clientKey ?? null,
    t.batchId ?? null,
    t.areaId ?? null,
    t.title,
    t.dueAt,
    'open',
    t.source,
    t.assigneeId ?? null,
    t.note ?? '',
    actor.userId,
    ctx.now(),
  );
  return id;
}

/** Quyết toán / hủy lứa: việc còn mở chuyển bỏ qua. */
export function skipOpenTasksTx(ctx: AppContext, actor: Actor, batchId: string, note: string): void {
  ctx.db.run("UPDATE fa_tasks SET status = 'skipped', note = CASE WHEN note = '' THEN ? ELSE note || ' · ' || ? END, done_by = ?, done_at = ? WHERE batch_id = ? AND status = 'open'", note, note, actor.userId, ctx.now(), batchId);
}

export function listTasks(ctx: AppContext, actor: Actor, q: z.infer<typeof TaskQuery>): TaskDto[] {
  requirePerm(actor, 'batch.view');
  const where: string[] = [];
  const args: Param[] = [];
  const start = todayStart(ctx);
  const end = start + 86_400_000;
  switch (q.view) {
    case 'today':
      where.push("t.status = 'open' AND t.due_at < ?");
      args.push(end);
      break;
    case 'overdue':
      where.push("t.status = 'open' AND t.due_at < ?");
      args.push(start);
      break;
    case 'upcoming':
      where.push("t.status = 'open' AND t.due_at >= ?");
      args.push(end);
      break;
    case 'open':
      where.push("t.status = 'open'");
      break;
    case 'done':
      where.push("t.status <> 'open'");
      break;
  }
  if (q.batchId) {
    where.push('t.batch_id = ?');
    args.push(q.batchId);
  }
  if (q.mine) {
    where.push('(t.assignee_id = ? OR t.assignee_id IS NULL)');
    args.push(actor.userId);
  }
  const order = q.view === 'done' ? 't.done_at DESC' : 't.due_at, t.created_at';
  return ctx.db.all<Row>(`SELECT t.* FROM fa_tasks t ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT ?`, ...args, q.limit).map((r) => taskDto(ctx, r));
}

export function createTask(ctx: AppContext, actor: Actor, i: z.infer<typeof TaskInput>): TaskDto {
  requirePerm(actor, 'task.manage');
  let id = '';
  ctx.db.tx(() => {
    const dup = ctx.db.get<Row>('SELECT id FROM fa_tasks WHERE client_key = ?', i.clientKey);
    if (dup) {
      id = dup.id;
      return;
    }
    let areaId = i.areaId;
    if (i.batchId) {
      const b = ctx.db.get<Row>('SELECT * FROM fa_batches WHERE id = ?', i.batchId);
      if (!b) throw notFound('Lứa');
      if (b.status !== 'active') throw conflict('BATCH_CLOSED', 'Lứa đã đóng');
      areaId = b.area_id;
    }
    if (areaId && !ctx.db.get('SELECT 1 FROM fa_areas WHERE id = ?', areaId)) throw notFound('Khu');
    if (i.assigneeId && !ctx.db.get('SELECT 1 FROM users WHERE id = ? AND active = 1', i.assigneeId)) throw badRequest('Người làm không hợp lệ');
    id = insertTaskTx(ctx, actor, { batchId: i.batchId, areaId, title: i.title, dueAt: i.dueAt, source: 'manual', assigneeId: i.assigneeId, note: i.note, clientKey: i.clientKey });
  });
  ctx.notify('production');
  return taskDto(ctx, ctx.db.get<Row>('SELECT * FROM fa_tasks WHERE id = ?', id)!);
}

/** Đánh dấu xong / bỏ qua; bỏ qua bắt buộc lý do (ghi nhật ký). */
export function finishTask(ctx: AppContext, actor: Actor, id: string, i: z.infer<typeof TaskDoneInput>): TaskDto {
  requirePerm(actor, 'task.do');
  ctx.db.tx(() => {
    const t = ctx.db.get<Row>('SELECT * FROM fa_tasks WHERE id = ?', id);
    if (!t) throw notFound('Công việc');
    if (t.status !== 'open') return;
    if (i.status === 'skipped' && !i.note.trim()) throw badRequest('Nhập lý do bỏ qua');
    ctx.db.run('UPDATE fa_tasks SET status = ?, note = ?, done_by = ?, done_at = ? WHERE id = ?', i.status, i.note || t.note, actor.userId, ctx.now(), id);
    if (i.status === 'skipped') ctx.audit(actor, 'task.skip', 'task', id, { name: t.title, reason: i.note });
  });
  ctx.notify('production');
  return taskDto(ctx, ctx.db.get<Row>('SELECT * FROM fa_tasks WHERE id = ?', id)!);
}
