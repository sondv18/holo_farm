// SPDX-License-Identifier: GPL-3.0-or-later
// Dữ liệu mẫu để dùng thử: một trang trại nhỏ vừa nuôi heo thịt vừa trồng rau. Có thức ăn, thuốc, phân bón, con giống,
// hạt giống tồn theo lô (cám có hai lô giá khác nhau để thấy lấy lô cũ trước; một lô nhập mua còn nợ nhà cung cấp),
// bốn khu, hai giống có định mức và lịch công việc, một lứa heo đang nuôi (đã ghi nhật ký), một lứa rau đã thu hoạch
// một phần và một đơn bán mới. Tên chung chung, không dùng thương hiệu thật. Chỉ tạo khi danh mục còn trống. Không
// tạo tài khoản đăng nhập.
import { randomUUID } from 'node:crypto';
import type { ItemCategory } from '@farm/shared';
import type { Actor, AppContext } from '../core/context.ts';
import type { Row } from '../db/database.ts';
import { conflict } from '../core/errors.ts';
import { requirePerm } from './perm.ts';
import { receipt, saveItem } from './farm/stock.ts';
import { saveArea, saveBreed } from './farm/catalog.ts';
import { addLog, createBatch, harvest } from './farm/batches.ts';
import { finishTask } from './farm/tasks.ts';
import { createSo } from './farm/sales.ts';

const DAY = 86_400_000;

export function seedDemo(ctx: AppContext, actor: Actor): { ok: true; items: number } {
  requirePerm(actor, 'settings.manage');
  let count = 0;
  ctx.db.tx(() => {
    if ((ctx.db.get<Row>('SELECT COUNT(*) AS n FROM fa_items')!.n as number) > 0) throw conflict('CATALOG_NOT_EMPTY', 'Danh mục đã có dữ liệu, không tạo dữ liệu mẫu');
    const k = () => randomUUID();
    const now = ctx.now();
    // Mốc giờ trong ngày của n ngày trước (giờ máy chủ), không vượt hiện tại
    const daysAgo = (n: number, hour = 7) => {
      const d = new Date(now - n * DAY);
      d.setHours(hour, 0, 0, 0);
      return Math.min(d.getTime(), now);
    };

    // Vật tư & sản phẩm
    const it: Record<string, string> = {};
    const item = (code: string, name: string, kind: 'material' | 'product', category: ItemCategory, unit: string, o: { std?: number; price?: number; min?: number; shelf?: number; wd?: number } = {}) => {
      it[code] = saveItem(ctx, actor, null, {
        code,
        name,
        kind,
        category,
        unit,
        minMilli: Math.round((o.min ?? 0) * 1000),
        stdCost: o.std ?? 0,
        salePrice: o.price ?? 0,
        shelfDays: o.shelf ?? 0,
        withdrawalDays: o.wd ?? 0,
        note: '',
        active: true,
      }).id;
      count++;
    };
    item('TA-HEOCON', 'Cám heo con', 'material', 'feed', 'kg', { std: 14000, min: 200, shelf: 90 });
    item('TA-HEOTHIT', 'Cám heo thịt', 'material', 'feed', 'kg', { std: 11000, min: 500, shelf: 90 });
    item('TH-VACXIN', 'Vắc xin phòng bệnh cho heo', 'material', 'medicine', 'liều', { std: 15000, min: 50, shelf: 180 });
    item('TH-KHANGSINH', 'Thuốc kháng sinh pha nước uống', 'material', 'medicine', 'gói', { std: 45000, min: 5, shelf: 365, wd: 7 });
    item('PB-NPK', 'Phân bón NPK 16-16-8', 'material', 'fertilizer', 'kg', { std: 14000, min: 100 });
    item('VT-VOI', 'Vôi bột', 'material', 'other', 'kg', { std: 3000, min: 100 });
    item('BV-SINHHOC', 'Thuốc trừ sâu sinh học', 'material', 'pesticide', 'chai', { std: 85000, min: 2, shelf: 365, wd: 5 });
    item('GI-HEOCON', 'Heo con giống 7 kg', 'material', 'breeding', 'con', { std: 1200000 });
    item('GI-CAINGOT', 'Hạt giống cải ngọt', 'material', 'seed', 'kg', { std: 400000, shelf: 365 });
    item('SP-HEOHOI', 'Heo thịt hơi', 'product', 'produce', 'kg', { std: 52000, price: 62000 });
    item('SP-CAINGOT', 'Cải ngọt', 'product', 'produce', 'kg', { std: 6000, price: 12000 });

    // Tồn theo lô: cám heo thịt hai lô giá khác nhau; heo con mua chịu một phần (công nợ nhà cung cấp)
    const lot = (code: string, qty: number, unitCost: number, supplier: string, supplierLot: string, paid = 0, source: 'opening' | 'purchase' = 'opening') =>
      receipt(ctx, actor, {
        clientKey: k(),
        itemId: it[code]!,
        qtyMilli: Math.round(qty * 1000),
        unitCost,
        source,
        supplier,
        supplierLot,
        expiresAt: null,
        paidAmount: paid,
        payMethod: 'transfer',
        note: 'Tồn mẫu dùng thử',
      });
    lot('TA-HEOCON', 1500, 13500, 'Đại lý thức ăn A', 'TA-2610');
    lot('TA-HEOTHIT', 2000, 10500, 'Đại lý thức ăn A', 'TA-2611');
    lot('TA-HEOTHIT', 4000, 11200, 'Đại lý thức ăn A', 'TA-2612');
    lot('TH-VACXIN', 200, 15000, 'Cửa hàng thú y B', 'VX-2609');
    lot('TH-KHANGSINH', 20, 45000, 'Cửa hàng thú y B', 'KS-2605');
    lot('PB-NPK', 500, 14000, 'Cửa hàng vật tư nông nghiệp C', 'NPK-2610');
    lot('VT-VOI', 400, 3000, 'Cửa hàng vật tư nông nghiệp C', '');
    lot('BV-SINHHOC', 6, 85000, 'Cửa hàng vật tư nông nghiệp C', 'SH-2608');
    lot('GI-CAINGOT', 3, 400000, 'Cửa hàng giống D', 'HG-2607');
    lot('GI-HEOCON', 60, 1200000, 'Trại giống E', 'HC-2610', 50_000_000, 'purchase');

    // Khu / chuồng / ruộng
    const ar: Record<string, string> = {};
    const area = (code: string, name: string, kind: 'barn' | 'field' | 'greenhouse', areaM2: number, capacity: number) => {
      ar[code] = saveArea(ctx, actor, null, { code, name, kind, areaM2, capacity, note: '', active: true }).id;
    };
    area('CH-A1', 'Chuồng heo A1', 'barn', 200, 60);
    area('CH-A2', 'Chuồng heo A2', 'barn', 200, 60);
    area('RU-01', 'Ruộng rau số 1', 'field', 2000, 0);
    area('NM-01', 'Nhà màng số 1', 'greenhouse', 500, 0);

    // Giống & định mức (cho 1 con / 1 m² cả chu kỳ) + lịch công việc theo ngày tuổi
    const heo = saveBreed(ctx, actor, null, {
      code: 'HEO-THIT',
      name: 'Heo thịt thương phẩm',
      kind: 'livestock',
      unit: 'con',
      cycleDays: 120,
      seedItemId: it['GI-HEOCON']!,
      seedPerUnitMilli: 1000,
      productItemId: it['SP-HEOHOI']!,
      yieldPerUnitMilli: 105_000,
      lossPermille: 30,
      note: 'Định mức mẫu, chỉnh theo hướng dẫn kỹ thuật của trại',
      active: true,
      norms: [
        { itemId: it['TA-HEOCON']!, qtyMilli: 60_000 },
        { itemId: it['TA-HEOTHIT']!, qtyMilli: 220_000 },
        { itemId: it['TH-VACXIN']!, qtyMilli: 2000 },
      ],
      tasks: [
        { day: 0, title: 'Sát trùng chuồng, nhập heo con' },
        { day: 7, title: 'Tiêm phòng mũi 1' },
        { day: 21, title: 'Tiêm phòng mũi 2' },
        { day: 30, title: 'Cân mẫu đàn heo' },
        { day: 45, title: 'Chuyển sang cám heo thịt' },
        { day: 60, title: 'Cân mẫu đàn heo' },
        { day: 90, title: 'Cân mẫu đàn heo' },
        { day: 110, title: 'Báo khách mua, chuẩn bị xuất chuồng' },
      ],
    });
    const rau = saveBreed(ctx, actor, null, {
      code: 'RAU-CAINGOT',
      name: 'Cải ngọt',
      kind: 'crop',
      unit: 'm²',
      cycleDays: 35,
      seedItemId: it['GI-CAINGOT']!,
      seedPerUnitMilli: 1,
      productItemId: it['SP-CAINGOT']!,
      yieldPerUnitMilli: 2500,
      lossPermille: 50,
      note: 'Định mức mẫu cho 1 m²',
      active: true,
      norms: [
        { itemId: it['PB-NPK']!, qtyMilli: 50 },
        { itemId: it['VT-VOI']!, qtyMilli: 100 },
      ],
      tasks: [
        { day: 0, title: 'Làm đất, bón lót' },
        { day: 3, title: 'Kiểm tra nảy mầm' },
        { day: 15, title: 'Bón thúc' },
        { day: 25, title: 'Kiểm tra sâu bệnh' },
        { day: 33, title: 'Thu hoạch' },
      ],
    });

    type LogIn = Parameters<typeof addLog>[3];
    const base: Omit<LogIn, 'kind' | 'at' | 'clientKey'> = { lotId: null, itemId: null, qtyMilli: 0, heads: 0, minutes: 0, unitCost: null, amount: 0, category: '', severity: 'low', text: '', reason: '' };
    const log = (batchId: string, o: Partial<LogIn> & Pick<LogIn, 'kind' | 'at'>) => addLog(ctx, actor, batchId, { ...base, ...o, clientKey: k() });

    // Lứa heo đang nuôi 50 ngày, đã ghi nhật ký
    const pig = createBatch(ctx, actor, { clientKey: k(), breedId: heo.id, areaId: ar['CH-A1']!, startAt: daysAgo(50), qty: 50, expectedEndAt: null, issueSeed: true, seedLotId: null, reason: '', note: 'Lứa mẫu' });
    log(pig.id, { kind: 'feed', at: daysAgo(45), itemId: it['TA-HEOCON']!, qtyMilli: 900_000 });
    log(pig.id, { kind: 'material', at: daysAgo(43), itemId: it['TH-VACXIN']!, qtyMilli: 50_000, text: 'Tiêm phòng mũi 1' });
    log(pig.id, { kind: 'loss', at: daysAgo(38), heads: 1, reason: 'Heo yếu, chết' });
    log(pig.id, { kind: 'material', at: daysAgo(29), itemId: it['TH-VACXIN']!, qtyMilli: 49_000, text: 'Tiêm phòng mũi 2' });
    log(pig.id, { kind: 'feed', at: daysAgo(20), itemId: it['TA-HEOCON']!, qtyMilli: 500_000 });
    log(pig.id, { kind: 'growth', at: daysAgo(20), qtyMilli: 24_500, heads: 10, text: 'Cân 10 con' });
    log(pig.id, { kind: 'feed', at: daysAgo(5), itemId: it['TA-HEOTHIT']!, qtyMilli: 2_400_000 });
    log(pig.id, { kind: 'incident', at: daysAgo(3), severity: 'medium', text: 'Vài con bỏ ăn, đã báo kỹ thuật theo dõi' });
    log(pig.id, { kind: 'care', at: daysAgo(2), text: 'Rắc vôi lối đi, vệ sinh máng ăn' });
    log(pig.id, { kind: 'water', at: daysAgo(1), qtyMilli: 60_000, unitCost: 12000 });
    log(pig.id, { kind: 'labor', at: daysAgo(1), minutes: 400 * 60, unitCost: 25000, category: 'Công chăm sóc' });
    log(pig.id, { kind: 'growth', at: daysAgo(1), qtyMilli: 46_000, heads: 10, text: 'Cân 10 con' });

    // Lứa rau 34 ngày, đã thu hoạch một phần có phân loại
    const veg = createBatch(ctx, actor, { clientKey: k(), breedId: rau.id, areaId: ar['RU-01']!, startAt: daysAgo(34), qty: 1000, expectedEndAt: null, issueSeed: true, seedLotId: null, reason: '', note: 'Lứa mẫu' });
    log(veg.id, { kind: 'material', at: daysAgo(34), itemId: it['VT-VOI']!, qtyMilli: 100_000, text: 'Bón lót' });
    log(veg.id, { kind: 'material', at: daysAgo(19), itemId: it['PB-NPK']!, qtyMilli: 50_000, text: 'Bón thúc' });
    log(veg.id, { kind: 'material', at: daysAgo(10), itemId: it['BV-SINHHOC']!, qtyMilli: 2000, text: 'Phun phòng sâu ăn lá' });
    log(veg.id, { kind: 'loss', at: daysAgo(12), heads: 40, reason: 'Ngập úng góc ruộng' });
    log(veg.id, { kind: 'water', at: daysAgo(1), qtyMilli: 120_000, unitCost: 8000 });
    log(veg.id, { kind: 'labor', at: daysAgo(1), minutes: 60 * 60, unitCost: 25000, category: 'Công làm cỏ, tưới' });
    harvest(ctx, actor, veg.id, { clientKey: k(), itemId: it['SP-CAINGOT']!, grade: 'Loại 1', qtyMilli: 1_300_000, heads: 0, at: daysAgo(1, 6), override: false, reason: '', note: '' });
    harvest(ctx, actor, veg.id, { clientKey: k(), itemId: it['SP-CAINGOT']!, grade: 'Loại 2', qtyMilli: 400_000, heads: 0, at: daysAgo(1, 6), override: false, reason: '', note: '' });

    // Việc theo lịch đã qua: đánh dấu xong để lịch mẫu gọn
    for (const t of ctx.db.all<Row>("SELECT id FROM fa_tasks WHERE status = 'open' AND due_at < ?", daysAgo(3))) finishTask(ctx, actor, t.id, { status: 'done', note: '' });

    // Một đơn bán mới để thử luồng: xác nhận → xuất bán theo lô → thu tiền
    createSo(ctx, actor, {
      clientKey: k(),
      customerName: 'Khách hàng mẫu',
      customerPhone: '0900000000',
      address: 'Địa chỉ mẫu',
      dueAt: now + DAY,
      discount: 0,
      discountReason: '',
      note: 'Đơn mẫu dùng thử',
      lines: [{ itemId: it['SP-CAINGOT']!, grade: 'Loại 1', qtyMilli: 500_000 }],
    });
    ctx.audit(actor, 'demo.seed', null, null, { items: count });
  });
  ctx.notify('catalog', 'stock', 'orders', 'production');
  return { ok: true, items: count };
}
