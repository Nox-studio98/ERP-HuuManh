// Gọi API khách hàng (một điểm vào lẻ + sỉ) và kiểu dữ liệu dùng chung.
import { get, post, put, del } from "../../api";
import { todayVN } from "../../format";
import type { Dir } from "./kit";

export type DebtInfo = { balance: number; outstanding: number; overdueAmount: number; overdueCount: number; oldestOverdueDays: number };
export type Cust = {
  id: number; code: string; type: Dir; name: string; phone: string | null; email: string | null; taxCode?: string | null; taxType?: "company" | "household" | "personal"; note?: string | null;
  customerGroupId: number | null; groupName: string | null; ownerUserId: number | null; ownerName: string | null; active: boolean; version: number;
  paymentTermsDays?: number; debt?: DebtInfo; area: string | null; points: number; anonymized: boolean; merged: boolean; groupLocked: boolean;
  spend: number; ordersCount: number; lastPurchaseAt: string | null; branchCount: number; birthday: string | null; linkedRetailId: number | null;
};
export type ListSummary = { count: number; totalSpend: number; byType: { retail: number; b2b: number; all: number }; withTaxCode?: number; withBranch?: number; totalDebt?: number; totalOverdue?: number; overdueCustomers?: number };
/** `type` chỉ còn để mở địa chỉ cũ (?type=retail|b2b); giao diện lọc bằng Có MST / Có chi nhánh / Nhóm khách (PR 4a). */
export type Filters = { q: string; type: "" | Dir; hasTax: "" | "1" | "0"; hasBranch: "" | "1" | "0"; groupId: string; debt: string; spend: string; last: string; area: string; birthdayMonth: string; owner: string; status: string };
export const EMPTY_FILTERS: Filters = { q: "", type: "", hasTax: "", hasBranch: "", groupId: "", debt: "", spend: "", last: "", area: "", birthdayMonth: "", owner: "", status: "active" };

/** Bộ lọc → query của GET /customers (cũng dùng cho xuất file). */
export function filterQuery(f: Filters): Record<string, string | undefined> {
  const q: Record<string, string | undefined> = { status: f.status || "all" };
  if (f.q.trim()) q.q = f.q.trim();
  if (f.type) q.type = f.type;
  if (f.hasTax) q.hasTaxCode = f.hasTax;
  if (f.hasBranch) q.hasBranch = f.hasBranch;
  if (f.groupId) q.groupId = f.groupId;
  if (f.debt) q.debt = f.debt;
  if (f.spend) q.spendMin = String(Number(f.spend) * 1_000_000);
  if (f.area) q.area = f.area;
  if (f.birthdayMonth) q.birthdayMonth = f.birthdayMonth;
  if (f.owner) q.ownerUserId = f.owner;
  if (f.last === "30") q.lastFrom = todayVN(-30);
  if (f.last === "never") q.purchased = "0";
  if (f.last === "90") q.lastTo = todayVN(-90);
  return q;
}

export const listCustomers = (f: Filters, sort: string, offset: number, limit: number) =>
  get<{ items: Cust[]; nextOffset: number | null; summary: ListSummary }>("/customers", { ...filterQuery(f), sort, offset, limit });
export const getCustomer = (id: number) => get<any>(`/customers/${id}`);
export const getGroups = () => get<{ items: Group[] }>("/customer-groups");
export const getAreas = () => get<{ items: { area: string; n: number }[] }>("/customers/areas", undefined, { silent: true });
export const getUsers = () => get<any>("/users/assignable", undefined, { silent: true });

export type Rule = { all: { field: string; op: string; value: number | string }[]; windowDays?: number };
export type Group = {
  id: number; code: string; name: string; appliesTo: "all" | "retail" | "b2b"; discountBp: number; updateMode: "manual" | "add_only" | "add_remove"; priority: number;
  /** PR 4b: khách trong nhóm có được tích điểm không (mặc định có) */
  loyaltyEarn?: boolean;
  /** % lãi gợi ý giá (bp); null = mức chung trong Cài đặt. Chỉ có khi người xem có prices.view_cost. */
  suggestMarginBp?: number | null;
  rule: Rule | null; ownerUserId: number | null; ownerName: string | null; note: string | null; lastAutoRunAt: string | null; lastAutoReason?: string | null; memberCount?: number; priceListCount?: number;
  lockedCount?: number; excludedCount?: number; eligibleCount?: number; priceLists?: { id: number; name: string; channel: string; active: boolean }[];
};

export { get, post, put, del };
