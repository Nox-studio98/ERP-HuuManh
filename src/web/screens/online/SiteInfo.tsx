import { useEffect, useState } from "react";
import { get, put, items } from "../../api";
import { Input, useAsync } from "../../components/ui";
import { toast } from "../../components/toast";
import { DirtyBar, Section } from "./cms-kit";
import { SkeletonCard } from "../../components/skeleton";

type Site = { name: string; tagline: string; hotline: string; zalo: string; email: string; address: string; hours: string; legalName: string; taxCode: string; legalLine: string; facebookUrl: string; zaloOaUrl: string; canEditLegal?: boolean };
const FIELDS = ["name", "tagline", "hotline", "zalo", "email", "address", "hours", "legalName", "taxCode", "legalLine", "facebookUrl", "zaloOaUrl"] as const;

const brand = (n: string) => n.split(/\s+[—–-]\s+/)[0] || "Rau Huy Hùng";
const Slot = ({ v, ph }: { v: string; ph: string }) => (v ? <>{v}</> : <span className="cms-empty">{ph}</span>);

/** Tab "Thông tin cửa hàng": form + khung xem trước đầu/chân trang website. */
export function SiteInfoTab() {
  const [base, setBase] = useState<Site | null>(null);
  const [d, setD] = useState<Site | null>(null);
  const [busy, setBusy] = useState(false);
  const pages = useAsync(() => get("/cms/pages").then((r) => items<any>(r)), []);
  useEffect(() => { get("/cms/site").then((s: Site) => { setBase(s); setD(s); }).catch(() => undefined); }, []);
  if (!d || !base) return <SkeletonCard lines={6} />;
  const set = (k: keyof Site, v: string) => setD({ ...d, [k]: v });
  const canLegal = base.canEditLegal !== false; // A11-08: chỉ chủ (settings.manage) đổi tên hộ kinh doanh, MST, dòng pháp lý
  const changed = FIELDS.filter((k) => d[k] !== base[k]);
  const save = async () => {
    setBusy(true);
    try {
      const body = Object.fromEntries(changed.map((k) => [k, d[k].trim()]));
      const r: Site = await put("/cms/site", body); // r.canEditLegal đi kèm
      setBase(r); setD(r); toast("Đã lưu thông tin cửa hàng", "ok");
    } catch { /* toast */ } finally { setBusy(false); }
  };
  const footPages = (pages.data ?? []).filter((p) => p.status === "published" && p.inFooter);
  const f = (k: keyof Site, label: string, extra: Record<string, unknown> = {}, hint?: string) => (
    <Input label={label} hint={hint} value={d[k] as string} onChange={(e) => set(k, e.target.value)} {...extra} />
  );
  return (
    <div className="stack">
      <p className="muted small" style={{ margin: 0 }}>Hiển thị trên đầu trang, chân trang và email gửi khách của website.</p>
      <div className="cms-cols">
        <div className="stack">
          <Section title="Thương hiệu">
            {f("name", "Tên cửa hàng", { maxLength: 100 }, "Phần sau dấu “—” không hiện ở đầu trang.")}
            {f("tagline", "Khẩu hiệu", { maxLength: 60 }, "Hiện dưới tên cửa hàng ở đầu trang.")}
          </Section>
          <Section title="Liên hệ">
            <div className="grid2 cms-g2">{f("hotline", "Hotline", { maxLength: 30, inputMode: "tel" }, "Số điện thoại khách gọi.")}{f("zalo", "Zalo", { maxLength: 30, inputMode: "tel" }, "Số Zalo nhận tin nhắn của khách.")}</div>
            {f("email", "Email", { maxLength: 100, type: "email" })}
          </Section>
          <Section title="Cửa hàng">
            {f("address", "Địa chỉ", { maxLength: 200 })}
            {f("hours", "Giờ mở cửa", { maxLength: 100, placeholder: "6:00 – 21:00, hằng ngày" })}
          </Section>
          <Section title="Pháp lý" hint={canLegal ? "Hiện ở chân trang theo quy định về website thương mại điện tử." : "Chỉ chủ cửa hàng được đổi các ô pháp lý (hiện ở chân trang theo quy định về website thương mại điện tử)."}>
            <div className="grid2 cms-g2">{f("legalName", "Tên hộ kinh doanh", { maxLength: 150, disabled: !canLegal })}{f("taxCode", "Mã số thuế (MST)", { maxLength: 20, disabled: !canLegal })}</div>
            {f("legalLine", "Dòng pháp lý cuối trang", { maxLength: 250, disabled: !canLegal }, "Ví dụ: số đăng ký kinh doanh, nơi cấp.")}
          </Section>
          <Section title="Mạng xã hội">
            {f("facebookUrl", "Liên kết Facebook", { maxLength: 300, type: "url", placeholder: "https://" }, "Để trống nếu chưa có; chân trang sẽ ẩn liên kết.")}
            {f("zaloOaUrl", "Liên kết Zalo OA", { maxLength: 300, type: "url", placeholder: "https://" }, "Để trống nếu chưa có.")}
          </Section>
        </div>
        <aside className="cms-aside" aria-label="Xem trước trên website">
          <div className="cms-prev" data-testid="site-preview">
            <div className="cms-prev-cap"><b>Xem trước trên website</b><span>Cập nhật khi bạn gõ · chưa đăng</span></div>
            <div className="cms-prev-util"><span>Giao tận nhà tại Hà Nội</span><span>Hotline <Slot v={d.hotline} ph="chưa nhập" /></span></div>
            <div className="cms-prev-head">
              <img className="cms-prev-logo" src="/logo-256.webp" alt="" />
              <span className="cms-prev-name">{brand(d.name)}<small>{d.tagline || <span className="cms-empty">khẩu hiệu</span>}</small></span>
              <span className="cms-prev-search">Tìm táo, nho, cherry…</span>
            </div>
            <div className="cms-prev-body">Nội dung trang</div>
            <div className="cms-prev-foot">
              <div className="cols">
                <div>
                  <b>{brand(d.name)}</b>
                  <ul>
                    <li><Slot v={d.address} ph="Địa chỉ cửa hàng" /></li>
                    <li>Mở cửa <Slot v={d.hours} ph="giờ mở cửa" /></li>
                    <li>Hotline <Slot v={d.hotline} ph="chưa nhập" /></li>
                    {d.zalo && <li>Zalo {d.zalo}</li>}
                    <li><Slot v={d.email} ph="email liên hệ" /></li>
                  </ul>
                </div>
                <div>
                  <b>Chính sách</b>
                  <ul>{footPages.length ? footPages.slice(0, 5).map((p) => <li key={p.id}>{p.title}</li>) : <li className="cms-empty">Chưa có trang ở chân trang</li>}</ul>
                  {(d.facebookUrl || d.zaloOaUrl) && <><b style={{ display: "block", marginTop: 8 }}>Kết nối</b><ul>{d.facebookUrl && <li>Facebook</li>}{d.zaloOaUrl && <li>Zalo OA</li>}</ul></>}
                </div>
              </div>
              <div className="legal">© {new Date().getFullYear()} {brand(d.name)}{d.legalName ? ` · ${d.legalName}` : ""}{d.taxCode ? ` · MST ${d.taxCode}` : ""}{d.legalLine ? <><br />{d.legalLine}</> : null}</div>
            </div>
          </div>
          <p className="hint">Thanh tiện ích và chân trang dùng chung cho mọi trang của website. Mục “Chính sách” lấy từ các trang tĩnh đang bật “Hiện ở chân trang”.</p>
        </aside>
      </div>
      <DirtyBar count={changed.length} saving={busy} onUndo={() => setD(base)} onSave={save} />
    </div>
  );
}
