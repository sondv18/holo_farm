# 01 · Mô tả sản phẩm — HOLO Farm

**HOLO Farm** — phần mềm quản lý **trang trại, hộ chăn nuôi và trồng trọt**: khai báo khu / chuồng / ruộng và
giống kèm định mức; mở **lứa nuôi trồng** (một đàn vật nuôi hoặc một vụ cây trồng); ghi **nhật ký** thức ăn, thuốc,
phân bón, nước, công lao động, tăng trưởng, hao hụt, sự cố, chăm sóc; **lịch công việc** theo ngày tuổi; vật tư
**tồn theo lô**; **thu hoạch từng phần có phân loại**; chi phí trực tiếp và **chi phí chung phân bổ**; **giá thành và
lãi từng lứa**; đơn bán, công nợ khách và nhà cung cấp; **truy xuất lứa**.

Hướng đến trại gia đình và trang trại vừa và nhỏ (1–30 người): nuôi heo, gà, vịt, bò, cá, tôm; trồng rau, nấm, cây
ăn trái, hoa. Thuộc bộ HOLO: chạy **offline trên một máy Windows** hoặc **trên VPS** (nhiều máy, điện thoại qua
mạng), giao diện Việt / Anh, sáng / tối, mã nguồn mở GPL-3.0-or-later.

## Khác cửa hàng bán thuần
| Nghiệp vụ | Cửa hàng | Trang trại |
|---|---|---|
| Hàng bán | Mua về bán lại | **Nuôi trồng ra** qua một chu kỳ dài ngày |
| Đơn vị theo dõi | Mặt hàng | **Lứa**: ngày bắt đầu, số con hoặc diện tích, ngày tuổi |
| Định mức | Không có | **Theo giống**: thức ăn, vật tư cả chu kỳ, năng suất, hao hụt, lịch việc |
| Kho | Theo mặt hàng | **Theo lô**: lô vật tư của nhà cung cấp, lô thu hoạch gắn lứa và phân loại |
| An toàn | Không có | **Thời gian ngưng thuốc** chặn thu hoạch |
| Giá vốn | Giá nhập | **Giá thành lứa** = giống + thức ăn + thuốc + nước + công + chi phí chung phân bổ |

## Lõi nghiệp vụ
1. **Khu & giống** — khu / chuồng / ruộng / ao / nhà màng có sức chứa (con) hoặc diện tích (m²); giống có chu kỳ,
   đơn vị lứa, giống cấp lúc mở lứa, định mức vật tư cả chu kỳ, năng suất và hao hụt định mức, mẫu lịch công việc.
2. **Vật tư & kho** — thức ăn, thuốc thú y, phân bón, thuốc bảo vệ thực vật, giống, nhiên liệu, nông sản; nhập theo
   lô có số lô nhà cung cấp, hạn dùng, số đã trả; hủy, kiểm kê có lý do; thời gian ngưng thuốc theo mặt hàng.
3. **Lứa nuôi trồng** — mở lứa chốt định mức, cấp giống theo lô, kiểm sức chứa; nhật ký hằng ngày (vật tư xuất theo
   lô, vượt định mức có lý do); hủy dòng trả vật tư đúng lô; thu hoạch từng phần, phân loại, sinh lô sản phẩm; quyết
   toán chia chi phí vào lô thu hoạch; hủy lứa có lý do.
4. **Lịch công việc** — việc sinh theo ngày tuổi (tiêm phòng, bón phân, phun thuốc…) và việc thêm tay; quá hạn cảnh
   báo; bỏ qua có lý do.
5. **Chi phí & công nợ** — chi phí chung trong kỳ phân bổ cho các lứa (số lượng × ngày, theo chi phí trực tiếp,
   chia đều); công nợ và trả nợ nhà cung cấp.
6. **Đơn bán** — đơn của thương lái, khách sỉ, khách lẻ; xuất bán theo lô thu hoạch đúng phân loại; thu / hoàn tiền
   vào ca; công nợ phải thu.
7. **Truy xuất & báo cáo** — từ một mã tìm ngược tới giống, thức ăn, thuốc, nhà cung cấp và xuôi tới khách; năng
   suất, hao hụt, tiêu tốn thức ăn, giá thành, lãi từng lứa; xuất Excel.

## Kiểm soát chung
Phân quyền 7 vai trò (chủ trại, quản lý, kỹ thuật, thủ kho, công nhân, kinh doanh / thu ngân, kế toán) kiểm ở máy
chủ; nhật ký ai / lúc nào / vì sao cho sửa, hủy, giảm giá, hao hụt, vượt định mức, thu hoạch khi đang ngưng thuốc;
chống bấm trùng bằng `clientKey`; tìm kiếm, lọc; xuất Excel; sao lưu tự động; đối soát cuối ca.

## Giới hạn
Phần mềm **chỉ ghi chép dữ liệu**. Không chẩn đoán bệnh, không kê đơn, không thay hướng dẫn của thú y, bảo vệ thực
vật, khuyến nông; không bảo đảm tuân thủ quy định an toàn thực phẩm, tồn dư thuốc, phòng chống dịch bệnh. Xem
`MIEN-TRU-TRACH-NHIEM.md`.

## Phạm vi theo giai đoạn
- **0.1 (Giai đoạn 1)**: toàn bộ lõi trên, một trại, một kho.
- **0.2**: nhập nhanh trên điện thoại tại chuồng, quét mã lô; mẫu sổ ghi chép theo VietGAP; tem lô QR.
- **1.0**: nhiều trại / kho, chuyển kho; lương khoán; kiểm thử tại trại thật.
