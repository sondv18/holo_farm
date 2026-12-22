// SPDX-License-Identifier: GPL-3.0-or-later
// Phần chung: phương thức thanh toán, ca thu tiền và đối soát, khoảng ngày báo cáo, nhật ký thao tác.
import { z } from 'zod';

const str = (max: number) => z.string().trim().max(max);
const money = z.coerce.number().int().min(0).max(100_000_000_000);

export const PAY_METHODS = ['cash', 'transfer', 'qr', 'card'] as const;
export type PayMethod = (typeof PAY_METHODS)[number];
export const PAY_METHOD_LABELS: Record<PayMethod, string> = { cash: 'Tiền mặt', transfer: 'Chuyển khoản', qr: 'Quét QR', card: 'Thẻ' };

// ---------- ca thu tiền & đối soát
export const OpenShiftInput = z.object({ openingCash: money.default(0), note: str(200).default('') });
export const CloseShiftInput = z.object({ countedCash: money, note: str(300).default('') });
export interface ShiftSummaryDto {
  cashIn: number;
  cashRefund: number;
  supplierCash: number; // trả nợ nhà cung cấp bằng tiền mặt trong ca
  transfer: number;
  qr: number;
  card: number;
  receipts: number; // số khoản thu trong ca
  refunds: number; // số khoản hoàn trong ca
  deliveries: number; // số phiếu xuất bán trong ca
  expectedCash: number;
}
export interface ShiftDto {
  id: string;
  code: string;
  status: 'open' | 'closed';
  openingCash: number;
  countedCash: number | null;
  expectedCash: number | null;
  diff: number | null;
  note: string;
  openedBy: string;
  openedAt: number;
  closedBy: string | null;
  closedAt: number | null;
  summary: ShiftSummaryDto;
}

export const RangeQuery = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) });

export const AuditQuery = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  kind: z.enum(['all', 'cancel', 'discount', 'payment', 'refund', 'edit', 'stock', 'farm']).default('all'),
  limit: z.coerce.number().int().min(1).max(5000).default(500),
});
export interface AuditRowDto {
  id: string;
  action: string;
  entityType: string | null;
  entityId: string | null;
  user: string;
  reason: string;
  detail: string;
  createdAt: number;
}

/** Tên thao tác trong nhật ký (cả màn hình và file Excel). */
export const AUDIT_LABELS: Record<string, string> = {
  'so.cancel': 'Hủy đơn bán',
  'batch.cancel': 'Hủy lứa',
  'so.discount': 'Giảm giá đơn bán',
  'so.payment': 'Thu tiền đơn bán',
  'so.deliver': 'Xuất bán',
  'so.refund': 'Hoàn tiền',
  'supplier.payment': 'Trả nợ nhà cung cấp',
  'so.edit': 'Sửa đơn bán',
  'batch.edit': 'Sửa lứa',
  'item.update': 'Sửa vật tư / sản phẩm',
  'breed.update': 'Sửa giống và định mức',
  'stock.in': 'Nhập kho',
  'stock.scrap': 'Hủy hàng',
  'stock.count': 'Kiểm kê',
  'log.over_norm': 'Dùng vượt định mức',
  'log.void': 'Hủy dòng nhật ký',
  'log.loss': 'Ghi hao hụt',
  'log.incident': 'Sự cố nặng',
  'batch.create': 'Mở lứa',
  'batch.over_capacity': 'Mở lứa vượt sức chứa',
  'batch.close': 'Quyết toán lứa',
  'harvest.create': 'Thu hoạch',
  'harvest.withdrawal': 'Thu hoạch trong thời gian ngưng thuốc',
  'task.skip': 'Bỏ qua công việc',
  'overhead.allocate': 'Phân bổ chi phí chung',
  'overhead.unallocate': 'Hủy phân bổ chi phí chung',
};
export const AUDIT_KIND_LABELS: Record<z.infer<typeof AuditQuery>['kind'], string> = {
  all: 'Tất cả',
  cancel: 'Hủy đơn / hủy lứa / hủy nhật ký',
  discount: 'Giảm giá',
  payment: 'Thu tiền / xuất bán / trả nợ',
  refund: 'Hoàn tiền',
  edit: 'Sửa đơn, lứa, danh mục',
  stock: 'Kho',
  farm: 'Lứa nuôi trồng',
};
