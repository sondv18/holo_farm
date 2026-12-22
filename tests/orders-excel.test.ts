// SPDX-License-Identifier: GPL-3.0-or-later
// Excel đơn hàng hằng ngày: tùy chọn ở Cài đặt > Dữ liệu (cạnh sao lưu), mặc định bật, giữ 5 bản gần nhất.
// Múi giờ trại đặt cố định (Asia/Ho_Chi_Minh) nên kết quả như nhau khi chạy TZ=UTC hay TZ=Asia/Ho_Chi_Minh.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../apps/server/src/core/context.ts';
import type { ItemDto, SoDto } from '../packages/shared/src/index.ts';
import { exportOrdersExcel, ordersExcelDir, runDailyOrdersExcel } from '../apps/server/src/app/ordersExcel.ts';
import { Client, makeApp, setupOwner } from './helpers.ts';

// exceljs là phụ thuộc của apps/server, nạp từ đó để đọc lại file đã xuất.
const ExcelJS = createRequire(new URL('../apps/server/package.json', import.meta.url))('exceljs') as typeof import('exceljs');
const DAY = 86_400_000;
// 10:00 ngày 14/12/2026 giờ Việt Nam
const T0 = Date.UTC(2026, 11, 14, 3, 0, 0);
let seq = 0;
const key = () => `x${++seq}-${Math.random().toString(36).slice(2)}`;

let app: FastifyInstance;
let ctx: AppContext;
let c: Client;
let dir: string;
let now = T0;
const nextDay = () => {
  now += DAY;
  ctx.db.run('UPDATE sessions SET last_seen_at = ?, expires_at = ?', now, now + 30 * DAY); // phiên thử không hết hạn khi tua ngày
};

beforeEach(async () => {
  ({ app, ctx } = await makeApp());
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fa-xl-'));
  ctx.opts.dataDir = dir;
  now = T0;
  ctx.opts.now = () => (now += 1000);
  c = await setupOwner(app);
  await c.ok('PUT', '/shop', { name: 'Trại thử', timezone: 'Asia/Ho_Chi_Minh' });
});
afterEach(async () => {
  await app.close();
  fs.rmSync(dir, { recursive: true, force: true });
});

/** Một đơn bán 30 kg rau @ 20.000, thu 600.000 tiền mặt, xuất 30 kg từ lô tồn đầu; một đơn khác bị hủy có lý do. */
async function sellOne() {
  const veg = await c.ok<ItemDto>('POST', '/items', { code: 'RAU', name: 'Cải ngọt', kind: 'product', category: 'produce', unit: 'kg', stdCost: 8000, salePrice: 20000 });
  await c.ok('POST', '/lots', { clientKey: key(), itemId: veg.id, qtyMilli: 100_000, unitCost: 8000, source: 'opening' });
  const so = await c.ok<SoDto>('POST', '/sales-orders', { clientKey: key(), customerName: 'Thương lái X', customerPhone: '0900000001', dueAt: now + DAY, lines: [{ itemId: veg.id, qtyMilli: 30_000 }] });
  await c.ok('POST', `/sales-orders/${so.id}/confirm`);
  await c.ok('POST', `/sales-orders/${so.id}/deliver`, { clientKey: key(), lines: [{ lineId: so.lines[0]!.id, qtyMilli: 30_000 }] });
  await c.ok('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), kind: 'payment', method: 'cash', amount: 600_000 });
  const bad = await c.ok<SoDto>('POST', '/sales-orders', { clientKey: key(), customerName: 'Khách lẻ Y', dueAt: now + DAY, lines: [{ itemId: veg.id, qtyMilli: 5000 }] });
  await c.ok('POST', `/sales-orders/${bad.id}/cancel`, { reason: 'Khách đổi ý' });
  return so;
}

describe('Excel đơn hàng hằng ngày', () => {
  it('mặc định bật; hôm nay chưa xuất, qua ngày thì xuất đúng 1 file có đơn bán, dòng hàng, phiếu xuất theo lô; chạy lại không xuất trùng', async () => {
    expect((await c.ok<{ enabled: boolean }>('GET', '/backups/orders-excel')).enabled).toBe(true);
    const so = await sellOne();
    expect(await runDailyOrdersExcel(ctx)).toEqual([]); // ngày đang làm việc chưa xuất
    nextDay();
    expect(await runDailyOrdersExcel(ctx)).toEqual(['DonHang_2026-12-14.xlsx']);
    expect(await runDailyOrdersExcel(ctx)).toEqual([]);

    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(ordersExcelDir(ctx), 'DonHang_2026-12-14.xlsx'));
    const orders = wb.getWorksheet('Đơn bán')!;
    expect(orders.rowCount).toBe(3); // tiêu đề + 2 đơn (cả đơn đã hủy)
    const r = orders.getRow(2);
    expect(r.getCell(1).value).toBe(so.code);
    expect(r.getCell(2).value).toMatch(/^10:00 14\/12\/2026$/);
    expect(r.getCell(9).value).toBe(600_000); // Tổng tiền
    expect(r.getCell(10).value).toBe(600_000); // Đã thu
    expect(r.getCell(11).value).toBe(0); // Còn nợ
    expect(orders.getRow(3).getCell(3).value).toBe('Đã hủy');
    expect(orders.getRow(3).getCell(12).value).toBe('Khách đổi ý');
    expect(orders.getColumn(9).numFmt).toBe('#,##0');
    const lines = wb.getWorksheet('Dòng hàng')!;
    expect(lines.rowCount).toBe(3);
    expect(lines.getRow(2).getCell(2).value).toBe('Cải ngọt');
    expect(lines.getRow(2).getCell(5).value).toBe(30);
    expect(lines.getRow(2).getCell(7).value).toBe(600_000);
    const del = wb.getWorksheet('Phiếu xuất theo lô')!;
    expect(del.rowCount).toBe(2);
    expect(del.getRow(2).getCell(1).value).toMatch(/^PX/);
    expect(del.getRow(2).getCell(9).value).toBe(30);
    expect(del.getRow(2).getCell(11).value).toBe(600_000); // doanh thu
    expect(del.getRow(2).getCell(12).value).toBe(240_000); // giá vốn 30 × 8.000
  });

  it('API liệt kê và tải về; nhân viên không có quyền; tên file lạ bị chặn', async () => {
    await sellOne();
    nextDay();
    await runDailyOrdersExcel(ctx);
    const list = await c.ok<{ enabled: boolean; keep: number; items: { name: string }[] }>('GET', '/backups/orders-excel');
    expect(list.keep).toBe(5);
    expect(list.items.map((f) => f.name)).toEqual(['DonHang_2026-12-14.xlsx']);
    const dl = await c.req('GET', '/backups/orders-excel/DonHang_2026-12-14.xlsx/download');
    expect(dl.statusCode).toBe(200);
    expect(dl.headers['content-type']).toContain('spreadsheetml');
    expect((await c.req('GET', '/backups/orders-excel/..%2Ffa.db/download')).statusCode).toBe(422);
    // Mật khẩu chỉ dùng trong test (cơ sở dữ liệu tạm trong bộ nhớ)
    const password = `kd-${Math.random().toString(36).slice(2)}`;
    await c.ok('POST', '/users', { username: 'kinhdoanh', fullName: 'Kinh doanh', role: 'sales', password });
    const sales = new Client(app);
    await sales.login('kinhdoanh', password);
    expect((await sales.req('GET', '/backups/orders-excel')).statusCode).toBe(403);
    expect((await sales.req('PUT', '/backups/orders-excel', { enabled: false })).statusCode).toBe(403);
    expect((await sales.req('GET', '/backups/orders-excel/DonHang_2026-12-14.xlsx/download')).statusCode).toBe(403);
  });

  it('giữ 5 bản gần nhất, không xóa file khác trong thư mục', async () => {
    await sellOne();
    const xl = ordersExcelDir(ctx);
    for (let d = 1; d <= 6; d++) fs.writeFileSync(path.join(xl, `DonHang_2026-12-0${d}.xlsx`), 'x');
    fs.writeFileSync(path.join(xl, 'ghi-chu.txt'), 'không phải file Excel đơn, không được xóa');
    expect(await exportOrdersExcel(ctx, '2026-12-14')).toBe('DonHang_2026-12-14.xlsx');
    const kept = fs.readdirSync(xl).filter((f) => f.startsWith('DonHang_')).sort();
    expect(kept).toEqual(['DonHang_2026-12-03.xlsx', 'DonHang_2026-12-04.xlsx', 'DonHang_2026-12-05.xlsx', 'DonHang_2026-12-06.xlsx', 'DonHang_2026-12-14.xlsx']);
    expect(fs.existsSync(path.join(xl, 'ghi-chu.txt'))).toBe(true);
  });

  it('máy tắt nhiều ngày thì xuất bù tối đa 5 ngày gần nhất, ngày không có đơn không tạo file', async () => {
    await sellOne();
    for (let i = 0; i < 3; i++) nextDay();
    expect(await runDailyOrdersExcel(ctx)).toEqual(['DonHang_2026-12-14.xlsx']); // 15, 16 không có đơn
    expect(await exportOrdersExcel(ctx, '2026-12-15')).toBeNull();
  });

  it('tắt tùy chọn thì không xuất', async () => {
    expect((await c.ok<{ enabled: boolean }>('PUT', '/backups/orders-excel', { enabled: false })).enabled).toBe(false);
    expect((await c.ok<{ enabled: boolean }>('GET', '/backups/orders-excel')).enabled).toBe(false);
    await sellOne();
    nextDay();
    expect(await runDailyOrdersExcel(ctx)).toEqual([]);
    expect(fs.readdirSync(ordersExcelDir(ctx))).toEqual([]);
  });
});
