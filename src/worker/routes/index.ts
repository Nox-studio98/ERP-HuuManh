import type { Hono } from "hono";
import type { AppBindings } from "../env";
import { productRoutes } from "./products";
import { unitRoutes } from "./units";
import { productExtRoutes } from "./products-ext";
import { inventoryRoutes } from "./inventory";
import { inventoryExtRoutes } from "./inventory-ext";
import { priceRoutes } from "./prices";
import { priceSetupRoutes } from "./price-setup";
import { posRoutes } from "./pos";
import { orderDeliveryPhotoRoutes } from "./order-delivery-photos";
import { orderRepriceRoutes } from "./order-reprice";
import { orderWorkQueueRoutes } from "./order-workqueue";
import { posUnifiedRoutes } from "./pos-unified";
import { posCreditRoutes } from "./pos-credit";
import { posBanLeRoutes } from "./pos-ban-le";
import { posReturnRoutes } from "./pos-returns";
import { financeRoutes } from "./finance";
import { reportRoutes } from "./reports";
import { adminRoutes } from "./admin";
// Đợt 2
import { customerRoutes } from "./customers";
import { retailCustomerRoutes } from "./retail-customers";
import { customerGroupRoutes } from "./customer-groups";
import { customerToolRoutes } from "./customer-tools";
import { quoteRoutes } from "./quotes";
import { quoteImportRoutes } from "./quote-import";
import { b2bRoutes } from "./b2b";
import { bulkImportRoutes } from "./bulk-import";
import { debtRoutes } from "./debts";
import { integrationRoutes } from "./integrations";
import { exportRoutes } from "./exports";
import { exportOrderLinesRoutes } from "./export-order-lines";
import { orderSourceRoutes } from "./order-sources";
// Đợt 3
import { onlineOrderRoutes } from "./online-orders";
import { cmsRoutes } from "./cms";
// Đợt 4
import { hrRoutes } from "./hr";
import { payrollRoutes } from "./payroll";
import { competitorRoutes } from "./competitors";
import { purchasingRoutes } from "./purchasing";
import { purchaseReturnRoutes } from "./purchase-returns";
import { purchaseReceiptRoutes } from "./purchase-receipts";
import { purchaseReportRoutes } from "./purchase-reports";
import { supplierExtRoutes } from "./suppliers-ext";
import { servicePurchaseRoutes } from "./service-purchases";
import { purchaseInvoiceRoutes } from "./purchase-invoices";
import { poExtraRoutes } from "./po-extras";
import { promotionRoutes } from "./promotions";
import { financeExtraRoutes } from "./finance-extra";
import { dashboardRoutes } from "./dashboard";
import { sepayRoutes } from "./sepay";
import { debtCollectRoutes } from "./debt-collect";
import { b2bExtraRoutes } from "./b2b-extra";
import { purchaseOrderRoutes } from "./purchase-orders";
import { supplierPortalRoutes } from "./supplier-portal";
import { shiftReportRoutes } from "./shift-report";
import { salesReportRoutes } from "./sales-reports";
import { commissionRoutes } from "./commission";
import { fundTransferRoutes } from "./fund-transfers";
import { importRoutes } from "./imports";
import { receiptImportRoutes } from "./receipt-import";
import { posDeliveryRoutes } from "./pos-delivery";
import { giftRoutes } from "./gift-designer";
import { bulkBatchRoutes } from "./bulk-batch";
import { orderTemplateRoutes } from "./order-templates";
import { bulkImageRoutes } from "./bulk-image";
import { shopInfoRoutes } from "./shop-info";
import { printRoutes } from "./print";

/**
 * Đăng ký route các module. Mỗi file export một Hono<AppBindings> mount tại gốc /api/v1
 * (mỗi file tự khai báo đường dẫn đầy đủ như trong docs/API.md, ví dụ "/products", "/stock-docs").
 */
export function registerModuleRoutes(v1: Hono<AppBindings>) {
  v1.route("/", productExtRoutes); // trước productRoutes: /products/summary, /products/export… đứng trước /products/:id
  v1.route("/", productRoutes);
  v1.route("/", unitRoutes);
  v1.route("/", inventoryExtRoutes); // trước inventoryRoutes: /stock-docs/merge-count đứng trước các đường /stock-docs/:id
  v1.route("/", inventoryRoutes);
  v1.route("/", priceRoutes);
  v1.route("/", priceSetupRoutes);
  v1.route("/", posUnifiedRoutes); // trước posRoutes: /pos/orders/batch, /orders/print đứng trước /orders/:id
  v1.route("/", orderRepriceRoutes); // trước posRoutes: /orders/reprice-by-pricelist/* đứng trước /orders/:id
  v1.route("/", orderWorkQueueRoutes); // trước posRoutes: /orders/work-queue, /orders/aggregate-products đứng trước /orders/:id
  v1.route("/", posRoutes);
  v1.route("/", orderDeliveryPhotoRoutes);
  v1.route("/", posCreditRoutes);
  v1.route("/", posBanLeRoutes);
  v1.route("/", posReturnRoutes);
  v1.route("/", financeRoutes);
  v1.route("/", reportRoutes);
  v1.route("/", adminRoutes);
  v1.route("/", customerToolRoutes); // trước customerRoutes: /customers/export, /customers/duplicates… không bị /customers/:id bắt
  v1.route("/", customerRoutes);
  v1.route("/", retailCustomerRoutes);
  v1.route("/", customerGroupRoutes);
  v1.route("/", quoteImportRoutes); // trước quoteRoutes: /quotes/import-lines/* đứng trước /quotes/:id
  v1.route("/", quoteRoutes);
  v1.route("/", b2bRoutes);
  v1.route("/", bulkImportRoutes);
  v1.route("/", debtRoutes);
  v1.route("/", integrationRoutes);
  v1.route("/", onlineOrderRoutes);
  v1.route("/", orderSourceRoutes);
  v1.route("/", cmsRoutes);
  v1.route("/", hrRoutes);
  v1.route("/", payrollRoutes);
  // exportRoutes sau payrollRoutes: /exports/:file bắt mọi tên, nên /exports/bang-luong.xlsx (payroll) phải đăng ký trước
  v1.route("/", exportOrderLinesRoutes); // trước exportRoutes (/exports/:file bắt mọi tên)
  v1.route("/", exportRoutes);
  v1.route("/", competitorRoutes);
  v1.route("/", purchasingRoutes);
  v1.route("/", purchaseReturnRoutes);
  v1.route("/", purchaseReceiptRoutes);
  v1.route("/", purchaseReportRoutes);
  v1.route("/", supplierExtRoutes);
  v1.route("/", servicePurchaseRoutes);
  v1.route("/", purchaseInvoiceRoutes);
  v1.route("/", poExtraRoutes);
  v1.route("/", promotionRoutes);
  v1.route("/", financeExtraRoutes);
  v1.route("/", dashboardRoutes);
  v1.route("/", sepayRoutes);
  v1.route("/", debtCollectRoutes);
  v1.route("/", b2bExtraRoutes);
  v1.route("/", purchaseOrderRoutes);
  v1.route("/", supplierPortalRoutes);
  v1.route("/", shiftReportRoutes);
  v1.route("/", salesReportRoutes);
  v1.route("/", commissionRoutes);
  v1.route("/", fundTransferRoutes);
  v1.route("/", importRoutes);
  v1.route("/", receiptImportRoutes); // nhập dòng phiếu nhập từ Excel/CSV/dán/ảnh (chỉ phân tích)
  v1.route("/", posDeliveryRoutes);
  v1.route("/", giftRoutes);
  v1.route("/", bulkBatchRoutes); // nhập đơn hàng loạt (lô nhiều chi nhánh)
  v1.route("/", orderTemplateRoutes); // đơn mẫu theo khách sỉ
  v1.route("/", bulkImageRoutes); // nhập đơn hàng loạt: đọc ảnh bảng bằng Workers AI + mẫu vạch cột
  v1.route("/", shopInfoRoutes); // thông tin cửa hàng cho mẫu tin nhắn Zalo
  v1.route("/", printRoutes); // mẫu in: đầu/chân phiếu, logo
}
