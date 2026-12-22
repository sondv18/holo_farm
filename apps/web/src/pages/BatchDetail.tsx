// SPDX-License-Identifier: GPL-3.0-or-later
// Chi tiết lứa: chỉ số (ngày tuổi, đang có, hao hụt, năng suất, tiêu tốn thức ăn, ngưng thuốc), nhật ký (thức ăn, vật tư,
// nước, công, chi phí, tăng trưởng, hao hụt, sự cố, chăm sóc; hủy dòng có lý do), thu hoạch từng phần có phân loại,
// lịch công việc, chi phí thực tế so với định mức, quyết toán / hủy lứa.
import { useState, type ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, CheckCircle2, ClipboardPen, Pencil, Printer, ShieldAlert, Wheat } from 'lucide-react';
import {
  BATCH_EVENT_LABELS,
  ITEM_CATEGORY_LABELS,
  LOG_KINDS,
  LOG_KIND_LABELS,
  SEVERITIES,
  SEVERITY_LABELS,
  type AreaDto,
  type BatchDetailDto,
  type BatchDto,
  type ItemDto,
  type LogDto,
  type LogKind,
  type LotDto,
  type Severity,
  type TaskDto,
} from '@farm/shared';
import { api, ApiError, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtMilli, fmtNum, fmtVnd, fromLocalInput, toLocalInput, toMilli, fmtDay } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { printUrl } from '../lib/print.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select, Tabs, Textarea } from '../components/ui.tsx';
import { BatchBadge, L, LateBadge, Q, ReasonModal, SevBadge, Stat, Table, TaskBadge, Td } from '../components/farm.tsx';

type Tab = 'logs' | 'harvests' | 'tasks' | 'cost' | 'events';

export default function BatchDetail() {
  const { id = '' } = useParams();
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const [tab, setTab] = useState<Tab>('logs');
  const [modal, setModal] = useState<'log' | 'harvest' | 'close' | 'cancel' | 'edit' | null>(null);
  const [voiding, setVoiding] = useState<LogDto | null>(null);
  const d = useQuery({ queryKey: ['batch', id], queryFn: () => api.get<BatchDetailDto>(`/batches/${id}`) });
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['batch', id] });
    void qc.invalidateQueries({ queryKey: ['batches'] });
    void qc.invalidateQueries({ queryKey: ['tasks'] });
    void qc.invalidateQueries({ queryKey: ['items'] });
  };
  const cancel = useMutation({
    mutationFn: (reason: string) => api.post(`/batches/${id}/cancel`, { reason }),
    onSuccess: () => {
      refresh();
      toast(t('Đã hủy lứa'));
      setModal(null);
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const voidLog = useMutation({
    mutationFn: ({ logId, reason }: { logId: string; reason: string }) => api.post(`/logs/${logId}/void`, { reason }),
    onSuccess: () => {
      refresh();
      toast(t('Đã hủy dòng nhật ký, vật tư đã trả về đúng lô'));
      setVoiding(null);
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  if (d.isLoading || !d.data) return <Loading />;
  const { batch: b, logs, harvests, tasks, overheads, events } = d.data;
  const active = b.status === 'active';
  const showCost = can('cost.view');
  return (
    <div className="space-y-4">
      <PageHeader
        back={
          <Link to="/batches" className="text-brand-700 hover:underline">
            ← {t('Lứa nuôi trồng')}
          </Link>
        }
        title={
          <span className="flex flex-wrap items-center gap-2">
            {b.code} · {b.breedName}
            <BatchBadge s={b.status} />
            {b.late && <LateBadge />}
          </span>
        }
        subtitle={`${b.areaName} · ${t('Bắt đầu')} ${fmtDateTime(b.startAt)} · ${t('Dự kiến kết thúc')} ${fmtDateTime(b.expectedEndAt)}`}
        actions={
          <div className="flex flex-wrap gap-2" data-tour="batch-actions">
            {active && can('batch.log') && (
              <Button onClick={() => setModal('log')} data-tour="batch-log">
                <ClipboardPen size={16} /> {t('Ghi nhật ký')}
              </Button>
            )}
            {active && can('harvest.record') && (
              <Button variant="outline" onClick={() => setModal('harvest')} data-tour="batch-harvest">
                <Wheat size={16} /> {t('Thu hoạch')}
              </Button>
            )}
            {active && can('batch.manage') && (
              <>
                <Button variant="outline" onClick={() => setModal('close')} data-tour="batch-close">
                  <CheckCircle2 size={16} /> {t('Quyết toán')}
                </Button>
                <Button variant="ghost" onClick={() => setModal('edit')} aria-label={t('Sửa')}>
                  <Pencil size={16} />
                </Button>
                {harvests.length === 0 && (
                  <Button variant="ghost" onClick={() => setModal('cancel')}>
                    <Ban size={16} /> {t('Hủy lứa')}
                  </Button>
                )}
              </>
            )}
            <Button variant="ghost" onClick={() => void printUrl(`/print/batch/${b.id}`)} aria-label={t('In')}>
              <Printer size={16} />
            </Button>
          </div>
        }
      />
      {b.withdrawalUntil && (
        <div className="flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-4 py-3 text-sm text-violet-800">
          <ShieldAlert size={18} />
          {t('Đang trong thời gian ngưng thuốc ({i}) tới {d}: chưa được thu hoạch', { i: b.withdrawalItem, d: fmtDateTime(b.withdrawalUntil) })}
        </div>
      )}
      {b.cancelReason && <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-800">{t('Lý do hủy')}: {b.cancelReason}</div>}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-tour="batch-stats">
        <Stat label={t('Ngày tuổi')} value={fmtNum(b.ageDays)} />
        <Stat label={t('Đang có')} value={`${fmtNum(b.currentQty)} ${b.unit}`} hint={t('Đầu kỳ {n}', { n: fmtNum(b.initialQty) })} />
        <Stat label={t('Hao hụt')} value={`${fmtNum(b.lossRate)}%`} tone={b.lossRate > b.lossNormRate ? 'text-red-600' : ''} hint={t('Định mức {n}%', { n: fmtNum(b.lossNormRate) })} />
        <Stat label={t('Đã thu hoạch')} value={fmtMilli(b.harvestMilli)} hint={b.yieldNormMilli ? t('{a} / đơn vị, định mức {b}', { a: fmtMilli(b.yieldPerUnitMilli), b: fmtMilli(b.yieldNormMilli) }) : undefined} />
        <Stat label={t('Thức ăn đã dùng')} value={feedValue(b)} hint={feedHint(b)} />
        <Stat
          label={t('Cân / đo gần nhất')}
          value={b.lastWeightMilli ? `${fmtMilli(b.lastWeightMilli)} ${b.kind === 'livestock' ? 'kg' : 'cm'}` : '—'}
          hint={b.lastWeightAt ? `${fmtDateTime(b.lastWeightAt)}${b.biomassMilli ? ` · ${t('ước tổng {n}', { n: fmtMilli(b.biomassMilli) })}` : ''}` : undefined}
        />
      </div>
      {showCost && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4" data-tour="batch-cost">
          <Stat label={t('Chi phí thực tế')} value={fmtVnd(b.cost.total)} hint={t('Định mức {n}', { n: fmtVnd(b.cost.std) })} tone={b.cost.total > b.cost.std && b.cost.std > 0 ? 'text-amber-700' : ''} />
          <Stat label={t('Giá thành / đơn vị')} value={b.cost.unitCost ? fmtVnd(b.cost.unitCost) : '—'} />
          <Stat label={t('Doanh thu đã bán')} value={fmtVnd(b.cost.revenue)} hint={t('Giá vốn {n}', { n: fmtVnd(b.cost.cogs) })} />
          <Stat label={t('Lãi gộp đã bán')} value={fmtVnd(b.cost.profit)} tone={b.cost.profit < 0 ? 'text-red-600' : 'text-emerald-700'} hint={t('Tồn chưa bán {n}', { n: fmtVnd(b.cost.stockValue) })} />
        </div>
      )}
      <Tabs
        value={tab}
        onChange={setTab}
        items={[
          { id: 'logs', label: `${t('Nhật ký')} (${logs.filter((l) => !l.voided).length})` },
          { id: 'harvests', label: `${t('Thu hoạch')} (${harvests.length})` },
          { id: 'tasks', label: `${t('Công việc')} (${tasks.filter((x) => x.status === 'open').length})` },
          ...(showCost ? [{ id: 'cost' as Tab, label: t('Chi phí & định mức') }] : []),
          { id: 'events', label: t('Diễn biến') },
        ]}
      />
      {tab === 'logs' && <LogTable logs={logs} canVoid={active && can('log.void')} onVoid={setVoiding} showCost={showCost} />}
      {tab === 'harvests' && <HarvestTable b={b} rows={harvests} showCost={showCost} />}
      {tab === 'tasks' && <TaskTable rows={tasks} onDone={refresh} />}
      {tab === 'cost' && showCost && <CostPanel b={b} overheads={overheads} />}
      {tab === 'events' && (
        <Card flush>
          <Table head={[t('Lúc'), t('Việc'), t('Chi tiết'), t('Số tiền'), t('Lý do'), t('Người làm')]} right={[3]}>
            {events.map((e, i) => (
              <tr key={i}>
                <Td className="whitespace-nowrap text-slate-500">{fmtDateTime(e.createdAt)}</Td>
                <Td>{t(BATCH_EVENT_LABELS[e.kind] ?? e.kind)}</Td>
                <Td className="text-xs">{e.detail}</Td>
                <Td r>{e.amount ? fmtVnd(e.amount) : ''}</Td>
                <Td className="text-xs">{e.reason}</Td>
                <Td>{e.user}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {modal === 'log' && <LogModal b={b} onClose={() => setModal(null)} onDone={refresh} />}
      {modal === 'harvest' && <HarvestModal b={b} onClose={() => setModal(null)} onDone={refresh} />}
      {modal === 'close' && <CloseModal b={b} onClose={() => setModal(null)} onDone={refresh} />}
      {modal === 'edit' && <EditModal b={b} onClose={() => setModal(null)} onDone={refresh} />}
      {modal === 'cancel' && <ReasonModal title={t('Hủy lứa {c}', { c: b.code })} danger busy={cancel.isPending} onClose={() => setModal(null)} onOk={(r) => cancel.mutate(r)} />}
      {voiding && (
        <ReasonModal title={t('Hủy dòng nhật ký')} danger busy={voidLog.isPending} onClose={() => setVoiding(null)} onOk={(r) => voidLog.mutate({ logId: voiding.id, reason: r })}>
          <p className="mb-3 text-sm text-slate-600">
            {t(LOG_KIND_LABELS[voiding.kind])} · {fmtDateTime(voiding.at)} {voiding.itemName && `· ${voiding.itemName}`}
          </p>
        </ReasonModal>
      )}
    </div>
  );
}

/** Nội dung ngắn của một dòng nhật ký. */
function logText(l: LogDto): string {
  switch (l.kind) {
    case 'seed':
    case 'feed':
    case 'material':
      return `${l.itemName} · ${fmtMilli(l.qtyMilli)} ${l.unit}${l.text ? ` · ${l.text}` : ''}`;
    case 'water':
      return `${fmtMilli(l.qtyMilli)} m³`;
    case 'labor':
      return `${fmtNum(l.minutes / 60)} ${t('giờ')}${l.category ? ` · ${l.category}` : ''}${l.text ? ` · ${l.text}` : ''}`;
    case 'cost':
      return `${l.category}${l.text ? ` · ${l.text}` : ''}`;
    case 'growth':
      return `${t('Bình quân')} ${fmtMilli(l.qtyMilli)}${l.heads ? ` · ${t('{n} mẫu', { n: l.heads })}` : ''}${l.text ? ` · ${l.text}` : ''}`;
    case 'loss':
      return `${fmtNum(l.heads)} · ${l.reason}${l.text ? ` · ${l.text}` : ''}`;
    default:
      return l.text;
  }
}

function LogTable({ logs, canVoid, onVoid, showCost }: { logs: LogDto[]; canVoid: boolean; onVoid: (l: LogDto) => void; showCost: boolean }) {
  const [kind, setKind] = useState<string>('');
  const rows = logs.filter((l) => !kind || l.kind === kind);
  return (
    <Card
      flush
      tour="batch-logs"
      title={t('Nhật ký lứa')}
      actions={
        <Select className="w-52" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">{t('Mọi loại nhật ký')}</option>
          {(['seed', ...LOG_KINDS] as const).map((k) => (
            <option key={k} value={k}>
              {t(LOG_KIND_LABELS[k])}
            </option>
          ))}
        </Select>
      }
    >
      {!rows.length ? (
        <p className="p-4 text-sm text-slate-500">{t('Chưa có nhật ký')}</p>
      ) : (
        <Table head={[t('Lúc'), t('Loại'), t('Nội dung'), t('Lô'), ...(showCost ? [t('Thành tiền')] : []), t('Người ghi'), '']} right={showCost ? [4] : []}>
          {rows.map((l) => (
            <tr key={l.id} className={l.voided ? 'opacity-50' : ''}>
              <Td className="whitespace-nowrap text-slate-500">{fmtDateTime(l.at)}</Td>
              <Td className="whitespace-nowrap">
                {t(LOG_KIND_LABELS[l.kind])}
                {l.kind === 'incident' && <SevBadge s={l.severity} />}
              </Td>
              <Td className={l.voided ? 'line-through' : ''}>
                {logText(l)}
                {l.reason && l.kind !== 'loss' && <div className="text-xs text-amber-700">{t('Lý do')}: {l.reason}</div>}
                {l.voided && (
                  <div className="text-xs text-red-600 no-underline">
                    {t('Đã hủy')}: {l.voidReason} · {l.voidedBy}
                  </div>
                )}
              </Td>
              <Td className="text-xs">
                {l.lots.map((x) => (
                  <div key={x.lotId}>
                    {x.lotCode} · {fmtMilli(x.qtyMilli)}
                  </div>
                ))}
              </Td>
              {showCost && <Td r>{l.amount ? fmtVnd(l.amount) : ''}</Td>}
              <Td>{l.user}</Td>
              <Td className="text-right">
                {canVoid && !l.voided && l.kind !== 'seed' && (
                  <Button size="xs" variant="ghost" onClick={() => onVoid(l)} title={t('Hủy dòng')}>
                    <Ban size={14} />
                  </Button>
                )}
              </Td>
            </tr>
          ))}
        </Table>
      )}
    </Card>
  );
}

function HarvestTable({ b, rows, showCost }: { b: BatchDto; rows: BatchDetailDto['harvests']; showCost: boolean }) {
  if (!rows.length) return <p className="text-sm text-slate-500">{t('Chưa thu hoạch')}</p>;
  return (
    <Card flush tour="batch-harvests">
      <Table head={[t('Mã'), t('Lúc'), t('Sản phẩm'), t('Phân loại'), t('Sản lượng'), ...(b.kind === 'livestock' ? [t('Số con xuất')] : []), t('Lô'), ...(showCost ? [t('Giá / đơn vị')] : []), t('Người ghi')]} right={[4, 5]}>
        {rows.map((h) => (
          <tr key={h.id}>
            <Td className="font-medium">{h.code}</Td>
            <Td className="whitespace-nowrap text-slate-500">{fmtDateTime(h.at)}</Td>
            <Td>{h.itemName}</Td>
            <Td>{h.grade && <Badge>{h.grade}</Badge>}</Td>
            <Td r>
              <Q m={h.qtyMilli} unit={h.unit} />
            </Td>
            {b.kind === 'livestock' && <Td r>{h.heads || ''}</Td>}
            <Td className="text-xs">
              <Link to={`/trace?code=${encodeURIComponent(h.lotCode)}`} className="text-brand-700 hover:underline">
                {h.lotCode}
              </Link>
              <div className="text-slate-500">{t('còn {q} {u}', { q: fmtMilli(h.lotLeftMilli), u: h.unit })}</div>
            </Td>
            {showCost && <Td r>{fmtVnd(h.unitCost)}</Td>}
            <Td>
              {h.user}
              {h.reason && <div className="text-xs text-amber-700">{h.reason}</div>}
            </Td>
          </tr>
        ))}
      </Table>
    </Card>
  );
}

export function TaskTable({ rows, onDone, showBatch }: { rows: TaskDto[]; onDone: () => void; showBatch?: boolean }) {
  const can = useApp((s) => s.can);
  const [skip, setSkip] = useState<TaskDto | null>(null);
  const m = useMutation({
    mutationFn: ({ id, status, note }: { id: string; status: 'done' | 'skipped'; note: string }) => api.post(`/tasks/${id}/finish`, { status, note }),
    onSuccess: () => {
      onDone();
      setSkip(null);
      toast(t('Đã cập nhật'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  if (!rows.length) return <p className="text-sm text-slate-500">{t('Không có việc nào')}</p>;
  return (
    <Card flush tour="task-list">
      <Table head={[t('Hạn'), t('Việc'), ...(showBatch ? [t('Lứa')] : []), t('Người làm'), t('Trạng thái'), '']}>
        {rows.map((x) => (
          <tr key={x.id}>
            <Td className={x.overdue ? 'whitespace-nowrap font-semibold text-red-600' : 'whitespace-nowrap text-slate-500'}>{fmtDateTime(x.dueAt)}</Td>
            <Td>
              {x.title}
              {x.note && <div className="text-xs text-slate-500">{x.note}</div>}
            </Td>
            {showBatch && (
              <Td>
                {x.batchId ? (
                  <Link to={`/batches/${x.batchId}`} className="text-brand-700 hover:underline">
                    {x.batchCode}
                  </Link>
                ) : (
                  x.areaName
                )}
              </Td>
            )}
            <Td>{x.status === 'open' ? x.assignee : x.doneBy}</Td>
            <Td>
              <div className="flex flex-wrap gap-1">
                <TaskBadge s={x.status} />
                {x.overdue && <Badge color="red">{t('Quá hạn')}</Badge>}
              </div>
            </Td>
            <Td className="whitespace-nowrap text-right">
              {x.status === 'open' && can('task.do') && (
                <>
                  <Button size="xs" variant="outline" loading={m.isPending} onClick={() => m.mutate({ id: x.id, status: 'done', note: '' })}>
                    <CheckCircle2 size={14} /> {t('Xong')}
                  </Button>
                  <Button size="xs" variant="ghost" onClick={() => setSkip(x)}>
                    {t('Bỏ qua')}
                  </Button>
                </>
              )}
            </Td>
          </tr>
        ))}
      </Table>
      {skip && <ReasonModal title={t('Bỏ qua việc: {n}', { n: skip.title })} busy={m.isPending} onClose={() => setSkip(null)} onOk={(r) => m.mutate({ id: skip.id, status: 'skipped', note: r })} />}
    </Card>
  );
}

function CostPanel({ b, overheads }: { b: BatchDto; overheads: BatchDetailDto['overheads'] }) {
  const c = b.cost;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card title={t('Chi phí lứa')}>
        <L a={t(LOG_KIND_LABELS.seed)} b={fmtVnd(c.seed)} />
        <L a={t(LOG_KIND_LABELS.feed)} b={fmtVnd(c.feed)} />
        <L a={t(LOG_KIND_LABELS.material)} b={fmtVnd(c.material)} />
        <L a={t(LOG_KIND_LABELS.water)} b={fmtVnd(c.water)} />
        <L a={t(LOG_KIND_LABELS.labor)} b={fmtVnd(c.labor)} />
        <L a={t(LOG_KIND_LABELS.cost)} b={fmtVnd(c.other)} />
        <L a={t('Chi phí trực tiếp')} b={fmtVnd(c.direct)} big />
        {overheads.map((o) => (
          <L key={o.overheadId} a={`${t('Phân bổ')}: ${o.name} (${o.code})`} b={fmtVnd(o.amount)} />
        ))}
        <L a={t('Tổng chi phí')} b={fmtVnd(c.total)} big />
        <L a={t('Chi phí định mức')} b={fmtVnd(c.std)} tone={c.total > c.std && c.std > 0 ? 'text-amber-700' : ''} />
      </Card>
      <Card title={t('Định mức đã chốt khi mở lứa')} flush>
        <Table head={[t('Vật tư'), t('Nhóm'), t('Định mức'), t('Đã dùng'), '%']} right={[2, 3, 4]}>
          {b.norms.map((n) => {
            const pct = n.requiredMilli ? Math.round((n.usedMilli * 100) / n.requiredMilli) : 0;
            return (
              <tr key={n.itemId}>
                <Td>{n.name}</Td>
                <Td className="text-xs">{t(ITEM_CATEGORY_LABELS[n.category])}</Td>
                <Td r>
                  <Q m={n.requiredMilli} unit={n.unit} />
                </Td>
                <Td r>{fmtMilli(n.usedMilli)}</Td>
                <Td r className={pct > 100 ? 'font-semibold text-red-600' : ''}>{pct}%</Td>
              </tr>
            );
          })}
        </Table>
      </Card>
    </div>
  );
}

const LOT_KINDS: LogKind[] = ['feed', 'material'];

function LogModal({ b, onClose, onDone }: { b: BatchDto; onClose: () => void; onDone: () => void }) {
  const [key, setKey] = useState(newKey);
  const items = useQuery({ queryKey: ['items', 'list', 'material'], queryFn: () => api.get<ItemDto[]>('/items?kind=material') });
  const [f, setF] = useState({ kind: 'feed' as LogKind, at: toLocalInput(Date.now()), itemId: '', lotId: '', qty: '', heads: 0, hours: '', unitCost: '', amount: 0, category: '', severity: 'low' as Severity, text: '', reason: '' });
  const [warn, setWarn] = useState('');
  const pool = (items.data ?? []).filter((i) => i.active && i.stockMilli > 0 && (f.kind === 'feed' ? i.category === 'feed' : i.category !== 'feed' && i.category !== 'breeding'));
  const itemId = LOT_KINDS.includes(f.kind) ? f.itemId || pool[0]?.id || '' : '';
  const item = pool.find((i) => i.id === itemId);
  const lots = useQuery({ queryKey: ['items', 'lots', 'item', itemId], queryFn: () => api.get<LotDto[]>(`/lots?itemId=${itemId}`), enabled: !!itemId });
  const m = useMutation({
    mutationFn: () =>
      api.post<BatchDto>(`/batches/${b.id}/logs`, {
        clientKey: key,
        kind: f.kind,
        at: fromLocalInput(f.at),
        itemId: itemId || null,
        lotId: f.lotId || null,
        qtyMilli: toMilli(f.qty),
        heads: f.heads,
        minutes: Math.round((Number(f.hours.replace(',', '.')) || 0) * 60),
        unitCost: f.unitCost === '' ? null : Math.max(0, Math.round(Number(f.unitCost) || 0)),
        amount: f.amount,
        category: f.category,
        severity: f.severity,
        text: f.text,
        reason: f.reason,
      }),
    onSuccess: () => {
      onDone();
      toast(t('Đã ghi nhật ký'));
      onClose();
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'OVER_NORM') setWarn(e.message);
      setKey(newKey()); // lần gửi sau (có lý do) là một thao tác mới
      toast(errMsg(e), 'error');
    },
  });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Ghi nhật ký lứa {c}', { c: b.code })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} onClick={() => m.mutate()}>
            {t('Ghi')}
          </Button>
        </>
      }
    >
      <div className="mb-3 flex flex-wrap gap-1" data-tour="log-kinds">
        {LOG_KINDS.map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              set({ kind: k, itemId: '', lotId: '' });
              setWarn('');
            }}
            className={[
              'rounded-full border px-3 py-1 text-sm',
              f.kind === k ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-brand-400',
            ].join(' ')}
          >
            {t(LOG_KIND_LABELS[k])}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Thời điểm')}>
          <Input type="datetime-local" value={f.at} onChange={(e) => set({ at: e.target.value })} />
        </Field>
        {LOT_KINDS.includes(f.kind) && (
          <>
            <Field label={f.kind === 'feed' ? t('Thức ăn') : t('Vật tư')}>
              <Select value={itemId} onChange={(e) => set({ itemId: e.target.value, lotId: '' })}>
                {pool.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({fmtMilli(i.stockMilli)} {i.unit})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={`${t('Số lượng')}${item ? ` (${item.unit})` : ''}`}>
              <Input inputMode="decimal" autoFocus value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
            </Field>
            <Field label={t('Lô')} hint={t('Trống = tự chọn lô hết hạn trước rồi nhập trước')}>
              <Select value={f.lotId} onChange={(e) => set({ lotId: e.target.value })}>
                <option value="">{t('Tự chọn')}</option>
                {(lots.data ?? []).map((l) => (
                  <option key={l.id} value={l.id} disabled={l.expired}>
                    {l.code} · {fmtMilli(l.qtyLeftMilli)} {l.unit}
                    {l.expiresAt ? ` · ${t('HSD')} ${fmtDay(l.expiresAt)}` : ''}
                  </option>
                ))}
              </Select>
            </Field>
            {item && item.withdrawalDays > 0 && <p className="text-sm text-violet-700 sm:col-span-2">{t('Thuốc này có thời gian ngưng {n} ngày: lứa sẽ bị chặn thu hoạch tới hết thời gian ngưng.', { n: item.withdrawalDays })}</p>}
          </>
        )}
        {f.kind === 'water' && (
          <>
            <Field label={t('Lượng nước (m³)')}>
              <Input inputMode="decimal" autoFocus value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
            </Field>
            <Field label={t('Đơn giá / m³')} hint={t('Trống = theo cài đặt')}>
              <Input type="number" min={0} value={f.unitCost} onChange={(e) => set({ unitCost: e.target.value })} />
            </Field>
          </>
        )}
        {f.kind === 'labor' && (
          <>
            <Field label={t('Số giờ công')}>
              <Input inputMode="decimal" autoFocus value={f.hours} onChange={(e) => set({ hours: e.target.value })} />
            </Field>
            <Field label={t('Đơn giá / giờ')} hint={t('Trống = theo cài đặt')}>
              <Input type="number" min={0} value={f.unitCost} onChange={(e) => set({ unitCost: e.target.value })} />
            </Field>
            <Field label={t('Người làm')}>
              <Input value={f.category} onChange={(e) => set({ category: e.target.value })} />
            </Field>
          </>
        )}
        {f.kind === 'cost' && (
          <>
            <Field label={t('Loại chi phí')}>
              <Input autoFocus value={f.category} placeholder={t('Điện, vận chuyển, thuê máy…')} onChange={(e) => set({ category: e.target.value })} />
            </Field>
            <Field label={t('Số tiền')}>
              <Input type="number" min={0} value={f.amount || ''} onChange={(e) => set({ amount: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            </Field>
          </>
        )}
        {f.kind === 'growth' && (
          <>
            <Field label={b.kind === 'livestock' ? t('Trọng lượng bình quân (kg / con)') : t('Chiều cao bình quân (cm)')}>
              <Input inputMode="decimal" autoFocus value={f.qty} onChange={(e) => set({ qty: e.target.value })} />
            </Field>
            <Field label={t('Số mẫu cân / đo')}>
              <Input type="number" min={0} value={f.heads || ''} onChange={(e) => set({ heads: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            </Field>
          </>
        )}
        {f.kind === 'loss' && (
          <>
            <Field label={`${t('Số hao hụt')} (${b.unit})`} hint={t('Đang có {n}', { n: fmtNum(b.currentQty) })}>
              <Input type="number" min={1} autoFocus value={f.heads || ''} onChange={(e) => set({ heads: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
            </Field>
            <Field label={t('Lý do hao hụt')}>
              <Input value={f.reason} placeholder={t('Chết, bệnh, loại thải, sâu bệnh…')} onChange={(e) => set({ reason: e.target.value })} />
            </Field>
          </>
        )}
        {f.kind === 'incident' && (
          <Field label={t('Mức độ')}>
            <Select value={f.severity} onChange={(e) => set({ severity: e.target.value as Severity })}>
              {SEVERITIES.map((s) => (
                <option key={s} value={s}>
                  {t(SEVERITY_LABELS[s])}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label={f.kind === 'incident' || f.kind === 'care' ? t('Nội dung') : t('Ghi chú')} className="sm:col-span-2">
          <Textarea rows={2} autoFocus={f.kind === 'incident' || f.kind === 'care'} value={f.text} onChange={(e) => set({ text: e.target.value })} />
        </Field>
        {warn && f.kind !== 'loss' && (
          <Field label={t('Lý do dùng vượt định mức')} className="sm:col-span-2" hint={warn}>
            <Input value={f.reason} onChange={(e) => set({ reason: e.target.value })} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function HarvestModal({ b, onClose, onDone }: { b: BatchDto; onClose: () => void; onDone: () => void }) {
  const can = useApp((s) => s.can);
  const [key, setKey] = useState(newKey);
  const items = useQuery({ queryKey: ['items', 'list', 'product'], queryFn: () => api.get<ItemDto[]>('/items?kind=product') });
  const prods = (items.data ?? []).filter((i) => i.active);
  const [f, setF] = useState({ itemId: '', grade: '', qty: '', heads: 0, at: toLocalInput(Date.now()), override: false, reason: '', note: '' });
  const itemId = f.itemId || prods.find((p) => p.name === b.breedName)?.id || prods[0]?.id || '';
  const item = prods.find((p) => p.id === itemId);
  const blocked = !!b.withdrawalUntil && fromLocalInput(f.at) < b.withdrawalUntil;
  const m = useMutation({
    mutationFn: () => api.post(`/batches/${b.id}/harvests`, { clientKey: key, itemId, grade: f.grade, qtyMilli: toMilli(f.qty), heads: f.heads, at: fromLocalInput(f.at), override: f.override, reason: f.reason, note: f.note }),
    onSuccess: () => {
      onDone();
      toast(t('Đã ghi thu hoạch, nhập kho thành lô mới'));
      onClose();
    },
    onError: (e) => {
      setKey(newKey());
      toast(errMsg(e), 'error');
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Thu hoạch lứa {c}', { c: b.code })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!itemId || toMilli(f.qty) <= 0 || (blocked && (!f.override || !f.reason.trim()))} onClick={() => m.mutate()}>
            {t('Ghi thu hoạch')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Sản phẩm')}>
          <Select value={itemId} onChange={(e) => setF({ ...f, itemId: e.target.value })}>
            {prods.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Phân loại')} hint={t('Loại 1, Loại 2… để trống nếu không phân loại')}>
          <Input value={f.grade} list="grades" onChange={(e) => setF({ ...f, grade: e.target.value })} />
          <datalist id="grades">
            <option value={t('Loại 1')} />
            <option value={t('Loại 2')} />
            <option value={t('Loại 3')} />
          </datalist>
        </Field>
        <Field label={`${t('Sản lượng')}${item ? ` (${item.unit})` : ''}`}>
          <Input inputMode="decimal" autoFocus value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} />
        </Field>
        {b.kind === 'livestock' && (
          <Field label={t('Số con xuất khỏi lứa')} hint={t('0 = thu sản phẩm, đàn vẫn nuôi (trứng, sữa). Đang có {n}', { n: fmtNum(b.currentQty) })}>
            <Input type="number" min={0} value={f.heads || ''} onChange={(e) => setF({ ...f, heads: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
          </Field>
        )}
        <Field label={t('Thời điểm')}>
          <Input type="datetime-local" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} />
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        {blocked && (
          <div className="space-y-2 rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm text-violet-800 sm:col-span-2">
            <div>{t('Lứa đang trong thời gian ngưng thuốc ({i}) tới {d}.', { i: b.withdrawalItem, d: fmtDateTime(b.withdrawalUntil) })}</div>
            {can('harvest.override') ? (
              <>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={f.override} onChange={(e) => setF({ ...f, override: e.target.checked })} />
                  {t('Vẫn thu hoạch (ghi vào nhật ký thao tác)')}
                </label>
                {f.override && <Input placeholder={t('Lý do')} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />}
              </>
            ) : (
              <div>{t('Cần người có quyền vượt thời gian ngưng thuốc.')}</div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

function CloseModal({ b, onClose, onDone }: { b: BatchDto; onClose: () => void; onDone: () => void }) {
  const [key] = useState(newKey);
  const [reason, setReason] = useState('');
  const needReason = b.harvestMilli === 0 || b.currentQty > 0;
  const m = useMutation({
    mutationFn: () => api.post(`/batches/${b.id}/close`, { clientKey: key, reason }),
    onSuccess: () => {
      onDone();
      toast(t('Đã quyết toán lứa {c}', { c: b.code }));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Quyết toán lứa {c}', { c: b.code })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={needReason && !reason.trim()} onClick={() => m.mutate()}>
            {t('Quyết toán')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600">{t('Tổng chi phí lứa (trực tiếp và đã phân bổ) được chia vào các lô thu hoạch theo giá trị bán. Sau khi quyết toán, lứa bị khóa: không ghi thêm nhật ký hay thu hoạch.')}</p>
      <L a={t('Tổng chi phí')} b={fmtVnd(b.cost.total)} big />
      <L a={t('Sản lượng thu hoạch')} b={fmtMilli(b.harvestMilli)} />
      <L a={t('Giá thành / đơn vị')} b={b.cost.unitCost ? fmtVnd(b.cost.unitCost) : '—'} />
      <L a={t('Đang có')} b={`${fmtNum(b.currentQty)} ${b.unit}`} tone={b.currentQty > 0 ? 'text-amber-700' : ''} />
      {needReason && (
        <Field label={t('Lý do')} className="mt-3" hint={b.harvestMilli === 0 ? t('Lứa chưa thu hoạch') : t('Lứa còn {n} {u} chưa xuất', { n: fmtNum(b.currentQty), u: b.unit })}>
          <Input value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      )}
    </Modal>
  );
}

function EditModal({ b, onClose, onDone }: { b: BatchDto; onClose: () => void; onDone: () => void }) {
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api.get<AreaDto[]>('/areas') });
  const [f, setF] = useState({ areaId: b.areaId, end: toLocalInput(b.expectedEndAt), note: b.note, reason: '' });
  const m = useMutation({
    mutationFn: () => api.put(`/batches/${b.id}`, { areaId: f.areaId, expectedEndAt: f.end ? fromLocalInput(f.end) : null, note: f.note, reason: f.reason }),
    onSuccess: () => {
      onDone();
      toast(t('Đã lưu'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Sửa lứa {c}', { c: b.code })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!f.reason.trim()} onClick={() => m.mutate()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label={t('Khu')}>
          <Select value={f.areaId} onChange={(e) => setF({ ...f, areaId: e.target.value })}>
            {(areas.data ?? []).map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} · {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Dự kiến kết thúc')}>
          <Input type="datetime-local" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
        </Field>
        <Field label={t('Ghi chú')}>
          <Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <Field label={t('Lý do sửa')}>
          <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

/** Thức ăn đã dùng: cùng đơn vị thì cộng tổng kèm đơn vị; khác đơn vị thì liệt kê từng loại. */
const feedPart = (x: BatchDto['feedItems'][number]) => `${fmtMilli(x.qtyMilli)} ${x.unit} ${x.name}`;
function feedValue(b: BatchDto): ReactNode {
  if (!b.feedItems.length) return '0';
  if (b.feedUnit) return `${fmtMilli(b.feedMilli)} ${b.feedUnit}`;
  return <span className="block text-base leading-snug">{b.feedItems.map(feedPart).join(', ')}</span>;
}
function feedHint(b: BatchDto): ReactNode {
  const parts: string[] = [];
  if (b.feedUnit && b.feedItems.length > 1) parts.push(b.feedItems.map(feedPart).join(', '));
  if (b.feedPerOutputMilli) parts.push(t('Tiêu tốn {n} / 1 đơn vị sản phẩm', { n: `${fmtMilli(b.feedPerOutputMilli)} ${b.feedUnit}` }));
  return parts.length ? parts.join(' · ') : undefined;
}
