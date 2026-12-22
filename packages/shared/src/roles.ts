// SPDX-License-Identifier: GPL-3.0-or-later
// Vai trò và quyền trong trang trại (docs/02-dac-ta.md mục B).

export type SystemRole = 'owner' | 'manager' | 'tech' | 'storekeeper' | 'worker' | 'sales' | 'accountant';
export const SYSTEM_ROLES: SystemRole[] = ['owner', 'manager', 'tech', 'storekeeper', 'worker', 'sales', 'accountant'];

export const ROLE_LABELS: Record<SystemRole, string> = {
  owner: 'Chủ trại',
  manager: 'Quản lý',
  tech: 'Kỹ thuật',
  storekeeper: 'Thủ kho',
  worker: 'Công nhân',
  sales: 'Kinh doanh / thu ngân',
  accountant: 'Kế toán',
};

/** Quyền trong trang trại. Giao diện ẩn/hiện theo quyền; máy chủ luôn kiểm lại. */
export type Permission =
  | 'catalog.manage' // vật tư, sản phẩm, khu / chuồng / ruộng, giống và định mức
  | 'batch.view' // xem lứa, nhật ký, lịch công việc
  | 'batch.manage' // mở, quyết toán, hủy lứa
  | 'batch.log' // ghi nhật ký lứa: thức ăn, vật tư, nước, công, tăng trưởng, hao hụt, sự cố, chăm sóc
  | 'log.void' // hủy dòng nhật ký đã ghi (có lý do)
  | 'harvest.record' // ghi thu hoạch, phân loại sản lượng
  | 'harvest.override' // thu hoạch khi còn trong thời gian ngưng thuốc (có lý do)
  | 'task.manage' // lập lịch công việc
  | 'task.do' // đánh dấu xong / bỏ qua việc
  | 'stock.manage' // nhập kho theo lô, hủy, kiểm kê
  | 'cost.view' // giá thành, chi phí, lãi
  | 'cost.manage' // chi phí chung và phân bổ
  | 'supplier.pay' // trả nợ nhà cung cấp
  | 'order.view' // xem đơn bán
  | 'order.create' // lập đơn bán
  | 'order.edit' // sửa đơn (có lý do)
  | 'order.cancel' // hủy đơn
  | 'order.price' // đổi đơn giá, giảm giá
  | 'order.deliver' // xuất bán, giao hàng
  | 'payment.process' // thu tiền đơn bán
  | 'payment.refund' // hoàn tiền
  | 'report.view' // báo cáo, tổng quan
  | 'settings.manage' // cài đặt trang trại
  | 'users.manage' // tài khoản đăng nhập
  | 'shift.manage' // mở / đóng ca thu tiền, đối soát
  | 'audit.view'; // nhật ký sửa / hủy / giảm giá / hoàn tiền

const ALL: Permission[] = [
  'catalog.manage',
  'batch.view',
  'batch.manage',
  'batch.log',
  'log.void',
  'harvest.record',
  'harvest.override',
  'task.manage',
  'task.do',
  'stock.manage',
  'cost.view',
  'cost.manage',
  'supplier.pay',
  'order.view',
  'order.create',
  'order.edit',
  'order.cancel',
  'order.price',
  'order.deliver',
  'payment.process',
  'payment.refund',
  'report.view',
  'settings.manage',
  'users.manage',
  'shift.manage',
  'audit.view',
];

const MATRIX: Record<SystemRole, Permission[]> = {
  owner: ALL,
  manager: ALL.filter((p) => p !== 'settings.manage' && p !== 'users.manage'),
  tech: ['catalog.manage', 'batch.view', 'batch.manage', 'batch.log', 'log.void', 'harvest.record', 'harvest.override', 'task.manage', 'task.do', 'cost.view'],
  storekeeper: ['batch.view', 'batch.log', 'harvest.record', 'task.do', 'stock.manage', 'order.view', 'order.deliver'],
  worker: ['batch.view', 'batch.log', 'task.do'],
  sales: ['batch.view', 'order.view', 'order.create', 'order.edit', 'order.cancel', 'order.price', 'order.deliver', 'payment.process', 'shift.manage'],
  accountant: ['batch.view', 'cost.view', 'cost.manage', 'supplier.pay', 'order.view', 'payment.process', 'payment.refund', 'report.view', 'shift.manage', 'audit.view'],
};

export function roleCan(role: SystemRole, p: Permission): boolean {
  return MATRIX[role]?.includes(p) ?? false;
}

export function permissionsOf(role: SystemRole): Permission[] {
  return [...(MATRIX[role] ?? [])];
}

export const isOwner = (r: SystemRole) => r === 'owner';
