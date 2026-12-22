// SPDX-License-Identifier: GPL-3.0-or-later
// Xuất Excel danh sách đơn hằng ngày, cất cạnh bản sao lưu (tùy chọn trong Cài đặt > Dữ liệu, mặc định bật).
// File Excel đọc được bằng Excel / Google Sheets mà không cần phần mềm: phòng khi máy hỏng hoặc cần đối chiếu nhanh.
//
// KHUÔN CHUNG cho các app HOLO (bản mẫu: HOLO POS): phần riêng của từng ngành chỉ là hàm dailyOrderSheets() bên dưới
// (đơn là gì, cột nào). Phần còn lại (lịch xuất, tên file, giữ 5 bản, tải về) giữ nguyên.
// HOLO Farm không có thư mục sao lưu ngoài riêng: thư mục sao lưu đặt bằng FA_BACKUP_DIR (có thể là ổ ngoài).
import fs from 'node:fs';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { dayOf, SO_STATUS_LABELS, type SoStatus } from '@farm/shared';
import type { AppContext } from '../core/context.ts';
import { backupOptions } from '../core/backup.ts';
import { badRequest, notFound } from '../core/errors.ts';
import type { Row } from '../db/database.ts';
import { dayStartMs } from './reports.ts';
import { getShop } from './shop.ts';

/** Số file Excel giữ lại. */
export const ORDERS_EXCEL_KEEP = 5;
/** Khi máy tắt nhiều ngày, lúc bật lại xuất bù tối đa từng này ngày gần nhất. */
const CATCH_UP_DAYS = ORDERS_EXCEL_KEEP;
const PREFIX = 'DonHang_';
const NAME_RE = /^DonHang_\d{4}-\d{2}-\d{2}\.xlsx$/;
const SETTING = 'backupOrdersExcel';
const DAY = 86400_000;

export function ordersExcelEnabled(ctx: AppContext): boolean {
  return ctx.getSetting<boolean>(SETTING, true);
}

export function setOrdersExcelEnabled(ctx: AppContext, on: boolean): void {
  ctx.setSetting(SETTING, on);
}

export function ordersExcelDir(ctx: AppContext): string {
  const d = path.join(backupOptions(ctx.opts.dataDir).dir, 'excel');
  fs.mkdirSync(d, { recursive: true });
  return d;
}

const fileName = (day: string) => `${PREFIX}${day}.xlsx`;
const tzOf = (ctx: AppContext) => getShop(ctx).timezone || undefined;

/** Ngày làm việc (yyyy-mm-dd) cách hôm nay `back` ngày, theo múi giờ của trang trại. */
function dayBefore(ctx: AppContext, back: number): string {
  const tz = tzOf(ctx);
  const today = dayStartMs(dayOf(ctx.now(), tz), tz);
  // Lấy giữa trưa ngày trước rồi tính lại ngày (an toàn với giờ mùa hè)
  return dayOf(today - back * DAY + 12 * 3600_000, tz);
}

/** Khoảng [00:00, 24:00) của một ngày theo múi giờ của trang trại. */
function dayRange(ctx: AppContext, day: string): [number, number] {
  const tz = tzOf(ctx);
  const from = dayStartMs(day, tz);
  return [from, dayStartMs(dayOf(from + 36 * 3600_000, tz), tz)];
}

type ColType = 'text' | 'money' | 'qty' | 'datetime';
export interface Sheet {
  title: string;
  columns: { key: string; header: string; type?: ColType }[];
  rows: Record<string, string | number | null>[];
}

const m = (milli: number) => milli / 1000;

/**
 * PHẦN RIÊNG TỪNG APP: các trang tính cho đơn của một ngày.
 * HOLO Farm: đơn bán lập trong ngày (mỗi đơn một dòng, cả đơn đã hủy) + dòng hàng của các đơn đó + phiếu xuất bán
 * trong ngày theo từng lô (lô thu hoạch nào, của lứa nào, doanh thu, giá vốn).
 */
export function dailyOrderSheets(ctx: AppContext, day: string): Sheet[] {
  const [from, to] = dayRange(ctx, day);
  const orders = ctx.db.all<Row>(
    `SELECT s.*,
            (SELECT COALESCE(SUM(l.qty_milli * l.unit_price), 0) FROM fa_so_lines l WHERE l.so_id = s.id) AS gross_x1000,
            (SELECT COALESCE(SUM(CASE WHEN p.kind = 'payment' THEN p.amount ELSE -p.amount END), 0) FROM fa_so_payments p WHERE p.so_id = s.id) AS paid
     FROM fa_sales_orders s WHERE s.created_at >= ? AND s.created_at < ? ORDER BY s.created_at, s.code`,
    from,
    to,
  );
  const lines = ctx.db.all<Row>(
    `SELECT s.code, s.status, l.name, l.grade, l.unit, l.qty_milli, l.unit_price, l.delivered_milli
     FROM fa_so_lines l JOIN fa_sales_orders s ON s.id = l.so_id
     WHERE s.created_at >= ? AND s.created_at < ? ORDER BY s.created_at, s.code, l.sort`,
    from,
    to,
  );
  const deliveries = ctx.db.all<Row>(
    `SELECT d.code, d.created_at, s.code AS so_code, s.customer_name, i.name, i.unit, lo.code AS lot_code, lo.grade,
            b.code AS batch_code, -mv.qty_milli AS qty_milli, mv.sale_amount, -mv.amount AS cogs
     FROM fa_deliveries d JOIN fa_sales_orders s ON s.id = d.so_id
     JOIN fa_moves mv ON mv.delivery_id = d.id AND mv.kind = 'deliver'
     JOIN fa_items i ON i.id = mv.item_id JOIN fa_lots lo ON lo.id = mv.lot_id
     LEFT JOIN fa_batches b ON b.id = lo.batch_id
     WHERE d.created_at >= ? AND d.created_at < ? ORDER BY d.created_at, d.code, lo.code`,
    from,
    to,
  );
  const status = (s: string) => SO_STATUS_LABELS[s as SoStatus] ?? s;
  return [
    {
      title: 'Đơn bán',
      columns: [
        { key: 'code', header: 'Mã đơn' },
        { key: 'createdAt', header: 'Giờ lập', type: 'datetime' },
        { key: 'status', header: 'Trạng thái' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'phone', header: 'Điện thoại' },
        { key: 'dueAt', header: 'Hẹn giao', type: 'datetime' },
        { key: 'gross', header: 'Tiền hàng', type: 'money' },
        { key: 'discount', header: 'Giảm giá', type: 'money' },
        { key: 'total', header: 'Tổng tiền', type: 'money' },
        { key: 'paid', header: 'Đã thu', type: 'money' },
        { key: 'debt', header: 'Còn nợ', type: 'money' },
        { key: 'note', header: 'Ghi chú / lý do hủy' },
      ],
      rows: orders.map((o) => {
        const gross = Math.round((o.gross_x1000 as number) / 1000);
        const total = Math.max(0, gross - (o.discount as number));
        const cancelled = o.status === 'cancelled';
        return {
          code: o.code,
          createdAt: o.created_at,
          status: status(o.status),
          customer: o.customer_name,
          phone: o.customer_phone,
          dueAt: o.due_at,
          gross,
          discount: o.discount,
          total,
          paid: o.paid,
          debt: cancelled ? 0 : Math.max(0, total - (o.paid as number)),
          note: cancelled ? o.cancel_reason || o.note : o.note,
        };
      }),
    },
    {
      title: 'Dòng hàng',
      columns: [
        { key: 'code', header: 'Mã đơn' },
        { key: 'name', header: 'Sản phẩm' },
        { key: 'grade', header: 'Phân loại' },
        { key: 'unit', header: 'Đơn vị' },
        { key: 'qty', header: 'Số lượng', type: 'qty' },
        { key: 'price', header: 'Đơn giá', type: 'money' },
        { key: 'total', header: 'Thành tiền', type: 'money' },
        { key: 'delivered', header: 'Đã xuất', type: 'qty' },
        { key: 'status', header: 'Trạng thái đơn' },
      ],
      rows: lines.map((l) => ({
        code: l.code,
        name: l.name,
        grade: l.grade,
        unit: l.unit,
        qty: m(l.qty_milli),
        price: l.unit_price,
        total: Math.round(((l.qty_milli as number) * (l.unit_price as number)) / 1000),
        delivered: m(l.delivered_milli),
        status: status(l.status),
      })),
    },
    {
      title: 'Phiếu xuất theo lô',
      columns: [
        { key: 'code', header: 'Mã phiếu xuất' },
        { key: 'at', header: 'Giờ xuất', type: 'datetime' },
        { key: 'soCode', header: 'Mã đơn' },
        { key: 'customer', header: 'Khách hàng' },
        { key: 'name', header: 'Sản phẩm' },
        { key: 'grade', header: 'Phân loại' },
        { key: 'lot', header: 'Lô' },
        { key: 'batch', header: 'Lứa' },
        { key: 'qty', header: 'Số lượng', type: 'qty' },
        { key: 'unit', header: 'Đơn vị' },
        { key: 'sale', header: 'Doanh thu', type: 'money' },
        { key: 'cogs', header: 'Giá vốn', type: 'money' },
      ],
      rows: deliveries.map((d) => ({
        code: d.code,
        at: d.created_at,
        soCode: d.so_code,
        customer: d.customer_name,
        name: d.name,
        grade: d.grade,
        lot: d.lot_code,
        batch: d.batch_code ?? '',
        qty: m(d.qty_milli),
        unit: d.unit,
        sale: d.sale_amount,
        cogs: d.cogs,
      })),
    },
  ];
}

/** Trang tính đơn giản: hàng 1 là tiêu đề cột; tiền định dạng #,##0; giờ dạng hh:mm dd/mm/yyyy theo giờ của trại. */
async function toXlsx(ctx: AppContext, sheets: Sheet[]): Promise<Buffer> {
  const tz = tzOf(ctx);
  const time = new Intl.DateTimeFormat('vi-VN', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' });
  const fmt = (ms: number) => {
    const p = Object.fromEntries(time.formatToParts(ms).map((x) => [x.type, x.value]));
    return `${p.hour}:${p.minute} ${p.day}/${p.month}/${p.year}`;
  };
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.title.slice(0, 31));
    const h = ws.addRow(s.columns.map((c) => c.header));
    h.font = { bold: true };
    for (const r of s.rows) ws.addRow(s.columns.map((c) => (c.type === 'datetime' ? (r[c.key] ? fmt(r[c.key] as number) : '') : (r[c.key] ?? ''))));
    s.columns.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      col.width = c.type === 'datetime' ? 18 : c.type === 'money' || c.type === 'qty' ? 14 : 20;
      if (c.type === 'money') col.numFmt = '#,##0';
      if (c.type === 'qty') col.numFmt = '#,##0.###';
    });
    ws.views = [{ state: 'frozen', ySplit: 1 }];
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

function prune(dir: string): void {
  const files = fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse();
  for (const f of files.slice(ORDERS_EXCEL_KEEP)) fs.rmSync(path.join(dir, f), { force: true });
}

/** Ghi file Excel của một ngày (ghi đè nếu đã có). Ngày không có đơn / phiếu xuất thì không tạo file. Trả tên file hoặc null. */
export async function exportOrdersExcel(ctx: AppContext, day: string): Promise<string | null> {
  const sheets = dailyOrderSheets(ctx, day);
  if (sheets.every((s) => s.rows.length === 0)) return null;
  const name = fileName(day);
  const dir = ordersExcelDir(ctx);
  fs.writeFileSync(path.join(dir, name), await toXlsx(ctx, sheets));
  prune(dir);
  return name;
}

/**
 * Gọi định kỳ (cùng nhịp sao lưu hằng ngày). Xuất các ngày đã kết thúc chưa xuất, tối đa CATCH_UP_DAYS ngày gần nhất.
 * Ngày hôm nay chưa xuất vì còn đang làm việc.
 */
export async function runDailyOrdersExcel(ctx: AppContext): Promise<string[]> {
  if (!ordersExcelEnabled(ctx)) return [];
  const yesterday = dayBefore(ctx, 1);
  const last = ctx.getMeta('orders_excel_last_day') ?? '';
  if (last >= yesterday) return [];
  const done: string[] = [];
  for (let back = CATCH_UP_DAYS; back >= 1; back--) {
    const day = dayBefore(ctx, back);
    if (day <= last) continue;
    const name = await exportOrdersExcel(ctx, day);
    if (name) done.push(name);
  }
  ctx.setMeta('orders_excel_last_day', yesterday);
  return done;
}

/** Hẹn giờ: kiểm tra sau 1 phút rồi mỗi giờ. */
export function scheduleDailyOrdersExcel(ctx: AppContext, log: (msg: string, err?: unknown) => void): NodeJS.Timeout {
  const tick = () => {
    runDailyOrdersExcel(ctx).then(
      (names) => names.length && log(`orders excel: ${names.join(', ')}`),
      (e) => log('daily orders excel failed', e),
    );
  };
  setTimeout(tick, 60_000).unref();
  const t = setInterval(tick, 3600_000);
  t.unref();
  return t;
}

export function listOrdersExcel(ctx: AppContext) {
  const dir = ordersExcelDir(ctx);
  return fs
    .readdirSync(dir)
    .filter((f) => NAME_RE.test(f))
    .sort()
    .reverse()
    .map((f) => {
      const st = fs.statSync(path.join(dir, f));
      return { name: f, size: st.size, createdAt: st.mtimeMs };
    });
}

export function readOrdersExcel(ctx: AppContext, name: string): Buffer {
  if (!NAME_RE.test(name)) throw badRequest('Tên file không hợp lệ');
  const f = path.join(ordersExcelDir(ctx), name);
  if (!fs.existsSync(f)) throw notFound('File');
  return fs.readFileSync(f);
}
