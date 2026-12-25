/**
 * Danh mục cài đặt (registry): nguồn sự thật cho màn hình Cài đặt — nhóm, nhãn tiếng Việt, kiểu dữ liệu, giới hạn.
 * Mọi khoá trong bảng `settings` sau migrations + seed PHẢI có ở đây (test/settings-ui.test.ts kiểm tra).
 * Khoá lạ (không có ở đây) chỉ hiển thị thô, chỉ đọc. Secret thật (API key, token) nằm ở env/secrets Worker, KHÔNG nằm trong bảng settings;
 * `sensitive: true` / mẫu tên bí mật → giá trị luôn bị che, không bao giờ trả ra API hay ghi vào nhật ký.
 */
import { VN_BANKS, bankOptionLabel } from "../lib/vn-banks";
import { parseWorkdayTiers } from "./hr-common";
import { unknownVars } from "./message-templates";
import { NUM_LOCALE } from "../lib/num";

export type SettingType = "vnd" | "bp" | "int" | "bool" | "enum" | "multi" | "intlist" | "text" | "pit";

export const GROUPS = [
  "Ngưỡng duyệt", "Bán hàng & giá", "Công nợ", "Online/website", "Tích điểm & khuyến mãi",
  "Thanh toán SePay", "Nhân sự & lương", "Chấm công", "Thuế TNCN", "Giá đối thủ", "In ấn", "Hệ thống",
] as const;
export type SettingGroup = (typeof GROUPS)[number];

export interface SettingDef {
  key: string;
  group: SettingGroup;
  label: string;
  help: string;
  type: SettingType;
  unit?: string; // hậu tố hiển thị: ngày, giờ, phút, giây, mét...
  min?: number;
  max?: number;
  options?: { value: string; label: string }[]; // enum / multi
  maxLen?: number;
  sensitive?: boolean;
  allowEmpty?: boolean; // intlist / text: cho phép để trống
  /** Gợi ý cho giao diện khi type = "text": time = giờ HH:MM, tiers = bảng bậc công "phút:công×10,...". */
  format?: "time" | "tiers";
}

const o = (...p: [string, string][]) => p.map(([value, label]) => ({ value, label }));

export const SETTING_DEFS: SettingDef[] = [
  // ===== Ngưỡng duyệt =====
  { key: "approval.discount_pct_bp", group: "Ngưỡng duyệt", label: "Giảm giá đơn lẻ cần duyệt khi vượt", help: "Thu ngân giảm giá một đơn vượt mức % này thì phải được quản lý duyệt.", type: "bp", min: 0, max: 10000 },
  { key: "approval.cash_out_vnd", group: "Ngưỡng duyệt", label: "Phiếu chi cần chủ duyệt khi vượt", help: "Phiếu chi có số tiền lớn hơn mức này sẽ chờ chủ cửa hàng duyệt.", type: "vnd", min: 0, max: 10_000_000_000 },
  { key: "approval.waste_pct_bp", group: "Ngưỡng duyệt", label: "Hao hụt báo quản lý khi vượt", help: "Hao hụt vượt % lượng nhập thì báo quản lý.", type: "bp", min: 0, max: 10000 },
  { key: "approval.count_diff_vnd", group: "Ngưỡng duyệt", label: "Chênh lệch kiểm kê cần chủ duyệt khi vượt", help: "Giá trị chênh lệch kiểm kê lớn hơn mức này cần chủ duyệt.", type: "vnd", min: 0, max: 10_000_000_000 },
  { key: "approval.internal_use_vnd", group: "Ngưỡng duyệt", label: "Xuất dùng nội bộ cần duyệt khi vượt", help: "Phiếu xuất dùng nội bộ (ăn thử, hàng mẫu, tặng...) có giá trị theo giá vốn lớn hơn mức này cần quản lý hoặc chủ duyệt. Người lập không có quyền duyệt kho thì luôn chờ duyệt.", type: "vnd", min: 0, max: 10_000_000_000 },
  { key: "waste.photo_required_vnd", group: "Ngưỡng duyệt", label: "Xuất huỷ bắt buộc ảnh chứng từ từ giá trị", help: "Phiếu xuất huỷ có giá trị theo giá vốn từ mức này, hoặc có lô đang cách ly, phải đính kèm ít nhất một ảnh trước khi ghi sổ. Đặt 0 = tắt.", type: "vnd", min: 0, max: 10_000_000_000 },
  { key: "approval.writeoff_vnd", group: "Ngưỡng duyệt", label: "Xoá nợ / chiết khấu công nợ cần chủ duyệt khi vượt", help: "Đặt 0 = luôn phải duyệt.", type: "vnd", min: 0, max: 10_000_000_000 },
  { key: "approval.pos_return_vnd", group: "Ngưỡng duyệt", label: "Trả hàng tại quầy cần quản lý duyệt khi vượt", help: "Thu ngân chỉ tự trả hàng cho đơn của ca đang mở, giá trị không vượt mức này và hàng nhập lại kho; ngoài ra cần quản lý duyệt.", type: "vnd", min: 0, max: 10_000_000_000 },
  { key: "approval.shift_cash_out_vnd", group: "Ngưỡng duyệt", label: "Chi két trong ca cần quản lý duyệt khi vượt", help: "Thu ngân chi tiền mặt từ két trong ca (chi lặt vặt, tạm ứng, nộp két giữa ca) vượt mức này phải có quản lý duyệt bằng PIN.", type: "vnd", min: 0, max: 10_000_000_000 },
  { key: "approval.quote_discount_bp", group: "Ngưỡng duyệt", label: "Báo giá thấp hơn bảng giá cần duyệt khi vượt", help: "Báo giá sỉ thấp hơn bảng giá quá % này cần duyệt.", type: "bp", min: 0, max: 10000 },
  { key: "approval.po_vnd", group: "Ngưỡng duyệt", label: "Đơn đặt NCC cần chủ duyệt khi vượt", help: "Đơn đặt NCC có giá trị lớn hơn mức này phải chờ chủ cửa hàng duyệt (quản lý chỉ duyệt được đơn nhỏ hơn).", type: "vnd", min: 0, max: 10_000_000_000 },
  { key: "approval.purchase_return_vnd", group: "Ngưỡng duyệt", label: "Trả hàng nhà cung cấp cần chủ duyệt khi vượt", help: "Phiếu trả hàng NCC có giá trị lớn hơn mức này cần chủ duyệt (vì giảm công nợ phải trả). Người lập không có quyền duyệt kho thì luôn chờ duyệt. [Cần xác nhận]", type: "vnd", min: 0, max: 10_000_000_000 },

  // ===== Bán hàng & giá =====
  { key: "costing.method", group: "Bán hàng & giá", label: "Phương pháp tính giá vốn", help: "Theo lô nhập (lot) hoặc bình quân gia quyền (average).", type: "enum", options: o(["lot", "Theo lô nhập"], ["average", "Bình quân"]) },
  { key: "pos.approval_pin_enabled", group: "Bán hàng & giá", label: "Duyệt bằng PIN tại quầy", help: "Bật: quản lý nhập PIN ngay tại quầy để duyệt giảm giá, bán dưới vốn, ghi nợ, trả hàng, chi két thay vì thu ngân chờ duyệt từ xa. Mọi lần duyệt đều ghi nhật ký.", type: "bool" },
  { key: "pos.tare_enabled", group: "Bán hàng & giá", label: "Trừ bì khi cân", help: "Bật: khi cân có thể chọn hộp/túi để trừ khối lượng bì; khối lượng bán là khối lượng tịnh.", type: "bool" },
  { key: "pos.manual_qr_confirm_enabled", group: "Bán hàng & giá", label: "Xác nhận VietQR thủ công", help: "Bật: quản lý được xác nhận mã VietQR đã nhận tiền khi SePay báo chậm (kèm mã tham chiếu ngân hàng và lý do). Khi giao dịch thật về sẽ tự khớp.", type: "bool" },
  { key: "pos.shift_max_open_hours", group: "Bán hàng & giá", label: "Ca mở quá bao lâu thì báo quản lý", help: "Ca bán hàng còn mở quá số giờ này sẽ báo cho quản lý (mỗi ca báo một lần).", type: "int", unit: "giờ", min: 1, max: 72 },
  { key: "pos.allow_offline", group: "Bán hàng & giá", label: "Cho phép bán hàng khi mất mạng", help: "Bật: thu ngân vẫn lập đơn offline và đồng bộ lại sau.", type: "bool" },
  { key: "pos.offline_max_age_hours", group: "Bán hàng & giá", label: "Đơn bán offline đồng bộ chậm tối đa", help: "Đơn lập khi mất mạng được ghi theo giờ bán gốc; đồng bộ chậm quá số giờ này thì bị từ chối để quản lý xử lý.", type: "int", unit: "giờ", min: 1, max: 720 },
  { key: "pos.offline_price_tolerance_bp", group: "Bán hàng & giá", label: "Ngưỡng chấp nhận giá đã hiển thị khi offline", help: "Đơn offline giữ giá khách đã thấy nếu lệch bảng giá tại lúc bán không quá mức % này; vượt thì từ chối đồng bộ.", type: "bp", min: 0, max: 10000 },
  { key: "purchase.vat_mode", group: "Công nợ", label: "Thuế GTGT đầu vào của phiếu nhập", help: "Không theo dõi / Tính vào giá vốn (mặc định: giá nhập đã gồm thuế) / Khấu trừ (giá nhập chưa thuế, VAT tách riêng và cộng vào số cần trả NCC). Chỉ bật Khấu trừ khi kế toán xác nhận hình thức thuế. [Cần xác nhận]", type: "enum", options: o(["off", "Không theo dõi"], ["cost", "Tính vào giá vốn"], ["deduct", "Khấu trừ"]) },
  { key: "purchase.price_alert_pct", group: "Công nợ", label: "Cảnh báo giá nhập lệch so với lần nhập trước", help: "Khi giá nhập một mặt hàng lệch hơn mức % này so với lần nhập gần nhất, phiếu nhập báo ngay ở dòng (vẫn ghi sổ được).", type: "int", unit: "%", min: 0, max: 1000 },
  { key: "purchase.provisional_alert_days", group: "Công nợ", label: "Cảnh báo hoá đơn mua tạm tính quá", help: "Phiếu nhập chưa có số hoá đơn NCC (tạm tính) quá số ngày này thì báo nhắc chốt hoá đơn.", type: "int", unit: "ngày", min: 1, max: 365 },
  { key: "purchase.warehouse_cash_limit_vnd", group: "Công nợ", label: "Hạn mức thủ kho trả tiền mặt cho NCC mỗi ngày", help: "Thủ kho được ghi \"đã trả tiền mặt cho NCC\" ngay khi nhập hàng (ở chợ) tới mức này mỗi ngày; kế toán đối soát sau. 0 = không cho thủ kho trả. [Cần xác nhận]", type: "vnd", min: 0, max: 10_000_000_000 },
  { key: "pos.retail_credit_enabled", group: "Công nợ", label: "Cho phép bán nợ tại quầy", help: "Bật: thu ngân ghi nợ phần còn thiếu cho khách đã được đặt hạn mức nợ. Hạn mức dùng chung với đơn sỉ (nợ hoá đơn + đơn sỉ đang mở). Mặc định bật; khách chưa có hạn mức thì POS báo đặt hạn mức.", type: "bool" },
  { key: "pos.retail_credit_default_terms_days", group: "Công nợ", label: "Kỳ hạn nợ mặc định khi bán nợ tại quầy", help: "Số ngày khách phải trả kể từ ngày mua, dùng khi khách chưa được đặt kỳ hạn riêng.", type: "int", unit: "ngày", min: 0, max: 365 },
  { key: "customers.debt_alert_enabled", group: "Công nợ", label: "Cảnh báo khách nợ trên Tổng quan", help: "Bật: Tổng quan hiện danh sách khách nợ vượt hạn mức hoặc quá hạn (chỉ người có quyền xem công nợ). Chỉ cảnh báo, không chặn bán hàng.", type: "bool" },
  { key: "customers.debt_max_days", group: "Công nợ", label: "Số ngày nợ tối đa trước khi cảnh báo", help: "Khách có hoá đơn nợ quá số ngày này kể từ ngày xuất thì vào danh sách cảnh báo. 0 = không dùng. Chỉ cảnh báo, không chặn.", type: "int", unit: "ngày", min: 0, max: 365 },
  { key: "prices.min_margin_bp", group: "Bán hàng & giá", label: "Biên lãi tối thiểu khi đổi giá", help: "Đổi giá bán thấp hơn giá vốn bình quân cộng biên này bị chặn (người có quyền duyệt giá được bỏ qua kèm lý do). Giá bằng hoặc thấp hơn vốn luôn bị chặn khi bật. Đặt 0 = tắt.", type: "bp", min: 0, max: 10000 },
  { key: "products.cover_window_days", group: "Bán hàng & giá", label: "Cửa sổ tính 'còn bán được'", help: "Số ngày bán gần nhất dùng để tính tốc độ bán và số ngày hàng còn bán được ở danh sách hàng hoá (7, 14 hoặc 30).", type: "enum", options: o(["7", "7 ngày"], ["14", "14 ngày"], ["30", "30 ngày"]) },
  { key: "quote.valid_days", group: "Bán hàng & giá", label: "Hiệu lực báo giá sỉ", help: "Số ngày báo giá còn hiệu lực kể từ ngày lập.", type: "int", unit: "ngày", min: 1, max: 365 },
  { key: "invoice.vat_rate_bp", group: "Bán hàng & giá", label: "Thuế suất GTGT mặc định", help: "Hộ kinh doanh thường để 0%.", type: "bp", min: 0, max: 3000 },
  { key: "b2b.vat_by_customer", group: "Bán hàng & giá", label: "Đơn sỉ: thuế GTGT theo loại khách", help: "Bật (mặc định): đơn sỉ, báo giá, website B2B tính thuế cả đơn theo loại khách trong hồ sơ (Công ty/HTX → KKKNT, Hộ kinh doanh / Cá nhân → 5%), nhân viên không đổi được trên đơn. Tắt: thuế theo mặt hàng, chọn tay từng dòng như trước.", type: "bool" },
  { key: "pos.vat_by_customer", group: "Bán hàng & giá", label: "Bán lẻ: thuế GTGT theo loại khách", help: "Bật: đơn Thu tiền ngay tính thuế cả đơn theo loại khách trong hồ sơ (Công ty/HTX → KKKNT, Hộ kinh doanh / Cá nhân → 5%; khách lẻ không chọn tên tính là Cá nhân), thu ngân không đổi được. Tắt: thuế từng dòng chọn tay, mặc định 0%. Đơn sỉ, báo giá, website B2B luôn theo loại khách.", type: "bool" },
  { key: "product.default_vat_bp", group: "Bán hàng & giá", label: "Thuế suất GTGT mặc định cho hàng mới", help: "Dùng khi chưa chọn khách (tra giá đơn sỉ) và cho bán lẻ khi tắt \"thuế theo loại khách\". Đơn sỉ, báo giá đã chọn khách tính theo loại khách (12/12/2026).", type: "bp", min: 0, max: 3000 },
  { key: "b2b.suggest_before_general", group: "Bán hàng & giá", label: "Đơn sỉ: ưu tiên giá gợi ý hơn Giá chung", help: "Bật: hàng không có bảng giá riêng của khách / bảng giá sỉ của nhóm thì đơn sỉ lấy giá bán lần trước cho khách, chưa mua thì giá nhập gần nhất × (1 + % lãi); chỉ khi không gợi ý được mới dùng Giá chung (giá bán lẻ). Tắt: Giá chung trước, chỉ gợi ý khi hàng chưa có giá nào.", type: "bool" },
  { key: "b2b.suggest_margin_bp", group: "Bán hàng & giá", label: "Gợi ý giá sỉ: % lãi cộng vào giá nhập (mức chung)", help: "Hàng chưa có giá bán sỉ: gợi ý giá bán lần trước cho đúng khách đó; khách chưa mua lần nào thì = giá nhập gần nhất × (1 + % này), làm tròn lên nghìn đồng. Nhóm khách có đặt \"% lãi gợi ý giá\" riêng (Khách hàng → Nhóm khách) thì dùng mức của nhóm. Chỉ là gợi ý, nhân viên sửa được.", type: "bp", min: 0, max: 10000 },
  { key: "recurring.auto_generate", group: "Bán hàng & giá", label: "Tự sinh đơn sỉ lặp lại", help: "Bật: hệ thống tự tạo đơn sỉ định kỳ cho ngày mai lúc 08:00.", type: "bool" },
  { key: "reorder.lookback_days", group: "Bán hàng & giá", label: "Gợi ý đặt hàng: số ngày tính tốc độ bán", help: "Tốc độ bán được tính trên số ngày gần nhất này.", type: "int", unit: "ngày", min: 1, max: 365 },
  { key: "stock.allow_negative", group: "Bán hàng & giá", label: "Cho phép bán khi hết tồn (tồn âm)", help: "Bật: bán lẻ (POS), giao đơn sỉ, giao đơn online vẫn xuất được khi kho hết; phần thiếu ghi tồn âm với giá vốn tạm (bình quân hiện tại) và tự bù khi nhập hàng, chênh lệch giá vốn vào báo cáo lãi lỗ. Tắt: thiếu tồn thì chặn như cũ.", type: "bool" },
  { key: "po.allow_short_confirm", group: "Bán hàng & giá", label: "Cho xác nhận đơn khi thiếu hàng (chờ hàng về)", help: "Bật: đơn sỉ / đơn online đặt trước giao ngày sau vẫn xác nhận được, giữ phần có tồn và ghi phần thiếu để đặt NCC. Tắt: thiếu hàng thì chặn như cũ.", type: "bool" },
  { key: "po.cutoff_time", group: "Bán hàng & giá", label: "Giờ chốt đêm gom phần thiếu thành đơn đặt NCC", help: "Giờ Việt Nam, dạng HH:MM. Đơn nhập trước giờ này (kể cả sau nửa đêm) thuộc ngày chốt của buổi tối hôm trước. Có nút \"Chốt ngay\" nếu nhập đơn xong sớm.", type: "text", maxLen: 5 },
  { key: "po.horizon_days", group: "Bán hàng & giá", label: "Đơn đặt NCC: gom phần thiếu của đơn giao trong N ngày tới", help: "Chỉ phần thiếu của đơn có ngày giao trong số ngày này (tính cả hôm nay) mới vào đơn đặt NCC.", type: "int", unit: "ngày", min: 0, max: 30 },
  { key: "ncc.portal_enabled", group: "Online/website", label: "Bật cổng nhà cung cấp (/ncc)", help: "Bật: nhà cung cấp được mời đăng nhập cổng trên website để xem/xác nhận đơn đặt hàng, công nợ và thanh toán. Tắt: NCC không đăng nhập được và phiên đang mở bị từ chối. [Cần xác nhận]", type: "bool" },
  { key: "ncc.invite_ttl_hours", group: "Online/website", label: "Hạn link mời vào cổng nhà cung cấp", help: "Link mời / đặt mật khẩu dùng một lần, hết hạn sau số giờ này. [Cần xác nhận]", type: "int", unit: "giờ", min: 1, max: 720 },
  { key: "bulk.rule_accent", group: "Bán hàng & giá", label: "Nhập hàng loạt: không phân biệt dấu, chữ hoa/thường", help: "Bật: \"hanh boc\" = \"Hành bóc\" khi nhận tên hàng trong tin nhắn khách. Tắt: phải gõ đúng dấu.", type: "bool" },
  { key: "bulk.rule_reorder", group: "Bán hàng & giá", label: "Nhập hàng loạt: đảo thứ tự từ", help: "Bật: \"cải bắp\" = \"bắp cải\" khi cùng tập từ.", type: "bool" },
  { key: "bulk.rule_generic", group: "Bán hàng & giá", label: "Nhập hàng loạt: bỏ từ chung ở đầu", help: "Bật: bỏ \"rau\", \"quả\", \"trái\", \"củ\" ở đầu tên: \"rau muống\" = \"muống\".", type: "bool" },
  { key: "bulk.rule_typo", group: "Bán hàng & giá", label: "Nhập hàng loạt: cho sai chính tả nhẹ", help: "Bật: sai tối đa 2 chữ với tên từ 4 ký tự thì gợi ý (luôn hỏi lại nhân viên, không tự khớp).", type: "bool" },
  { key: "bulk.image_daily_limit", group: "Bán hàng & giá", label: "Nhập hàng loạt: số ảnh bảng đọc bằng AI mỗi ngày", help: "Giới hạn số ảnh bảng (nguồn Ảnh bảng) được gửi cho Cloudflare Workers AI mỗi ngày (giờ Việt Nam), cho cả cửa hàng. Vượt thì phải dán bảng từ Excel. Gói miễn phí của Workers AI đủ khoảng 50–60 ảnh/ngày.", type: "int", unit: "ảnh", min: 1, max: 1000 },
  { key: "reorder.cover_days", group: "Bán hàng & giá", label: "Gợi ý đặt hàng: số ngày tồn mục tiêu", help: "Số ngày bán đủ hàng mong muốn sau khi hàng về.", type: "int", unit: "ngày", min: 1, max: 90 },
  { key: "gift.target_margin_bp", group: "Bán hàng & giá", label: "Giỏ quà: biên lãi mục tiêu mặc định", help: "Màn Thiết kế giỏ quà dùng mức này làm biên lãi ban đầu khi đặt giá (giá = giá vốn / (1 − biên)). Có thể đổi riêng cho từng giỏ.", type: "bp", min: 0, max: 9500 },
  { key: "gift.round_to", group: "Bán hàng & giá", label: "Giỏ quà: làm tròn LÊN giá bán theo", help: "Giá bán đề xuất của giỏ quà được làm tròn lên theo bậc này.", type: "enum", options: o(["1000", "1.000đ"], ["10000", "10.000đ"], ["50000", "50.000đ"]) },
  { key: "gift.min_margin_alert_bp", group: "Bán hàng & giá", label: "Giỏ quà: cảnh báo khi biên thực thấp hơn", help: "Khi giá vốn thành phần tăng làm biên thực của giỏ xuống dưới mức này, hệ thống báo trên màn Thiết kế giỏ quà. Giá bán KHÔNG tự đổi. Có thể đặt ngưỡng riêng cho từng giỏ.", type: "bp", min: 0, max: 9500 },

  // ===== Công nợ =====
  { key: "debt.aging_buckets", group: "Công nợ", label: "Mốc tuổi nợ", help: "Các mốc ngày, cách nhau dấu phẩy và tăng dần. Ví dụ 30,60,90.", type: "intlist", min: 1, max: 3650 },
  { key: "debt.allocation", group: "Công nợ", label: "Cách gạch nợ khi khách trả tiền", help: "Hiện hệ thống gạch hoá đơn cũ nhất trước.", type: "enum", options: o(["oldest_first", "Hoá đơn cũ nhất trước"]) },
  { key: "debt.small_writeoff_vnd", group: "Công nợ", label: "Khách chuyển thiếu: được chấp nhận một chạm", help: "Khách chuyển khoản thiếu dưới số tiền này thì nhân viên ghi xoá nợ ngay (kèm lý do); trên mức này phải chờ duyệt.", type: "int", unit: "VND", min: 0, max: 100000000 },
  { key: "remind.days_before_due", group: "Công nợ", label: "Nhắc nợ trước hạn", help: "Nhắc khách sỉ trước ngày đến hạn bao nhiêu ngày.", type: "int", unit: "ngày", min: 0, max: 60 },
  { key: "einvoice.provider", group: "Công nợ", label: "Nhà cung cấp hoá đơn điện tử", help: "fake = chạy thử; misa chỉ chọn được khi đã cấu hình kết nối MISA (secrets). Có thể đổi thêm ở màn Tích hợp.", type: "enum", options: o(["fake", "Chạy thử (fake)"], ["misa", "MISA"]) },
  { key: "einvoice.auto_issue_b2b", group: "Công nợ", label: "Tự phát hành hoá đơn điện tử khi xuất hoá đơn sỉ", help: "Bật: phát hành HĐĐT tự động cho hoá đơn B2B.", type: "bool" },
  { key: "einvoice.misa_send_discount", group: "Công nợ", label: "Gửi chiết khấu dòng/đơn sang MISA", help: "Gửi chiết khấu dòng/đơn sang MISA (DiscountRate, DiscountAmount, AmountAfterDiscount, TotalSaleAmount, TotalDiscountAmount). Chỉ bật khi đã xác nhận với MISA đúng tên trường. Tắt: gửi như cũ (Amount = số sau chiết khấu, không có trường chiết khấu).", type: "bool" },

  // ===== Online/website =====
  { key: "online.weight_tolerance_bp", group: "Online/website", label: "Dung sai lệch cân đơn online", help: "Lệch cân trong mức này thì tự chấp nhận; vượt thì khách phải xác nhận lại.", type: "bp", min: 0, max: 10000 },
  { key: "online.hold_minutes_transfer", group: "Online/website", label: "Giữ đơn chuyển khoản chờ tiền", help: "Quá số phút này chưa nhận được tiền thì huỷ đơn.", type: "int", unit: "phút", min: 1, max: 1440 },
  { key: "online.auto_confirm", group: "Online/website", label: "Tự xác nhận đơn online khi đủ hàng", help: "Tắt: nhân viên xác nhận thủ công.", type: "bool" },
  { key: "online.cancel_fee_policy", group: "Online/website", label: "Phí giao khi huỷ đơn (tham số cũ, không còn dùng)", help: "Đã thay bằng ba tham số theo giai đoạn ngay bên dưới. Giữ lại để tương thích dữ liệu cũ.", type: "enum", options: o(["shop", "Cửa hàng chịu"], ["customer", "Khách chịu"]) },
  { key: "online.cancel_fee_before_prepare", group: "Online/website", label: "Phí giao khi huỷ đơn: chưa soạn hàng", help: "Đơn mới / đã xác nhận / chờ thanh toán, chưa soạn hàng. Mặc định: cửa hàng chịu (miễn phí giao cho khách).", type: "enum", options: o(["shop", "Cửa hàng chịu (hoàn phí giao)"], ["customer", "Khách chịu (giữ phí giao)"]) },
  { key: "online.cancel_fee_preparing", group: "Online/website", label: "Phí giao khi huỷ đơn: đã soạn / đóng gói", help: "Đơn đang soạn hoặc đã đóng gói. Mặc định: khách chịu phí giao.", type: "enum", options: o(["shop", "Cửa hàng chịu (hoàn phí giao)"], ["customer", "Khách chịu (giữ phí giao)"]) },
  { key: "online.cancel_fee_shipping", group: "Online/website", label: "Phí giao khi huỷ đơn: giao thất bại", help: "Đơn đã giao cho shipper nhưng giao không thành công rồi trả hàng (đơn đang giao chỉ huỷ được sau khi chuyển sang giao thất bại). Mặc định: khách chịu phí giao.", type: "enum", options: o(["shop", "Cửa hàng chịu (hoàn phí giao)"], ["customer", "Khách chịu (giữ phí giao)"]) },
  { key: "online.pack_recalc_promo", group: "Online/website", label: "Tính lại khuyến mãi sau khi cân hàng", help: "Bật: sau khi cân/đóng gói, khuyến mãi % và voucher được tính lại theo tiền hàng thực tế; voucher không còn đủ điều kiện thì bỏ giảm giá và hoàn lượt dùng.", type: "bool" },
  { key: "online.pack_recalc_shipping", group: "Online/website", label: "Xét lại ngưỡng miễn phí giao sau khi cân hàng", help: "Bật: tiền hàng thực tế dưới ngưỡng miễn phí giao của khu vực thì thu phí giao hàng (và ngược lại).", type: "bool" },
  { key: "online.max_open_orders_per_phone", group: "Online/website", label: "Số đơn chưa xác nhận tối đa mỗi SĐT / tài khoản", help: "Chống giữ hàng bằng đơn ảo: một số điện thoại (24 giờ gần nhất) hoặc một tài khoản (đơn COD) có quá số đơn mới / chờ thanh toán này thì không đặt thêm được cho tới khi cửa hàng xử lý.", type: "int", unit: "đơn", min: 1, max: 100 },
  { key: "online.cod_unconfirmed_hours", group: "Online/website", label: "Tự huỷ đơn COD chưa được xác nhận sau", help: "Đơn COD (khách vãng lai và tài khoản) ở trạng thái mới quá số giờ này mà chưa ai xác nhận thì tự huỷ và nhả tồn. 0 = tắt.", type: "int", unit: "giờ", min: 0, max: 720 },
  { key: "b2b.delivery_windows", group: "Bán hàng & giá", label: "Khung giờ giao đơn sỉ", help: "Các khung giờ nhà hàng có thể chọn, cách nhau dấu phẩy, dạng 06:00-08:00.", type: "text", maxLen: 200 },
  { key: "b2b.max_discount_bp", group: "Bán hàng & giá", label: "Chiết khấu đơn sỉ tối đa không cần duyệt", help: "Chiết khấu (tính trên tiền hàng) vượt mức này cần quyền duyệt đơn sỉ. 500 = 5%.", type: "int", unit: "bp (100 = 1%)", min: 0, max: 10000 },
  { key: "b2b.weight_tolerance_bp", group: "Bán hàng & giá", label: "Dung sai hàng cân khi giao", help: "Số thực giao lệch so với đặt quá mức này (hàng bán theo cân) thì phải ghi lý do. 500 = 5%.", type: "int", unit: "bp (100 = 1%)", min: 0, max: 10000 },
  { key: "b2b.return_max_days", group: "Bán hàng & giá", label: "Trả hàng sỉ: số ngày tối đa", help: "Quá số ngày kể từ ngày giao thì trả hàng cần quyền duyệt và mặc định không nhập lại kho (hao hụt).", type: "int", unit: "ngày", min: 0, max: 365 },
  { key: "message.tpl.order_confirm", group: "Bán hàng & giá", label: "Mẫu tin Zalo: Xác nhận đơn", help: "Chủ cửa hàng sửa. Dùng biến trong ngoặc nhọn như {ten_khach}, {ma_don}, {tong} (danh sách ở màn Mẫu tin). Biến lạ bị từ chối; không có biến giá vốn.", type: "text", maxLen: 1000 },
  { key: "message.tpl.preparing", group: "Bán hàng & giá", label: "Mẫu tin Zalo: Đang soạn hàng", help: "Chủ cửa hàng sửa. Dùng biến trong ngoặc nhọn như {ten_khach}, {ma_don}, {tong} (danh sách ở màn Mẫu tin). Biến lạ bị từ chối; không có biến giá vốn.", type: "text", maxLen: 1000 },
  { key: "message.tpl.delivered", group: "Bán hàng & giá", label: "Mẫu tin Zalo: Đã giao hàng", help: "Chủ cửa hàng sửa. Dùng biến trong ngoặc nhọn như {ten_khach}, {ma_don}, {tong} (danh sách ở màn Mẫu tin). Biến lạ bị từ chối; không có biến giá vốn.", type: "text", maxLen: 1000 },
  { key: "message.tpl.invoice", group: "Bán hàng & giá", label: "Mẫu tin Zalo: Gửi hoá đơn + QR", help: "Chủ cửa hàng sửa. Dùng biến trong ngoặc nhọn như {ten_khach}, {ma_don}, {tong} (danh sách ở màn Mẫu tin). Biến lạ bị từ chối; không có biến giá vốn.", type: "text", maxLen: 1000 },
  { key: "message.tpl.paid", group: "Bán hàng & giá", label: "Mẫu tin Zalo: Đã nhận tiền", help: "Chủ cửa hàng sửa. Dùng biến trong ngoặc nhọn như {ten_khach}, {ma_don}, {tong} (danh sách ở màn Mẫu tin). Biến lạ bị từ chối; không có biến giá vốn.", type: "text", maxLen: 1000 },
  { key: "message.tpl.reminder_soon", group: "Bán hàng & giá", label: "Mẫu tin Zalo: Nhắc nợ sắp đến hạn", help: "Chủ cửa hàng sửa. Dùng biến trong ngoặc nhọn như {ten_khach}, {ma_don}, {tong} (danh sách ở màn Mẫu tin). Biến lạ bị từ chối; không có biến giá vốn.", type: "text", maxLen: 1000 },
  { key: "message.tpl.reminder_overdue", group: "Bán hàng & giá", label: "Mẫu tin Zalo: Nhắc nợ quá hạn", help: "Chủ cửa hàng sửa. Dùng biến trong ngoặc nhọn như {ten_khach}, {ma_don}, {tong} (danh sách ở màn Mẫu tin). Biến lạ bị từ chối; không có biến giá vốn.", type: "text", maxLen: 1000 },
  { key: "message.tpl.reminder_late", group: "Bán hàng & giá", label: "Mẫu tin Zalo: Nhắc nợ quá hạn nặng", help: "Chủ cửa hàng sửa. Dùng biến trong ngoặc nhọn như {ten_khach}, {ma_don}, {tong} (danh sách ở màn Mẫu tin). Biến lạ bị từ chối; không có biến giá vốn.", type: "text", maxLen: 1000 },
  { key: "message.tpl.thanks", group: "Bán hàng & giá", label: "Mẫu tin Zalo: Cảm ơn", help: "Chủ cửa hàng sửa. Dùng biến trong ngoặc nhọn như {ten_khach}, {ma_don}, {tong} (danh sách ở màn Mẫu tin). Biến lạ bị từ chối; không có biến giá vốn.", type: "text", maxLen: 1000 },
  { key: "message.tpl.short_stock", group: "Bán hàng & giá", label: "Mẫu tin Zalo: Đơn thiếu hàng", help: "Chủ cửa hàng sửa. Dùng biến trong ngoặc nhọn như {ten_khach}, {ma_don}, {tong} (danh sách ở màn Mẫu tin). Biến lạ bị từ chối; không có biến giá vốn.", type: "text", maxLen: 1000 },
  { key: "b2b.backorder_on_short", group: "Bán hàng & giá", label: "Giao thiếu đơn sỉ: tự tạo đơn bổ sung", help: "Bật: phần đặt nhưng chưa giao (không phải hàng bị từ chối) được tạo thành đơn bổ sung chờ xác nhận. Có thể chọn lại ở từng lần xác nhận giao.", type: "bool" },
  { key: "payment.methods", group: "Online/website", label: "Phương thức thanh toán đơn online", help: "COD, chuyển khoản, cổng thanh toán.", type: "multi", options: o(["cod", "COD"], ["transfer", "Chuyển khoản"], ["gateway", "Cổng thanh toán"]) },
  { key: "payment.bank_bin", group: "Online/website", label: "Ngân hàng nhận tiền", help: "Ngân hàng của tài khoản nhận tiền, dùng tạo mã VietQR. Phải trùng ngân hàng đã liên kết trên SePay. Ngân hàng ghi \"API: chỉ qua VA\": nếu tài khoản kết nối API không có SMS thì ô Số tài khoản phải là số VA; kết nối có SMS nhận cả tài khoản chính (xem docs/SEPAY.md).", type: "enum", options: VN_BANKS.map((b) => ({ value: b.bin, label: bankOptionLabel(b) })) },
  { key: "payment.bank_account", group: "Online/website", label: "Số tài khoản nhận tiền", help: "Hiển thị cho khách khi chuyển khoản.", type: "text", maxLen: 30 },
  { key: "payment.bank_account_name", group: "Online/website", label: "Tên chủ tài khoản", help: "Viết hoa không dấu, đúng như ngân hàng.", type: "text", maxLen: 100 },
  { key: "shop.name", group: "Online/website", label: "Tên cửa hàng trên website", help: "Hiển thị trên website bán hàng và email.", type: "text", maxLen: 100 },
  { key: "shop.hotline", group: "Online/website", label: "Hotline", help: "Số điện thoại hiển thị cho khách (dùng làm mặc định cho mẫu in nếu SĐT in phiếu để trống).", type: "text", maxLen: 60 },
  { key: "shop.tagline", group: "Online/website", label: "Khẩu hiệu cửa hàng", help: "Hiện dưới tên cửa hàng ở đầu trang website.", type: "text", maxLen: 60, allowEmpty: true },
  { key: "shop.zalo", group: "Online/website", label: "Số Zalo", help: "Số Zalo nhận tin nhắn của khách, hiện ở chân trang website.", type: "text", maxLen: 30, allowEmpty: true },
  { key: "shop.email", group: "Online/website", label: "Email liên hệ", help: "Hiện ở chân trang website.", type: "text", maxLen: 100, allowEmpty: true },
  { key: "shop.address", group: "Online/website", label: "Địa chỉ cửa hàng", help: "Hiện ở chân trang website. Mẫu in dùng địa chỉ cửa hàng trong danh mục Cửa hàng, trống thì dùng địa chỉ này.", type: "text", maxLen: 200, allowEmpty: true },
  { key: "shop.hours", group: "Online/website", label: "Giờ mở cửa", help: "Ví dụ: 6:00 – 21:00, hằng ngày.", type: "text", maxLen: 100, allowEmpty: true },
  { key: "shop.legal_name", group: "Online/website", label: "Tên hộ kinh doanh", help: "Hiện ở chân trang website và đầu các mẫu in (hoá đơn, phiếu giao...).", type: "text", maxLen: 150, allowEmpty: true },
  { key: "shop.tax_code", group: "Online/website", label: "Mã số thuế (MST)", help: "Hiện ở chân trang website và đầu các mẫu in.", type: "text", maxLen: 20, allowEmpty: true },
  { key: "shop.legal_line", group: "Online/website", label: "Dòng pháp lý cuối trang", help: "Ví dụ: số đăng ký kinh doanh và nơi cấp. Để trống nếu không cần.", type: "text", maxLen: 250, allowEmpty: true },
  { key: "shop.facebook_url", group: "Online/website", label: "Liên kết Facebook", help: "Phải bắt đầu bằng https://. Để trống thì chân trang ẩn liên kết.", type: "text", maxLen: 300, allowEmpty: true },
  { key: "shop.zalo_oa_url", group: "Online/website", label: "Liên kết Zalo OA", help: "Phải bắt đầu bằng https://. Để trống thì chân trang ẩn liên kết.", type: "text", maxLen: 300, allowEmpty: true },
  { key: "fresco.enabled", group: "Online/website", label: "Nhận đơn từ sàn Fresco", help: "Bật khi đã có tài khoản và khoá webhook Fresco.", type: "bool" },

  // ===== In ấn & Thanh toán SePay =====
  { key: "print.owner_phone", group: "In ấn", label: "SĐT chủ cửa hàng / Hotline in phiếu", help: "Hiển thị ngay đầu hoá đơn bán hàng, phiếu giao, bảng kê... Có thể nhập nhiều số cách nhau dấu - (vd: 0989 139 830 - 0987 765 418). Để trống sẽ dùng Hotline ở nhóm Online/website.", type: "text", maxLen: 60, allowEmpty: true },
  { key: "print.footer_note", group: "In ấn", label: "Dòng chân phiếu", help: "In ở cuối hoá đơn, phiếu giao, phiếu thu... Ví dụ: Cảm ơn quý khách, hẹn gặp lại! Để trống nếu không cần.", type: "text", maxLen: 200, allowEmpty: true },
  { key: "print.show_bank", group: "In ấn", label: "In số tài khoản trên chứng từ còn nợ", help: "Bật: hoá đơn và bảng kê công nợ còn nợ in thêm ngân hàng, số tài khoản, chủ tài khoản (lấy ở nhóm Online/website) cạnh mã QR.", type: "bool" },
  { key: "print.show_signatures", group: "In ấn", label: "In ô ký tên trên chứng từ A4", help: "Bật: hoá đơn, phiếu giao, phiếu nhập, phiếu thu chi in ô ký tên (Người mua / Người giao / Người bán...).", type: "bool" },
  { key: "sepay.enabled", group: "Thanh toán SePay", label: "Bật xác nhận chuyển khoản qua SePay", help: "Chỉ bật sau khi đã tạo webhook ở my.sepay.vn và đặt secret SEPAY_WEBHOOK_SECRET (xem docs/SEPAY.md). Tắt: mọi giao dịch SePay gửi tới đều bị ghi là chưa khớp. [Cần xác nhận]", type: "bool" },
  { key: "sepay.account_numbers", group: "Thanh toán SePay", label: "Tài khoản nhận tiền đăng ký ở SePay", help: "Số tài khoản (hoặc số VA) SePay báo về; nhiều số cách nhau dấu phẩy. Để trống = dùng 'Số tài khoản nhận tiền' của website. Giao dịch vào tài khoản khác bị bỏ qua. [Cần xác nhận]", type: "text", maxLen: 200 },
  { key: "sepay.flow_web", group: "Thanh toán SePay", label: "Tự xác nhận đơn website chuyển khoản", help: "Tiền về đúng mã đơn và đúng số tiền thì đơn tự chuyển sang đã thanh toán.", type: "bool" },
  { key: "sepay.flow_b2b", group: "Thanh toán SePay", label: "Tự thu nợ khách sỉ theo mã hoá đơn", help: "Khách chuyển khoản kèm mã thanh toán của hoá đơn, đúng số còn nợ: tự lập phiếu thu và gạch nợ hoá đơn đó.", type: "bool" },
  { key: "sepay.flow_pos", group: "Thanh toán SePay", label: "Xác nhận QR tại quầy POS", help: "Bật: thanh toán 'QR' ở POS phải có mã QR đã nhận tiền; tắt: thu ngân tự xác nhận như trước.", type: "bool" },
  { key: "sepay.prefix_b2b", group: "Thanh toán SePay", label: "Tiền tố mã thanh toán nợ sỉ", help: "2–5 chữ cái in hoa, + 8 chữ số. Phải khớp một 'Cấu trúc mã thanh toán' ở my.sepay.vn (Số nguyên, hậu tố 8–8). [Cần xác nhận]", type: "text", maxLen: 5 },
  { key: "sepay.prefix_pos", group: "Thanh toán SePay", label: "Tiền tố mã QR tại quầy", help: "2–5 chữ cái in hoa, + 8 chữ số. Phải khớp một 'Cấu trúc mã thanh toán' ở my.sepay.vn (Số nguyên, hậu tố 8–8), khác tiền tố nợ sỉ. [Cần xác nhận]", type: "text", maxLen: 5 },
  { key: "sepay.pos_qr_ttl_min", group: "Thanh toán SePay", label: "Thời hạn mã QR tại quầy", help: "Quá số phút này mã hết hiệu lực; tiền về sau đó vào danh sách chờ hoàn.", type: "int", unit: "phút", min: 1, max: 120 },
  { key: "sepay.collect_qr_ttl_hours", group: "Thanh toán SePay", label: "Thời hạn mã QR thu nợ theo tổng", help: "Mã QR thu nợ nhiều hoá đơn của một khách còn hiệu lực bấy nhiêu giờ; tiền về sau đó vào danh sách chờ hoàn.", type: "int", unit: "giờ", min: 1, max: 720 },
  { key: "sepay.api_base", group: "Thanh toán SePay", label: "Địa chỉ API SePay (đối soát)", help: "Production: https://userapi.sepay.vn/v2 · Sandbox: https://userapi-sandbox.sepay.vn/v2. Đối soát chỉ chạy khi có secret SEPAY_API_KEY. [Cần xác nhận]", type: "text", maxLen: 100 },

  // ===== Tích điểm & khuyến mãi =====
  { key: "loyalty.enabled", group: "Tích điểm & khuyến mãi", label: "Bật tích điểm", help: "Bật: khách có số điện thoại được tích điểm theo đơn.", type: "bool" },
  { key: "loyalty.earn_per_vnd", group: "Tích điểm & khuyến mãi", label: "Chi tiêu để được 1 điểm", help: "Mỗi bao nhiêu đồng chi tiêu được 1 điểm.", type: "vnd", min: 1, max: 100_000_000 },
  { key: "loyalty.point_value_vnd", group: "Tích điểm & khuyến mãi", label: "Giá trị 1 điểm khi đổi", help: "1 điểm quy đổi được bao nhiêu đồng.", type: "vnd", min: 0, max: 1_000_000 },
  { key: "loyalty.max_redeem_bp", group: "Tích điểm & khuyến mãi", label: "Đổi điểm tối đa theo giá trị đơn", help: "Tỷ lệ tối đa của đơn được thanh toán bằng điểm.", type: "bp", min: 0, max: 10000 },
  { key: "promo.allow_stacking", group: "Tích điểm & khuyến mãi", label: "Cho phép cộng dồn khuyến mãi", help: "Tắt: chỉ áp khuyến mãi tốt nhất. Bật: cộng dồn các khuyến mãi cho phép cộng dồn.", type: "bool" },
  { key: "deposit.min_bp", group: "Tích điểm & khuyến mãi", label: "Đặt cọc tối thiểu cho đơn đặt trước", help: "Áp dụng cho giỏ quà và đơn đặt trước.", type: "bp", min: 0, max: 10000 },

  // ===== Nhân sự & lương =====
  { key: "hr.monthly_pay_mode", group: "Nhân sự & lương", label: "Cách tính lương tháng", help: "Theo giờ làm thực tế: ngày công = phút làm / phút ca (tối đa 1, làm tròn 0,1 ngày), đi muộn/về sớm bị trừ. Kiểu cũ: có công trong ngày là đủ 1 ngày.", type: "enum", options: o(["proportional", "Theo giờ làm thực tế"], ["day_present", "Có công là đủ ngày (kiểu cũ)"]) },
  { key: "hr.weekly_off_days", group: "Nhân sự & lương", label: "Ngày nghỉ hằng tuần", help: "Không tính vào số ngày phép. 1 = Thứ Hai … 7 = Chủ nhật, ví dụ 7 hoặc 6,7. Để trống = không loại ngày nào.", type: "intlist", min: 1, max: 7, allowEmpty: true },
  { key: "hr.standard_workdays", group: "Nhân sự & lương", label: "Ngày công chuẩn mỗi tháng", help: "Dùng tính lương tháng.", type: "int", unit: "ngày", min: 1, max: 31 },
  { key: "hr.late_grace_minutes", group: "Nhân sự & lương", label: "Ân hạn đi muộn", help: "Đi muộn quá số phút này mới tính là muộn.", type: "int", unit: "phút", min: 0, max: 120 },
  { key: "hr.rounding_minutes", group: "Nhân sự & lương", label: "Làm tròn phút tăng ca xuống bội số", help: "Ví dụ 15: 50 phút tính thành 45 phút.", type: "int", unit: "phút", min: 1, max: 60 },
  { key: "hr.ot_weekday_bp", group: "Nhân sự & lương", label: "Hệ số tăng ca ngày thường", help: "15000 = 150% lương giờ.", type: "bp", min: 10000, max: 100000 },
  { key: "hr.ot_weekend_bp", group: "Nhân sự & lương", label: "Hệ số tăng ca cuối tuần", help: "20000 = 200% lương giờ.", type: "bp", min: 10000, max: 100000 },
  { key: "hr.ot_holiday_bp", group: "Nhân sự & lương", label: "Hệ số làm ngày lễ", help: "30000 = 300% lương giờ.", type: "bp", min: 10000, max: 100000 },
  { key: "hr.attendance_methods", group: "Nhân sự & lương", label: "Cách xác thực nơi chấm công", help: "Chọn GPS, mã QR hoặc cả hai.", type: "multi", options: o(["gps", "GPS"], ["qr", "Mã QR"]) },
  { key: "hr.gps_max_accuracy_m", group: "Nhân sự & lương", label: "Sai số GPS tối đa", help: "Bỏ qua toạ độ có sai số lớn hơn số mét này.", type: "int", unit: "mét", min: 5, max: 5000 },
  { key: "hr.qr_window_seconds", group: "Nhân sự & lương", label: "Mã QR chấm công đổi sau", help: "Mã QR đổi mỗi số giây này.", type: "int", unit: "giây", min: 5, max: 600 },
  { key: "hr.offline_max_hours", group: "Nhân sự & lương", label: "Chấm công offline: giờ máy lùi tối đa", help: "Chấp nhận giờ trên máy nhân viên lùi tối đa bấy nhiêu giờ so với lúc gửi lên.", type: "int", unit: "giờ", min: 1, max: 720 },
  { key: "hr.advance_max_bp", group: "Nhân sự & lương", label: "Tạm ứng tối đa theo lương", help: "Tổng tạm ứng của một nhân viên cho cùng một kỳ khấu trừ không vượt % lương tháng này (5000 = 50%). 0 = không giới hạn. Lương giờ/ca được quy đổi theo ngày công chuẩn.", type: "bp", min: 0, max: 10000 },
  { key: "hr.holiday_premium_bp", group: "Nhân sự & lương", label: "Phụ trội giờ làm trong ca ngày lễ", help: "Cộng thêm trên lương giờ thường cho giờ làm trong ca vào ngày lễ (20000 = +200%, tổng 300%). 0 = không phụ trội. Giờ tăng ca đã duyệt vẫn trả riêng.", type: "bp", min: 0, max: 100000 },
  { key: "hr.weekend_premium_bp", group: "Nhân sự & lương", label: "Phụ trội giờ làm trong ca cuối tuần", help: "Cộng thêm trên lương giờ thường cho giờ làm trong ca thứ Bảy/Chủ nhật (5000 = +50%). 0 = không phụ trội.", type: "bp", min: 0, max: 100000 },
  { key: "hr.prorate_fixed_pay", group: "Nhân sự & lương", label: "Phụ cấp và bảo hiểm theo ngày làm", help: "Bật: phụ cấp cố định và lương đóng bảo hiểm tính theo tỉ lệ ngày làm khi nhân viên vào/nghỉ giữa tháng, và bằng 0 nếu cả tháng không có công. Tắt: tính đủ tháng.", type: "bool" },
  { key: "hr.insurance_employee_bp", group: "Nhân sự & lương", label: "Bảo hiểm phần người lao động", help: "BHXH 8% + BHYT 1,5% + BHTN 1% = 10,5%.", type: "bp", min: 0, max: 5000 },
  { key: "hr.insurance_employer_bp", group: "Nhân sự & lương", label: "Bảo hiểm phần doanh nghiệp", help: "Mặc định 21,5%.", type: "bp", min: 0, max: 5000 },
  { key: "hr.insurance_cap_vnd", group: "Nhân sự & lương", label: "Trần lương đóng bảo hiểm", help: "20 × lương cơ sở; cập nhật theo năm.", type: "vnd", min: 0, max: 1_000_000_000 },
  { key: "hr.sales_bonus_bp", group: "Nhân sự & lương", label: "Thưởng doanh số", help: "% doanh thu nhân viên bán. 0 = tắt.", type: "bp", min: 0, max: 10000 },
  { key: "hr.bonus_max_vnd", group: "Nhân sự & lương", label: "Thưởng tối đa mỗi khoản (₫)", help: "Một khoản thưởng nhập tay không được vượt mức này (chặn gõ nhầm thêm số 0). 0 = không giới hạn.", type: "vnd", min: 0, max: 1_000_000_000 },

  // ===== Chấm công (bảng chấm công dạng lưới, docs/API-attendance-board.md mục 3) =====
  { key: "hr.attendance_mode", group: "Chấm công", label: "Cách chấm công", help: "Theo ca làm việc: xếp ca cho từng người. Theo khung giờ: mọi người dùng chung một khung giờ làm việc, không cần xếp ca.", type: "enum", options: o(["shift", "Theo ca làm việc"], ["window", "Theo khung giờ làm việc"]) },
  { key: "hr.window_start", group: "Chấm công", label: "Khung giờ làm việc: bắt đầu", help: "Giờ Việt Nam, dạng HH:MM. Chỉ dùng khi chấm công theo khung giờ.", type: "text", format: "time", maxLen: 5 },
  { key: "hr.window_end", group: "Chấm công", label: "Khung giờ làm việc: kết thúc", help: "Giờ Việt Nam, dạng HH:MM. Nhỏ hơn giờ bắt đầu = khung qua đêm.", type: "text", format: "time", maxLen: 5 },
  { key: "hr.window_break_start", group: "Chấm công", label: "Nghỉ giữa giờ: bắt đầu", help: "HH:MM. Để trống = không có nghỉ giữa giờ. Giờ nghỉ bị trừ khỏi giờ làm và không tính đi muộn / về sớm.", type: "text", format: "time", maxLen: 5, allowEmpty: true },
  { key: "hr.window_break_end", group: "Chấm công", label: "Nghỉ giữa giờ: kết thúc", help: "HH:MM. Để trống = không có nghỉ giữa giờ.", type: "text", format: "time", maxLen: 5, allowEmpty: true },
  { key: "hr.early_grace_minutes", group: "Chấm công", label: "Ân hạn về sớm", help: "Về sớm không quá số phút này thì không tính là về sớm (giống ân hạn đi muộn).", type: "int", unit: "phút", min: 0, max: 120 },
  { key: "hr.ot_auto", group: "Chấm công", label: "Tự tính làm thêm giờ từ giờ chấm", help: "Bật: giờ chấm trước/sau ca được tính là làm thêm, không cần đơn tăng ca (nếu có cả đơn đã duyệt, lấy số lớn hơn, không cộng dồn).", type: "bool" },
  { key: "hr.ot_min_before_minutes", group: "Chấm công", label: "Làm thêm trước ca: tối thiểu", help: "Chỉ tính làm thêm trước giờ vào ca khi đến sớm từ số phút này trở lên (khi bật tự tính làm thêm).", type: "int", unit: "phút", min: 0, max: 600 },
  { key: "hr.ot_min_after_minutes", group: "Chấm công", label: "Làm thêm sau ca: tối thiểu", help: "Chỉ tính làm thêm sau giờ hết ca khi ở lại từ số phút này trở lên (khi bật tự tính làm thêm).", type: "int", unit: "phút", min: 0, max: 600 },
  { key: "hr.workday_tiers", group: "Chấm công", label: "Quy đổi giờ làm trong ngày ra số công", help: "Dạng phút:công×10 cách nhau dấu phẩy, ví dụ 240:5,480:10,600:15 = từ 4 giờ được 0,5 công, từ 8 giờ được 1 công, từ 10 giờ được 1,5 công; dưới mức đầu = 0. Để trống = tắt (giữ cách tính công hiện tại).", type: "text", format: "tiers", maxLen: 200, allowEmpty: true },
  { key: "hr.auto_attendance", group: "Chấm công", label: "Tự chấm công theo lịch", help: "Bật: ca đã qua (từ hôm qua trở về trước) không có lần chấm nào và không nghỉ phép thì tính đủ giờ theo lịch ca.", type: "bool" },
  { key: "hr.unscheduled_punch", group: "Chấm công", label: "Chấm công khi không có ca", help: "Không cho chấm / Cho chấm nhưng chờ quản lý duyệt / Ghi nhận ngay. Chỉ áp dụng khi chấm công theo ca.", type: "enum", options: o(["off", "Không cho chấm"], ["approve", "Cho chấm, chờ duyệt"], ["allow", "Ghi nhận ngay"]) },

  // ===== Thuế TNCN =====
  { key: "hr.pit_family_deduction", group: "Thuế TNCN", label: "Giảm trừ gia cảnh bản thân", help: "Mỗi tháng, theo quy định hiện hành.", type: "vnd", min: 0, max: 1_000_000_000 },
  { key: "hr.pit_dependent_deduction", group: "Thuế TNCN", label: "Giảm trừ mỗi người phụ thuộc", help: "Mỗi người, mỗi tháng.", type: "vnd", min: 0, max: 1_000_000_000 },
  { key: "hr.pit_brackets_json", group: "Thuế TNCN", label: "Biểu thuế luỹ tiến", help: "Mỗi bậc gồm trần thu nhập tính thuế tháng và thuế suất. Bậc cuối không có trần.", type: "pit" },

  // ===== Giá đối thủ =====
  { key: "competitor.outlier_band_bp", group: "Giá đối thủ", label: "Ngưỡng giá bất thường so với trung vị", help: "Giá đối thủ lệch hơn mức này so với trung vị bị coi là bất thường.", type: "bp", min: 0, max: 100000 },
  { key: "competitor.alert_change_bp", group: "Giá đối thủ", label: "Cảnh báo khi đối thủ đổi giá hơn", help: "Cảnh báo khi giá đối thủ đổi vượt mức %.", type: "bp", min: 0, max: 100000 },
  { key: "competitor.suggest_band_bp", group: "Giá đối thủ", label: "Gợi ý chỉnh giá khi lệch giá thị trường hơn", help: "Gợi ý khi giá cửa hàng lệch giá trung bình thị trường quá mức %.", type: "bp", min: 0, max: 100000 },
  { key: "competitor.user_agent", group: "Giá đối thủ", label: "User-Agent khi thu thập giá", help: "Nên kèm thông tin liên hệ của cửa hàng.", type: "text", maxLen: 200 },

  // ===== Hệ thống =====
  { key: "session.ttl_hours", group: "Hệ thống", label: "Thời hạn phiên đăng nhập", help: "Hết số giờ này phải đăng nhập lại.", type: "int", unit: "giờ", min: 1, max: 720 },
  { key: "timezone", group: "Hệ thống", label: "Múi giờ", help: "Cố định theo giờ Việt Nam.", type: "enum", options: o(["Asia/Ho_Chi_Minh", "Giờ Việt Nam (UTC+7)"]) },
  { key: "backup.retention_days", group: "Hệ thống", label: "Số ngày giữ bản sao lưu", help: "Bản sao lưu R2 cũ hơn số ngày này sẽ bị xoá (mặc định 90 ngày).", type: "int", unit: "ngày", min: 1, max: 3650 },
  { key: "retention.gps_months", group: "Hệ thống", label: "Xoá toạ độ GPS chấm công sau", help: "Sau số tháng này, toạ độ GPS của lượt chấm công bị xoá (vẫn giữ giờ, loại, trạng thái). Tối thiểu 6 tháng.", type: "int", unit: "tháng", min: 6, max: 120 },
  { key: "retention.employee_pii_months", group: "Hệ thống", label: "Che dữ liệu cá nhân nhân viên nghỉ việc sau", help: "Nhân viên nghỉ việc quá số tháng này: che CCCD, ngân hàng, địa chỉ, SĐT, email, ngày sinh. Họ tên, mã và dữ liệu lương/kế toán được giữ.", type: "int", unit: "tháng", min: 12, max: 240 },
  { key: "retention.audit_years", group: "Hệ thống", label: "Giữ nhật ký thay đổi (audit) tối thiểu", help: "Chính sách ghi nhận: hiện hệ thống không tự xoá nhật ký audit.", type: "int", unit: "năm", min: 5, max: 50 },
  { key: "notify.email_provider", group: "Hệ thống", label: "Nhà cung cấp email thông báo", help: "fake = chỉ ghi nhật ký; cloudflare = gửi thật.", type: "enum", options: o(["fake", "Chạy thử (fake)"], ["cloudflare", "Cloudflare Email"]) },
  { key: "notify.approval.enabled", group: "Hệ thống", label: "Thông báo yêu cầu chờ duyệt", help: "Bật: người có quyền duyệt nhận thông báo (chuông + đẩy) khi có yêu cầu, người yêu cầu được báo lại khi được duyệt hoặc từ chối.", type: "bool" },
  { key: "notify.approval.push", group: "Hệ thống", label: "Gửi thêm thông báo đẩy khi có yêu cầu duyệt", help: "Chỉ gửi cho người đã bật thông báo đẩy trên thiết bị. Tắt: chỉ hiện ở chuông trong ứng dụng.", type: "bool" },
  { key: "notify.approval.groups", group: "Hệ thống", label: "Nhóm yêu cầu có thông báo", help: "Chọn nhóm cần thông báo: chi tiền/công nợ, bán hàng/giá, kho, nhân sự, khác.", type: "multi", options: o(["finance", "Chi tiền, công nợ"], ["sales", "Giảm giá, dưới giá vốn, hạn mức nợ, báo giá, giá"], ["stock", "Kiểm kê, trả hàng NCC"], ["hr", "Nghỉ phép, đổi ca, tăng ca, bổ sung công, chấm offline"], ["other", "Khác"]) },
];

export const DEF_BY_KEY = new Map(SETTING_DEFS.map((d) => [d.key, d]));

/** Khoá nội bộ do hệ thống tự ghi (cache...), không phải cài đặt người dùng: ẩn khỏi màn hình. */
/** Khoá đã thôi dùng nhưng vẫn còn trong DB (không migration xoá): ẩn khỏi màn Cài đặt. 12/12/2026: bỏ giấy nhiệt → print.receipt_paper. */
export const RETIRED_KEYS: ReadonlySet<string> = new Set(["print.receipt_paper"]);
export const isInternalKey = (k: string) => /^competitor\.robots_at\./.test(k) || RETIRED_KEYS.has(k);
/** Khoá lạ có tên giống bí mật: giá trị luôn bị che. */
export const looksSecret = (k: string) => /(secret|token|password|passwd|api_?key|private)/i.test(k);
export const isSensitive = (k: string) => DEF_BY_KEY.get(k)?.sensitive === true || looksSecret(k);
export const needsConfirmNote = (note: string | null | undefined) => !!note && note.includes("[Cần xác nhận");

export type PitBracket = [number | null, number];

/** Chuẩn hoá + kiểm tra một giá trị. Trả { value } (chuỗi lưu DB) hoặc { error } (tiếng Việt). */
export function validateSetting(def: SettingDef, raw: unknown): { value: string } | { error: string } {
  const s = typeof raw === "boolean" ? (raw ? "1" : "0") : String(raw ?? "").trim();
  const range = (n: number) => {
    if (def.min !== undefined && n < def.min) return `Phải từ ${def.min.toLocaleString(NUM_LOCALE)} trở lên`;
    if (def.max !== undefined && n > def.max) return `Không được vượt ${def.max.toLocaleString(NUM_LOCALE)}`;
    return null;
  };
  switch (def.type) {
    case "vnd":
    case "int":
    case "bp": {
      if (!/^-?\d{1,15}$/.test(s)) return { error: "Phải là số nguyên" };
      const n = Number(s);
      const e = range(n);
      return e ? { error: e } : { value: String(n) };
    }
    case "bool":
      return s === "0" || s === "1" ? { value: s } : { error: "Chỉ nhận 0 (tắt) hoặc 1 (bật)" };
    case "enum":
      return def.options!.some((x) => x.value === s) ? { value: s } : { error: `Chỉ nhận: ${def.options!.map((x) => x.value).join(", ")}` };
    case "multi": {
      const parts = s.split(",").map((x) => x.trim()).filter(Boolean);
      if (!parts.length) return { error: "Chọn ít nhất một mục" };
      if (parts.some((p) => !def.options!.some((x) => x.value === p))) return { error: `Chỉ nhận: ${def.options!.map((x) => x.value).join(", ")}` };
      return { value: [...new Set(parts)].join(",") };
    }
    case "intlist": {
      if (def.allowEmpty && s.trim() === "") return { value: "" };
      const parts = s.split(",").map((x) => x.trim());
      if (!parts.length || parts.some((p) => !/^\d{1,5}$/.test(p))) return { error: "Nhập các số nguyên cách nhau dấu phẩy, ví dụ 30,60,90" };
      const ns = parts.map(Number);
      if (ns.some((n, i) => n < (def.min ?? 0) || n > (def.max ?? 1e9) || (i > 0 && n <= ns[i - 1]))) return { error: "Các mốc phải là số dương, tăng dần" };
      return { value: ns.join(",") };
    }
    case "text": {
      if (s.length > (def.maxLen ?? 200)) return { error: `Tối đa ${def.maxLen ?? 200} ký tự` };
      if (def.key === "payment.bank_account" && s && !/^[0-9A-Za-z]{4,30}$/.test(s)) return { error: "Số tài khoản chỉ gồm chữ số/chữ cái (4–30 ký tự)" };
      if ((def.key === "shop.facebook_url" || def.key === "shop.zalo_oa_url") && s && !/^https:\/\/[^\s<>"']+$/i.test(s)) return { error: "Liên kết phải bắt đầu bằng https://" };
      if (def.key === "shop.email" && s && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s)) return { error: "Email không hợp lệ" };
      if (def.key === "shop.name" && !s) return { error: "Không được để trống" };
      if (def.key.startsWith("message.tpl.")) {
        if (!s) return { error: "Mẫu tin không được để trống" };
        const bad = unknownVars(s);
        if (bad.length) return { error: `Biến không hợp lệ: ${bad.map((x) => `{${x}}`).join(", ")}` };
      }
      if (def.key === "po.cutoff_time" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) return { error: "Giờ chốt dạng HH:MM, ví dụ 03:00" };
      if (def.format === "time") {
        if (s === "" && def.allowEmpty) return { value: "" };
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s)) return { error: "Giờ dạng HH:MM, ví dụ 08:00" + (def.allowEmpty ? " (hoặc để trống)" : "") };
      }
      if (def.format === "tiers") {
        if (s === "") return { value: "" };
        const t = parseWorkdayTiers(s);
        if (!t) return { error: "Nhập các mức dạng phút:công×10 cách nhau dấu phẩy, phút tăng dần, công không giảm. Ví dụ 240:5,480:10,600:15" };
        return { value: t.map(([m, u]) => `${m}:${u}`).join(",") };
      }
      return { value: s };
    }
    case "pit": {
      let v: unknown;
      try { v = JSON.parse(typeof raw === "string" ? raw : JSON.stringify(raw)); } catch { return { error: "Biểu thuế không hợp lệ" }; }
      if (!Array.isArray(v) || v.length < 1 || v.length > 12) return { error: "Biểu thuế cần từ 1 đến 12 bậc" };
      let prev = 0;
      for (let i = 0; i < v.length; i++) {
        const b = v[i];
        if (!Array.isArray(b) || b.length !== 2) return { error: `Bậc ${i + 1} không hợp lệ` };
        const [cap, rate] = b as [unknown, unknown];
        const last = i === v.length - 1;
        if (!Number.isInteger(rate) || (rate as number) < 0 || (rate as number) > 10000) return { error: `Bậc ${i + 1}: thuế suất phải từ 0% đến 100%` };
        if (last) {
          if (cap !== null) return { error: "Bậc cuối cùng không có trần (để trống)" };
        } else {
          if (!Number.isInteger(cap) || (cap as number) <= prev) return { error: `Bậc ${i + 1}: trần phải lớn hơn trần bậc trước` };
          prev = cap as number;
        }
      }
      return { value: JSON.stringify(v) };
    }
  }
}
