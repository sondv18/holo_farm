// SPDX-License-Identifier: GPL-3.0-or-later
// Truy xuất lứa: nhập mã lứa, mã thu hoạch, mã lô, mã phiếu xuất hoặc số lô nhà cung cấp →
// truy ngược tới con giống / thức ăn / thuốc theo lô và nhà cung cấp, truy xuôi tới khách hàng đã nhận.
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowDownRight, ArrowUpLeft, Search, Truck } from 'lucide-react';
import type { TraceDto } from '@farm/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtMilli, fmtDay } from '../lib/format.ts';
import { Badge, Button, Card, Empty, Input, Loading, PageHeader } from '../components/ui.tsx';
import { BatchBadge, CatBadge, SevBadge } from '../components/farm.tsx';

export default function Trace() {
  const [sp, setSp] = useSearchParams();
  const code = sp.get('code') ?? '';
  const [text, setText] = useState(code);
  const q = useQuery({ queryKey: ['trace', code], queryFn: () => api.get<TraceDto>(`/trace?code=${encodeURIComponent(code)}`), enabled: !!code });
  return (
    <div className="space-y-4">
      <PageHeader title={t('Truy xuất lứa')} subtitle={t('Sản phẩm này từ lứa nào, đã dùng giống, thức ăn, thuốc nào của nhà cung cấp nào, đã bán cho khách nào')} />
      <form
        className="flex max-w-xl gap-2"
        data-tour="trace-search"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) setSp({ code: text.trim() });
        }}
      >
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input className="pl-9" autoFocus placeholder={t('Mã lứa, mã thu hoạch, mã lô, mã phiếu xuất, số lô nhà cung cấp')} value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <Button type="submit">{t('Truy xuất')}</Button>
      </form>
      {!code ? null : q.isLoading ? (
        <Loading />
      ) : !q.data?.batches.length ? (
        <Empty title={t('Không tìm thấy lứa nào khớp')} />
      ) : (
        q.data.batches.map((b) => (
          <Card
            key={b.batchId}
            tour="trace-result"
            title={
              <span className="flex flex-wrap items-center gap-2">
                <Link to={`/batches/${b.batchId}`} className="text-brand-700 hover:underline">
                  {b.batchCode}
                </Link>
                · {b.breedName} · {b.areaName} <BatchBadge s={b.status} />
              </span>
            }
            actions={<span className="text-sm text-slate-500">{t('Bắt đầu')} {fmtDateTime(b.startAt)}</span>}
          >
            <div className="grid gap-4 lg:grid-cols-2">
              <div>
                <div className="mb-1 flex items-center gap-1 text-sm font-semibold text-slate-600">
                  <ArrowUpLeft size={16} /> {t('Đầu vào theo lô')}
                </div>
                <ul className="space-y-1 text-sm">
                  {b.inputs.map((x) => (
                    <li key={x.lotId} className="flex flex-wrap items-center gap-2">
                      <Link to={`/trace?code=${encodeURIComponent(x.lotCode)}`} className="font-medium text-brand-700 hover:underline">
                        {x.lotCode}
                      </Link>
                      <span>{x.itemName}</span>
                      <CatBadge c={x.category} />
                      <span className="tabular-nums text-slate-600">
                        {fmtMilli(x.qtyMilli)} {x.unit}
                      </span>
                      <span className="text-xs text-slate-500">
                        {x.supplier}
                        {x.supplierLot ? ` · ${t('lô NCC')} ${x.supplierLot}` : ''}
                        {x.expiresAt ? ` · ${t('HSD')} ${fmtDay(x.expiresAt)}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
                {b.treatments.length > 0 && (
                  <>
                    <div className="mb-1 mt-3 text-sm font-semibold text-slate-600">{t('Thuốc đã dùng')}</div>
                    <ul className="space-y-1 text-sm">
                      {b.treatments.map((x, i) => (
                        <li key={i}>
                          {fmtDateTime(x.at)} · {x.itemName} · {fmtMilli(x.qtyMilli)} {x.unit}
                          {x.withdrawalDays > 0 && <Badge color="violet" className="ml-2">{t('ngưng {n} ngày', { n: x.withdrawalDays })}</Badge>}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {b.incidents.length > 0 && (
                  <>
                    <div className="mb-1 mt-3 text-sm font-semibold text-slate-600">{t('Sự cố')}</div>
                    <ul className="space-y-1 text-sm">
                      {b.incidents.map((x, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <SevBadge s={x.severity} /> {fmtDateTime(x.at)} · {x.text}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
              <div>
                <div className="mb-1 flex items-center gap-1 text-sm font-semibold text-slate-600">
                  <ArrowDownRight size={16} /> {t('Thu hoạch và nơi nhận')}
                </div>
                {!b.outputs.length && <p className="text-sm text-slate-500">{t('Chưa thu hoạch')}</p>}
                {b.outputs.map((o) => (
                  <div key={o.lotId} className="mb-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{o.harvestCode}</span>
                      <Link to={`/trace?code=${encodeURIComponent(o.lotCode)}`} className="text-brand-700 hover:underline">
                        {o.lotCode}
                      </Link>
                      <span>{o.itemName}</span>
                      {o.grade && <Badge>{o.grade}</Badge>}
                      <span className="tabular-nums text-slate-600">
                        {fmtMilli(o.qtyMilli)} {o.unit}
                      </span>
                      <span className="text-xs text-slate-500">{fmtDateTime(o.at)}</span>
                    </div>
                    {o.deliveries.map((d) => (
                      <div key={d.deliveryCode} className="ml-4 flex items-center gap-1 text-xs text-emerald-700">
                        <Truck size={14} /> {d.deliveryCode} · {d.soCode} · {d.customerName} · {fmtMilli(d.qtyMilli)} {o.unit} · {fmtDateTime(d.at)}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </Card>
        ))
      )}
    </div>
  );
}
