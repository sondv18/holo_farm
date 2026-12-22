// SPDX-License-Identifier: GPL-3.0-or-later
// Nội dung các tour của HOLO Farm. Chỉ là dữ liệu: câu tiếng Việt gốc (dịch ở ../i18n.en.ts) + tên data-tour.
// Thêm tour mới: viết một TourDef, thêm vào TOURS, gắn data-tour="..." (hoặc tour="..." trên Card) vào JSX
// của màn tương ứng, thêm bản dịch tiếng Anh vào ../i18n.en.ts. onboarding.test.ts tự kiểm tra selector.
import type { ChecklistItemDef, JourneyDef, TourDef } from '../types.ts';

const welcome: TourDef = {
  id: 'welcome',
  title: 'Chào mừng đến HOLO Farm',
  screen: 'Bắt đầu',
  summary: 'Làm quen menu, nút trợ giúp và cách xem lại hướng dẫn.',
  // Trang Hướng dẫn: vai trò nào cũng vào được (tổng quan chỉ dành cho người có quyền xem báo cáo)
  routes: ['/guide'],
  steps: [
    {
      title: 'Chào mừng đến HOLO Farm',
      body: 'Hướng dẫn sẽ đi lần lượt qua các màn bạn được dùng, theo thứ tự công việc của trang trại. Bấm Tiếp để xem, Bỏ qua để dừng; mở lại và tiếp tục bất cứ lúc nào ở mục Hướng dẫn.',
    },
    {
      target: ['nav-main', 'nav-mobile-menu'],
      title: 'Menu chính',
      body: 'Các màn của trang trại: lứa nuôi trồng, lịch công việc, vật tư và kho, khu và giống, đơn bán, chi phí và công nợ, truy xuất lứa, ca thu tiền, báo cáo... Bạn chỉ thấy các màn mà tài khoản được phép dùng.',
      side: 'right',
    },
    {
      target: 'onb-help',
      title: 'Cần trợ giúp?',
      body: 'Nút ❓ ở góc màn hình mở hướng dẫn từ màn đang xem đến hết, hoặc chỉ màn đó. Trang Hướng dẫn trong menu cho xem lại toàn bộ hoặc tiếp tục từ chỗ dừng.',
      side: 'left',
    },
  ],
};

const dashboard: TourDef = {
  id: 'dashboard',
  title: 'Tổng quan',
  screen: 'Tổng quan',
  summary: 'Việc cần làm để bắt đầu, lứa đang nuôi trồng, việc tới hạn, cảnh báo ngưng thuốc và vật tư.',
  routes: ['/dashboard'],
  perms: ['report.view'],
  steps: [
    {
      target: 'onb-checklist',
      route: '/dashboard',
      optional: true,
      title: 'Việc cần làm để bắt đầu',
      body: 'Danh sách 6 việc tự đánh dấu khi bạn làm xong (tính từ dữ liệu của trại). Bấm một việc để được hướng dẫn từng bước.',
      side: 'bottom',
    },
    {
      target: 'dash-stats',
      route: '/dashboard',
      title: 'Số liệu chính',
      body: 'Số lứa đang nuôi trồng, số con và diện tích; việc hôm nay và việc quá hạn; vật tư dưới mức tối thiểu và lô sắp hết hạn; phải thu khách và phải trả nhà cung cấp.',
      side: 'bottom',
    },
    {
      target: 'dash-lists',
      optional: true,
      title: 'Việc cần để ý',
      body: 'Việc tới hạn trong lịch công việc và các lứa đang nuôi trồng. Lứa còn trong thời gian ngưng thuốc hiện riêng phía trên để không thu hoạch nhầm.',
      side: 'top',
    },
  ],
};

const shop: TourDef = {
  id: 'shop',
  title: 'Thông tin trang trại',
  screen: 'Cài đặt trang trại',
  summary: 'Tên, địa chỉ, đơn giá nước và công mặc định, tài khoản nhận chuyển khoản, dòng cuối phiếu in.',
  routes: ['/settings'],
  perms: ['settings.manage'],
  steps: [
    {
      target: 'settings-shop',
      route: '/settings',
      title: 'Thông tin trang trại',
      body: 'Điền tên trại, địa chỉ, số điện thoại, mã số thuế (in trên phiếu xuất bán và sổ lứa), và đơn giá nước, giờ công mặc định dùng khi ghi nhật ký.',
      side: 'bottom',
    },
    {
      target: 'settings-bank',
      title: 'Tài khoản nhận chuyển khoản',
      body: 'Tài khoản để khách chuyển tiền. Phần mềm không kết nối ngân hàng: thu ngân tự đối chiếu tiền về.',
      side: 'top',
    },
    {
      target: 'settings-save',
      title: 'Lưu',
      body: 'Bấm Lưu thay đổi sau khi sửa. Việc này trong danh sách tự đánh dấu xong khi trại đã có số điện thoại hoặc địa chỉ.',
      side: 'left',
    },
  ],
};

const items: TourDef = {
  id: 'items',
  title: 'Vật tư & kho',
  screen: 'Vật tư & kho',
  summary: 'Thức ăn, thuốc, phân bón, giống và nông sản; tồn theo lô, nhập kho có công nợ, hủy và kiểm kê; sổ kho.',
  routes: ['/items'],
  perms: ['batch.view'],
  steps: [
    {
      target: 'items-filter',
      route: '/items',
      title: 'Tìm và lọc',
      body: 'Gõ mã hoặc tên, lọc vật tư hay sản phẩm. Ba tab: Mặt hàng, Lô đang tồn, Sổ kho.',
      side: 'bottom',
    },
    {
      target: 'items-list',
      optional: true,
      title: 'Tồn kho',
      body: 'Tồn là tổng các lô còn lại, không lô nào âm. Mặt hàng dưới mức tối thiểu có nhãn đỏ. Thuốc có thời gian ngưng sẽ chặn thu hoạch lứa đã dùng.',
      side: 'top',
    },
    {
      target: 'items-receipt',
      optional: true,
      title: 'Nhập kho theo lô',
      body: 'Mỗi lần nhập là một lô: số lượng, giá, nhà cung cấp, số lô nhà cung cấp, hạn dùng, số đã trả ngay (phần còn lại là công nợ). Hủy hoặc kiểm kê lô ở tab Lô đang tồn, bắt buộc ghi lý do.',
      side: 'left',
    },
  ],
};

const areas: TourDef = {
  id: 'areas',
  title: 'Khu & giống',
  screen: 'Khu & giống',
  summary: 'Chuồng, ao, ruộng có sức chứa và diện tích; giống kèm định mức vật tư, năng suất, hao hụt và lịch công việc.',
  routes: ['/areas'],
  perms: ['batch.view'],
  steps: [
    {
      target: 'areas-tabs',
      route: '/areas',
      title: 'Khu và giống',
      body: 'Tab Khu: chuồng trại, ao, ruộng, nhà màng với sức chứa (con) hoặc diện tích (m²). Tab Giống: định mức cho 1 con hoặc 1 m².',
      side: 'bottom',
    },
    {
      target: 'areas-new',
      optional: true,
      title: 'Khai báo giống và định mức',
      body: 'Mỗi giống có con giống hoặc hạt giống cấp lúc mở lứa, thức ăn và vật tư cả chu kỳ, năng suất và hao hụt định mức, lịch công việc theo ngày tuổi. Sửa định mức không ảnh hưởng lứa đang nuôi.',
      side: 'left',
    },
  ],
};

const batches: TourDef = {
  id: 'batches',
  title: 'Lứa nuôi trồng',
  screen: 'Lứa nuôi trồng',
  summary: 'Mở lứa, ghi nhật ký thức ăn, thuốc, nước, công, hao hụt, thu hoạch từng phần, quyết toán giá thành.',
  routes: ['/batches'],
  perms: ['batch.view'],
  steps: [
    {
      target: 'batches-filter',
      route: '/batches',
      title: 'Lọc lứa',
      body: 'Lứa đang nuôi trồng, đã quyết toán hoặc đã hủy; lọc theo khu, tìm theo mã lứa hoặc giống.',
      side: 'bottom',
    },
    {
      target: 'batches-list',
      optional: true,
      title: 'Danh sách lứa',
      body: 'Mỗi lứa có ngày tuổi, số đầu và số đang có, tỷ lệ hao hụt, sản lượng đã thu. Nhãn tím: đang trong thời gian ngưng thuốc; nhãn vàng: có việc quá hạn.',
      side: 'top',
    },
    {
      target: 'batches-new',
      optional: true,
      title: 'Mở lứa',
      body: 'Chọn giống, khu, ngày bắt đầu và số lượng. Phần mềm chốt định mức của giống vào lứa, cấp con giống theo lô và sinh lịch công việc. Vượt sức chứa của khu phải ghi lý do.',
      side: 'left',
    },
    {
      title: 'Một lứa đi qua các bước',
      body: 'Mở lứa → ghi nhật ký hằng ngày (thức ăn và thuốc xuất theo lô, vượt định mức ghi lý do) → cân đo tăng trưởng, ghi hao hụt có lý do → thu hoạch từng phần có phân loại → quyết toán: chi phí chia vào lô thu hoạch, ra giá thành và lãi.',
    },
  ],
};

const tasks: TourDef = {
  id: 'tasks',
  title: 'Lịch công việc',
  screen: 'Lịch công việc',
  summary: 'Việc hôm nay, quá hạn, sắp tới; đánh dấu xong hoặc bỏ qua có lý do.',
  routes: ['/tasks'],
  perms: ['batch.view'],
  steps: [
    {
      target: 'tasks-tabs',
      route: '/tasks',
      title: 'Việc theo ngày',
      body: 'Hôm nay, quá hạn, sắp tới, chưa làm, đã xong. Việc sinh tự động theo ngày tuổi của lứa (tiêm phòng, bón phân, phun thuốc) hoặc thêm tay.',
      side: 'bottom',
    },
    {
      target: 'task-list',
      optional: true,
      title: 'Làm xong hoặc bỏ qua',
      body: 'Bấm Xong khi làm xong. Bỏ qua phải ghi lý do và được lưu vào nhật ký thao tác.',
      side: 'top',
    },
  ],
};

const salesOrders: TourDef = {
  id: 'sales-orders',
  title: 'Đơn bán',
  screen: 'Đơn bán',
  summary: 'Đơn của khách, xuất bán theo lô thu hoạch đúng phân loại, thu tiền và công nợ.',
  routes: ['/sales-orders'],
  perms: ['order.view'],
  steps: [
    {
      target: 'so-filter',
      route: '/sales-orders',
      title: 'Lọc đơn',
      body: 'Đơn đang xử lý, trễ hạn, còn nợ, đã xuất đủ, đã hủy; tìm theo mã đơn, tên khách hoặc số điện thoại.',
      side: 'bottom',
    },
    {
      target: 'so-list',
      optional: true,
      title: 'Danh sách đơn',
      body: 'Mỗi đơn có hẹn giao, tiến độ xuất và số còn nợ. Bấm vào đơn để xác nhận, xuất bán theo lô, thu tiền hoặc hủy.',
      side: 'top',
    },
    {
      target: 'so-new',
      optional: true,
      title: 'Lập đơn',
      body: 'Ghi khách, hẹn giao, sản phẩm, phân loại và số lượng. Đơn giá lấy theo giá bán; đổi giá hoặc giảm giá cần quyền và phải ghi lý do.',
      side: 'left',
    },
  ],
};

const costs: TourDef = {
  id: 'costs',
  title: 'Chi phí & công nợ',
  screen: 'Chi phí & công nợ',
  summary: 'Chi phí chung phân bổ cho các lứa; công nợ và trả nợ nhà cung cấp.',
  routes: ['/costs'],
  perms: ['cost.view'],
  steps: [
    {
      target: 'costs-tabs',
      route: '/costs',
      title: 'Hai phần',
      body: 'Chi phí chung (điện chung, khấu hao, lương quản lý) và công nợ nhà cung cấp vật tư.',
      side: 'bottom',
    },
    {
      target: 'overheads-new',
      optional: true,
      title: 'Phân bổ chi phí chung',
      body: 'Ghi khoản chi theo kỳ rồi bấm Phân bổ: chia cho các lứa có mặt trong kỳ theo số lượng × ngày nuôi trồng, theo chi phí trực tiếp hoặc chia đều. Hủy phân bổ phải ghi lý do.',
      side: 'right',
    },
  ],
};

const trace: TourDef = {
  id: 'trace',
  title: 'Truy xuất lứa',
  screen: 'Truy xuất lứa',
  summary: 'Từ một mã tìm ngược tới giống, thức ăn, thuốc và nhà cung cấp, xuôi tới khách hàng.',
  routes: ['/trace'],
  perms: ['batch.view'],
  steps: [
    {
      target: 'trace-search',
      route: '/trace',
      title: 'Tra một mã',
      body: 'Gõ mã lứa, mã thu hoạch, mã lô, mã phiếu xuất hoặc số lô nhà cung cấp. Kết quả cho biết lứa đã dùng lô giống, thức ăn, thuốc nào của ai, có sự cố gì và đã bán cho khách nào.',
      side: 'bottom',
    },
  ],
};

const shift: TourDef = {
  id: 'shift',
  title: 'Ca thu tiền',
  screen: 'Ca thu tiền',
  summary: 'Mở ca, tiền mặt dự kiến, đóng ca đối soát chênh lệch.',
  routes: ['/shift'],
  perms: ['shift.manage'],
  steps: [
    {
      target: 'shift-open',
      route: '/shift',
      optional: true,
      title: 'Mở ca',
      body: 'Nhập tiền mặt đầu ca. Các khoản thu, hoàn tiền của đơn bán và tiền mặt trả nhà cung cấp trong ca được tính vào ca này.',
      side: 'bottom',
    },
    {
      target: 'shift-current',
      optional: true,
      title: 'Trong ca và đóng ca',
      body: 'Tiền mặt dự kiến = đầu ca + thu − hoàn − trả nhà cung cấp. Cuối ca đếm tiền thực tế, phần mềm ghi chênh lệch.',
      side: 'bottom',
    },
    {
      target: 'shift-history',
      title: 'Các ca trước',
      body: 'Lịch sử ca với tiền dự kiến, tiền đếm thực tế và chênh lệch.',
      side: 'top',
    },
  ],
};

const reports: TourDef = {
  id: 'reports',
  title: 'Báo cáo',
  screen: 'Báo cáo',
  summary: 'Năng suất, hao hụt, tiêu tốn thức ăn, giá thành và lãi từng lứa; chi phí, sản lượng, bán hàng; xuất Excel.',
  routes: ['/reports'],
  perms: ['report.view'],
  steps: [
    {
      target: 'reports-stats',
      route: '/reports',
      title: 'Số liệu kỳ',
      body: 'Chọn khoảng ngày. Doanh thu xuất bán, lãi gộp theo giá lô, chi phí các lứa, phải thu và phải trả.',
      side: 'bottom',
    },
    {
      target: 'reports-batches',
      optional: true,
      title: 'Hiệu quả từng lứa',
      body: 'Mỗi lứa: hao hụt so định mức, sản lượng và năng suất so định mức, thức ăn trên 1 đơn vị sản phẩm, chi phí, giá thành, doanh thu và lãi.',
      side: 'top',
    },
    {
      target: 'reports-export',
      title: 'Xuất Excel',
      body: 'Tải báo cáo về máy để gửi kế toán hoặc lưu trữ.',
      side: 'left',
    },
  ],
};

export const TOURS: TourDef[] = [welcome, dashboard, shop, areas, items, batches, tasks, salesOrders, costs, trace, shift, reports];

/**
 * Hành trình đầy đủ theo thứ tự công việc của trang trại: chuẩn bị (thông tin, khu & giống, vật tư & kho)
 * → lứa nuôi trồng → lịch công việc → đơn bán → chi phí → truy xuất → ca thu tiền → báo cáo. Màn không có quyền thì tự bỏ qua.
 */
export const FULL_JOURNEY: JourneyDef = {
  id: 'journey-full',
  title: 'Hướng dẫn đầy đủ',
  summary: 'Đi lần lượt qua các màn của trang trại, từ khai báo khu, giống, vật tư tới mở lứa, ghi nhật ký, thu hoạch, bán hàng, truy xuất và xem báo cáo.',
  tourIds: ['welcome', 'dashboard', 'shop', 'areas', 'items', 'batches', 'tasks', 'sales-orders', 'costs', 'trace', 'shift', 'reports'],
  autoStartRoles: ['owner'],
};
export const JOURNEYS: JourneyDef[] = [FULL_JOURNEY];

/** Checklist người mới (chỉ hiện cho chủ trại, xem CHECKLIST_PERM). */
export const CHECKLIST: ChecklistItemDef[] = [
  { id: 'shop-info', title: 'Điền thông tin trang trại', tourId: 'shop', fact: 'shopInfo' },
  { id: 'areas', title: 'Khai báo khu, chuồng, ruộng', tourId: 'areas', fact: 'hasArea' },
  { id: 'breeds', title: 'Khai báo giống và định mức', tourId: 'areas', fact: 'hasBreed' },
  { id: 'first-batch', title: 'Mở lứa nuôi trồng đầu tiên', tourId: 'batches', fact: 'hasBatch' },
  { id: 'first-so', title: 'Lập đơn bán đầu tiên', tourId: 'sales-orders', fact: 'hasSalesOrder' },
  { id: 'reports', title: 'Xem báo cáo', tourId: 'reports', events: ['visit:/reports'] },
];

/** Quyền cần có để thấy checklist người mới (chủ trại). */
export const CHECKLIST_PERM = 'settings.manage';
