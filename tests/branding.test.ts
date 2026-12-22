// SPDX-License-Identifier: GPL-3.0-or-later
// Nhận diện HOLO Farm: favicon, icon launcher/installer và chữ không còn sót của khuôn cũ (HOLO Bakery, Salon, Cafe, Eat).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');
const read = (f: string) => fs.readFileSync(path.join(root, f));
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

// app.ico của khuôn HOLO Workshop (tính lúc dựng bản này) — icon mới phải khác
const WORKSHOP_ICO = '493f81cd42da900becb0f48e28497459b6d1a075770d022bde46a0c5f1edc9c4';
// Mã băm các file icon của các khuôn cũ — icon mới phải khác
const SALON_FILES = new Set([
  'efdd751c291ea5b23933f9b5d9cafa8f536a4973b403670d356a44d27b18a0a6', // apps/web/public/favicon.svg
  'dbdfbce7ab8a5efb70b452577e1e09e68de8b7fc4abeccbb4dd208dd44e20bae', // launcher/assets/app.ico
  WORKSHOP_ICO, // app.ico nhà xưởng của khuôn HOLO Workshop
  '9ef85e3bec6e36aa4ace13727ff88de3781e7e38fb362cd05838822281120729', // favicon.svg nhà xưởng của khuôn HOLO Workshop
  '2c4b1cacfd593760271bcecd0dcff165fd56b5eec46a0dc66b87b21a12bf88ff', // app.ico ly cafe của khuôn HOLO Cafe
  '59c2e6968645ee311a5920a389349e5ecc2d1e7dc426fadf0ab069c803924126', // favicon.svg ly cafe của khuôn HOLO Cafe
  '04cd8f3d1eea6f508adf20fb1b4b02809c0b84a09e0d6f0205694f24fa743497', // favicon.svg bánh kem của khuôn HOLO Bakery
  '3861b8cb9250d79e6b351640f5be8919d4bea59a3e0b1c0e7dca670e189bf2a6', // app.ico bánh kem của khuôn HOLO Bakery
]);

describe('Nhận diện HOLO Farm', () => {
  it('favicon là mầm cây, không phải nhà xưởng, bánh kem, cái kéo hay ly cafe của khuôn cũ', () => {
    const svg = read('apps/web/public/favicon.svg');
    expect(SALON_FILES.has(sha(svg))).toBe(false);
    const s = svg.toString('utf8');
    // mầm cây (biểu tượng Sprout, giống logo trên menu và màn đăng nhập)
    expect(s).toContain('M7 20h10');
    // không còn nhà xưởng có ống khói của khuôn HOLO Workshop
    expect(s).not.toContain('M3 19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5');
    expect(s).not.toContain('M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8');
    expect(s).not.toContain('M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7');
    // hai lưỡi kéo là hai vòng tròn
    expect(s).not.toMatch(/<circle/);
    expect(read('apps/web/index.html').toString('utf8')).toContain('href="/favicon.svg"');
  });

  it('icon launcher/installer (app.ico) đã thay, đủ các cỡ', () => {
    const ico = read('launcher/assets/app.ico');
    expect(SALON_FILES.has(sha(ico))).toBe(false);
    // tiêu đề ICO: reserved 0, type 1, số ảnh
    expect(ico.readUInt16LE(0)).toBe(0);
    expect(ico.readUInt16LE(2)).toBe(1);
    const n = ico.readUInt16LE(4);
    const sizes = Array.from({ length: n }, (_, i) => ico.readUInt8(6 + i * 16) || 256).sort((a, b) => a - b);
    expect(sizes).toEqual(expect.arrayContaining([16, 32, 48, 256]));
  });

  it('giao diện không còn chữ của khuôn nhà hàng (HOLO Eat): tiệm ăn, món ăn, gửi bếp, màn hình bếp', () => {
    const web = path.join(root, 'apps/web/src');
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.tsx?$/.test(e.name)) files.push(p);
      }
    };
    walk(web);
    const bad = /\b(?:ot|t)\('[^']*(?:tiệm ăn|[Mm]ón ăn|[Gg]ửi bếp|[Mm]àn hình bếp|nhà hàng)[^']*'/;
    for (const f of files) expect(fs.readFileSync(f, 'utf8'), path.relative(root, f)).not.toMatch(bad);
    expect(read('packages/shared/src/i18n/en.ts').toString('utf8')).not.toMatch(/'(?:Quản lý tiệm ăn|Món ăn|Gửi bếp|Đã gửi bếp|Màn hình bếp|Món chờ bếp|Bếp lạnh)'/);
  });

  it('không còn chữ ngành bánh của khuôn HOLO Bakery trong mã nguồn, tài liệu, trình cài đặt, launcher, bản dịch', () => {
    const bad = /bánh kem|bánh bán sẵn|tiệm bánh|thợ bánh|nướng|trang trí|dị ứng|nguyên liệu|\bbakery\b|\bcakes?\b|\bpastr|\ballergen|\bbak(?:e|er|ing)\b|tiem banh|dat banh/i;
    const skip = /node_modules|[\\/]\.git[\\/]|[\\/]dist[\\/]|[\\/]release[\\/]|THIRD_PARTY|pnpm-lock|branding\.test\.ts|launcher-text\.test\.ts/;
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (skip.test(p)) continue;
        if (e.isDirectory()) walk(p);
        else if (/\.(tsx?|mjs|js|json|md|txt|nsi|cs|manifest|ps1|sh|yml|html|css)$/.test(e.name)) files.push(p);
      }
    };
    walk(root);
    expect(files.length).toBeGreaterThan(50);
    const hits = files.filter((f) => bad.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
    expect(hits).toEqual([]);
  });

  it('không còn chữ ngành xưởng sản xuất của khuôn HOLO Workshop trong mã nguồn, tài liệu, trình cài đặt, launcher, bản dịch, dữ liệu mẫu, tour', () => {
    const bad = /xưởng|lệnh sản xuất|công đoạn|thành phẩm|bán thành phẩm|\bBOM\b|\bworkshop\b|work orders?\b|\bWS_[A-Z]|\bwssid\b|xuong san xuat|lenh san xuat/i;
    const skip = /node_modules|[\\/]\.git[\\/]|[\\/]dist[\\/]|[\\/]release[\\/]|THIRD_PARTY|pnpm-lock|branding\.test\.ts|launcher-text\.test\.ts/;
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (skip.test(p)) continue;
        if (e.isDirectory()) walk(p);
        else if (/\.(tsx?|mjs|js|json|md|txt|nsi|cs|manifest|ps1|sh|yml|html|css)$/.test(e.name)) files.push(p);
      }
    };
    walk(root);
    const hits = files.filter((f) => bad.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f));
    expect(hits).toEqual([]);
  });

  it('miễn trừ trách nhiệm nêu rõ phần mềm chỉ ghi chép, không thay hướng dẫn thú y, bảo vệ thực vật, quy định an toàn thực phẩm và phòng dịch', () => {
    const md = read('MIEN-TRU-TRACH-NHIEM.md').toString('utf8');
    for (const w of ['chỉ ghi chép', 'thú y', 'bảo vệ thực vật', 'an toàn thực phẩm', 'dịch bệnh']) expect(md, w).toContain(w);
  });

  it('không còn tên Salon trong manifest launcher và từ điển', () => {
    const manifest = read('launcher/app.manifest').toString('utf8');
    expect(manifest).toContain('name="FarmHoloAI.Launcher"');
    expect(manifest).not.toMatch(/salon/i);
    expect(read('packages/shared/src/i18n/en.ts').toString('utf8')).not.toMatch(/salon|tiệm tóc/i);
  });
});
