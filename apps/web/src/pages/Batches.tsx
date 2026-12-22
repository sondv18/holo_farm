// SPDX-License-Identifier: GPL-3.0-or-later
// Lứa nuôi trồng: danh sách theo trạng thái / khu, mở lứa mới (chốt định mức của giống, cấp giống theo lô, sinh lịch công việc).
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Sprout } from 'lucide-react';
import type { AreaDto, BatchDto, BatchRowDto, BreedDto } from '@farm/shared';
import { api, ApiError, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtMilli, fmtNum, fmtVnd, fromLocalInput, toLocalInput } from '../lib/format.ts';
import { newKey } from '../lib/live.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Switch, Tabs, Textarea } from '../components/ui.tsx';
import { BatchBadge, LateBadge, Table, Td } from '../components/farm.tsx';

type St = 'active' | 'closed' | 'cancelled' | 'all';

export default function Batches() {
  const can = useApp((s) => s.can);
  const [st, setSt] = useState<St>('active');
  const [areaId, setAreaId] = useState('');
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api.get<AreaDto[]>('/areas') });
  const qs = new URLSearchParams({ status: st, ...(areaId ? { areaId } : {}), ...(q.trim() ? { q: q.trim() } : {}) }).toString();
  const list = useQuery({ queryKey: ['batches', qs], queryFn: () => api.get<BatchRowDto[]>(`/batches?${qs}`) });
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Lứa nuôi trồng')}
        subtitle={t('Mỗi lứa là một đàn vật nuôi hoặc một vụ cây trồng: nhật ký, thu hoạch, chi phí và lãi riêng')}
        actions={
          can('batch.manage') && (
            <Button onClick={() => setOpen(true)} data-tour="batches-new">
              <Plus size={16} /> {t('Mở lứa mới')}
            </Button>
          )
        }
      />
      <Tabs
        value={st}
        onChange={setSt}
        items={[
          { id: 'active', label: t('Đang nuôi trồng') },
          { id: 'closed', label: t('Đã quyết toán') },
          { id: 'cancelled', label: t('Đã hủy') },
          { id: 'all', label: t('Tất cả') },
        ]}
      />
      <div className="flex flex-wrap gap-2" data-tour="batches-filter">
        <div className="relative w-full max-w-xs">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" placeholder={t('Mã lứa, giống')} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <Select className="w-52" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
          <option value="">{t('Mọi khu')}</option>
          {(areas.data ?? []).map((a) => (
            <option key={a.id} value={a.id}>
              {a.code} · {a.name}
            </option>
          ))}
        </Select>
      </div>
      {list.isLoading ? (
        <Loading />
      ) : !list.data?.length ? (
        <Empty icon={<Sprout size={32} />} title={t('Chưa có lứa nào')}>
          {t('Khai báo khu, giống và định mức rồi mở lứa đầu tiên, hoặc nạp dữ liệu mẫu ở Cài đặt.')}
        </Empty>
      ) : (
        <Card flush tour="batches-list">
          <Table head={[t('Lứa'), t('Giống'), t('Khu'), t('Bắt đầu'), t('Ngày tuổi'), t('Số đầu'), t('Đang có'), t('Hao hụt'), t('Đã thu'), t('Trạng thái')]} right={[4, 5, 6, 7, 8]}>
            {list.data.map((b) => (
              <tr key={b.id}>
                <Td className="font-medium">
                  <Link to={`/batches/${b.id}`} className="text-brand-700 hover:underline">
                    {b.code}
                  </Link>
                </Td>
                <Td>{b.breedName}</Td>
                <Td>{b.areaName}</Td>
                <Td className="whitespace-nowrap text-slate-500">{fmtDateTime(b.startAt)}</Td>
                <Td r>{fmtNum(b.ageDays)}</Td>
                <Td r>
                  {fmtNum(b.initialQty)} <span className="text-slate-400">{b.unit}</span>
                </Td>
                <Td r className="font-semibold">
                  {fmtNum(b.currentQty)}
                </Td>
                <Td r className={b.lossRate > 0 ? 'text-red-600' : ''}>{fmtNum(b.lossRate)}%</Td>
                <Td r>
                  {fmtMilli(b.harvestMilli)} <span className="text-slate-400">{b.productUnit}</span>
                </Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    <BatchBadge s={b.status} />
                    {b.late && <LateBadge />}
                    {b.withdrawalUntil && <Badge color="violet">{t('Ngưng thuốc')}</Badge>}
                    {b.overdueTasks > 0 && <Badge color="amber">{t('{n} việc quá hạn', { n: b.overdueTasks })}</Badge>}
                  </div>
                </Td>
              </tr>
            ))}
          </Table>
        </Card>
      )}
      {open && <NewBatchModal onClose={() => setOpen(false)} />}
    </div>
  );
}

function NewBatchModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const nav = useNavigate();
  const [key] = useState(newKey);
  const breeds = useQuery({ queryKey: ['breeds'], queryFn: () => api.get<BreedDto[]>('/breeds') });
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api.get<AreaDto[]>('/areas') });
  const [f, setF] = useState({ breedId: '', areaId: '', startAt: toLocalInput(Date.now()), qty: 0, issueSeed: true, reason: '', note: '' });
  const [needReason, setNeedReason] = useState('');
  const bl = (breeds.data ?? []).filter((b) => b.active);
  const al = (areas.data ?? []).filter((a) => a.active);
  const breedId = f.breedId || bl[0]?.id || '';
  const areaId = f.areaId || al[0]?.id || '';
  const breed = bl.find((b) => b.id === breedId);
  const area = al.find((a) => a.id === areaId);
  const m = useMutation({
    mutationFn: () => api.post<BatchDto>('/batches', { clientKey: key, breedId, areaId, startAt: fromLocalInput(f.startAt), qty: f.qty, issueSeed: f.issueSeed, reason: f.reason, note: f.note }),
    onSuccess: (b) => {
      void qc.invalidateQueries({ queryKey: ['batches'] });
      void qc.invalidateQueries({ queryKey: ['areas'] });
      toast(t('Đã mở lứa {c}', { c: b.code }));
      nav(`/batches/${b.id}`);
    },
    onError: (e) => {
      if (e instanceof ApiError && e.code === 'AREA_FULL') setNeedReason(e.message);
      toast(errMsg(e), 'error');
    },
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={t('Mở lứa mới')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} disabled={!breedId || !areaId || f.qty <= 0 || (!!needReason && !f.reason.trim())} onClick={() => m.mutate()}>
            {t('Mở lứa')}
          </Button>
        </>
      }
    >
      {!bl.length || !al.length ? (
        <p className="text-sm text-amber-700">{t('Cần khai báo ít nhất một khu và một giống trước (màn Khu & giống).')}</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('Giống')}>
            <Select value={breedId} onChange={(e) => setF({ ...f, breedId: e.target.value })}>
              {bl.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('Khu')} hint={area ? (area.capacity ? t('Sức chứa {c}, đang nuôi {h}', { c: area.capacity, h: area.heads }) : area.areaM2 ? t('Diện tích {a} m², đang trồng {u} m²', { a: area.areaM2, u: area.usedM2 }) : undefined) : undefined}>
            <Select value={areaId} onChange={(e) => { setF({ ...f, areaId: e.target.value }); setNeedReason(''); }}>
              {al.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} · {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('Ngày bắt đầu')}>
            <Input type="datetime-local" value={f.startAt} onChange={(e) => setF({ ...f, startAt: e.target.value })} />
          </Field>
          <Field label={`${t('Số lượng')}${breed ? ` (${breed.unit})` : ''}`}>
            <Input type="number" min={1} autoFocus value={f.qty || ''} onChange={(e) => { setF({ ...f, qty: Math.max(0, Math.round(Number(e.target.value) || 0)) }); setNeedReason(''); }} />
          </Field>
          {breed?.seedItemId && (
            <div className="sm:col-span-2">
              <Switch checked={f.issueSeed} onChange={(v) => setF({ ...f, issueSeed: v })} label={t('Cấp giống từ kho')} />
              <span className="ml-2 text-sm text-slate-600">
                {t('Cấp giống từ kho')}: {breed.seedItemName} × {fmtMilli(breed.seedPerUnitMilli * f.qty)}
              </span>
            </div>
          )}
          {breed && (
            <div className="rounded-lg bg-slate-50 p-3 text-sm sm:col-span-2">
              <div className="font-medium">{t('Định mức sẽ chốt cho lứa này')}</div>
              <ul className="mt-1 list-inside list-disc text-slate-600">
                {breed.norms.map((n) => (
                  <li key={n.itemId}>
                    {n.name}: {fmtMilli(n.qtyMilli * f.qty)} {n.unit}
                  </li>
                ))}
                {breed.productItemId && (
                  <li>
                    {t('Năng suất dự kiến')}: {fmtMilli(breed.yieldPerUnitMilli * f.qty)} {breed.productUnit} {breed.productItemName}
                  </li>
                )}
                <li>
                  {t('Chi phí định mức')}: {fmtVnd(breed.stdCostPerUnit * f.qty)}
                </li>
                {breed.tasks.length > 0 && <li>{t('{n} việc trong lịch công việc', { n: breed.tasks.length })}</li>}
              </ul>
            </div>
          )}
          {needReason && (
            <Field label={t('Lý do vượt sức chứa')} className="sm:col-span-2" hint={needReason}>
              <Input value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
            </Field>
          )}
          <Field label={t('Ghi chú')} className="sm:col-span-2">
            <Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
          </Field>
        </div>
      )}
    </Modal>
  );
}
