# HOLO Farm — ghi chú cho Claude

- Phần mềm quản lý trang trại, hộ chăn nuôi / trồng trọt. **Bản 0.1 = MVP Giai đoạn 1** (`docs/release-notes/v0.1.0.md`);
  đặc tả ở `docs/` (`02-dac-ta.md`: mã BR-F01..BR-F31, mỗi mã có test cùng tên trong `tests/farm.test.ts`).
- Dựng từ khuôn `holo_workshop`: **lứa nuôi trồng là một đợt sản xuất dài ngày**. Lõi ở `apps/server/src/app/farm/`:
  `stock.ts` (vật tư / sản phẩm, lô, FEFO rồi FIFO, không lô nào âm, công nợ nhập mua), `catalog.ts` (khu, giống +
  định mức + mẫu lịch việc), `batches.ts` (lứa: mở, nhật ký, hủy dòng, thu hoạch, ngưng thuốc, quyết toán, hủy;
  `viewOf` ẩn tiền với người không có `cost.view`), `tasks.ts`, `costs.ts` (chi phí chung + phân bổ, trả nhà cung
  cấp), `sales.ts` (đơn bán, xuất bán theo lô đúng phân loại, thu tiền), `trace.ts`, `reports.ts`. Route
  `http/farm-routes.ts`; migration `0002_farm` (bảng `fa_*`). DTO ở `packages/shared/src/farm.ts`.
- Tên kỹ thuật `FarmHoloAI`; tiền tố biến `FA_`; cookie `fasid`; localStorage `fa.`; cổng 48410; repo
  `sondv18/holo_farm`. Monorepo pnpm: `apps/server` (Fastify 5 + node:sqlite), `apps/web` (React 19 + Vite +
  Tailwind 4), `packages/shared` (`@farm/shared`).
- Node 26 portable trên máy dev: `export PATH="/d/ai_code/pos_local/.tools/node:$PATH"`; vitest chạy từ gốc
  (`TZ=UTC pnpm exec vitest run tests/farm.test.ts`).
- Trước khi commit: `pnpm typecheck && pnpm lint && TZ=UTC pnpm test && pnpm build`.
- Tiền lưu số nguyên đồng; tồn kho và sản lượng lưu phần nghìn đơn vị (số nguyên); số đầu lứa / số con là số
  nguyên; thời gian mili-giây UTC, ngày tuổi tính theo ngày của trại. Mọi thao tác ghi có `clientKey`; sửa / hủy /
  giảm giá / hoàn / vượt định mức / vượt sức chứa / hao hụt / thu hoạch trong thời gian ngưng thuốc bắt buộc lý do +
  `ctx.audit`. Realtime SSE (`catalog`, `stock`, `production`, `orders`, `shift`). Migration chỉ thêm mới.
- i18n: `t('câu Việt')`, tiếng Anh ở `packages/shared/src/i18n/en.ts`; `node scripts/i18n.mjs missing` phải ra 0.
  Tour: `apps/web/src/onboarding/tours/index.ts` + `i18n.en.ts`.
- Giấy phép & miễn trừ bắt buộc (MIEN-TRU-TRACH-NHIEM nêu rõ chỉ ghi chép, không thay thú y / bảo vệ thực vật /
  an toàn thực phẩm / phòng dịch; DIEU-KHOAN-BO-SUNG / SECURITY + ô đồng ý Thiết lập lần đầu). Không nhúng khóa /
  mật khẩu mặc định vào mã. Không font-weight 800. Chạy thử: `FA_SEED_USER` / `FA_SEED_PASS` cho `scripts/seed-demo.mjs`.
