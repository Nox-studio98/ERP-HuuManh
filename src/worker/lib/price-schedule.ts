import { z } from "zod";

/**
 * Khung thời gian áp dụng của bảng giá (KiotViet "Khung thời gian áp dụng"): tháng, ngày trong tháng, thứ, tối đa 3 khung giờ/ngày.
 * Mọi so sánh theo giờ VN (UTC+7). Trường rỗng / không khai = không giới hạn.
 */
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Giờ dạng HH:mm");
export const scheduleSchema = z
  .object({
    months: z.array(z.number().int().min(1).max(12)).max(12).optional(),
    monthDays: z.array(z.number().int().min(1).max(31)).max(31).optional(),
    weekdays: z.array(z.number().int().min(1).max(7)).max(7).optional(), // 1 = Thứ 2 … 7 = Chủ nhật
    windows: z.array(z.object({ from: hhmm, to: hhmm })).max(3, "Tối đa 3 khung giờ/ngày").optional(),
  })
  .refine((s) => (s.windows ?? []).every((w) => w.from < w.to), { message: "Giờ bắt đầu phải trước giờ kết thúc", path: ["windows"] });
export type Schedule = z.infer<typeof scheduleSchema>;

export const localDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, "Ngày giờ dạng YYYY-MM-DDTHH:mm");

export function parseSchedule(json: string | null | undefined): Schedule | null {
  if (!json) return null;
  try { const r = scheduleSchema.safeParse(JSON.parse(json)); return r.success ? r.data : null; } catch { return null; }
}

/** Chuẩn hoá: bỏ mảng rỗng, sắp xếp; không còn gì → null. */
export function normSchedule(s: Schedule | null | undefined): string | null {
  if (!s) return null;
  const out: Schedule = {};
  if (s.months?.length) out.months = [...new Set(s.months)].sort((a, b) => a - b);
  if (s.monthDays?.length) out.monthDays = [...new Set(s.monthDays)].sort((a, b) => a - b);
  if (s.weekdays?.length && s.weekdays.length < 7) out.weekdays = [...new Set(s.weekdays)].sort((a, b) => a - b);
  if (s.windows?.length) out.windows = [...s.windows].sort((a, b) => a.from.localeCompare(b.from));
  return Object.keys(out).length ? JSON.stringify(out) : null;
}

export function vnParts(atIso: string) {
  const d = new Date(Date.parse(atIso) + 7 * 3600_000);
  const iso = d.toISOString(); // đã dịch sang giờ VN, đọc phần UTC
  const wd = d.getUTCDay(); // 0 = Chủ nhật
  return { local: iso.slice(0, 16), month: d.getUTCMonth() + 1, day: d.getUTCDate(), weekday: wd === 0 ? 7 : wd, hhmm: iso.slice(11, 16) };
}

export interface ScheduledList { valid_from?: string | null; valid_to?: string | null; schedule_json?: string | null }

/** Bảng giá có đang trong hiệu lực + khung thời gian tại thời điểm `atIso` (giờ VN) không. */
export function listAppliesAt(pl: ScheduledList, atIso: string): boolean {
  const p = vnParts(atIso);
  if (pl.valid_from && p.local < pl.valid_from) return false;
  if (pl.valid_to && p.local > pl.valid_to) return false;
  const s = parseSchedule(pl.schedule_json);
  if (!s) return true;
  if (s.months?.length && !s.months.includes(p.month)) return false;
  if (s.monthDays?.length && !s.monthDays.includes(p.day)) return false;
  if (s.weekdays?.length && !s.weekdays.includes(p.weekday)) return false;
  if (s.windows?.length && !s.windows.some((w) => p.hhmm >= w.from && (p.hhmm < w.to || w.to === "23:59"))) return false;
  return true;
}
