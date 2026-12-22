// SPDX-License-Identifier: GPL-3.0-or-later
// Trang in A4 / A5 không có khung menu: phiếu xuất bán (kèm số lô, mã lứa) và sổ lứa nuôi trồng.
import { useEffect, type ReactNode } from 'react';
import { useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { LOG_KIND_LABELS, type BatchDetailDto, type DeliveryDto, type ShopDto } from '@farm/shared';
import { api } from '../lib/api.ts';
import { t } from '../lib/i18n.ts';
import { autoPrint } from '../lib/print.ts';
import { fmtDateTime, fmtMilli, fmtNum, fmtVnd } from '../lib/format.ts';
import { Loading } from '../components/ui.tsx';

function Sheet({ shop, title, code, children }: { shop?: ShopDto; title: string; code: string; children: ReactNode }) {
  return (
    <div className="mx-auto max-w-3xl bg-white p-6 text-sm text-black">
      <div className="flex justify-between border-b border-black pb-2">
        <div>
          <div className="text-base font-bold">{shop?.name}</div>
          {shop?.address && <div>{shop.address}</div>}
          {shop?.phone && <div>{shop.phone}</div>}
        </div>
        <div className="text-right">
          <div className="text-lg font-bold uppercase">{title}</div>
          <div>{code}</div>
        </div>
      </div>
      {children}
    </div>
  );
}

const th = 'border border-black px-2 py-1 text-left font-semibold';
const td = 'border border-black px-2 py-1';

export function PrintDelivery() {
  const { id = '' } = useParams();
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const q = useQuery({ queryKey: ['delivery', id], queryFn: () => api.get<DeliveryDto>(`/deliveries/${id}`) });
  useEffect(() => {
    if (q.data && shop.data) autoPrint();
  }, [q.data, shop.data]);
  const d = q.data;
  if (!d) return <Loading />;
  return (
    <Sheet shop={shop.data} title={t('Phiếu xuất bán')} code={d.code}>
      <div className="my-3 grid grid-cols-2 gap-1">
        <div>
          {t('Khách hàng')}: <b>{d.customerName}</b> {d.customerPhone}
        </div>
        <div className="text-right">
          {t('Đơn hàng')}: {d.soCode} · {fmtDateTime(d.createdAt)}
        </div>
        {d.address && (
          <div className="col-span-2">
            {t('Địa chỉ giao')}: {d.address}
          </div>
        )}
      </div>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>{t('Sản phẩm')}</th>
            <th className={th}>{t('Số lô · lứa')}</th>
            <th className={th + ' text-right'}>{t('Số lượng')}</th>
            <th className={th + ' text-right'}>{t('Đơn giá')}</th>
            <th className={th + ' text-right'}>{t('Thành tiền')}</th>
          </tr>
        </thead>
        <tbody>
          {d.lines.map((l, i) => (
            <tr key={i}>
              <td className={td}>
                {l.name}
                {l.grade ? ` · ${l.grade}` : ''}
              </td>
              <td className={td}>{l.lots.map((x) => `${x.code}${x.batchCode ? ` · ${x.batchCode}` : ''} (${fmtMilli(x.qtyMilli)})`).join(', ')}</td>
              <td className={td + ' text-right'}>
                {fmtMilli(l.qtyMilli)} {l.unit}
              </td>
              <td className={td + ' text-right'}>{fmtVnd(l.unitPrice)}</td>
              <td className={td + ' text-right'}>{fmtVnd(Math.round((l.unitPrice * l.qtyMilli) / 1000))}</td>
            </tr>
          ))}
          <tr>
            <td className={td + ' font-semibold'} colSpan={4}>
              {t('Tổng giá trị hàng giao')}
            </td>
            <td className={td + ' text-right font-semibold'}>{fmtVnd(d.amount)}</td>
          </tr>
        </tbody>
      </table>
      {d.note && <p className="mt-2">{d.note}</p>}
      <div className="mt-8 grid grid-cols-2 text-center">
        <div>
          <b>{t('Người giao')}</b>
          <div className="mt-12">{d.user}</div>
        </div>
        <div>
          <b>{t('Người nhận')}</b>
          <div className="mt-12">{d.receiver}</div>
        </div>
      </div>
      {shop.data?.receiptFooter && <p className="mt-6 text-center text-xs">{shop.data.receiptFooter}</p>}
    </Sheet>
  );
}

/** Sổ lứa: thông tin lứa, định mức, nhật ký vật tư / thuốc / sự cố, thu hoạch — để lưu hồ sơ truy xuất. */
export function PrintBatch() {
  const { id = '' } = useParams();
  const shop = useQuery({ queryKey: ['shop'], queryFn: () => api.get<ShopDto>('/shop') });
  const q = useQuery({ queryKey: ['batch', id], queryFn: () => api.get<BatchDetailDto>(`/batches/${id}`) });
  useEffect(() => {
    if (q.data && shop.data) autoPrint();
  }, [q.data, shop.data]);
  const d = q.data;
  if (!d) return <Loading />;
  const b = d.batch;
  const logs = d.logs.filter((l) => !l.voided).slice().reverse();
  return (
    <Sheet shop={shop.data} title={t('Sổ lứa nuôi trồng')} code={b.code}>
      <div className="my-3 grid grid-cols-2 gap-1">
        <div>
          {t('Giống')}: <b>{b.breedName}</b>
        </div>
        <div className="text-right">
          {t('Khu')}: {b.areaName}
        </div>
        <div>
          {t('Bắt đầu')}: {fmtDateTime(b.startAt)}
        </div>
        <div className="text-right">
          {t('Số đầu')}: <b>{fmtNum(b.initialQty)}</b> {b.unit} · {t('Đang có')}: {fmtNum(b.currentQty)}
        </div>
        <div>
          {t('Hao hụt')}: {fmtNum(b.lossRate)}%
        </div>
        <div className="text-right">
          {t('Đã thu hoạch')}: {fmtMilli(b.harvestMilli)}
        </div>
      </div>
      <h3 className="mt-3 font-semibold">{t('Nhật ký')}</h3>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>{t('Lúc')}</th>
            <th className={th}>{t('Loại')}</th>
            <th className={th}>{t('Nội dung')}</th>
            <th className={th}>{t('Lô')}</th>
            <th className={th}>{t('Người ghi')}</th>
          </tr>
        </thead>
        <tbody>
          {logs.map((l) => (
            <tr key={l.id}>
              <td className={td}>{fmtDateTime(l.at)}</td>
              <td className={td}>{t(LOG_KIND_LABELS[l.kind])}</td>
              <td className={td}>
                {l.itemName ? `${l.itemName} ${fmtMilli(l.qtyMilli)} ${l.unit}` : ''}
                {l.kind === 'loss' ? `${fmtNum(l.heads)} · ${l.reason}` : ''} {l.text}
              </td>
              <td className={td}>{l.lots.map((x) => x.lotCode).join(', ')}</td>
              <td className={td}>{l.user}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3 className="mt-3 font-semibold">{t('Thu hoạch')}</h3>
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <th className={th}>{t('Mã')}</th>
            <th className={th}>{t('Lúc')}</th>
            <th className={th}>{t('Sản phẩm')}</th>
            <th className={th + ' text-right'}>{t('Sản lượng')}</th>
            <th className={th}>{t('Lô')}</th>
          </tr>
        </thead>
        <tbody>
          {d.harvests.map((h) => (
            <tr key={h.id}>
              <td className={td}>{h.code}</td>
              <td className={td}>{fmtDateTime(h.at)}</td>
              <td className={td}>
                {h.itemName}
                {h.grade ? ` · ${h.grade}` : ''}
              </td>
              <td className={td + ' text-right'}>
                {fmtMilli(h.qtyMilli)} {h.unit}
              </td>
              <td className={td}>{h.lotCode}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {b.note && <p className="mt-2">{b.note}</p>}
    </Sheet>
  );
}
