"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { t } from "@/lib/i18n";

const BUCKET = "new-item-photos";

/** Shrink a phone photo to max 1600 px JPEG (~200-400 KB) before upload. */
async function compress(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions).catch(() => createImageBitmap(file));
  const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("image"))), "image/jpeg", 0.82));
}

/** Upload to the private bucket; returns the stored path. */
export async function uploadItemPhoto(file: File, bucket = BUCKET): Promise<string> {
  const blob = await compress(file);
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}${Math.random().toString(16).slice(2)}`;
  const path = `${new Date().toISOString().slice(0, 7)}/${id}.jpg`;
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw error;
  return path;
}

/** Temporary links (1 hour) for private photos. */
export async function photoUrls(paths: string[], bucket = BUCKET): Promise<Record<string, string>> {
  const list = paths.filter(Boolean);
  if (!list.length) return {};
  const { data } = await supabase.storage.from(bucket).createSignedUrls(list, 3600);
  const out: Record<string, string> = {};
  for (const d of data ?? []) if (d.path && d.signedUrl) out[d.path] = d.signedUrl;
  return out;
}

/** Big "take a photo" button with preview. Opens the back camera on phones, file picker on PCs. */
export function PhotoPicker({ file, onChange, compact = false }: { file: File | null; onChange: (f: File | null) => void; compact?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  useEffect(() => {
    if (!file) return setPreview(null);
    const u = URL.createObjectURL(file);
    setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  return (
    <div>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          onChange(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
      {preview ? (
        <div className="relative overflow-hidden rounded-2xl border border-white/80">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt={t("صورة الصنف")} className={`w-full object-cover ${compact ? "h-32" : "h-48"}`} />
          <button type="button" onClick={() => ref.current?.click()} className="btn-soft absolute bottom-2 start-2 px-3 py-1.5 text-sm">
            <RefreshCw size={15} /> {t("تغيير الصورة")}
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => ref.current?.click()}
          className={`flex w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-clay/40 bg-clay-soft/40 text-clay-dark ${compact ? "py-4" : "py-7"}`}
        >
          <Camera size={compact ? 24 : 30} />
          <span className="font-semibold">{t("صوّر الصنف")}</span>
          <span className="text-xs text-muted">{t("الصورة مطلوبة")}</span>
        </button>
      )}
    </div>
  );
}

/**
 * Main colour of the item in a photo: looks at the middle of the picture, ignores
 * near-white / grey background pixels when there is enough colour, and averages the
 * biggest colour group. Returns "#rrggbb".
 */
export async function dominantColor(file: Blob): Promise<string> {
  const bmp = await createImageBitmap(file);
  const n = 48;
  const cv = document.createElement("canvas");
  cv.width = cv.height = n;
  const c = cv.getContext("2d", { willReadFrequently: true })!;
  const side = Math.min(bmp.width, bmp.height) * 0.6; // centre crop
  c.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, n, n);
  const px = c.getImageData(0, 0, n, n).data;
  const buckets = new Map<number, { r: number; g: number; b: number; n: number; w: number }>();
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], g = px[i + 1], b = px[i + 2];
    const x = (i / 4) % n, y = Math.floor(i / 4 / n);
    const centre = 1 - Math.hypot(x - n / 2, y - n / 2) / (n * 0.75); // centre counts more
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const e = buckets.get(key) ?? { r: 0, g: 0, b: 0, n: 0, w: 0 };
    e.r += r; e.g += g; e.b += b; e.n++; e.w += centre;
    buckets.set(key, e);
  }
  const list = [...buckets.values()].sort((a, b) => b.w - a.w);
  // skip a bright, colourless background (white table / wall) if something else is big enough
  const isBg = (e: { r: number; g: number; b: number; n: number }) => {
    const r = e.r / e.n, g = e.g / e.n, b = e.b / e.n;
    return Math.min(r, g, b) > 200 && Math.max(r, g, b) - Math.min(r, g, b) < 25;
  };
  const best = list.find((e) => !isBg(e) && e.w > list[0].w * 0.35) ?? list[0];
  const hex = (v: number) => Math.round(v / best.n).toString(16).padStart(2, "0");
  return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`;
}
