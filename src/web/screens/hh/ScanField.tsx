// Ô nhập mã vạch / mã lô + quét bằng camera (BarcodeDetector), dựng bằng Astryx.
import * as stylex from "@stylexjs/stylex";
import { useEffect, useRef, useState } from "react";
import { HStack, StackItem, VStack } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { Button } from "@astryxdesign/core/Button";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Banner } from "@astryxdesign/core/Banner";
import { Icon } from "@astryxdesign/core/Icon";
import { ScanLine } from "lucide-react";

declare global { interface Window { BarcodeDetector?: any } }

const s = stylex.create({
  video: { width: "100%", aspectRatio: "4 / 3", objectFit: "cover", borderRadius: 8, backgroundColor: "black" },
});

/** `onCode` được gọi mỗi lần có mã (gõ + Enter, hoặc camera đọc được). */
export function ScanField({ label = "Mã vạch / mã lô", placeholder, onCode, continuous, autoFocus }: { label?: string; placeholder?: string; onCode: (code: string) => void; continuous?: boolean; autoFocus?: boolean }) {
  const [manual, setManual] = useState("");
  const [cam, setCam] = useState(false);
  const [msg, setMsg] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const supported = typeof window !== "undefined" && "BarcodeDetector" in window && !!navigator.mediaDevices?.getUserMedia;
  const cb = useRef(onCode);
  cb.current = onCode;

  useEffect(() => {
    if (!cam) return;
    let stop = false, stream: MediaStream | undefined, last = "", lastAt = 0;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (!video.current) return;
        video.current.srcObject = stream;
        await video.current.play();
        const det = new window.BarcodeDetector({ formats: ["ean_13", "ean_8", "code_128", "code_39", "qr_code", "upc_a"] });
        const loop = async () => {
          if (stop || !video.current) return;
          try {
            const r = await det.detect(video.current);
            const v = r[0]?.rawValue as string | undefined;
            if (v && (v !== last || Date.now() - lastAt > 2500)) {
              last = v; lastAt = Date.now();
              navigator.vibrate?.(60);
              cb.current(v);
              if (!continuous) { setCam(false); return; }
            }
          } catch { /* khung hình chưa sẵn sàng */ }
          setTimeout(loop, 200);
        };
        loop();
      } catch { setMsg("Không mở được camera. Hãy cấp quyền hoặc nhập mã thủ công."); setCam(false); }
    })();
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [cam, continuous]);

  const submit = () => { const c = manual.trim(); if (c) { cb.current(c); setManual(""); } };
  return (
    <VStack gap={2}>
      <HStack gap={2} vAlign="end">
        <StackItem size="fill"><TextInput label={label} placeholder={placeholder} value={manual} onChange={setManual} hasAutoFocus={autoFocus} autoComplete="off"
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } }} width="100%" /></StackItem>
        <Button label="Tra" onClick={submit} isDisabled={!manual.trim()} />
        {supported ? <Button label={cam ? "Tắt camera" : "Quét"} icon={<Icon icon={ScanLine} />} onClick={() => setCam((c) => !c)} /> : null}
      </HStack>
      {!supported ? <Text type="supporting" size="sm">Thiết bị không hỗ trợ quét bằng camera: nhập mã thủ công hoặc dùng máy quét USB.</Text> : null}
      {msg ? <Banner status="error" title={msg} container="section" collapsible={false} /> : null}
      {cam ? <video ref={video} muted playsInline aria-label="Camera quét mã" {...stylex.props(s.video)} /> : null}
    </VStack>
  );
}
