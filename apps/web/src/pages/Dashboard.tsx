// SPDX-License-Identifier: GPL-3.0-or-later
// Tổng quan trang trại: lứa đang nuôi trồng, việc hôm nay / quá hạn, vật tư dưới mức tối thiểu, lô sắp hết hạn,
// lứa đang trong thời gian ngưng thuốc, sự cố gần đây, phải thu / phải trả.
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ROLE_LABELS, type FarmTodayDto, type ShopDto } from '@farm/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtDateTime, fmtMilli, fmtNum, fmtVnd } from '../lib/format.ts';
import { useApp } from '../lib/store.ts';
import { Badge, Card, Empty, Loading, PageHeader } from '../components/ui.tsx';
import { SevBadge, Stat } from '../components/farm.tsx';
import { OnboardingChecklist } from '../onboarding/index.ts';

export default function Dashboard() {
  const me = useApp((s) => s.me)!;
  const can = useApp((s) => s.can);
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const q = useQuery({ queryKey: ['dashboard'], queryFn: () => api.get<FarmTodayDto>('/dashboard'), refetchInterval: 30_000 });
  const d = q.data;
  return (
    <div className="space-y-4">
      <PageHeader title={shop.data?.name ?? 'HOLO Farm'} subtitle={`${me.fullName} · ${t(ROLE_LABELS[me.role])}`} />
      <OnboardingChecklist />
      {!d ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-tour="dash-stats">
            <Stat label={t('Lứa đang nuôi trồng')} value={fmtNum(d.activeBatches)} hint={`${t('{n} con', { n: fmtNum(d.heads) })} · ${fmtNum(d.cropM2)} m²`} />
            <Stat
              label={t('Việc hôm nay · quá hạn')}
              value={`${fmtNum(d.tasksToday)} · ${fmtNum(d.tasksOverdue)}`}
              tone={d.tasksOverdue ? 'text-red-600' : undefined}
              hint={
                <Link to="/tasks" className="text-brand-700 hover:underline">
                  {t('Lịch công việc')}
                </Link>
              }
            />
            <Stat
              label={t('Vật tư dưới mức · lô sắp hết hạn')}
              value={`${fmtNum(d.lowItems)} · ${fmtNum(d.expiringLots)}`}
              tone={d.lowItems || d.expiringLots ? 'text-amber-600' : undefined}
              hint={
                <Link to="/items" className="text-brand-700 hover:underline">
                  {t('Vật tư & kho')}
                </Link>
              }
            />
            {can('cost.view') || can('order.view') ? (
              <Stat label={t('Phải thu · phải trả')} value={fmtVnd(d.receivable)} hint={`${t('Nợ nhà cung cấp')} ${fmtVnd(d.payable)} · ${t('{n} đơn chưa xong', { n: d.soOpen })}`} />
            ) : (
              <Stat label={t('Đơn bán chưa xong')} value={fmtNum(d.soOpen)} />
            )}
          </div>
          {d.withdrawal.length > 0 && (
            <Card title={t('Lứa đang trong thời gian ngưng thuốc')} tour="dash-withdrawal">
              <ul className="space-y-1 text-sm">
                {d.withdrawal.map((w) => (
                  <li key={w.id}>
                    <Link to={`/batches/${w.id}`} className="flex justify-between gap-3 rounded px-1 py-1 hover:bg-slate-50">
                      <span>
                        {w.code} · {w.breedName} <Badge color="violet">{w.itemName}</Badge>
                      </span>
                      <span className="text-violet-700">{t('tới {d}', { d: fmtDateTime(w.until) })}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          <div className="grid items-start gap-4 lg:grid-cols-2" data-tour="dash-lists">
            <Card
              title={t('Việc cần làm')}
              actions={
                <Link to="/tasks" className="text-sm text-brand-700 hover:underline">
                  {t('Xem tất cả')}
                </Link>
              }
            >
              {d.dueTasks.length === 0 ? (
                <Empty title={t('Không có việc tới hạn')} />
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.dueTasks.map((x) => (
                    <li key={x.id} className="flex justify-between gap-3 px-1 py-1">
                      <span className="min-w-0 truncate">
                        <span className={x.overdue ? 'text-red-600' : 'text-slate-500'}>{fmtDateTime(x.dueAt)}</span> · {x.title}
                      </span>
                      {x.batchId && (
                        <Link to={`/batches/${x.batchId}`} className="shrink-0 text-brand-700 hover:underline">
                          {x.batchCode}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card
              title={t('Lứa đang nuôi trồng')}
              actions={
                <Link to="/batches" className="text-sm text-brand-700 hover:underline">
                  {t('Xem tất cả')}
                </Link>
              }
            >
              {d.batches.length === 0 ? (
                <Empty title={t('Chưa có lứa nào')} />
              ) : (
                <ul className="space-y-1 text-sm">
                  {d.batches.map((b) => (
                    <li key={b.id}>
                      <Link to={`/batches/${b.id}`} className="flex justify-between gap-3 rounded px-1 py-1 hover:bg-slate-50">
                        <span className="min-w-0 truncate">
                          {b.code} · {b.breedName} · {b.areaName}
                        </span>
                        <span className="shrink-0 text-slate-600">
                          {t('ngày {n}', { n: b.ageDays })} · {fmtNum(b.currentQty)} {b.unit}
                          {b.harvestMilli > 0 && ` · ${fmtMilli(b.harvestMilli)} ${b.productUnit}`}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
          {d.incidents.length > 0 && (
            <Card title={t('Sự cố gần đây')}>
              <ul className="space-y-1 text-sm">
                {d.incidents.map((x, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <SevBadge s={x.severity} />
                    <span className="text-slate-500">{fmtDateTime(x.at)}</span>
                    <Link to={`/batches/${x.batchId}`} className="text-brand-700 hover:underline">
                      {x.batchCode}
                    </Link>
                    <span className="min-w-0 truncate">{x.text}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
