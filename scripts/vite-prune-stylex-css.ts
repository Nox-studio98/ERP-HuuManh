import postcss from "postcss";
import type { Plugin } from "vite";

/**
 * Giảm CSS tải ngay của website. astryx.css chứa style của mọi thành phần (~315 kB) dù website
 * chỉ dùng một phần, và Vite gộp hết vào một tệp CSS của trang vào. Plugin này, sau khi build:
 *  1. bỏ luật mà lớp StyleX ("x…" băm) không xuất hiện ở bất kỳ JS/HTML nào;
 *  2. giữ trong CSS chính chỉ luật của mã tải ngay (entry + import tĩnh của nó);
 *  3. luật chỉ dùng ở chunk tải trễ (tài khoản, thanh toán, ncc…) chuyển sang CSS riêng của chunk đó.
 *     Chunk nạp CSS của mình bằng top-level await trước khi chạy, nên không nháy giao diện.
 * Luật không chứa lớp StyleX (biến, reset, theme, keyframes) luôn ở CSS chính.
 */
type Chunk = { type: "chunk"; fileName: string; code: string; isEntry: boolean; imports: string[]; dynamicImports: string[] };
const hash = /^x[a-z0-9]{3,10}$/;
const tokensOf = (s: string) => new Set(s.match(/[A-Za-z0-9_-]+/g) ?? []);
const hashClasses = (sel: string) => [...sel.matchAll(/\.([A-Za-z0-9_-]+)/g)].map((m) => m[1]).filter((c) => hash.test(c));

function dropEmpty(root: postcss.Root) {
  let again = true;
  while (again) {
    again = false;
    root.walkAtRules((a) => {
      if (a.nodes && a.nodes.length === 0 && /^(media|supports|layer|container|starting-style)$/.test(a.name) && (a.name !== "layer" || a.params)) { a.remove(); again = true; }
    });
  }
}

export function pruneStylexCss(): Plugin {
  return {
    name: "prune-stylex-css",
    apply: "build",
    enforce: "post",
    generateBundle(_o, bundle) {
      const chunks = Object.values(bundle).filter((f): f is Chunk & typeof f => f.type === "chunk") as Chunk[];
      const byName = new Map(chunks.map((c) => [c.fileName, c]));
      // Chunk tải ngay: entry + mọi import tĩnh bắc cầu.
      const eager = new Set<string>();
      const visit = (n: string) => { if (eager.has(n) || !byName.has(n)) return; eager.add(n); byName.get(n)!.imports.forEach(visit); };
      chunks.filter((c) => c.isEntry).forEach((c) => visit(c.fileName));

      const eagerTok = new Set<string>();
      const lazyTok = new Map<string, Set<string>>();
      for (const c of chunks) {
        const t = tokensOf(c.code);
        if (eager.has(c.fileName)) t.forEach((x) => eagerTok.add(x)); else lazyTok.set(c.fileName, t);
      }
      for (const f of Object.values(bundle)) if (f.type === "asset" && f.fileName.endsWith(".html")) tokensOf(String(f.source)).forEach((x) => eagerTok.add(x));
      const lazyAll = new Set<string>();
      lazyTok.forEach((t) => t.forEach((x) => lazyAll.add(x)));

      for (const f of Object.values(bundle)) {
        if (f.type !== "asset" || !f.fileName.endsWith(".css")) continue;
        const root = postcss.parse(String(f.source));
        // Website chỉ có giao diện sáng: bỏ nhánh prefers-color-scheme: dark.
        root.walkAtRules("media", (a) => { if (/prefers-color-scheme:\s*dark/.test(a.params) && !/prefers-color-scheme:\s*light/.test(a.params)) a.remove(); });
        // owner: luật -> các chunk tải trễ cần nó (null = CSS chính); luật dùng ở nhiều chunk được lặp ở từng chunk
        const owner = new Map<postcss.Rule, Set<string> | null>();
        root.walkRules((rule) => {
          const p = rule.parent;
          if (p && p.type === "atrule" && /keyframes$/i.test((p as postcss.AtRule).name)) return;
          const keep = rule.selectors.filter((sel) => hashClasses(sel).every((c) => eagerTok.has(c) || lazyAll.has(c)));
          if (!keep.length) { rule.remove(); return; }
          if (keep.length !== rule.selectors.length) rule.selectors = keep;
          const need = [...new Set(keep.flatMap(hashClasses))].filter((c) => !eagerTok.has(c));
          if (!need.length) { owner.set(rule, null); return; }
          const targets = new Set<string>();
          for (const [name, t] of lazyTok) if (need.every((c) => t.has(c))) targets.add(name);
          if (!targets.size) targets.add([...lazyTok].find(([, t]) => t.has(need[0]))![0]);
          owner.set(rule, targets);
        });
        dropEmpty(root);
        const names = new Set([...owner.values()].flatMap((x) => (x ? [...x] : [])));
        for (const name of names) {
          const part = root.clone() as postcss.Root;
          // Giữ luật của chunk này: so khớp theo thứ tự duyệt giữa root và bản sao.
          const orig: postcss.Rule[] = []; root.walkRules((r) => orig.push(r));
          let i = 0;
          part.walkRules((r) => { const o = orig[i++]; if (!owner.get(o)?.has(name)) r.remove(); });
          // Luật ngoài khối @layer/@media của chunk (biến, keyframes) không cần lặp lại.
          part.walkAtRules((a) => { if (/keyframes|property/.test(a.name)) a.remove(); });
          dropEmpty(part);
          let again = true;
          while (again) { again = false; part.walkAtRules("layer", (a) => { if (a.nodes && !a.nodes.length) { a.remove(); again = true; } }); }
          // Bỏ luật của chunk khác khỏi CSS chính.
          const cssName = `assets/${name.replace(/^assets\//, "").replace(/\.js$/, "")}.css`;
          this.emitFile({ type: "asset", fileName: cssName, source: part.toString() });
          const c = byName.get(name)!;
          c.code = `await new Promise((r)=>{const l=document.createElement("link");l.rel="stylesheet";l.href=new URL(${JSON.stringify("./" + cssName.replace(/^assets\//, "")) },import.meta.url).href;l.onload=l.onerror=()=>r();document.head.appendChild(l)});\n` + c.code;
        }
        root.walkRules((r) => { if (owner.get(r)) r.remove(); });
        dropEmpty(root);
        f.source = root.toString();
      }
    },
  };
}
