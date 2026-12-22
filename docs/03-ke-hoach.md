# 03 · Kế hoạch xây dựng — HOLO Farm

Nguyên tắc:
- **Dựng từ khuôn HOLO** (thư mục `holo_workshop`, bỏ phần riêng của ngành cũ): đăng nhập, phân quyền, i18n, sáng / tối & màu, tour
  hướng dẫn, kiểm tra bản mới, sao lưu, launcher Windows, bộ cài, Docker, CI, ca thu tiền, nhật ký, kho theo lô;
  **lứa nuôi trồng là một đợt sản xuất dài ngày**; thêm phần riêng của trại: khu, giống & định mức, nhật ký lứa, lịch
  công việc, thời gian ngưng thuốc, thu hoạch có phân loại, chi phí chung phân bổ, công nợ nhà cung cấp, truy xuất lứa.
- **Mỗi giai đoạn kết thúc bằng một bản dùng được.** Quy tắc nghiệp vụ theo mã trong `02-dac-ta.md`; test đặt tên
  theo mã (ví dụ `BR-F18 còn trong thời gian ngưng thuốc thì chặn thu hoạch…`).
- Giấy phép & miễn trừ bắt buộc theo khuôn: `MIEN-TRU-TRACH-NHIEM.md` (nêu rõ chỉ ghi chép, không thay thú y, bảo
  vệ thực vật, an toàn thực phẩm, phòng dịch), `DIEU-KHOAN-BO-SUNG.md`, `SECURITY.md`, ô đồng ý ở màn Thiết lập lần đầu.

## Tên

| | Giá trị |
|---|---|
| Tên hiển thị | HOLO Farm |
| Tên kỹ thuật (exe, thư mục dữ liệu, registry, mutex) | `FarmHoloAI` |
| Repo | GitHub `sondv18/holo_farm` (thư mục máy `D:/ai_code/holo_farm`) |
| Thư mục dữ liệu Windows | `%LOCALAPPDATA%\FarmHoloAI\data` (CSDL `fa.db`, sao lưu `fa-*.db`) |
| Tiền tố biến môi trường | `FA_` (`FA_DATA_DIR`, `FA_WEB_DIR`, `FA_PORT`, `FA_MODE`, `FA_ALLOW_LAN`, `FA_PUBLIC_HOSTS`, `FA_SECRET`, `FA_SETUP_TOKEN`) |
| Cookie phiên | `fasid` |
| Khóa localStorage | `fa.` (`fa.lang`, `fa.mode`, `fa.accent`, `fa.menu`, `fa.nav`); tour `holo.onb.v1:farm:…` |
| Gói | `@farm/shared`, `@farm/web`, `@farm/server` |
| Cổng mặc định | 48410 |
| Ảnh Docker | `ghcr.io/sondv18/holo_farm` |

> Đã phát hành thì **không đổi tên kỹ thuật** (thư mục dữ liệu, exe, registry) — máy đã cài sẽ mất dữ liệu.

## Giai đoạn 0 — Dựng khung ✅
- Sao chép khuôn (`holo_workshop`) → đổi tên theo bảng trên; bỏ phần riêng của ngành cũ (định mức nhiều tầng, tuyến gia công, máy, kế hoạch năng lực);
  đổi chữ ngành sang trang trại; favicon, icon đăng nhập, `launcher/assets/app.ico` hình mầm cây, màu chủ đạo xanh lá.
- Vai trò: Chủ trại, Quản lý, Kỹ thuật, Thủ kho, Công nhân, Kinh doanh / thu ngân, Kế toán.

## Giai đoạn 1 — MVP trang trại → bản 0.1 ✅

| STT | Màn hình | Ghi chú |
|---|---|---|
| 1 | Tổng quan | lứa đang nuôi trồng, việc hôm nay / quá hạn, vật tư dưới mức, lô sắp hết hạn, lứa đang ngưng thuốc, sự cố gần đây, phải thu / phải trả |
| 2 | Lứa nuôi trồng | danh sách lọc trạng thái / khu, mở lứa; chi tiết: nhật ký, thu hoạch, công việc, chi phí & định mức, lịch sử; hủy dòng, quyết toán, hủy lứa, sửa, in sổ lứa |
| 3 | Lịch công việc | hôm nay / quá hạn / sắp tới / chưa làm / đã xong, việc của tôi; thêm việc, xong, bỏ qua có lý do |
| 4 | Vật tư & kho | mặt hàng (nhóm, thời gian ngưng thuốc), lô (nhập có số đã trả, hủy, kiểm kê), sổ kho |
| 5 | Khu & giống | khu / chuồng / ruộng; giống với định mức vật tư, năng suất, hao hụt, lịch việc |
| 6 | Đơn bán | lọc, tạo / sửa (lý do), xác nhận, xuất bán theo lô + in phiếu, thu / hoàn, hủy, lịch sử |
| 7 | Chi phí & công nợ | chi phí chung, phân bổ / hủy phân bổ; công nợ và trả nhà cung cấp |
| 8 | Truy xuất lứa | ngược / xuôi từ mã lứa, thu hoạch, lô, phiếu xuất, số lô nhà cung cấp |
| 9 | Ca thu tiền | mở / đóng ca, đếm tiền, chênh lệch |
| 10 | Báo cáo | hiệu quả từng lứa, chi phí theo loại, sản lượng theo phân loại, bán hàng, công nợ; xuất Excel |
| 11 | Nhật ký, Nhân viên, Cài đặt, Hướng dẫn | theo khuôn; nạp dữ liệu mẫu trại heo + rau |

**Xong khi:** một vòng của trại chạy trọn: khai báo khu, giống, vật tư → mở lứa → ghi nhật ký thức ăn, thuốc,
nước, công, cân, hao hụt → làm việc theo lịch → thu hoạch có phân loại (chặn khi đang ngưng thuốc) → phân bổ chi
phí chung → quyết toán giá thành → đơn bán, xuất theo lô, thu tiền → truy xuất lứa → đóng ca khớp tiền. Test đặt
tên theo mã BR‑F01..BR‑F31.

## Giai đoạn 2 → bản 0.2
1. Màn nhập nhanh trên điện thoại tại chuồng / ruộng; quét mã lô.
2. Mẫu sổ ghi chép theo VietGAP / VietGAHP; tem lô thu hoạch có mã QR truy xuất.
3. Quy đổi đơn vị mua / dùng (bao → kg); phiếu mua hàng.
4. Nhắc lịch tiêm phòng / phun thuốc qua thông báo.

## Giai đoạn 3 → bản 1.0
- Nhiều trại / kho; chuyển kho, chuyển đàn giữa khu.
- Lương khoán theo công việc.
- Kiểm thử tại trại thật ít nhất một chu kỳ; phát hành `v1.0.0`: Setup.exe, portable.zip, Docker, `install.sh`.
