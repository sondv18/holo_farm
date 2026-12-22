// SPDX-License-Identifier: GPL-3.0-or-later
// Nghiệp vụ trang trại: mỗi mã BR-Fxx trong docs/02-dac-ta.md mục A10 có ít nhất một kiểm thử mang tên mã.
// Thời gian dùng mốc cố định (mili-giây UTC) nên kết quả không phụ thuộc múi giờ của máy chạy test.
import { describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../apps/server/src/core/context.ts';
import type { AreaDto, BatchDetailDto, BatchDto, BreedDto, FarmReportDto, HarvestDto, ItemDto, LotDto, OverheadDto, SoDto, SupplierDebtDto, TaskDto, TraceDto } from '../packages/shared/src/index.ts';
import { Client, makeApp, setupOwner } from './helpers.ts';

let seq = 0;
const key = () => `k${++seq}-${Math.random().toString(36).slice(2)}`;
const DAY = 86_400_000;
const T0 = 1_767_225_600_000; // 2026-01-01T00:00:00Z

interface F {
  app: FastifyInstance;
  ctx: AppContext;
  c: Client;
  at: (n: number) => number; // mốc T0 + n ngày
  setDay: (n: number) => void;
  feed: ItemDto; // cám kg: 2 lô 100 kg @ 10.000 (nhập trước) + 500 kg @ 12.000
  vac: ItemDto; // vắc xin liều
  med: ItemDto; // kháng sinh gói, ngưng thuốc 7 ngày
  piglet: ItemDto; // con giống, 30 con @ 1.000.000
  meat: ItemDto; // heo hơi kg, giá định mức 50.000, giá bán 60.000
  offal: ItemDto; // phụ phẩm kg, giá bán 10.000
  barn: AreaDto; // sức chứa 20 con
  breed: BreedDto; // 1 con giống + 100 kg cám + 1 liều vắc xin / con; năng suất 100 kg / con; hao hụt 5%
  lotF1: LotDto;
  lotF2: LotDto;
}

async function makeFarm(): Promise<F> {
  const { app, ctx } = await makeApp();
  let t = T0;
  ctx.opts.now = () => (t += 1000);
  const setDay = (n: number) => {
    t = T0 + n * DAY;
    ctx.db.run('UPDATE sessions SET last_seen_at = ?, expires_at = ?', t, t + 30 * DAY); // phiên thử không hết hạn khi tua ngày
  };
  const c = await setupOwner(app);
  await c.ok('PUT', '/shop', { name: 'Trại thử', waterRate: 10000, laborRate: 30000 });
  const feed = await c.ok<ItemDto>('POST', '/items', { code: 'CAM', name: 'Cám', kind: 'material', category: 'feed', unit: 'kg', stdCost: 11000, minMilli: 50_000 });
  const vac = await c.ok<ItemDto>('POST', '/items', { code: 'VAC', name: 'Vắc xin', kind: 'material', category: 'medicine', unit: 'liều', stdCost: 5000 });
  const med = await c.ok<ItemDto>('POST', '/items', { code: 'KS', name: 'Kháng sinh', kind: 'material', category: 'medicine', unit: 'gói', stdCost: 40000, withdrawalDays: 7 });
  const piglet = await c.ok<ItemDto>('POST', '/items', { code: 'GIONG', name: 'Heo con', kind: 'material', category: 'breeding', unit: 'con', stdCost: 1_000_000 });
  const meat = await c.ok<ItemDto>('POST', '/items', { code: 'HEO', name: 'Heo hơi', kind: 'product', category: 'produce', unit: 'kg', stdCost: 50000, salePrice: 60000 });
  const offal = await c.ok<ItemDto>('POST', '/items', { code: 'PP', name: 'Phụ phẩm', kind: 'product', category: 'produce', unit: 'kg', salePrice: 10000 });
  const lotF1 = await c.ok<LotDto>('POST', '/lots', { clientKey: key(), itemId: feed.id, qtyMilli: 100_000, unitCost: 10000, supplier: 'Đại lý A', supplierLot: 'A-1' });
  const lotF2 = await c.ok<LotDto>('POST', '/lots', { clientKey: key(), itemId: feed.id, qtyMilli: 500_000, unitCost: 12000, supplier: 'Đại lý A', supplierLot: 'A-2', paidAmount: 1_000_000 });
  await c.ok('POST', '/lots', { clientKey: key(), itemId: vac.id, qtyMilli: 100_000, unitCost: 5000, supplier: 'Thú y B' });
  await c.ok('POST', '/lots', { clientKey: key(), itemId: med.id, qtyMilli: 20_000, unitCost: 40000, supplier: 'Thú y B' });
  await c.ok('POST', '/lots', { clientKey: key(), itemId: piglet.id, qtyMilli: 30_000, unitCost: 1_000_000, supplier: 'Trại giống C', supplierLot: 'G-9' });
  const barn = await c.ok<AreaDto>('POST', '/areas', { code: 'C1', name: 'Chuồng 1', kind: 'barn', areaM2: 100, capacity: 20 });
  const breed = await c.ok<BreedDto>('POST', '/breeds', {
    code: 'HEO',
    name: 'Heo thịt',
    kind: 'livestock',
    unit: 'con',
    cycleDays: 100,
    seedItemId: piglet.id,
    seedPerUnitMilli: 1000,
    productItemId: meat.id,
    yieldPerUnitMilli: 100_000,
    lossPermille: 50,
    norms: [
      { itemId: feed.id, qtyMilli: 100_000 },
      { itemId: vac.id, qtyMilli: 1000 },
    ],
    tasks: [
      { day: 0, title: 'Sát trùng chuồng' },
      { day: 7, title: 'Tiêm phòng' },
      { day: 90, title: 'Chuẩn bị xuất chuồng' },
    ],
  });
  setDay(2); // đồng hồ thử ở ngày 2: nhật ký mặc định ghi ngày 1
  return { app, ctx, c, at: (n) => T0 + n * DAY, setDay, feed, vac, med, piglet, meat, offal, barn, breed, lotF1, lotF2 };
}

async function loginAs(f: F, username: string, role: string): Promise<Client> {
  // Mật khẩu chỉ dùng trong test (cơ sở dữ liệu tạm trong bộ nhớ)
  const password = `${username}-${Math.random().toString(36).slice(2)}`;
  await f.c.ok('POST', '/users', { username, fullName: username, role, password });
  const cl = new Client(f.app);
  await cl.login(username, password);
  return cl;
}

const open = (f: F, qty = 10, extra: Record<string, unknown> = {}) => f.c.ok<BatchDto>('POST', '/batches', { clientKey: key(), breedId: f.breed.id, areaId: f.barn.id, startAt: f.at(0), qty, ...extra });
const log = (f: F, b: BatchDto, body: Record<string, unknown>) => f.c.req('POST', `/batches/${b.id}/logs`, { clientKey: key(), at: f.at(1), ...body });
const detail = (f: F, b: BatchDto) => f.c.ok<BatchDetailDto>('GET', `/batches/${b.id}`);
const reap = (f: F, b: BatchDto, body: Record<string, unknown>) => f.c.req('POST', `/batches/${b.id}/harvests`, { clientKey: key(), itemId: f.meat.id, at: f.at(95), ...body });

async function withStock(f: F) {
  const b = await open(f, 10);
  f.setDay(96);
  await reap(f, b, { grade: 'Loại 1', qtyMilli: 600_000, heads: 6 });
  await reap(f, b, { grade: 'Loại 2', qtyMilli: 300_000, heads: 4 });
  return b;
}
const newSo = (f: F, lines: Record<string, unknown>[], extra: Record<string, unknown> = {}) =>
  f.c.req('POST', '/sales-orders', { clientKey: key(), customerName: 'Thương lái X', dueAt: f.at(97), lines, ...extra });


describe('Danh mục, kho theo lô', () => {
  it('BR-F01 mã không trùng; định mức chỉ gồm vật tư; sản phẩm thu hoạch phải là sản phẩm', async () => {
    const f = await makeFarm();
    expect((await f.c.req('POST', '/items', { code: 'cam', name: 'Trùng', kind: 'material', unit: 'kg' })).statusCode).toBe(409);
    expect((await f.c.req('POST', '/areas', { code: 'c1', name: 'Trùng' })).statusCode).toBe(409);
    const bad = await f.c.req('PUT', `/breeds/${f.breed.id}`, { ...f.breed, seedItemId: f.piglet.id, productItemId: f.meat.id, norms: [{ itemId: f.meat.id, qtyMilli: 1000 }], tasks: [] });
    expect(bad.statusCode).toBe(422);
    const bad2 = await f.c.req('PUT', `/breeds/${f.breed.id}`, { ...f.breed, productItemId: f.feed.id, norms: [], tasks: [] });
    expect(bad2.statusCode).toBe(422);
    const items = await f.c.ok<ItemDto[]>('GET', '/items?kind=material');
    const feed = items.find((i) => i.id === f.feed.id)!;
    expect(feed.stockMilli).toBe(600_000);
    expect(feed.value).toBe(100 * 10000 + 500 * 12000);
  });

  it('BR-F03 không lô nào âm; BR-F05 hủy / kiểm kê bắt buộc lý do', async () => {
    const f = await makeFarm();
    expect((await f.c.req('POST', `/lots/${f.lotF1.id}/adjust`, { clientKey: key(), kind: 'scrap', qtyMilli: 5000, reason: '' })).statusCode).toBe(422);
    expect((await f.c.req('POST', `/lots/${f.lotF1.id}/adjust`, { clientKey: key(), kind: 'scrap', qtyMilli: 200_000, reason: 'Ẩm mốc' })).statusCode).toBe(409);
    const s = await f.c.ok<LotDto>('POST', `/lots/${f.lotF1.id}/adjust`, { clientKey: key(), kind: 'scrap', qtyMilli: 5000, reason: 'Ẩm mốc' });
    expect(s.qtyLeftMilli).toBe(95_000);
    const cnt = await f.c.ok<LotDto>('POST', `/lots/${f.lotF1.id}/adjust`, { clientKey: key(), kind: 'count', qtyMilli: 94_000, reason: 'Kiểm kê cuối tháng' });
    expect(cnt.qtyLeftMilli).toBe(94_000);
    const audit = await f.c.ok<{ action: string }[]>('GET', '/audit?kind=stock');
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['stock.scrap', 'stock.count']));
  });

  it('BR-F04 xuất theo lô hết hạn trước rồi nhập trước, bỏ lô đã hết hạn', async () => {
    const f = await makeFarm();
    const now = f.ctx.now();
    const near = await f.c.ok<LotDto>('POST', '/lots', { clientKey: key(), itemId: f.feed.id, qtyMilli: 20_000, unitCost: 9000, expiresAt: now + 3 * DAY });
    const b = await open(f);
    expect((await log(f, b, { kind: 'feed', itemId: f.feed.id, qtyMilli: 50_000 })).statusCode).toBe(200);
    const d = await detail(f, b);
    const feedLog = d.logs.find((l) => l.kind === 'feed')!;
    expect(feedLog.lots.map((l) => [l.lotCode, l.qtyMilli]).sort()).toEqual([
      [f.lotF1.code, 30_000],
      [near.code, 20_000],
    ]);
    expect(feedLog.amount).toBe(20 * 9000 + 30 * 10000);
    // lô hết hạn không xuất được
    f.ctx.opts.now = () => now + 5 * DAY;
    const r = await log(f, b, { kind: 'feed', itemId: f.feed.id, qtyMilli: 1000, lotId: near.id, at: now + 4 * DAY });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('LOT_EXPIRED');
  });
});

describe('Giống, định mức, mở lứa', () => {
  it('BR-F06 sửa định mức giống không đổi định mức đã chốt của lứa đang nuôi', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    expect(b.norms.find((n) => n.itemId === f.feed.id)!.requiredMilli).toBe(1_000_000);
    await f.c.ok('PUT', `/breeds/${f.breed.id}`, { ...f.breed, seedItemId: f.piglet.id, productItemId: f.meat.id, norms: [{ itemId: f.feed.id, qtyMilli: 150_000 }], tasks: [] });
    const again = (await detail(f, b)).batch;
    expect(again.norms.find((n) => n.itemId === f.feed.id)!.perUnitMilli).toBe(100_000);
    const b2 = await open(f, 5);
    expect(b2.norms.find((n) => n.itemId === f.feed.id)!.perUnitMilli).toBe(150_000);
    expect(b2.norms.some((n) => n.itemId === f.vac.id)).toBe(false);
  });

  it('BR-F07 vượt sức chứa khu thì chặn, có lý do thì vẫn mở và ghi nhật ký', async () => {
    const f = await makeFarm();
    await open(f, 15);
    const r = await f.c.req('POST', '/batches', { clientKey: key(), breedId: f.breed.id, areaId: f.barn.id, startAt: f.at(0), qty: 10 });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('AREA_FULL');
    const ok = await f.c.req('POST', '/batches', { clientKey: key(), breedId: f.breed.id, areaId: f.barn.id, startAt: f.at(0), qty: 10, reason: 'Nuôi tạm, sẽ chuyển chuồng 2' });
    expect(ok.statusCode).toBe(200);
    const audit = await f.c.ok<{ action: string }[]>('GET', '/audit?kind=farm');
    expect(audit.map((a) => a.action)).toContain('batch.over_capacity');
    const areas = await f.c.ok<AreaDto[]>('GET', '/areas');
    expect(areas.find((a) => a.id === f.barn.id)!.heads).toBe(25);
  });

  it('BR-F08 mở lứa cấp con giống theo lô, giá vào chi phí lứa; thiếu giống thì chặn', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    expect(b.cost.seed).toBe(10 * 1_000_000);
    expect(b.cost.std).toBe(10 * 1_000_000 + 10 * 100 * 11000 + 10 * 5000);
    const lots = await f.c.ok<LotDto[]>('GET', `/lots?itemId=${f.piglet.id}`);
    expect(lots[0]!.qtyLeftMilli).toBe(20_000);
    const r = await f.c.req('POST', '/batches', { clientKey: key(), breedId: f.breed.id, areaId: f.barn.id, startAt: f.at(0), qty: 25, reason: 'thử' });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('SHORTAGE');
  });

  it('BR-F09 lịch công việc sinh theo ngày tuổi; quá hạn cảnh báo; bỏ qua cần lý do', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    let d = await detail(f, b);
    expect(d.tasks.map((t) => [t.title, t.dueAt])).toEqual([
      ['Sát trùng chuồng', f.at(0)],
      ['Tiêm phòng', f.at(7)],
      ['Chuẩn bị xuất chuồng', f.at(90)],
    ]);
    f.setDay(10);
    const overdue = await f.c.ok<TaskDto[]>('GET', '/tasks?view=overdue');
    expect(overdue.map((t) => t.title)).toEqual(['Sát trùng chuồng', 'Tiêm phòng']);
    expect(overdue.every((t) => t.overdue)).toBe(true);
    expect((await f.c.req('POST', `/tasks/${overdue[0]!.id}/finish`, { status: 'skipped', note: '' })).statusCode).toBe(422);
    await f.c.ok('POST', `/tasks/${overdue[0]!.id}/finish`, { status: 'done' });
    await f.c.ok('POST', `/tasks/${overdue[1]!.id}/finish`, { status: 'skipped', note: 'Đã tiêm tại trại giống' });
    const manual = await f.c.ok<TaskDto>('POST', '/tasks', { clientKey: key(), batchId: b.id, title: 'Sửa máng nước', dueAt: f.at(11) });
    expect(manual.source).toBe('manual');
    d = await detail(f, b);
    expect(d.batch.openTasks).toBe(2);
    expect(d.batch.overdueTasks).toBe(0);
  });
});

describe('Nhật ký lứa', () => {
  it('BR-F10 thức ăn xuất theo lô; vượt định mức cần lý do; thức ăn phải là vật tư loại thức ăn', async () => {
    const f = await makeFarm();
    const b = await open(f, 1); // định mức cám 100 kg
    expect((await log(f, b, { kind: 'feed', itemId: f.vac.id, qtyMilli: 1000 })).statusCode).toBe(422);
    expect((await log(f, b, { kind: 'feed', itemId: f.feed.id, qtyMilli: 90_000 })).statusCode).toBe(200);
    const over = await log(f, b, { kind: 'feed', itemId: f.feed.id, qtyMilli: 20_000 });
    expect(over.statusCode).toBe(409);
    expect(over.json().code).toBe('OVER_NORM');
    expect((await log(f, b, { kind: 'feed', itemId: f.feed.id, qtyMilli: 20_000, reason: 'Thời tiết lạnh, heo ăn nhiều' })).statusCode).toBe(200);
    const d = await detail(f, b);
    expect(d.batch.norms.find((n) => n.itemId === f.feed.id)!.usedMilli).toBe(110_000);
    expect(d.batch.cost.feed).toBe(100 * 10000 + 10 * 12000);
    const audit = await f.c.ok<{ action: string }[]>('GET', '/audit?kind=stock');
    expect(audit.map((a) => a.action)).toContain('log.over_norm');
  });

  it('BR-F10 thức ăn đã dùng hiện theo từng loại kèm đơn vị; cùng đơn vị thì cộng tổng, khác đơn vị thì không cộng', async () => {
    const f = await makeFarm();
    const b = await open(f, 1);
    const cam2 = await f.c.ok<ItemDto>('POST', '/items', { code: 'CAM2', name: 'Cám B', kind: 'material', category: 'feed', unit: 'kg', stdCost: 9000 });
    const sua = await f.c.ok<ItemDto>('POST', '/items', { code: 'SUA', name: 'Sữa bột', kind: 'material', category: 'feed', unit: 'bao', stdCost: 300000 });
    for (const it of [cam2, sua]) await f.c.ok('POST', '/lots', { clientKey: key(), itemId: it.id, qtyMilli: 50_000, unitCost: it.stdCost });
    const why = { reason: 'Đổi khẩu phần' };
    expect((await log(f, b, { kind: 'feed', itemId: f.feed.id, qtyMilli: 30_000 })).statusCode).toBe(200);
    expect((await log(f, b, { kind: 'feed', itemId: cam2.id, qtyMilli: 20_000, ...why })).statusCode).toBe(200);
    let d = await detail(f, b);
    expect(d.batch.feedUnit).toBe('kg');
    expect(d.batch.feedMilli).toBe(50_000);
    expect(d.batch.feedItems.map((x) => [x.name, x.unit, x.qtyMilli])).toEqual([
      ['Cám', 'kg', 30_000],
      ['Cám B', 'kg', 20_000],
    ]);
    expect((await log(f, b, { kind: 'feed', itemId: sua.id, qtyMilli: 2_000, ...why })).statusCode).toBe(200);
    d = await detail(f, b);
    expect(d.batch.feedUnit).toBe('');
    expect(d.batch.feedPerOutputMilli).toBe(0);
    expect(d.batch.feedItems.find((x) => x.itemId === sua.id)).toMatchObject({ unit: 'bao', qtyMilli: 2_000 });
  });

  it('BR-F11 nước, công, chi phí khác tính tiền theo đơn giá (mặc định trong cài đặt)', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    await log(f, b, { kind: 'water', qtyMilli: 3500 });
    await log(f, b, { kind: 'water', qtyMilli: 1000, unitCost: 20000 });
    await log(f, b, { kind: 'labor', minutes: 90, category: 'Anh Ba' });
    await log(f, b, { kind: 'cost', amount: 250000, category: 'Điện' });
    expect((await log(f, b, { kind: 'cost', amount: 1000 })).statusCode).toBe(422);
    const d = await detail(f, b);
    expect(d.batch.cost.water).toBe(35000 + 20000);
    expect(d.batch.cost.labor).toBe(45000);
    expect(d.batch.cost.other).toBe(250000);
    expect(d.batch.cost.direct).toBe(10 * 1_000_000 + 55000 + 45000 + 250000);
  });

  it('BR-F12 tăng trưởng: lần cân gần nhất và ước tổng khối lượng', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    f.setDay(41);
    await log(f, b, { kind: 'growth', qtyMilli: 20_000, heads: 5, at: f.at(20) });
    await log(f, b, { kind: 'growth', qtyMilli: 35_500, heads: 5, at: f.at(40) });
    f.setDay(41);
    await log(f, b, { kind: 'loss', heads: 2, reason: 'Chết', at: f.at(41) });
    const d = await detail(f, b);
    expect(d.batch.lastWeightMilli).toBe(35_500);
    expect(d.batch.lastWeightAt).toBe(f.at(40));
    expect(d.batch.biomassMilli).toBe(35_500 * 8);
    expect(d.batch.ageDays).toBe(41);
  });

  it('BR-F13 hao hụt bắt buộc lý do, không vượt số đang có; tỷ lệ hao hụt', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    expect((await log(f, b, { kind: 'loss', heads: 1 })).statusCode).toBe(422);
    expect((await log(f, b, { kind: 'loss', heads: 11, reason: 'Dịch' })).statusCode).toBe(409);
    expect((await log(f, b, { kind: 'loss', heads: 1, reason: 'Còi, loại thải' })).statusCode).toBe(200);
    const d = await detail(f, b);
    expect(d.batch.currentQty).toBe(9);
    expect(d.batch.lossRate).toBe(10);
    expect(d.batch.lossNormRate).toBe(5);
    const audit = await f.c.ok<{ action: string; reason: string }[]>('GET', '/audit?kind=farm');
    expect(audit.find((a) => a.action === 'log.loss')!.reason).toBe('Còi, loại thải');
  });

  it('BR-F14 sự cố và chăm sóc ghi nội dung; sự cố nặng ghi nhật ký thao tác', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    expect((await log(f, b, { kind: 'care', text: '' })).statusCode).toBe(422);
    await log(f, b, { kind: 'care', text: 'Rắc vôi, vệ sinh máng' });
    await log(f, b, { kind: 'incident', severity: 'high', text: 'Mất điện quạt hút 3 giờ' });
    const d = await detail(f, b);
    expect(d.logs.map((l) => l.kind)).toEqual(expect.arrayContaining(['care', 'incident']));
    const audit = await f.c.ok<{ action: string }[]>('GET', '/audit?kind=farm');
    expect(audit.map((a) => a.action)).toContain('log.incident');
  });

  it('BR-F15 thời điểm ghi không trước ngày bắt đầu, không sau hiện tại', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    expect((await log(f, b, { kind: 'care', text: 'x', at: f.at(-1) })).statusCode).toBe(422);
    expect((await log(f, b, { kind: 'care', text: 'x', at: f.at(3) })).statusCode).toBe(422);
    expect((await log(f, b, { kind: 'care', text: 'x', at: f.at(0) })).statusCode).toBe(200);
  });

  it('BR-F16 hủy nhật ký có lý do, trả vật tư về đúng lô, dòng cũ vẫn còn; không hủy dòng cấp giống', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    await log(f, b, { kind: 'feed', itemId: f.feed.id, qtyMilli: 120_000 });
    let d = await detail(f, b);
    const fl = d.logs.find((l) => l.kind === 'feed')!;
    expect((await f.c.req('POST', `/logs/${fl.id}/void`, { reason: '' })).statusCode).toBe(422);
    await f.c.ok('POST', `/logs/${fl.id}/void`, { reason: 'Ghi nhầm lứa' });
    const lots = await f.c.ok<LotDto[]>('GET', `/lots?itemId=${f.feed.id}`);
    expect(lots.find((l) => l.id === f.lotF1.id)!.qtyLeftMilli).toBe(100_000);
    expect(lots.find((l) => l.id === f.lotF2.id)!.qtyLeftMilli).toBe(500_000);
    d = await detail(f, b);
    const voided = d.logs.find((l) => l.id === fl.id)!;
    expect(voided.voided).toBe(true);
    expect(voided.voidReason).toBe('Ghi nhầm lứa');
    expect(d.batch.cost.feed).toBe(0);
    const seed = d.logs.find((l) => l.kind === 'seed')!;
    expect((await f.c.req('POST', `/logs/${seed.id}/void`, { reason: 'x' })).statusCode).toBe(409);
    const worker = await loginAs(f, 'congnhan', 'worker');
    expect((await worker.req('POST', `/logs/${seed.id}/void`, { reason: 'x' })).statusCode).toBe(403);
  });
});

describe('Thu hoạch, quyết toán', () => {
  it('BR-F17 thu hoạch từng phần có phân loại, sinh lô gắn lứa; số con xuất không vượt số đang có', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    f.setDay(96);
    expect((await reap(f, b, { qtyMilli: 500_000, heads: 11 })).statusCode).toBe(409);
    const h1 = (await reap(f, b, { grade: 'Loại 1', qtyMilli: 600_000, heads: 6 })).json() as { harvest: HarvestDto; batch: BatchDto };
    expect(h1.harvest.lotCode).toMatch(/^LO/);
    expect(h1.batch.currentQty).toBe(4);
    const h2 = (await reap(f, b, { grade: 'Loại 2', qtyMilli: 350_000, heads: 4 })).json() as { harvest: HarvestDto; batch: BatchDto };
    expect(h2.batch.currentQty).toBe(0);
    expect(h2.batch.harvestMilli).toBe(950_000);
    expect(h2.batch.yieldPerUnitMilli).toBe(95_000);
    const lots = await f.c.ok<LotDto[]>('GET', `/lots?itemId=${f.meat.id}`);
    expect(lots.map((l) => [l.grade, l.batchCode, l.source]).sort()).toEqual([
      ['Loại 1', b.code, 'harvest'],
      ['Loại 2', b.code, 'harvest'],
    ]);
    expect((await reap(f, b, { itemId: f.feed.id, qtyMilli: 1000 })).statusCode).toBe(422);
  });

  it('BR-F18 còn trong thời gian ngưng thuốc thì chặn thu hoạch; cần quyền và lý do', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    f.setDay(90);
    await log(f, b, { kind: 'material', itemId: f.med.id, qtyMilli: 2000, at: f.at(90), text: 'Điều trị tiêu chảy' });
    f.setDay(93);
    const r = await reap(f, b, { qtyMilli: 100_000, heads: 1, at: f.at(93) });
    expect(r.statusCode).toBe(409);
    expect(r.json().code).toBe('WITHDRAWAL');
    const d = await detail(f, b);
    expect(d.batch.withdrawalUntil).toBe(f.at(97));
    const sk = await loginAs(f, 'kho', 'storekeeper');
    expect((await sk.req('POST', `/batches/${b.id}/harvests`, { clientKey: key(), itemId: f.meat.id, qtyMilli: 100_000, heads: 1, at: f.at(93), override: true, reason: 'Khách cần gấp' })).statusCode).toBe(403);
    expect((await reap(f, b, { qtyMilli: 100_000, heads: 1, at: f.at(93), override: true })).statusCode).toBe(422);
    expect((await reap(f, b, { qtyMilli: 100_000, heads: 1, at: f.at(93), override: true, reason: 'Heo bệnh nặng phải bán hủy theo hướng dẫn thú y' })).statusCode).toBe(200);
    f.setDay(98);
    expect((await reap(f, b, { qtyMilli: 100_000, heads: 1, at: f.at(98) })).statusCode).toBe(200);
    const audit = await f.c.ok<{ action: string }[]>('GET', '/audit?kind=farm');
    expect(audit.map((a) => a.action)).toContain('harvest.withdrawal');
  });

  it('BR-F19 quyết toán: chi phí trực tiếp + phân bổ chia cho lô thu hoạch theo giá trị bán; còn con cần lý do; khóa lứa', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    await log(f, b, { kind: 'feed', itemId: f.feed.id, qtyMilli: 100_000 }); // 1.000.000
    await log(f, b, { kind: 'cost', amount: 500_000, category: 'Thú y' });
    f.setDay(96);
    await reap(f, b, { qtyMilli: 900_000, heads: 9 }); // heo hơi 900 kg × 60.000
    await reap(f, b, { itemId: f.offal.id, qtyMilli: 100_000 }); // phụ phẩm 100 kg × 10.000
    expect((await f.c.req('POST', `/batches/${b.id}/close`, { clientKey: key() })).statusCode).toBe(422);
    const closed = await f.c.ok<BatchDto>('POST', `/batches/${b.id}/close`, { clientKey: key(), reason: '1 con giữ lại làm giống' });
    expect(closed.status).toBe('closed');
    const total = 10_000_000 + 1_000_000 + 500_000;
    expect(closed.cost.total).toBe(total);
    expect(closed.cost.unitCost).toBe(Math.round((total * 1000) / 900_000));
    const meatLot = (await f.c.ok<LotDto[]>('GET', `/lots?itemId=${f.meat.id}`))[0]!;
    const offalLot = (await f.c.ok<LotDto[]>('GET', `/lots?itemId=${f.offal.id}`))[0]!;
    // trọng số: 900 × 60.000 = 54.000.000 và 100 × 10.000 = 1.000.000
    expect(meatLot.unitCost).toBe(Math.round(((total * 54) / 55) / 900));
    expect(offalLot.unitCost).toBe(Math.round(((total * 1) / 55) / 100));
    expect((await log(f, b, { kind: 'care', text: 'x' })).statusCode).toBe(409);
    expect((await reap(f, b, { qtyMilli: 1000 })).statusCode).toBe(409);
    const d = await detail(f, b);
    expect(d.tasks.every((t) => t.status !== 'open')).toBe(true);
  });

  it('BR-F20 hủy lứa chỉ khi chưa thu hoạch, bắt buộc lý do', async () => {
    const f = await makeFarm();
    const b = await open(f, 5);
    expect((await f.c.req('POST', `/batches/${b.id}/cancel`, { reason: '' })).statusCode).toBe(422);
    const b2 = await open(f, 5);
    f.setDay(96);
    await reap(f, b2, { qtyMilli: 100_000, heads: 1 });
    expect((await f.c.req('POST', `/batches/${b2.id}/cancel`, { reason: 'Nhầm' })).statusCode).toBe(409);
    const c = await f.c.ok<BatchDto>('POST', `/batches/${b.id}/cancel`, { reason: 'Mở nhầm giống' });
    expect(c.status).toBe('cancelled');
    expect(c.cancelReason).toBe('Mở nhầm giống');
  });

  it('BR-F21 phân bổ chi phí chung theo số lượng × ngày; tổng đúng bằng số tiền; hủy phân bổ cần lý do', async () => {
    const f = await makeFarm();
    const b1 = await open(f, 10); // từ ngày 0
    f.setDay(10);
    const b2 = await f.c.ok<BatchDto>('POST', '/batches', { clientKey: key(), breedId: f.breed.id, areaId: f.barn.id, startAt: f.at(10), qty: 5 });
    f.setDay(30);
    const o = await f.c.ok<OverheadDto>('POST', '/overheads', { clientKey: key(), name: 'Điện chung tháng 1', amount: 1_000_001, fromAt: f.at(0), toAt: f.at(29), basis: 'unit_days' });
    const al = await f.c.ok<OverheadDto>('POST', `/overheads/${o.id}/allocate`);
    expect(al.status).toBe('allocated');
    const w1 = al.allocations.find((a) => a.batchId === b1.id)!;
    const w2 = al.allocations.find((a) => a.batchId === b2.id)!;
    expect(w1.weight).toBe(10 * 30);
    expect(w2.weight).toBe(5 * 20);
    expect(w1.amount + w2.amount).toBe(1_000_001);
    expect(w1.amount).toBe(Math.round((1_000_001 * 300) / 400));
    expect((await detail(f, b1)).batch.cost.overhead).toBe(w1.amount);
    expect((await f.c.req('POST', `/overheads/${o.id}/cancel`, { reason: '' })).statusCode).toBe(422);
    await f.c.ok('POST', `/overheads/${o.id}/cancel`, { reason: 'Nhập sai số tiền' });
    expect((await detail(f, b1)).batch.cost.overhead).toBe(0);
    // lứa đã quyết toán không nhận phân bổ
    await f.c.ok('POST', `/overheads/${o.id}/allocate`);
    await f.c.ok('POST', `/batches/${b2.id}/close`, { clientKey: key(), reason: 'Thử' });
    expect((await f.c.req('POST', `/overheads/${o.id}/cancel`, { reason: 'x' })).statusCode).toBe(409);
    const o2 = await f.c.ok<OverheadDto>('POST', '/overheads', { clientKey: key(), name: 'Khấu hao', amount: 300_000, fromAt: f.at(0), toAt: f.at(29), basis: 'equal' });
    const al2 = await f.c.ok<OverheadDto>('POST', `/overheads/${o2.id}/allocate`);
    expect(al2.allocations.map((a) => [a.batchId, a.amount])).toEqual([[b1.id, 300_000]]);
  });
});

describe('Bán hàng, công nợ, truy xuất, báo cáo', () => {
  it('BR-F22 giá bán, giảm giá cần quyền và lý do; sửa đơn bắt buộc lý do', async () => {
    const f = await makeFarm();
    const worker = await loginAs(f, 'congnhan2', 'worker');
    expect((await worker.req('POST', '/sales-orders', { clientKey: key(), customerName: 'A', dueAt: f.at(1), lines: [{ itemId: f.meat.id, qtyMilli: 1000 }] })).statusCode).toBe(403);
    expect((await newSo(f, [{ itemId: f.feed.id, qtyMilli: 1000 }])).statusCode).toBe(422);
    expect((await newSo(f, [{ itemId: f.meat.id, qtyMilli: 100_000 }], { discount: 50_000 })).statusCode).toBe(422);
    const so = (await newSo(f, [{ itemId: f.meat.id, qtyMilli: 100_500, unitPrice: 58000 }], { discount: 50_000, discountReason: 'Khách quen' })).json() as SoDto;
    expect(so.subtotal).toBe(Math.round(100.5 * 58000));
    expect(so.total).toBe(so.subtotal - 50_000);
    expect((await f.c.req('PUT', `/sales-orders/${so.id}`, { customerName: 'B', dueAt: f.at(2), lines: [{ itemId: f.meat.id, qtyMilli: 1000 }] })).statusCode).toBe(422);
  });

  it('BR-F23 xuất bán theo lô đúng phân loại, không quá số phải xuất; doanh thu tính vào lứa', async () => {
    const f = await makeFarm();
    const b = await withStock(f);
    const so = (await newSo(f, [{ itemId: f.meat.id, grade: 'Loại 2', qtyMilli: 400_000 }])).json() as SoDto;
    expect((await f.c.req('POST', `/sales-orders/${so.id}/deliver`, { clientKey: key(), lines: [{ lineId: so.lines[0]!.id, qtyMilli: 100_000 }] })).statusCode).toBe(409);
    await f.c.ok('POST', `/sales-orders/${so.id}/confirm`);
    expect((await f.c.req('POST', `/sales-orders/${so.id}/deliver`, { clientKey: key(), lines: [{ lineId: so.lines[0]!.id, qtyMilli: 500_000 }] })).statusCode).toBe(409);
    const short = await f.c.req('POST', `/sales-orders/${so.id}/deliver`, { clientKey: key(), lines: [{ lineId: so.lines[0]!.id, qtyMilli: 350_000 }] });
    expect(short.json().code).toBe('SHORTAGE');
    const r = await f.c.ok<{ so: SoDto; delivery: { code: string; lines: { lots: { batchCode: string; qtyMilli: number }[] }[] } }>('POST', `/sales-orders/${so.id}/deliver`, { clientKey: key(), lines: [{ lineId: so.lines[0]!.id, qtyMilli: 300_000 }] });
    expect(r.delivery.code).toMatch(/^PX/);
    expect(r.delivery.lines[0]!.lots).toEqual([{ code: expect.any(String), batchCode: b.code, qtyMilli: 300_000 }]);
    expect(r.so.status).toBe('confirmed');
    const d = await detail(f, b);
    expect(d.batch.cost.revenue).toBe(300 * 60000);
    expect(d.batch.cost.cogs).toBe(300 * 50000);
    expect(d.batch.cost.profit).toBe(300 * 10000);
  });

  it('BR-F24 thu không quá số phải thu; hoàn cần quyền và lý do', async () => {
    const f = await makeFarm();
    await withStock(f);
    const so = (await newSo(f, [{ itemId: f.meat.id, qtyMilli: 10_000 }])).json() as SoDto;
    expect((await f.c.req('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), method: 'cash', amount: so.total + 1 })).statusCode).toBe(409);
    await f.c.ok('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), method: 'cash', amount: 400_000 });
    const sales = await loginAs(f, 'kinhdoanh', 'sales');
    expect((await sales.req('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), kind: 'refund', method: 'cash', amount: 1000, reason: 'Thử' })).statusCode).toBe(403);
    expect((await f.c.req('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), kind: 'refund', method: 'cash', amount: 1000 })).statusCode).toBe(422);
    const after = await f.c.ok<SoDto>('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), kind: 'refund', method: 'cash', amount: 100_000, reason: 'Trả lại tiền thừa' });
    expect(after.paid).toBe(300_000);
    expect(after.due).toBe(so.total - 300_000);
  });

  it('BR-F25 hủy đơn chỉ khi chưa xuất; đã thu phải hoàn trước', async () => {
    const f = await makeFarm();
    await withStock(f);
    const so = (await newSo(f, [{ itemId: f.meat.id, qtyMilli: 10_000 }])).json() as SoDto;
    await f.c.ok('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), method: 'cash', amount: 100_000 });
    expect((await f.c.req('POST', `/sales-orders/${so.id}/cancel`, { reason: 'Khách hủy' })).statusCode).toBe(409);
    await f.c.ok('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), kind: 'refund', method: 'cash', amount: 100_000, reason: 'Khách hủy' });
    expect((await f.c.ok<SoDto>('POST', `/sales-orders/${so.id}/cancel`, { reason: 'Khách hủy' })).status).toBe('cancelled');
    const so2 = (await newSo(f, [{ itemId: f.meat.id, qtyMilli: 10_000 }])).json() as SoDto;
    await f.c.ok('POST', `/sales-orders/${so2.id}/confirm`);
    await f.c.ok('POST', `/sales-orders/${so2.id}/deliver`, { clientKey: key(), lines: [{ lineId: so2.lines[0]!.id, qtyMilli: 5000 }] });
    expect((await f.c.req('POST', `/sales-orders/${so2.id}/cancel`, { reason: 'x' })).statusCode).toBe(409);
  });

  it('BR-F26 công nợ nhà cung cấp = nhập mua − đã trả; trả không vượt số nợ', async () => {
    const f = await makeFarm();
    let debts = await f.c.ok<SupplierDebtDto[]>('GET', '/suppliers');
    const a = debts.find((d) => d.supplier === 'Đại lý A')!;
    expect(a.purchased).toBe(100 * 10000 + 500 * 12000);
    expect(a.paid).toBe(1_000_000);
    expect(a.debt).toBe(6_000_000);
    expect((await f.c.req('POST', '/supplier-payments', { clientKey: key(), supplier: 'đại lý a', amount: 6_000_001 })).statusCode).toBe(409);
    const ac = await loginAs(f, 'ketoan', 'accountant');
    await ac.ok('POST', '/supplier-payments', { clientKey: key(), supplier: 'đại lý a', amount: 2_000_000, method: 'cash' });
    debts = await f.c.ok<SupplierDebtDto[]>('GET', '/suppliers');
    expect(debts.find((d) => d.supplier === 'Đại lý A')!.debt).toBe(4_000_000);
    expect((await f.c.req('POST', '/lots', { clientKey: key(), itemId: f.feed.id, qtyMilli: 1000, unitCost: 1000, paidAmount: 2000, supplier: 'X' })).statusCode).toBe(422);
  });

  it('BR-F27 truy xuất lứa: ngược tới lô đầu vào và nhà cung cấp, xuôi tới khách đã nhận', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    await log(f, b, { kind: 'feed', itemId: f.feed.id, qtyMilli: 50_000 });
    await log(f, b, { kind: 'material', itemId: f.vac.id, qtyMilli: 10_000, text: 'Tiêm phòng' });
    await log(f, b, { kind: 'incident', severity: 'medium', text: 'Bỏ ăn' });
    f.setDay(96);
    const h = ((await reap(f, b, { grade: 'Loại 1', qtyMilli: 500_000, heads: 5 })).json() as { harvest: HarvestDto }).harvest;
    const so = (await newSo(f, [{ itemId: f.meat.id, qtyMilli: 200_000 }])).json() as SoDto;
    await f.c.ok('POST', `/sales-orders/${so.id}/confirm`);
    const dv = await f.c.ok<{ delivery: { code: string } }>('POST', `/sales-orders/${so.id}/deliver`, { clientKey: key(), lines: [{ lineId: so.lines[0]!.id, qtyMilli: 200_000 }] });
    for (const code of [b.code, h.code, h.lotCode, dv.delivery.code, 'G-9', f.lotF1.code]) {
      const t = await f.c.ok<TraceDto>('GET', `/trace?code=${encodeURIComponent(code)}`);
      expect(t.batches.map((x) => x.batchCode)).toEqual([b.code]);
    }
    const t = await f.c.ok<TraceDto>('GET', `/trace?code=${dv.delivery.code}`);
    const tb = t.batches[0]!;
    expect(tb.inputs.map((i) => [i.itemName, i.supplier, i.qtyMilli])).toEqual(
      expect.arrayContaining([
        ['Heo con', 'Trại giống C', 10_000],
        ['Cám', 'Đại lý A', 50_000],
        ['Vắc xin', 'Thú y B', 10_000],
      ]),
    );
    expect(tb.treatments.map((x) => x.itemName)).toEqual(['Vắc xin']);
    expect(tb.incidents[0]!.text).toBe('Bỏ ăn');
    expect(tb.outputs[0]!.deliveries).toEqual([expect.objectContaining({ soCode: so.code, customerName: 'Thương lái X', qtyMilli: 200_000 })]);
  });

  it('BR-F28 báo cáo năng suất, hao hụt, thức ăn, giá thành, lãi từng lứa; xuất Excel', async () => {
    const f = await makeFarm();
    const b = await open(f, 10);
    await log(f, b, { kind: 'feed', itemId: f.feed.id, qtyMilli: 100_000 });
    await log(f, b, { kind: 'loss', heads: 1, reason: 'Chết' });
    f.setDay(96);
    await reap(f, b, { qtyMilli: 900_000, heads: 9 });
    const so = (await newSo(f, [{ itemId: f.meat.id, qtyMilli: 450_000 }])).json() as SoDto;
    await f.c.ok('POST', `/sales-orders/${so.id}/confirm`);
    await f.c.ok('POST', `/sales-orders/${so.id}/deliver`, { clientKey: key(), lines: [{ lineId: so.lines[0]!.id, qtyMilli: 450_000 }] });
    await f.c.ok('POST', `/batches/${b.id}/close`, { clientKey: key() });
    const r = await f.c.ok<FarmReportDto>('GET', '/reports?from=2026-04-01&to=2026-04-30');
    const row = r.batches.find((x) => x.id === b.id)!;
    expect(row.lossRate).toBe(10);
    expect(row.harvestMilli).toBe(900_000);
    expect(row.yieldPerUnitMilli).toBe(90_000);
    expect(row.feedPerOutputMilli).toBe(Math.round((100_000 * 1000) / 900_000));
    const total = 10_000_000 + 1_000_000;
    expect(row.cost.total).toBe(total);
    const unit = Math.round((total * 1000) / 900_000);
    expect(row.cost.cogs).toBe(Math.round((450_000 * unit) / 1000));
    expect(row.cost.revenue).toBe(450 * 60000);
    expect(row.cost.profit).toBe(row.cost.revenue - row.cost.cogs);
    expect(r.harvestByGrade).toEqual([{ itemName: 'Heo hơi', unit: 'kg', grade: '', qtyMilli: 900_000 }]);
    const x = await f.c.req('GET', '/reports/export?from=2026-04-01&to=2026-04-30');
    expect(x.statusCode).toBe(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    const sk = await loginAs(f, 'kho2', 'storekeeper');
    expect((await sk.req('GET', '/reports?from=2026-04-01&to=2026-04-30')).statusCode).toBe(403);
  });
});

describe('Kiểm soát chung', () => {
  it('BR-F02 phân quyền ở máy chủ; người không xem giá thành không thấy tiền', async () => {
    const f = await makeFarm();
    const b = await open(f, 5);
    const worker = await loginAs(f, 'congnhan3', 'worker');
    expect((await worker.req('POST', '/batches', { clientKey: key(), breedId: f.breed.id, areaId: f.barn.id, startAt: f.at(0), qty: 1 })).statusCode).toBe(403);
    expect((await worker.req('POST', '/items', { code: 'Z', name: 'Z', kind: 'material', unit: 'kg' })).statusCode).toBe(403);
    expect((await worker.req('POST', `/batches/${b.id}/logs`, { clientKey: key(), at: f.at(1), kind: 'care', text: 'Cho ăn' })).statusCode).toBe(200);
    const d = await worker.ok<BatchDetailDto>('GET', `/batches/${b.id}`);
    expect(d.batch.cost.total).toBe(0);
    expect(d.logs.every((l) => l.amount === 0)).toBe(true);
    expect((await worker.req('POST', `/batches/${b.id}/harvests`, { clientKey: key(), itemId: f.meat.id, qtyMilli: 1000, at: f.at(1) })).statusCode).toBe(403);
  });

  it('BR-F29 ca thu tiền: tiền mặt dự kiến = đầu ca + thu − hoàn − trả nhà cung cấp; ghi chênh lệch', async () => {
    const f = await makeFarm();
    await withStock(f);
    await f.c.ok('POST', '/shifts/open', { openingCash: 1_000_000 });
    const so = (await newSo(f, [{ itemId: f.meat.id, qtyMilli: 10_000 }])).json() as SoDto;
    await f.c.ok('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), method: 'cash', amount: 500_000 });
    await f.c.ok('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), method: 'transfer', amount: 100_000 });
    await f.c.ok('POST', `/sales-orders/${so.id}/payments`, { clientKey: key(), kind: 'refund', method: 'cash', amount: 50_000, reason: 'Thối lại' });
    await f.c.ok('POST', '/supplier-payments', { clientKey: key(), supplier: 'Đại lý A', amount: 200_000, method: 'cash' });
    const closed = await f.c.ok<{ expectedCash: number; diff: number; summary: { transfer: number; supplierCash: number } }>('POST', '/shifts/close', { countedCash: 1_240_000, note: 'Thiếu 10 nghìn' });
    expect(closed.expectedCash).toBe(1_000_000 + 500_000 - 50_000 - 200_000);
    expect(closed.diff).toBe(-10_000);
    expect(closed.summary.transfer).toBe(100_000);
    expect(closed.summary.supplierCash).toBe(200_000);
  });

  it('BR-F30 cùng client_key không tạo trùng lứa, nhật ký, thu hoạch, đơn, khoản thu, phiếu xuất, trả nợ', async () => {
    const f = await makeFarm();
    const k1 = key();
    const body = { clientKey: k1, breedId: f.breed.id, areaId: f.barn.id, startAt: f.at(0), qty: 3 };
    const a = await f.c.ok<BatchDto>('POST', '/batches', body);
    const b = await f.c.ok<BatchDto>('POST', '/batches', body);
    expect(a.id).toBe(b.id);
    const lk = key();
    await f.c.ok('POST', `/batches/${a.id}/logs`, { clientKey: lk, at: f.at(1), kind: 'feed', itemId: f.feed.id, qtyMilli: 10_000 });
    await f.c.ok('POST', `/batches/${a.id}/logs`, { clientKey: lk, at: f.at(1), kind: 'feed', itemId: f.feed.id, qtyMilli: 10_000 });
    expect((await detail(f, a)).logs.filter((l) => l.kind === 'feed')).toHaveLength(1);
    f.setDay(96);
    const hk = key();
    await reap(f, a, { clientKey: hk, qtyMilli: 100_000, heads: 1 });
    await f.c.req('POST', `/batches/${a.id}/harvests`, { clientKey: hk, itemId: f.meat.id, at: f.at(95), qtyMilli: 100_000, heads: 1 });
    expect((await detail(f, a)).harvests).toHaveLength(1);
    const sk = key();
    const s1 = (await newSo(f, [{ itemId: f.meat.id, qtyMilli: 10_000 }], { clientKey: sk })).json() as SoDto;
    const s2 = (await newSo(f, [{ itemId: f.meat.id, qtyMilli: 10_000 }], { clientKey: sk })).json() as SoDto;
    expect(s1.id).toBe(s2.id);
    const pk = key();
    await f.c.ok('POST', `/sales-orders/${s1.id}/payments`, { clientKey: pk, method: 'cash', amount: 10_000 });
    const again = await f.c.ok<SoDto>('POST', `/sales-orders/${s1.id}/payments`, { clientKey: pk, method: 'cash', amount: 10_000 });
    expect(again.paid).toBe(10_000);
    await f.c.ok('POST', `/sales-orders/${s1.id}/confirm`);
    const dk = key();
    await f.c.ok('POST', `/sales-orders/${s1.id}/deliver`, { clientKey: dk, lines: [{ lineId: s1.lines[0]!.id, qtyMilli: 5000 }] });
    const d2 = await f.c.ok<{ so: SoDto }>('POST', `/sales-orders/${s1.id}/deliver`, { clientKey: dk, lines: [{ lineId: s1.lines[0]!.id, qtyMilli: 5000 }] });
    expect(d2.so.deliveries).toHaveLength(1);
    const yk = key();
    await f.c.ok('POST', '/supplier-payments', { clientKey: yk, supplier: 'Đại lý A', amount: 1000 });
    await f.c.ok('POST', '/supplier-payments', { clientKey: yk, supplier: 'Đại lý A', amount: 1000 });
    expect((await f.c.ok<SupplierDebtDto[]>('GET', '/suppliers')).find((d) => d.supplier === 'Đại lý A')!.paid).toBe(1_001_000);
  });

  it('BR-F31 nhật ký thao tác ghi người, thời điểm, lý do; công nhân không xem được', async () => {
    const f = await makeFarm();
    const b = await open(f, 5);
    await f.c.ok('PUT', `/batches/${b.id}`, { areaId: f.barn.id, note: 'Đổi ghi chú', reason: 'Bổ sung thông tin' });
    expect((await f.c.req('PUT', `/batches/${b.id}`, { areaId: f.barn.id, reason: '' })).statusCode).toBe(422);
    await f.c.ok('POST', `/batches/${b.id}/cancel`, { reason: 'Mở nhầm' });
    const rows = await f.c.ok<{ action: string; user: string; reason: string; createdAt: number }[]>('GET', '/audit');
    const cancel = rows.find((r) => r.action === 'batch.cancel')!;
    expect(cancel.reason).toBe('Mở nhầm');
    expect(cancel.user).toBe('Chủ');
    expect(cancel.createdAt).toBeGreaterThan(T0);
    expect(rows.find((r) => r.action === 'batch.edit')!.reason).toBe('Bổ sung thông tin');
    const worker = await loginAs(f, 'congnhan4', 'worker');
    expect((await worker.req('GET', '/audit')).statusCode).toBe(403);
  });
});
