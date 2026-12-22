// SPDX-License-Identifier: GPL-3.0-or-later
// Báo cáo trang trại theo kỳ: từng lứa (năng suất, hao hụt, tiêu tốn thức ăn, giá thành, doanh thu, lãi), chi phí theo loại,
// sản lượng theo phân loại, bán hàng – công nợ khách – nợ nhà cung cấp. Xuất Excel.
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { LOG_KIND_LABELS, type FarmReportDto, type LogKind } from '@farm/shared';
import { api, download, errMsg } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { fmtMilli, fmtNum, fmtVnd, todayIso } from '../lib/format.ts';
import { toast } from '../lib/store.ts';
import { Button, Card, Empty, Field, Input, Loading, PageHeader } from '../components/ui.tsx';
import { BatchBadge, L, Stat, Table, Td } from '../components/farm.tsx';

const monthStart = () => `${todayIso().slice(0, 8)}01`;

export default function Reports() {
  const [f, setF] = useState({ from: monthStart(), to: todayIso() });
  const qs = new URLSearchParams(f).toString();
  const q = useQuery({ queryKey: ['reports', qs], queryFn: () => api.get<FarmReportDto>(`/reports?${qs}`) });
  const r = q.data;
  return (
    <div className="space-y-4">
      <PageHeader
        title={t('Báo cáo')}
        actions={
          <Button size="sm" variant="outline" onClick={() => download(`/reports/export?${qs}`, `bao-cao-trang-trai_${f.from}_${f.to}.xlsx`).catch((e) => toast(errMsg(e), 'error'))} data-tour="reports-export">
            <Download size={16} /> {t('Xuất Excel')}
          </Button>
        }
      />
      <Card>
        <div className="grid max-w-md grid-cols-2 gap-2" data-tour="reports-range">
          <Field label={t('Từ ngày')}>
            <Input type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
          </Field>
          <Field label={t('Đến ngày')}>
            <Input type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          </Field>
        </div>
      </Card>
      {!r ? (
        <Loading />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-tour="reports-stats">
            <Stat label={t('Doanh thu xuất bán')} value={fmtVnd(r.sales.revenue)} hint={t('{n} phiếu xuất', { n: r.sales.deliveries })} />
            <Stat label={t('Lãi gộp')} value={fmtVnd(r.sales.profit)} tone={r.sales.profit < 0 ? 'text-red-600' : 'text-emerald-600'} hint={`${t('Giá vốn')} ${fmtVnd(r.sales.cogs)}`} />
            <Stat label={t('Chi phí các lứa')} value={fmtVnd(r.totals.cost)} hint={`${t('Hao hụt bình quân')} ${fmtNum(r.totals.lossRate)}%`} />
            <Stat label={t('Phải thu · phải trả')} value={fmtVnd(r.sales.debt)} tone={r.sales.debt ? 'text-amber-600' : undefined} hint={`${t('Nợ nhà cung cấp')} ${fmtVnd(r.payables)}`} />
          </div>
          <Card flush title={t('Hiệu quả từng lứa')} tour="reports-batches">
            {!r.batches.length ? (
              <Empty title={t('Không có lứa trong kỳ')} />
            ) : (
              <Table
                head={[t('Lứa'), t('Giống'), t('Trạng thái'), t('Số đầu'), t('Hao hụt'), t('Sản lượng'), t('Năng suất / đơn vị'), t('Thức ăn / sản phẩm'), t('Chi phí'), t('Giá thành / đơn vị'), t('Doanh thu'), t('Lãi gộp')]}
                right={[3, 4, 5, 6, 7, 8, 9, 10, 11]}
              >
                {r.batches.map((b) => (
                  <tr key={b.id}>
                    <Td className="font-medium">
                      <Link to={`/batches/${b.id}`} className="text-brand-700 hover:underline">
                        {b.code}
                      </Link>
                    </Td>
                    <Td>
                      {b.breedName}
                      <div className="text-xs text-slate-500">{b.areaName}</div>
                    </Td>
                    <Td>
                      <BatchBadge s={b.status} />
                    </Td>
                    <Td r>
                      {fmtNum(b.initialQty)} {b.unit}
                    </Td>
                    <Td r className={b.lossRate > b.lossNormRate ? 'text-red-600' : ''}>
                      {fmtNum(b.lossRate)}%<div className="text-xs text-slate-400">{t('ĐM {n}%', { n: fmtNum(b.lossNormRate) })}</div>
                    </Td>
                    <Td r>
                      {fmtMilli(b.harvestMilli)} {b.productUnit}
                    </Td>
                    <Td r className={b.yieldNormMilli && b.yieldPerUnitMilli < b.yieldNormMilli ? 'text-amber-700' : ''}>
                      {fmtMilli(b.yieldPerUnitMilli)}
                      {b.yieldNormMilli > 0 && <div className="text-xs text-slate-400">{t('ĐM {n}', { n: fmtMilli(b.yieldNormMilli) })}</div>}
                    </Td>
                    <Td r>{b.feedPerOutputMilli ? fmtMilli(b.feedPerOutputMilli) : ''}</Td>
                    <Td r>{fmtVnd(b.cost.total)}</Td>
                    <Td r>{b.cost.unitCost ? fmtVnd(b.cost.unitCost) : ''}</Td>
                    <Td r>{fmtVnd(b.cost.revenue)}</Td>
                    <Td r className={b.cost.profit < 0 ? 'text-red-600' : 'text-emerald-700'}>
                      {fmtVnd(b.cost.profit)}
                    </Td>
                  </tr>
                ))}
              </Table>
            )}
          </Card>
          <div className="grid items-start gap-4 lg:grid-cols-3">
            <Card title={t('Chi phí ghi trong kỳ theo loại')}>
              {r.costByKind.map((c) => (
                <L key={c.kind} a={c.kind === 'overhead' ? t('Chi phí chung đã phân bổ') : t(LOG_KIND_LABELS[c.kind as LogKind | 'seed'] ?? c.kind)} b={fmtVnd(c.amount)} />
              ))}
              <L a={t('Hủy hàng theo giá lô')} b={fmtVnd(r.scrapValue)} />
            </Card>
            <Card title={t('Sản lượng theo phân loại')}>
              {!r.harvestByGrade.length ? (
                <p className="text-sm text-slate-500">{t('Chưa thu hoạch trong kỳ')}</p>
              ) : (
                r.harvestByGrade.map((h, i) => <L key={i} a={`${h.itemName}${h.grade ? ` · ${h.grade}` : ''}`} b={`${fmtMilli(h.qtyMilli)} ${h.unit}`} />)
              )}
            </Card>
            <Card title={t('Bán hàng')}>
              <L a={t('Doanh thu xuất bán')} b={fmtVnd(r.sales.revenue)} />
              <L a={t('Giá vốn')} b={fmtVnd(r.sales.cogs)} />
              <L a={t('Lãi gộp')} b={fmtVnd(r.sales.profit)} big />
              <L a={t('Giảm giá')} b={fmtVnd(r.sales.discount)} />
              <L a={t('Đã thu')} b={fmtVnd(r.sales.payments)} />
              <L a={t('Đã hoàn')} b={fmtVnd(r.sales.refunds)} />
              <L a={t('Công nợ khách hàng')} b={fmtVnd(r.sales.debt)} />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
