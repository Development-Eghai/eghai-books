"use client";

import qrcode from "qrcode-generator";
import { useMemo } from "react";

/** UPI payment link (NPCI "upi://pay" format) that any UPI app can scan. Amount is optional. */
export function upiLink(upiId: string, payee: string, amount: string | null, note: string): string {
  const p = new URLSearchParams({ pa: upiId, pn: payee.slice(0, 50), cu: "INR", tn: note.slice(0, 50) });
  if (amount) p.set("am", amount);
  return `upi://pay?${p.toString().replace(/\+/g, "%20")}`;
}

/** A QR code drawn as one SVG path (prints sharply; no external service is used). */
export function QrCode({ text, size = 112, label }: { text: string; size?: number; label: string }) {
  const { d, n } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    let path = "";
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) path += `M${c + 2} ${r + 2}h1v1h-1z`;
    return { d: path, n: count + 4 };
  }, [text]);
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${n} ${n}`} width={size} height={size} shapeRendering="crispEdges" className="bg-white">
      <path d={d} fill="#000" />
    </svg>
  );
}
