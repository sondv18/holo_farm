// SPDX-License-Identifier: GPL-3.0-or-later
// Chi phí & công nợ: chi phí chung (điện, khấu hao, lương quản lý…) phân bổ cho các lứa trong kỳ; công nợ nhà cung cấp và trả nợ.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Share2 } from 'lucide-react';
import {
  ALLOC_BASES,
  ALLOC_BASIS_LABELS,
  BREED_KIND_LABELS,
  OVERHEAD_STATUS_LABELS,
  PAY_METHODS,
  PAY_METHOD_LABELS,
  type AllocBasis,
  type OverheadDto,
  type SupplierDebtDto,
  type SupplierPaymentDto,
} from '@farm/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtNum, fmtVnd, fromLocalInput, todayIso } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Tabs } from '../components/ui.tsx';
import { ReasonModal, Stat, Table, Td } from '../components/farm.tsx';

export default function Costs() {
  const [tab, setTab] = useState<'overheads' | 'suppliers'>('overheads');
  return (
    <div className="space-y-4">
      <PageHeader title={t('Chi phí & công nợ')} subtitle={t('Chi phí chung phân bổ vào giá thành từng lứa; công nợ nhà cung cấp vật tư')} />
      <div data-tour="costs-tabs">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { id: 'overheads', label: t('Chi phí chung') },
            { id: 'suppliers', label: t('Công nợ nhà cung cấp') },
          ]}
        />
      </div>
      {tab === 'overheads' ? <Overheads /> : <Suppliers />}
    </div>
  );
}

const ST_COLOR = { open: 'amber', allocated: 'emerald', cancelled: 'red' } as const;

function Overheads() {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const [add, setAdd] = useState(false);
  const [cancel, setCancel] = useState<OverheadDto | null>(null);
  const list = useQuery({ queryKey: ['overheads'], queryFn: () => api.get<OverheadDto[]>('/overheads') });
  const done = () => {
    void qc.invalidateQueries({ queryKey: ['overheads'] });
    void qc.invalidateQueries({ queryKey: ['batch'] });
  };
  const alloc = useMutation({
    mutationFn: (id: string) => api.post<OverheadDto>(`/overheads/${id}/allocate`),
    onSuccess: (o) => {
      done();
      toast(t('Đã phân bổ cho {n} lứa', { n: o.allocations.length }));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const cm = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.post(`/overheads/${id}/cancel`, { reason }),
    onSuccess: () => {
      done();
      setCancel(null);
      toast(t('Đã cập nhật'));
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <>
      {can('cost.manage') && (
        <Button onClick={() => setAdd(true)} data-tour="overheads-new">
          <Plus size={16} /> {t('Khoản chi chung mới')}
        </Button>
      )}
      {list.isLoading ? (
        <Loading />
      ) : !list.data?.length ? (
        <Empty title={t('Chưa có chi phí chung')}>{t('Ví dụ: điện chung, khấu hao chuồng, lương quản lý. Phân bổ cho các lứa có mặt trong kỳ.')}</Empty>
      ) : (
        <Card flush tour="overheads-list">
          <Table head={[t('Mã'), t('Khoản chi'), t('Kỳ'), t('Số tiền'), t('Cách chia'), t('Phân bổ cho'), t('Trạng thái'), '']} right={[3]}>
            {list.data.map((o) => (
              <tr key={o.id}>
                <Td className="font-medium">{o.code}</Td>
                <Td>
                  {o.name}
                  {o.reason && <div className="text-xs text-red-600">{o.reason}</div>}
                </Td>
                <Td className="whitespace-nowrap text-xs text-slate-500">
                  {fmtDateTime(o.fromAt)} → {fmtDateTime(o.toAt)}
                </Td>
                <Td r>{fmtVnd(o.amount)}</Td>
                <Td className="text-xs">
                  {t(ALLOC_BASIS_LABELS[o.basis])}
                  {o.kind !== 'all' && <div className="text-slate-500">{t(BREED_KIND_LABELS[o.kind])}</div>}
                </Td>
                <Td className="text-xs">
                  {o.allocations.map((a) => (
                    <div key={a.batchId}>
                      {a.batchCode}: {fmtVnd(a.amount)}
                    </div>
                  ))}
                </Td>
                <Td>
                  <Badge color={ST_COLOR[o.status]}>{t(OVERHEAD_STATUS_LABELS[o.status])}</Badge>
                </Td>
                <Td className="whitespace-nowrap text-right">
                  {can('cost.manage') && o.status === 'open' && (
                    <Button size="xs" variant="outline" loading={alloc.isPending} onClick={() => alloc.mutate(o.id)}>
                      <Share2 size={14} /> {t('Phân bổ')}
                    </Button>
                  )}
                  {can('cost.manage') && o.status !== 'cancelled' && (
                    <Button size="xs" variant="ghost" onClick={() => setCancel(o)}>
                      {o.status === 'allocated' ? t('Hủy phân bổ') : t('Hủy')}
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {add && <OverheadModal onClose={() => setAdd(false)} onDone={done} />}
      {cancel && <ReasonModal title={`${cancel.status === 'allocated' ? t('Hủy phân bổ') : t('Hủy')} ${cancel.code}`} danger busy={cm.isPending} onClose={() => setCancel(null)} onOk={(r) => cm.mutate({ id: cancel.id, reason: r })} />}
    </>
  );
}

function OverheadModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [key] = useState(newKey);
  const today = todayIso();
  const [f, setF] = useState({ name: '', amount: 0, from: `${today.slice(0, 8)}01`, to: today, basis: 'unit_days' as AllocBasis, kind: 'all', note: '' });
  const m = useMutation({
    mutationFn: () => api.post('/overheads', { clientKey: key, name: f.name, amount: f.amount, fromAt: fromLocalInput(`${f.from}T00:00`), toAt: fromLocalInput(`${f.to}T23:59`), basis: f.basis, kind: f.kind, note: f.note }),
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
      title={t('Khoản chi chung mới')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!f.name.trim() || f.amount <= 0} onClick={() => m.mutate()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Khoản chi')} className="sm:col-span-2">
          <Input autoFocus value={f.name} placeholder={t('Điện chung, khấu hao, lương quản lý…')} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t('Số tiền')}>
          <Input type="number" min={0} value={f.amount || ''} onChange={(e) => setF({ ...f, amount: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
        </Field>
        <Field label={t('Cách chia')}>
          <Select value={f.basis} onChange={(e) => setF({ ...f, basis: e.target.value as AllocBasis })}>
            {ALLOC_BASES.map((b) => (
              <option key={b} value={b}>
                {t(ALLOC_BASIS_LABELS[b])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Từ ngày')}>
          <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        </Field>
        <Field label={t('Đến ngày')}>
          <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
        </Field>
        <Field label={t('Chỉ chia cho')}>
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
            <option value="all">{t('Mọi lứa')}</option>
            <option value="livestock">{t(BREED_KIND_LABELS.livestock)}</option>
            <option value="crop">{t(BREED_KIND_LABELS.crop)}</option>
          </Select>
        </Field>
        <Field label={t('Ghi chú')}>
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function Suppliers() {
  const can = useApp((s) => s.can);
  const qc = useQueryClient();
  const [pay, setPay] = useState<SupplierDebtDto | null>(null);
  const debts = useQuery({ queryKey: ['suppliers'], queryFn: () => api.get<SupplierDebtDto[]>('/suppliers') });
  const pays = useQuery({ queryKey: ['supplier-payments'], queryFn: () => api.get<SupplierPaymentDto[]>('/supplier-payments') });
  const total = (debts.data ?? []).reduce((n, d) => n + d.debt, 0);
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label={t('Tổng còn nợ')} value={fmtVnd(total)} tone={total > 0 ? 'text-amber-700' : ''} />
        <Stat label={t('Số nhà cung cấp')} value={fmtNum(debts.data?.length ?? 0)} />
      </div>
      {debts.isLoading ? (
        <Loading />
      ) : !debts.data?.length ? (
        <Empty title={t('Chưa có nhà cung cấp')}>{t('Nhập kho vật tư có tên nhà cung cấp; phần chưa trả thành công nợ.')}</Empty>
      ) : (
        <Card flush tour="suppliers-list" title={t('Công nợ theo nhà cung cấp')}>
          <Table head={[t('Nhà cung cấp'), t('Đã mua'), t('Đã trả'), t('Còn nợ'), t('Lần cuối'), '']} right={[1, 2, 3]}>
            {debts.data.map((d) => (
              <tr key={d.supplier}>
                <Td className="font-medium">{d.supplier}</Td>
                <Td r>{fmtVnd(d.purchased)}</Td>
                <Td r>{fmtVnd(d.paid)}</Td>
                <Td r className={d.debt > 0 ? 'font-semibold text-amber-700' : ''}>
                  {fmtVnd(d.debt)}
                </Td>
                <Td className="whitespace-nowrap text-slate-500">{fmtDateTime(d.lastAt)}</Td>
                <Td className="text-right">
                  {can('supplier.pay') && d.debt > 0 && (
                    <Button size="xs" variant="outline" onClick={() => setPay(d)}>
                      {t('Trả nợ')}
                    </Button>
                  )}
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {!!pays.data?.length && (
        <Card flush title={t('Lịch sử trả nhà cung cấp')}>
          <Table head={[t('Lúc'), t('Nhà cung cấp'), t('Số tiền'), t('Hình thức'), t('Chứng từ'), t('Người làm')]} right={[2]}>
            {pays.data.map((p) => (
              <tr key={p.id}>
                <Td className="whitespace-nowrap text-slate-500">{fmtDateTime(p.createdAt)}</Td>
                <Td>{p.supplier}</Td>
                <Td r>{fmtVnd(p.amount)}</Td>
                <Td>{t(PAY_METHOD_LABELS[p.method as keyof typeof PAY_METHOD_LABELS] ?? p.method)}</Td>
                <Td className="text-xs">
                  {p.lotCode}
                  {p.note && ` · ${p.note}`}
                </Td>
                <Td>{p.user}</Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {pay && (
        <PayModal
          d={pay}
          onClose={() => setPay(null)}
          onDone={() => {
            void qc.invalidateQueries({ queryKey: ['suppliers'] });
            void qc.invalidateQueries({ queryKey: ['supplier-payments'] });
            void qc.invalidateQueries({ queryKey: ['shift'] });
          }}
        />
      )}
    </>
  );
}

function PayModal({ d, onClose, onDone }: { d: SupplierDebtDto; onClose: () => void; onDone: () => void }) {
  const [key] = useState(newKey);
  const [f, setF] = useState({ amount: d.debt, method: 'cash', note: '' });
  const m = useMutation({
    mutationFn: () => api.post('/supplier-payments', { clientKey: key, supplier: d.supplier, amount: f.amount, method: f.method, note: f.note }),
    onSuccess: () => {
      onDone();
      toast(t('Đã ghi trả nợ'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Trả nợ {n}', { n: d.supplier })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={f.amount <= 0 || f.amount > d.debt} onClick={() => m.mutate()}>
            {t('Ghi trả nợ')}
          </Button>
        </>
      }
    >
      <p className="mb-3 text-sm text-slate-600">
        {t('Còn nợ')}: <b>{fmtVnd(d.debt)}</b>
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Số tiền')}>
          <Input type="number" min={0} autoFocus value={f.amount || ''} onChange={(e) => setF({ ...f, amount: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
        </Field>
        <Field label={t('Hình thức')} hint={f.method === 'cash' ? t('Tiền mặt trừ vào ca thu tiền đang mở') : undefined}>
          <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>
            {PAY_METHODS.map((p) => (
              <option key={p} value={p}>
                {t(PAY_METHOD_LABELS[p])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
