// SPDX-License-Identifier: GPL-3.0-or-later
// Khu & giống: khu / chuồng / ao / ruộng (sức chứa, diện tích) và giống kèm định mức cho 1 đơn vị lứa
// (giống cấp lúc mở lứa, vật tư cả chu kỳ, năng suất, hao hụt, lịch công việc theo ngày tuổi).
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { AREA_KINDS, AREA_KIND_LABELS, BREED_KINDS, BREED_KIND_LABELS, ITEM_CATEGORY_LABELS, type AreaDto, type AreaKind, type BreedDto, type BreedKind, type ItemDto } from '@farm/shared';
import { api, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtMilli, fmtNum, fmtVnd, toMilli } from '../lib/format.ts';
import { toast, useApp } from '../lib/store.ts';
import { Badge, Button, Card, Empty, Field, Input, Loading, Modal, PageHeader, Select, Switch, Tabs, Textarea } from '../components/ui.tsx';
import { Table, Td } from '../components/farm.tsx';

export default function Areas() {
  const can = useApp((s) => s.can);
  const [tab, setTab] = useState<'areas' | 'breeds'>('areas');
  const [area, setArea] = useState<AreaDto | 'new' | null>(null);
  const [breed, setBreed] = useState<BreedDto | 'new' | null>(null);
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api.get<AreaDto[]>('/areas') });
  const breeds = useQuery({ queryKey: ['breeds'], queryFn: () => api.get<BreedDto[]>('/breeds') });
  const manage = can('catalog.manage');
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Khu & giống')}
        subtitle={t('Khai báo nơi nuôi trồng và giống kèm định mức; định mức được chốt vào lứa lúc mở lứa')}
        actions={
          manage && (
            <Button onClick={() => (tab === 'areas' ? setArea('new') : setBreed('new'))} data-tour="areas-new">
              <Plus size={16} /> {tab === 'areas' ? t('Khu mới') : t('Giống mới')}
            </Button>
          )
        }
      />
      <div data-tour="areas-tabs">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { id: 'areas', label: t('Khu / chuồng / ruộng') },
            { id: 'breeds', label: t('Giống & định mức') },
          ]}
        />
      </div>
      {tab === 'areas' &&
        (areas.isLoading ? (
          <Loading />
        ) : !areas.data?.length ? (
          <Empty title={t('Chưa có khu nào')} />
        ) : (
          <Card flush tour="areas-list">
            <Table head={[t('Mã'), t('Tên'), t('Loại'), t('Diện tích (m²)'), t('Sức chứa'), t('Lứa đang có'), t('Đang nuôi / trồng'), '']} right={[3, 4, 5, 6]}>
              {areas.data.map((a) => (
                <tr key={a.id} className={a.active ? '' : 'opacity-50'}>
                  <Td className="font-medium">{a.code}</Td>
                  <Td>{a.name}</Td>
                  <Td>{t(AREA_KIND_LABELS[a.kind])}</Td>
                  <Td r>{a.areaM2 ? fmtNum(a.areaM2) : ''}</Td>
                  <Td r>{a.capacity ? fmtNum(a.capacity) : ''}</Td>
                  <Td r>{a.activeBatches}</Td>
                  <Td r className={a.capacity && a.heads > a.capacity ? 'font-semibold text-red-600' : ''}>
                    {a.heads ? `${fmtNum(a.heads)} ${t('con')}` : ''}
                    {a.usedM2 ? `${fmtNum(a.usedM2)} m²` : ''}
                  </Td>
                  <Td className="text-right">
                    {manage && (
                      <Button size="xs" variant="ghost" onClick={() => setArea(a)} aria-label={t('Sửa')}>
                        <Pencil size={14} />
                      </Button>
                    )}
                  </Td>
                </tr>
              ))}
            </Table>
          </Card>
        ))}
      {tab === 'breeds' &&
        (breeds.isLoading ? (
          <Loading />
        ) : !breeds.data?.length ? (
          <Empty title={t('Chưa có giống nào')} />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2" data-tour="breeds-list">
            {breeds.data.map((b) => (
              <Card
                key={b.id}
                className={b.active ? '' : 'opacity-60'}
                title={
                  <span className="flex flex-wrap items-center gap-2">
                    {b.code} · {b.name} <Badge color={b.kind === 'livestock' ? 'amber' : 'emerald'}>{t(BREED_KIND_LABELS[b.kind])}</Badge>
                  </span>
                }
                actions={
                  manage && (
                    <Button size="xs" variant="ghost" onClick={() => setBreed(b)} aria-label={t('Sửa')}>
                      <Pencil size={14} />
                    </Button>
                  )
                }
              >
                <div className="space-y-1 text-sm">
                  <div>
                    {t('Chu kỳ')}: <b>{t('{n} ngày', { n: b.cycleDays })}</b> · {t('Đơn vị lứa')}: <b>{b.unit}</b>
                  </div>
                  {b.seedItemName && (
                    <div>
                      {t('Giống cấp')}: {b.seedItemName} × {fmtMilli(b.seedPerUnitMilli)} / {b.unit}
                    </div>
                  )}
                  {b.productItemName && (
                    <div>
                      {t('Năng suất định mức')}: {fmtMilli(b.yieldPerUnitMilli)} {b.productUnit} {b.productItemName} / {b.unit}
                    </div>
                  )}
                  <div>
                    {t('Hao hụt định mức')}: {fmtNum(b.lossPermille / 10)}%
                  </div>
                  <ul className="list-inside list-disc text-slate-600">
                    {b.norms.map((n) => (
                      <li key={n.itemId}>
                        {n.name}: {fmtMilli(n.qtyMilli)} {n.unit} / {b.unit}
                      </li>
                    ))}
                  </ul>
                  {b.tasks.length > 0 && (
                    <div className="text-slate-600">
                      {t('Lịch')}: {b.tasks.map((x) => `${t('ngày {n}', { n: x.day })} ${x.title}`).join(' · ')}
                    </div>
                  )}
                  <div className="pt-1 font-semibold">
                    {t('Chi phí định mức')}: {fmtVnd(b.stdCostPerUnit)} / {b.unit}
                  </div>
                </div>
              </Card>
            ))}
          </div>
        ))}
      {area && <AreaForm area={area === 'new' ? null : area} onClose={() => setArea(null)} />}
      {breed && <BreedForm breed={breed === 'new' ? null : breed} onClose={() => setBreed(null)} />}
    </div>
  );
}

function AreaForm({ area, onClose }: { area: AreaDto | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ code: area?.code ?? '', name: area?.name ?? '', kind: area?.kind ?? ('barn' as AreaKind), areaM2: area?.areaM2 ?? 0, capacity: area?.capacity ?? 0, note: area?.note ?? '', active: area?.active ?? true });
  const m = useMutation({
    mutationFn: () => (area ? api.put(`/areas/${area.id}`, f) : api.post('/areas', f)),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['areas'] });
      toast(t('Đã lưu'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  const n = (k: 'areaM2' | 'capacity') => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) });
  return (
    <Modal
      open
      onClose={onClose}
      title={area ? t('Sửa {n}', { n: area.name }) : t('Khu mới')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} onClick={() => m.mutate()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('Mã')}>
          <Input autoFocus value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        </Field>
        <Field label={t('Loại')}>
          <Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as AreaKind })}>
            {AREA_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(AREA_KIND_LABELS[k])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Tên')} className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t('Diện tích (m²)')}>
          <Input type="number" min={0} value={f.areaM2 || ''} onChange={n('areaM2')} />
        </Field>
        <Field label={t('Sức chứa (con)')} hint={t('0 = không giới hạn')}>
          <Input type="number" min={0} value={f.capacity || ''} onChange={n('capacity')} />
        </Field>
        <Field label={t('Ghi chú')} className="sm:col-span-2">
          <Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={f.active} onChange={(v) => setF({ ...f, active: v })} label={t('Đang dùng')} />
          <span>{t('Đang dùng')}</span>
        </label>
      </div>
    </Modal>
  );
}

function BreedForm({ breed, onClose }: { breed: BreedDto | null; onClose: () => void }) {
  const qc = useQueryClient();
  const items = useQuery({ queryKey: ['items', 'list', ''], queryFn: () => api.get<ItemDto[]>('/items') });
  const all = (items.data ?? []).filter((i) => i.active);
  const mats = all.filter((i) => i.kind === 'material');
  const prods = all.filter((i) => i.kind === 'product');
  const [f, setF] = useState({
    code: breed?.code ?? '',
    name: breed?.name ?? '',
    kind: breed?.kind ?? ('livestock' as BreedKind),
    unit: breed?.unit ?? t('con'),
    cycleDays: breed?.cycleDays ?? 90,
    seedItemId: breed?.seedItemId ?? '',
    seed: breed ? String(breed.seedPerUnitMilli / 1000) : '1',
    productItemId: breed?.productItemId ?? '',
    yield: breed ? String(breed.yieldPerUnitMilli / 1000) : '',
    loss: breed ? String(breed.lossPermille / 10) : '0',
    note: breed?.note ?? '',
    active: breed?.active ?? true,
  });
  const [norms, setNorms] = useState(breed?.norms.map((n) => ({ itemId: n.itemId, qty: String(n.qtyMilli / 1000) })) ?? []);
  const [tasks, setTasks] = useState(breed?.tasks.map((x) => ({ day: String(x.day), title: x.title })) ?? []);
  const m = useMutation({
    mutationFn: () => {
      const body = {
        code: f.code,
        name: f.name,
        kind: f.kind,
        unit: f.unit,
        cycleDays: f.cycleDays,
        seedItemId: f.seedItemId || null,
        seedPerUnitMilli: f.seedItemId ? toMilli(f.seed) : 0,
        productItemId: f.productItemId || null,
        yieldPerUnitMilli: toMilli(f.yield),
        lossPermille: Math.round((Number(f.loss.replace(',', '.')) || 0) * 10),
        note: f.note,
        active: f.active,
        norms: norms.filter((n) => n.itemId && toMilli(n.qty) > 0).map((n) => ({ itemId: n.itemId, qtyMilli: toMilli(n.qty) })),
        tasks: tasks.filter((x) => x.title.trim()).map((x) => ({ day: Math.max(0, Math.round(Number(x.day) || 0)), title: x.title.trim() })),
      };
      return breed ? api.put(`/breeds/${breed.id}`, body) : api.post('/breeds', body);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['breeds'] });
      toast(t('Đã lưu. Lứa đang nuôi trồng vẫn giữ định mức đã chốt.'));
      onClose();
    },
    onError: (e) => toast(errMsg(e), 'error'),
  });
  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={breed ? t('Sửa {n}', { n: breed.name }) : t('Giống mới')}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t('Đóng')}
          </Button>
          <Button loading={m.isPending} onClick={() => m.mutate()}>
            {t('Lưu')}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-4">
        <Field label={t('Mã')}>
          <Input autoFocus value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} />
        </Field>
        <Field label={t('Tên giống')} className="sm:col-span-2">
          <Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label={t('Loại')}>
          <Select value={f.kind} onChange={(e) => { const k = e.target.value as BreedKind; setF({ ...f, kind: k, unit: k === 'crop' ? 'm²' : t('con') }); }}>
            {BREED_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(BREED_KIND_LABELS[k])}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Đơn vị lứa')} hint={t('con, m²…')}>
          <Input value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
        </Field>
        <Field label={t('Chu kỳ (ngày)')}>
          <Input type="number" min={1} value={f.cycleDays || ''} onChange={(e) => setF({ ...f, cycleDays: Math.max(1, Math.round(Number(e.target.value) || 1)) })} />
        </Field>
        <Field label={t('Hao hụt định mức (%)')}>
          <Input inputMode="decimal" value={f.loss} onChange={(e) => setF({ ...f, loss: e.target.value })} />
        </Field>
        <div />
        <Field label={t('Giống cấp lúc mở lứa')} className="sm:col-span-2">
          <Select value={f.seedItemId} onChange={(e) => setF({ ...f, seedItemId: e.target.value })}>
            <option value="">{t('Không cấp từ kho')}</option>
            {mats
              .filter((i) => i.category === 'breeding' || i.category === 'seed')
              .map((i) => (
                <option key={i.id} value={i.id}>
                  {i.name} ({i.unit})
                </option>
              ))}
          </Select>
        </Field>
        <Field label={t('Số giống / 1 đơn vị lứa')} className="sm:col-span-2">
          <Input inputMode="decimal" disabled={!f.seedItemId} value={f.seed} onChange={(e) => setF({ ...f, seed: e.target.value })} />
        </Field>
        <Field label={t('Sản phẩm thu hoạch chính')} className="sm:col-span-2">
          <Select value={f.productItemId} onChange={(e) => setF({ ...f, productItemId: e.target.value })}>
            <option value="">{t('Chưa chọn')}</option>
            {prods.map((i) => (
              <option key={i.id} value={i.id}>
                {i.name} ({i.unit})
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('Năng suất định mức / 1 đơn vị lứa')} className="sm:col-span-2">
          <Input inputMode="decimal" value={f.yield} onChange={(e) => setF({ ...f, yield: e.target.value })} />
        </Field>
      </div>
      <h3 className="mb-2 mt-4 font-semibold">{t('Định mức vật tư cả chu kỳ / 1 đơn vị lứa')}</h3>
      <div className="space-y-2">
        {norms.map((n, i) => {
          const it = mats.find((x) => x.id === n.itemId);
          return (
            <div key={i} className="flex gap-2">
              <Select className="flex-1" value={n.itemId} onChange={(e) => setNorms(norms.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x)))}>
                <option value="">{t('Chọn vật tư')}</option>
                {mats
                  .filter((x) => x.category !== 'breeding')
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name} · {t(ITEM_CATEGORY_LABELS[x.category])}
                    </option>
                  ))}
              </Select>
              <Input className="w-32" inputMode="decimal" value={n.qty} onChange={(e) => setNorms(norms.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
              <span className="w-12 self-center text-sm text-slate-500">{it?.unit}</span>
              <Button variant="ghost" size="sm" onClick={() => setNorms(norms.filter((_, j) => j !== i))} aria-label={t('Xóa')}>
                <Trash2 size={14} />
              </Button>
            </div>
          );
        })}
        <Button size="sm" variant="outline" onClick={() => setNorms([...norms, { itemId: '', qty: '' }])}>
          <Plus size={14} /> {t('Thêm vật tư')}
        </Button>
      </div>
      <h3 className="mb-2 mt-4 font-semibold">{t('Lịch công việc theo ngày tuổi')}</h3>
      <div className="space-y-2">
        {tasks.map((x, i) => (
          <div key={i} className="flex gap-2">
            <Input className="w-24" type="number" min={0} placeholder={t('Ngày')} value={x.day} onChange={(e) => setTasks(tasks.map((y, j) => (j === i ? { ...y, day: e.target.value } : y)))} />
            <Input className="flex-1" placeholder={t('Việc')} value={x.title} onChange={(e) => setTasks(tasks.map((y, j) => (j === i ? { ...y, title: e.target.value } : y)))} />
            <Button variant="ghost" size="sm" onClick={() => setTasks(tasks.filter((_, j) => j !== i))} aria-label={t('Xóa')}>
              <Trash2 size={14} />
            </Button>
          </div>
        ))}
        <Button size="sm" variant="outline" onClick={() => setTasks([...tasks, { day: '', title: '' }])}>
          <Plus size={14} /> {t('Thêm việc')}
        </Button>
      </div>
      <Field label={t('Ghi chú')} className="mt-4">
        <Textarea rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </Field>
      <div className="mt-3">
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={f.active} onChange={(v) => setF({ ...f, active: v })} label={t('Đang dùng')} />
          <span>{t('Đang dùng')}</span>
        </label>
      </div>
    </Modal>
  );
}
