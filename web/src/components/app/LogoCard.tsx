"use client";

import { useRef, useState } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { Alert, Card, CardHeader } from "@/components/ui/layout";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { del, put } from "@/lib/api";
import { logoUrl } from "@/lib/types";
import { friendlyError } from "./errors";
import { useWorkspace } from "./workspace";

const MAX = 300 * 1024;
const TYPES = ["image/png", "image/jpeg", "image/webp"];

/** Settings → Business profile: the business's own logo, shown at the top of the app and on its invoices. */
export function LogoCard() {
  const toast = useToast();
  const { ws, canEdit, refresh } = useWorkspace();
  const editable = canEdit("company:edit");
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const src = logoUrl(ws.company);

  async function upload(file: File) {
    setError(null);
    if (!TYPES.includes(file.type)) { setError("Choose a PNG, JPG or WebP image."); return; }
    if (file.size > MAX) { setError(`This image is ${Math.round(file.size / 1024)} KB. Use one of 300 KB or less (a logo around 400 × 200 pixels is plenty).`); return; }
    setBusy(true);
    try {
      const data = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(new Error("The file could not be read."));
        r.readAsDataURL(file);
      });
      await put("/app/company/logo", { data });
      await refresh();
      toast.success("Logo saved. It now shows at the top of the app and on your invoices.");
    } catch (e) {
      setError(friendlyError(e).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function remove() {
    setBusy(true); setError(null);
    try { await del("/app/company/logo"); await refresh(); toast.success("Logo removed."); }
    catch (e) { setError(friendlyError(e).message); }
    finally { setBusy(false); }
  }

  return (
    <Card className="mb-6">
      <CardHeader title="Logo" description="Shown next to your business name at the top of the app and on your sales invoices, credit notes and their PDFs." />
      {error && <Alert tone="danger" className="mb-3">{error}</Alert>}
      <div className="flex flex-wrap items-center gap-5">
        <div className="flex h-24 w-48 items-center justify-center rounded-md border border-dashed border-line bg-canvas/60 p-2">
          {src
            // eslint-disable-next-line @next/next/no-img-element -- private image served by our own API
            ? <img src={src} alt={`${ws.company?.name ?? "Business"} logo`} className="max-h-full max-w-full object-contain" />
            : <span className="text-center text-xs text-muted">No logo yet</span>}
        </div>
        {editable && (
          <div className="space-y-2">
            <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" id="logo-file"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); }} />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" loading={busy} icon={<ImagePlus size={16} aria-hidden />} onClick={() => input.current?.click()}>
                {src ? "Change logo" : "Upload logo"}
              </Button>
              {src && <Button variant="ghost" disabled={busy} icon={<Trash2 size={16} aria-hidden />} onClick={() => void remove()}>Remove</Button>}
            </div>
            <p className="text-xs text-muted">PNG, JPG or WebP, up to 300 KB. A wide logo on a white or transparent background works best.</p>
          </div>
        )}
      </div>
    </Card>
  );
}
