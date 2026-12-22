// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ kiện cho checklist người mới, đọc từ API có sẵn của HOLO Farm (chỉ GET, không sửa server).
// Mỗi dữ kiện đọc riêng: lỗi/thiếu quyền => undefined (coi như chưa biết, việc đó chưa đánh dấu).
import { apiGet } from './adapter.ts';
import type { Facts, Viewer } from './types.ts';

async function safe<T>(fn: () => Promise<T>): Promise<T | undefined> {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

export async function loadFacts(v: Viewer): Promise<Facts> {
  const has = (p: string) => v.permissions.includes(p);
  const [shop, areas, breeds, batches, sos] = await Promise.all([
    safe(() => apiGet<{ phone?: string | null; address?: string | null }>('/shop')),
    has('batch.view') ? safe(() => apiGet<unknown[]>('/areas')) : undefined,
    has('batch.view') ? safe(() => apiGet<unknown[]>('/breeds')) : undefined,
    has('batch.view') ? safe(() => apiGet<unknown[]>('/batches?status=all&limit=1')) : undefined,
    has('order.view') ? safe(() => apiGet<unknown[]>('/sales-orders?status=all&limit=1')) : undefined,
  ]);
  return {
    shopInfo: shop ? !!(shop.phone?.trim() || shop.address?.trim()) : undefined,
    hasArea: Array.isArray(areas) ? areas.length > 0 : undefined,
    hasBreed: Array.isArray(breeds) ? breeds.length > 0 : undefined,
    hasBatch: Array.isArray(batches) ? batches.length > 0 : undefined,
    hasSalesOrder: Array.isArray(sos) ? sos.length > 0 : undefined,
  };
}
