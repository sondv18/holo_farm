# 02 · Đặc tả nghiệp vụ và kỹ thuật — HOLO Farm

Tiền lưu **số nguyên đồng**. Tồn kho và sản lượng lưu **phần nghìn đơn vị** (số nguyên: 1,5 kg = 1500). Số đầu
lứa, số con hao hụt, số con xuất là số nguyên (con, hoặc m² với cây trồng). Thời gian lưu **mili-giây UTC**, hiển
thị theo giờ máy. **Ngày tuổi** và mã trong ngày theo múi giờ của trại (Cài đặt → Múi giờ; trống = giờ máy).

Nguyên tắc chung: máy chủ luôn tự tính lại tiền và kiểm quyền; mọi thao tác ghi có `client_key` để bấm hai lần /
mất mạng gửi lại **không tạo trùng**; sửa, hủy, giảm giá, hoàn tiền, dùng vượt định mức, vượt sức chứa, hao hụt,
thu hoạch trong thời gian ngưng thuốc, hủy / kiểm kê kho **bắt buộc lý do** và ghi nhật ký (ai, lúc nào, vì sao).
Nhật ký lứa **không sửa đè**: dòng sai thì hủy có lý do rồi ghi lại.

Mã chứng từ: `LU` lứa, `TH` thu hoạch, `PX` phiếu xuất bán, `CP` khoản chi chung, `LO` lô kho, `DH` đơn bán, `CA` ca
thu tiền — dạng `<tiền tố>yyMMddNNNN` theo ngày của trại.

---

# A. Nghiệp vụ

## A1. Vật tư, sản phẩm & kho theo lô (`fa_items`, `fa_lots`, `fa_moves`)
- Một bảng mặt hàng: `material` vật tư (nhóm: thức ăn, thuốc thú y, phân bón, thuốc bảo vệ thực vật, hạt giống /
  cây giống, con giống, nhiên liệu, khác) và `product` nông sản. Mã không trùng, đơn vị, giá vốn tạm, giá bán
  (sản phẩm), tồn tối thiểu, hạn dùng lô, **thời gian ngưng thuốc (ngày)** cho thuốc thú y / thuốc bảo vệ thực vật.
- **Tồn chỉ nằm ở lô.** Lô có mã, số lô nhà cung cấp, nhà cung cấp, đơn giá, hạn dùng; lô thu hoạch gắn lứa và
  phân loại. Không lô nào âm. Xuất theo lô hết hạn trước, rồi nhập trước; không lấy lô đã hết hạn.
- Phát sinh kho (`fa_moves`): nhập mua, tồn đầu kỳ, xuất dùng cho lứa, trả lại kho, nhập thu hoạch, xuất bán, hủy,
  kiểm kê. Mỗi dòng ghi lô, số lượng có dấu, đơn giá, chứng từ, người ghi, lý do.
- Nhập mua ghi **số đã trả ngay**; phần còn lại là **công nợ nhà cung cấp**.

## A2. Khu / chuồng / ruộng (`fa_areas`)
- Loại: chuồng trại, ao / bể, ruộng / vườn, nhà màng, khác. **Sức chứa** (con, 0 = không giới hạn) và **diện tích**
  (m²). Màn hiển thị số lứa, số con, diện tích đang dùng. Khu đang có lứa không ngừng dùng được.

## A3. Giống & định mức (`fa_breeds`, `fa_breed_norms`, `fa_breed_tasks`)
- Giống là **vật nuôi** (đơn vị lứa: con) hoặc **cây trồng** (đơn vị lứa: m², cây…). Chu kỳ (ngày); giống cấp lúc mở
  lứa (vật tư) × số / 1 đơn vị lứa; sản phẩm thu hoạch chính; năng suất định mức / 1 đơn vị; hao hụt định mức (‰).
- Định mức vật tư **cả chu kỳ / 1 đơn vị lứa** (mỗi vật tư một dòng, chỉ gồm vật tư). Mẫu lịch công việc theo ngày tuổi.
- Định mức chi phí / 1 đơn vị = giống + vật tư theo giá vốn tạm. Giống đã có lứa không đổi vật nuôi / cây trồng.

## A4. Lứa nuôi trồng (`fa_batches`, `fa_batch_norms`, `fa_logs`, `fa_harvests`, `fa_batch_events`)
- **Mở lứa**: giống, khu, ngày bắt đầu (không sau hôm nay), số đầu (con hoặc m²), ngày kết thúc dự kiến. Máy chủ
  **chốt định mức** của giống vào lứa, **cấp giống theo lô** (giá vào chi phí lứa; thiếu thì chặn), sinh lịch công việc.
  Vượt sức chứa / diện tích của khu phải ghi lý do.
- **Nhật ký** (`fa_logs`, loại): con giống / hạt giống (tự sinh), thức ăn, vật tư (thuốc, phân bón…), nước (m³ ×
  đơn giá), công lao động (giờ × đơn giá), chi phí trực tiếp khác, tăng trưởng (trọng lượng / chiều cao bình quân,
  số mẫu), hao hụt (số con hoặc m², lý do), sự cố (mức độ nhẹ / vừa / nặng), chăm sóc. Vật tư xuất theo lô; tổng
  đã dùng vượt định mức phải có lý do. Thời điểm ghi không trước ngày bắt đầu, không sau hiện tại.
- **Hủy dòng** nhật ký có lý do: vật tư trả về đúng lô; dòng cũ vẫn còn, đánh dấu đã hủy. Không hủy dòng cấp giống.
- **Thu hoạch từng phần**: sản phẩm, phân loại (Loại 1, Loại 2…), sản lượng, số con xuất khỏi lứa (0 = trứng, sữa;
  cây trồng không ghi). Sinh **lô sản phẩm gắn lứa** với giá tạm theo định mức. Còn trong **thời gian ngưng thuốc**
  thì chặn; người có quyền `harvest.override` vẫn thu được kèm lý do, ghi nhật ký thao tác.
- **Quyết toán**: chi phí lứa = trực tiếp (giống, thức ăn, vật tư theo giá lô, nước, công, khác) + chi phí chung đã
  phân bổ; chia vào các lô thu hoạch **theo giá trị bán**, cập nhật giá vốn lô; lứa bị khóa. Chưa thu hoạch hoặc còn
  con thì phải ghi lý do (ví dụ mất trắng, bán thanh lý ngoài phần mềm).
- **Hủy lứa** chỉ khi chưa thu hoạch, có lý do; vật tư chưa dùng không tự trả (hủy từng dòng trước nếu cần).
- Số liệu lứa: ngày tuổi, số đang có, tỷ lệ hao hụt so định mức, sản lượng và năng suất / đơn vị so định mức, thức
  ăn đã dùng và tiêu tốn / 1 đơn vị sản phẩm, lần cân gần nhất và ước tổng khối lượng, việc quá hạn, ngưng thuốc tới
  ngày, chi phí thực tế so định mức, giá thành / đơn vị, doanh thu, giá vốn và lãi gộp phần đã bán.

## A5. Lịch công việc (`fa_tasks`)
- Việc sinh từ mẫu của giống theo ngày tuổi khi mở lứa, hoặc thêm tay (gắn lứa, khu hoặc việc chung), giao cho người
  làm. Xem theo hôm nay / quá hạn / sắp tới / chưa làm / đã xong; chỉ việc của tôi. Xong; **bỏ qua phải có lý do**.

## A6. Chi phí chung & công nợ nhà cung cấp (`fa_overheads`, `fa_overhead_allocs`, `fa_supplier_payments`)
- Khoản chi chung (điện chung, khấu hao chuồng, lương quản lý…) trong một khoảng ngày, phân bổ cho các lứa **chưa
  quyết toán** có mặt trong khoảng đó: theo **số lượng × số ngày giao nhau**, theo chi phí trực tiếp hoặc chia đều;
  có thể chỉ chia cho một số lứa. Tổng phân bổ đúng bằng số tiền (phần lẻ dồn vào lứa cuối). Hủy phân bổ có lý do,
  chỉ khi các lứa còn mở.
- Công nợ nhà cung cấp = giá trị nhập mua − đã trả. Trả nợ không vượt số còn nợ; trả tiền mặt trừ vào ca đang mở.

## A7. Đơn bán (`fa_sales_orders`, `fa_so_lines`, `fa_so_payments`, `fa_deliveries`, `fa_so_events`)
- Đơn của thương lái, khách sỉ, khách lẻ: sản phẩm, phân loại, số lượng, giá chốt ở máy chủ; đổi giá / giảm giá cần
  quyền và lý do; sửa đơn có lý do; xác nhận rồi mới xuất.
- **Xuất bán** theo lô thu hoạch đúng phân loại (tự chọn lô cũ trước hoặc chọn lô), không vượt số còn phải xuất và
  số trong kho; in phiếu xuất bán. Doanh thu phần xuất ghi vào sổ kho để tính lãi từng lứa.
- Thu tiền không vượt số phải thu; hoàn tiền cần quyền và lý do; tiền vào ca. Hủy đơn chỉ khi chưa xuất; đã thu
  phải hoàn trước.

## A8. Truy xuất lứa
- Từ mã lứa, mã thu hoạch, mã lô (sản phẩm hoặc vật tư), mã phiếu xuất hoặc số lô nhà cung cấp tìm các lứa liên
  quan; mỗi lứa: **ngược** tới lô giống, thức ăn, thuốc, phân bón đã dùng kèm nhà cung cấp, số lô, hạn dùng; thuốc
  đã dùng và thời gian ngưng; sự cố; **xuôi** tới lô thu hoạch → phiếu xuất → khách hàng.

## A9. Báo cáo
- Theo khoảng ngày: doanh thu xuất bán, giá vốn, lãi gộp; chi phí ghi trong kỳ theo loại; chi phí chung đã phân bổ;
  hủy hàng theo giá lô; sản lượng theo phân loại; phải thu, phải trả. Bảng **hiệu quả từng lứa**: hao hụt so định
  mức, sản lượng, năng suất so định mức, thức ăn / sản phẩm, chi phí, giá thành, doanh thu, lãi. Xuất Excel.
- Tổng quan hôm nay: lứa đang nuôi trồng, việc hôm nay / quá hạn, vật tư dưới mức, lô sắp hết hạn, lứa đang ngưng
  thuốc, sự cố gần đây, phải thu / phải trả.

## A10. Quy tắc nghiệp vụ (mã BR, mỗi mã có test cùng tên trong `tests/farm.test.ts`)

| Mã | Quy tắc |
|---|---|
| BR-F01 | Mã khu, giống, mặt hàng không trùng; định mức chỉ gồm vật tư; sản phẩm thu hoạch phải là sản phẩm |
| BR-F02 | Phân quyền kiểm ở máy chủ; người không có quyền xem giá thành không thấy tiền của lứa |
| BR-F03 | Không lô nào âm |
| BR-F04 | Xuất theo lô hết hạn trước rồi nhập trước; bỏ lô đã hết hạn |
| BR-F05 | Hủy hàng / kiểm kê theo lô bắt buộc lý do |
| BR-F06 | Sửa định mức giống không đổi định mức đã chốt của lứa đang nuôi trồng |
| BR-F07 | Vượt sức chứa / diện tích của khu thì chặn; có lý do thì vẫn mở và ghi nhật ký thao tác |
| BR-F08 | Mở lứa cấp giống theo lô, giá vào chi phí lứa; thiếu giống thì chặn |
| BR-F09 | Lịch công việc sinh theo ngày tuổi; quá hạn cảnh báo; bỏ qua cần lý do |
| BR-F10 | Thức ăn xuất theo lô; dùng vượt định mức cần lý do; mục thức ăn chỉ nhận vật tư nhóm thức ăn |
| BR-F11 | Nước, công, chi phí khác tính tiền theo đơn giá (mặc định trong Cài đặt) |
| BR-F12 | Tăng trưởng: lần cân gần nhất và ước tổng khối lượng |
| BR-F13 | Hao hụt bắt buộc lý do, không vượt số đang có; tính tỷ lệ hao hụt |
| BR-F14 | Sự cố và chăm sóc ghi nội dung; sự cố nặng ghi nhật ký thao tác |
| BR-F15 | Thời điểm ghi không trước ngày bắt đầu lứa, không sau hiện tại |
| BR-F16 | Hủy dòng nhật ký có lý do, trả vật tư về đúng lô, dòng cũ vẫn còn; không hủy dòng cấp giống |
| BR-F17 | Thu hoạch từng phần có phân loại, sinh lô gắn lứa; số con xuất không vượt số đang có |
| BR-F18 | Còn trong thời gian ngưng thuốc thì chặn thu hoạch; vượt cần quyền và lý do |
| BR-F19 | Quyết toán: chi phí trực tiếp + phân bổ chia cho lô thu hoạch theo giá trị bán; còn con / chưa thu cần lý do; khóa lứa |
| BR-F20 | Hủy lứa chỉ khi chưa thu hoạch, bắt buộc lý do |
| BR-F21 | Phân bổ chi phí chung theo số lượng × ngày; tổng đúng bằng số tiền; hủy phân bổ cần lý do |
| BR-F22 | Giá bán chốt ở máy chủ; giảm giá / đổi giá cần quyền và lý do; sửa đơn bắt buộc lý do |
| BR-F23 | Xuất bán theo lô đúng phân loại, không quá số phải xuất; doanh thu tính vào lứa |
| BR-F24 | Thu không quá số phải thu; hoàn tiền cần quyền và lý do |
| BR-F25 | Hủy đơn chỉ khi chưa xuất; đã thu phải hoàn trước |
| BR-F26 | Công nợ nhà cung cấp = nhập mua − đã trả; trả không vượt số nợ |
| BR-F27 | Truy xuất lứa ngược tới lô đầu vào và nhà cung cấp, xuôi tới khách đã nhận |
| BR-F28 | Báo cáo năng suất, hao hụt, thức ăn, giá thành, lãi từng lứa; xuất Excel |
| BR-F29 | Ca thu tiền: tiền mặt dự kiến = đầu ca + thu − hoàn − trả nhà cung cấp; ghi chênh lệch |
| BR-F30 | Cùng `client_key` không tạo trùng lứa, nhật ký, thu hoạch, đơn, khoản thu, phiếu xuất, trả nợ |
| BR-F31 | Nhật ký thao tác ghi người, thời điểm, lý do; công nhân không xem được |

# B. Kiểm soát chung

| Yêu cầu | Cách làm |
|---|---|
| Phân quyền theo vai trò | Chủ trại (toàn quyền), Quản lý (trừ cài đặt, tài khoản), Kỹ thuật, Thủ kho, Công nhân, Kinh doanh / thu ngân, Kế toán — bảng quyền ở `packages/shared/src/roles.ts`; máy chủ kiểm mọi lệnh |
| Ai / lúc nào / vì sao | Sửa, hủy, giảm giá, thanh toán, hoàn tiền, vượt định mức, vượt sức chứa, hao hụt, thu hoạch khi đang ngưng thuốc, hủy / kiểm kê kho, quyết toán, phân bổ ghi `audit_log`; màn *Nhật ký thao tác* lọc theo loại, xuất Excel; lứa và đơn có lịch sử riêng |
| Chống bấm trùng | `client_key` trên mọi thao tác ghi |
| Tìm kiếm, lọc | Lứa theo trạng thái / khu / mã, giống; việc theo ngày / người làm; đơn theo trạng thái / trễ / còn nợ / mã, tên, điện thoại; lô theo mặt hàng, mã, số lô nhà cung cấp; sổ kho theo loại phát sinh |
| Xuất Excel | Báo cáo trang trại, nhật ký thao tác |
| Sao lưu | Tự sao lưu hằng ngày + sao lưu thủ công, giữ N bản (`fa-<thời điểm>-<lý do>.db`) |
| Đối soát cuối ca | Tiền mặt dự kiến gồm thu / hoàn của đơn bán và tiền mặt trả nhà cung cấp; số khoản thu, hoàn, phiếu xuất trong ca |

# C. Kỹ thuật
Realtime qua SSE (`catalog`, `stock`, `production`, `orders`, `shift`). Ghi dữ liệu trong transaction (lồng nhau
bằng savepoint). Fastify 5 + `node:sqlite`; React 19 + Vite + Tailwind 4; `@farm/shared`. Migration chỉ thêm mới
— phần trang trại ở `0002_farm`: `fa_items`, `fa_lots`, `fa_moves`, `fa_areas`, `fa_breeds`, `fa_breed_norms`,
`fa_breed_tasks`, `fa_batches`, `fa_batch_norms`, `fa_logs`, `fa_harvests`, `fa_batch_events`, `fa_tasks`,
`fa_overheads`, `fa_overhead_allocs`, `fa_supplier_payments`, `fa_sales_orders`, `fa_so_lines`, `fa_so_payments`,
`fa_deliveries`, `fa_so_events` (+ các bảng khuôn: `users`, `sessions`, `audit_log`, `idempotency`, `shifts`,
`settings`…).
