/** Chỗ giữ trước cho phần làm sau: nguồn "Ảnh bảng" (chờ ảnh bảng thật của khách để thử và chỉnh bộ đọc). */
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
