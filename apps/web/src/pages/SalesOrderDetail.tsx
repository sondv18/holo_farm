// SPDX-License-Identifier: GPL-3.0-or-later
// Chi tiết đơn bán: xác nhận → xuất bán theo lô thu hoạch đúng phân loại (lô cũ trước, mỗi lô biết thuộc lứa nào)
// → thu tiền / hoàn tiền; sửa / hủy bắt buộc lý do. In phiếu xuất bán.
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Pencil, Printer, Truck, Wallet, XCircle } from 'lucide-react';
import { PAY_METHODS, PAY_METHOD_LABELS, SO_EVENT_LABELS, type LotDto, type PayMethod, type SoDto } from '@farm/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtMilli, fmtVnd, toMilli } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { printUrl } from '../lib/print.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Field, Input, Loading, Modal, PageHeader, Select } from '../components/ui.tsx';
import { L, LateBadge, ReasonModal, SoBadge, Table, Td } from '../components/farm.tsx';
import { SoForm } from './SalesOrders.tsx';

export default function SalesOrderDetail() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const can = useApp((s) => s.can);
  const q = useQuery({ queryKey: ['sales-order', id], queryFn: () => api.get<SoDto>(`/sales-orders/${id}`) });
  const [dlg, setDlg] = useState<'' | 'edit' | 'cancel' | 'pay' | 'refund' | 'deliver'>('');
  const done = (msg: string) => {
    void qc.invalidateQueries({ queryKey: ['sales-order', id] });
    void qc.invalidateQueries({ queryKey: ['sales-orders'] });
    toast(msg);
    setDlg('');
  };
  const act = useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onError: (e) => toast(errMsg(e), 'error'),
  });
  if (q.isLoading || !q.data) return <Loading />;
  const so = q.data;
  const open = so.status === 'new' || so.status === 'confirmed';
  return (
    <div className="space-y-4">
      <PageHeader
        back={<Link to="/sales-orders">← {t('Đơn bán')}</Link>}
        title={
          <span className="flex flex-wrap items-center gap-2">
            {so.code} <SoBadge s={so.status} /> {so.late && <LateBadge />}
          </span>
        }
        subtitle={`${so.customerName}${so.customerPhone ? ` · ${so.customerPhone}` : ''} · ${t('hẹn giao')} ${fmtDateTime(so.dueAt)}`}
        actions={
          <div className="flex flex-wrap gap-2" data-tour="so-actions">
            {so.status === 'new' && can('order.edit') && (
              <Button size="sm" loading={act.isPending} onClick={() => act.mutate(() => api.post(`/sales-orders/${id}/confirm`).then(() => done(t('Đã xác nhận đơn'))))}>
                <CheckCircle2 size={16} /> {t('Xác nhận đơn')}
              </Button>
            )}
            {so.status === 'confirmed' && can('order.deliver') && (
              <Button size="sm" variant="outline" onClick={() => setDlg('deliver')}>
                <Truck size={16} /> {t('Xuất bán')}
              </Button>
            )}
            {so.status !== 'cancelled' && can('payment.process') && so.due > 0 && (
              <Button size="sm" variant="outline" onClick={() => setDlg('pay')}>
                <Wallet size={16} /> {t('Thu tiền')}
              </Button>
            )}
            {can('payment.refund') && so.paid > 0 && (
              <Button size="sm" variant="ghost" onClick={() => setDlg('refund')}>
                {t('Hoàn tiền')}
              </Button>
            )}
            {open && can('order.edit') && so.deliveries.length === 0 && (
              <Button size="sm" variant="ghost" onClick={() => setDlg('edit')}>
                <Pencil size={16} /> {t('Sửa')}
              </Button>
            )}
            {open && can('order.cancel') && so.deliveries.length === 0 && (
              <Button size="sm" variant="ghost" onClick={() => setDlg('cancel')}>
                <XCircle size={16} /> {t('Hủy đơn')}
              </Button>
            )}
          </div>
        }
      />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={t('Sản phẩm')} flush tour="so-lines">
            <Table head={[t('Sản phẩm'), t('Đặt'), t('Đã xuất'), t('Tồn kho'), t('Đơn giá'), t('Thành tiền')]} right={[1, 2, 3, 4, 5]}>
              {so.lines.map((l) => (
                <tr key={l.id}>
                  <Td>
                    {l.name}
                    {l.grade && <Badge className="ml-2">{l.grade}</Badge>}
                  </Td>
                  <Td r>
                    {fmtMilli(l.qtyMilli)} <span className="text-slate-400">{l.unit}</span>
                  </Td>
                  <Td r>{fmtMilli(l.deliveredMilli)}</Td>
                  <Td r className={l.stockMilli < l.qtyMilli - l.deliveredMilli ? 'text-amber-700' : ''}>
                    {fmtMilli(l.stockMilli)}
                  </Td>
                  <Td r>{fmtVnd(l.unitPrice)}</Td>
                  <Td r>{fmtVnd(l.amount)}</Td>
                </tr>
              ))}
            </Table>
          </Card>
          {so.deliveries.length > 0 && (
            <Card title={t('Phiếu xuất bán')} flush>
              <Table head={[t('Phiếu'), t('Lúc'), t('Hàng · lô'), t('Giá trị'), '']} right={[3]}>
                {so.deliveries.map((d) => (
                  <tr key={d.id}>
                    <Td className="font-medium">{d.code}</Td>
                    <Td className="whitespace-nowrap text-slate-500">
                      {fmtDateTime(d.createdAt)} · {d.user}
                    </Td>
                    <Td className="text-xs">
                      {d.lines.map((x) => (
                        <div key={x.name}>
                          {x.name}
                          {x.grade ? ` (${x.grade})` : ''} × {fmtMilli(x.qtyMilli)} · {x.lots.map((lt) => `${lt.code}${lt.batchCode ? `/${lt.batchCode}` : ''}`).join(', ')}
                        </div>
                      ))}
                    </Td>
                    <Td r>{fmtVnd(d.amount)}</Td>
                    <Td>
                      <Button size="xs" variant="ghost" onClick={() => void printUrl(`/print/delivery/${d.id}`)} title={t('In phiếu xuất')}>
                        <Printer size={14} />
                      </Button>
                    </Td>
                  </tr>
                ))}
              </Table>
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <Card title={t('Tiền')} tour="so-money">
            <L a={t('Tạm tính')} b={fmtVnd(so.subtotal)} />
            {so.discount > 0 && <L a={`${t('Giảm giá')}${so.discountReason ? ` (${so.discountReason})` : ''}`} b={`−${fmtVnd(so.discount)}`} />}
            <L a={t('Phải trả')} b={fmtVnd(so.total)} big />
            <L a={t('Đã thu')} b={fmtVnd(so.paid)} tone="text-emerald-600" />
            <L a={t('Còn nợ')} b={fmtVnd(so.due)} big tone={so.due > 0 ? 'text-red-600' : ''} />
            {can('cost.view') && so.cogs > 0 && <L a={t('Giá vốn hàng đã xuất')} b={fmtVnd(so.cogs)} />}
            {so.payments.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-slate-600">
                {so.payments.map((p) => (
                  <li key={p.id} className="flex justify-between gap-2">
                    <span>
                      {fmtDateTime(p.createdAt)} · {t(PAY_METHOD_LABELS[p.method as PayMethod] ?? p.method)}
                      {p.reason ? ` · ${p.reason}` : ''}
                    </span>
                    <span className={p.kind === 'refund' ? 'text-red-600' : ''}>{p.kind === 'refund' ? `−${fmtVnd(p.amount)}` : fmtVnd(p.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card title={t('Thông tin')}>
            {so.address && <L a={t('Địa chỉ giao')} b={so.address} />}
            {so.note && <L a={t('Ghi chú')} b={so.note} />}
            <L a={t('Người lập')} b={`${so.createdBy} · ${fmtDateTime(so.createdAt)}`} />
            {so.cancelReason && <L a={t('Lý do hủy')} b={so.cancelReason} tone="text-red-600" />}
            {so.events.length > 0 && (
              <ul className="mt-3 space-y-1 text-xs text-slate-500">
                {so.events.map((e, i) => (
                  <li key={i}>
                    {fmtDateTime(e.createdAt)} · {e.user} · {t(SO_EVENT_LABELS[e.action] ?? e.action)}
                    {e.detail ? ` · ${e.detail}` : ''}
                    {e.reason ? ` · ${e.reason}` : ''}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      {dlg === 'edit' && <SoForm so={so} onClose={() => setDlg('')} onSaved={() => done(t('Đã lưu'))} />}
      {dlg === 'cancel' && (
        <ReasonModal
          title={t('Hủy đơn {c}', { c: so.code })}
          label={t('Lý do hủy')}
          confirm={t('Hủy đơn')}
          danger
          busy={act.isPending}
          onClose={() => setDlg('')}
          onOk={(reason) => act.mutate(() => api.post(`/sales-orders/${id}/cancel`, { reason }).then(() => done(t('Đã hủy đơn'))))}
        >
          <p className="mb-3 text-sm text-slate-600">{t('Chỉ hủy được đơn chưa xuất bán. Đơn đã thu tiền phải hoàn tiền trước.')}</p>
        </ReasonModal>
      )}
      {(dlg === 'pay' || dlg === 'refund') && <PayModal so={so} refund={dlg === 'refund'} onClose={() => setDlg('')} onDone={done} />}
      {dlg === 'deliver' && <DeliverModal so={so} onClose={() => setDlg('')} onDone={done} />}
    </div>
  );
}

function PayModal({ so, refund, onClose, onDone }: { so: SoDto; refund: boolean; onClose: () => void; onDone: (m: string) => void }) {
  const [key] = useState(newKey);
  const [f, setF] = useState({ method: 'cash' as PayMethod, amount: refund ? 0 : so.due, ref: '', reason: '' });
  const m = useMutation({
    mutationFn: () => api.post(`/sales-orders/${so.id}/payments`, { clientKey: key, kind: refund ? 'refund' : 'payment', ...f }),
    onSuccess: () => onDone(refund ? t('Đã hoàn tiền') : t('Đã thu {v}', { v: fmtVnd(f.amount) })),
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={refund ? t('Hoàn tiền') : t('Thu tiền')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button variant={refund ? 'danger' : 'primary'} loading={m.isPending} disabled={f.amount <= 0 || (refund && !f.reason.trim())} onClick={() => m.mutate()}>
            {refund ? t('Hoàn tiền') : t('Thu tiền')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">{refund ? t('Đã thu {v}', { v: fmtVnd(so.paid) }) : t('Còn nợ {v}', { v: fmtVnd(so.due) })}</p>
        <Field label={t('Hình thức')}>
          <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as PayMethod })}>
            {PAY_METHODS.map((p) => (
              <option key={p} value={p}>
                {t(PAY_METHOD_LABELS[p])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Số tiền')}>
          <Input type="number" min={0} autoFocus value={f.amount || ''} onChange={(e) => setF({ ...f, amount: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
        </Field>
        <Field label={t('Mã giao dịch / ghi chú')}>
          <Input value={f.ref} onChange={(e) => setF({ ...f, ref: e.target.value })} />
        </Field>
        {refund && (
          <Field label={t('Lý do hoàn')}>
            <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function DeliverModal({ so, onClose, onDone }: { so: SoDto; onClose: () => void; onDone: (m: string) => void }) {
  const [key] = useState(newKey);
  const left = so.lines.filter((l) => l.qtyMilli > l.deliveredMilli);
  const lots = useQuery({ queryKey: ['items', 'lots', 'kind=product'], queryFn: () => api.get<LotDto[]>('/lots?kind=product') });
  const [rows, setRows] = useState<Record<string, { qty: string; lotId: string }>>(() =>
    Object.fromEntries(left.map((l) => [l.id, { qty: String(Math.min(l.qtyMilli - l.deliveredMilli, l.stockMilli) / 1000), lotId: '' }])),
  );
  const [receiver, setReceiver] = useState('');
  const m = useMutation({
    mutationFn: () =>
      api.post<{ delivery: { id: string; code: string } }>(`/sales-orders/${so.id}/deliver`, {
        clientKey: key,
        receiver,
        lines: Object.entries(rows)
          .filter(([, r]) => toMilli(r.qty) > 0)
          .map(([lineId, r]) => ({ lineId, qtyMilli: toMilli(r.qty), lotId: r.lotId || null })),
      }),
    onSuccess: (r) => {
      onDone(t('Đã lập phiếu xuất {c}', { c: r.delivery.code }));
      void printUrl(`/print/delivery/${r.delivery.id}`);
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={t('Xuất bán')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!Object.values(rows).some((r) => toMilli(r.qty) > 0)} onClick={() => m.mutate()}>
            {t('Xuất và in phiếu')}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p className="text-sm text-slate-600">{t('Hàng lấy từ lô thu hoạch đúng phân loại, lô cũ trước (hoặc chọn đúng lô). Không xuất quá số còn phải xuất và số đang có trong kho.')}</p>
        {left.map((l) => {
          const r = rows[l.id] ?? { qty: '', lotId: '' };
          const pool = (lots.data ?? []).filter((x) => x.itemId === l.itemId && x.qtyLeftMilli > 0 && (!l.grade || x.grade === l.grade));
          return (
            <div key={l.id} className="grid gap-2 sm:grid-cols-2">
              <Field label={`${l.name}${l.grade ? ` (${l.grade})` : ''} · ${t('còn phải xuất {n}', { n: fmtMilli(l.qtyMilli - l.deliveredMilli) })} · ${t('tồn {n}', { n: fmtMilli(l.stockMilli) })}`}>
                <Input inputMode="decimal" value={r.qty} onChange={(e) => setRows({ ...rows, [l.id]: { ...r, qty: e.target.value } })} />
              </Field>
              <Field label={t('Lô')}>
                <Select value={r.lotId} onChange={(e) => setRows({ ...rows, [l.id]: { ...r, lotId: e.target.value } })}>
                  <option value="">{t('Tự chọn lô cũ trước')}</option>
                  {pool.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.code} · {x.batchCode} · {fmtMilli(x.qtyLeftMilli)} {x.unit}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          );
        })}
        <Field label={t('Người nhận')}>
          <Input value={receiver} onChange={(e) => setReceiver(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
