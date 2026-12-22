// SPDX-License-Identifier: GPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { countWords, normalizeSearch, permissionsOf, roleCan, translate } from './index.ts';

describe('shared', () => {
  it('chuẩn hóa tìm kiếm và đếm chữ tiếng Việt', () => {
    expect(normalizeSearch('  Đường  Phố Hà Nội ')).toBe('duong pho ha noi');
    expect(countWords('Cho heo ăn, tưới rau')).toBe(5);
  });

  it('quyền theo vai trò (đặc tả mục Phân quyền)', () => {
    expect(roleCan('owner', 'settings.manage')).toBe(true);
    expect(roleCan('manager', 'harvest.override')).toBe(true);
    expect(roleCan('manager', 'settings.manage')).toBe(false);
    expect(roleCan('worker', 'batch.log')).toBe(true);
    expect(roleCan('worker', 'log.void')).toBe(false);
    expect(roleCan('worker', 'cost.view')).toBe(false);
    expect(roleCan('tech', 'harvest.override')).toBe(true);
    expect(roleCan('storekeeper', 'stock.manage')).toBe(true);
    expect(roleCan('storekeeper', 'harvest.override')).toBe(false);
    expect(roleCan('sales', 'payment.process')).toBe(true);
    expect(roleCan('sales', 'cost.view')).toBe(false);
    expect(roleCan('accountant', 'supplier.pay')).toBe(true);
    expect(roleCan('accountant', 'batch.log')).toBe(false);
    expect(permissionsOf('worker')).toEqual(['batch.view', 'batch.log', 'task.do']);
  });

  it('dịch câu có tham số', () => {
    expect(translate('vi', 'Xin chào {name}', { name: 'An' })).toBe('Xin chào An');
  });
});
