/**
 * Chỗ giữ trước cho các phần làm sau / do agent khác làm (nhiều chi nhánh):
 *   - nguồn "Ảnh bảng": làm sau, chờ ảnh thật của khách;
 *   - nguồn "Dán từ Excel", thẻ "Mẫu bảng khách", thẻ "Lô đã nhập": agent "nhiều chi nhánh" thay bằng SheetMode / TemplatesTab / BatchesTab.
 * Cách cắm: xem mảng SOURCES / TABS trong BulkImport.tsx (đổi `Placeholder(...)` thành component thật).
 */
import type { ComponentType } from "react";
import "./bulk.css";

export function Placeholder(title: string, note: string): ComponentType<any> {
  return function PlaceholderCard() {
    return (
      <div className="bk-ph" data-testid="bk-placeholder">
        <b>{title}</b>
        <span>{note}</span>
      </div>
    );
  };
}
