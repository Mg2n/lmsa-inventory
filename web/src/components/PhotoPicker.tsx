"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, RefreshCw } from "lucide-react";
import { supabase } from "@/lib/supabase";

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
export async function uploadItemPhoto(file: File): Promise<string> {
  const blob = await compress(file);
  const id = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}${Math.random().toString(16).slice(2)}`;
  const path = `${new Date().toISOString().slice(0, 7)}/${id}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: "image/jpeg", upsert: false });
  if (error) throw error;
  return path;
}

/** Temporary links (1 hour) for private photos. */
export async function photoUrls(paths: string[]): Promise<Record<string, string>> {
  const list = paths.filter(Boolean);
  if (!list.length) return {};
  const { data } = await supabase.storage.from(BUCKET).createSignedUrls(list, 3600);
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
          <img src={preview} alt="صورة الصنف" className={`w-full object-cover ${compact ? "h-32" : "h-48"}`} />
          <button type="button" onClick={() => ref.current?.click()} className="btn-soft absolute bottom-2 start-2 px-3 py-1.5 text-sm">
            <RefreshCw size={15} /> تغيير الصورة
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => ref.current?.click()}
          className={`flex w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-clay/40 bg-clay-soft/40 text-clay-dark ${compact ? "py-4" : "py-7"}`}
        >
          <Camera size={compact ? 24 : 30} />
          <span className="font-semibold">صوّر الصنف</span>
          <span className="text-xs text-muted">الصورة مطلوبة</span>
        </button>
      )}
    </div>
  );
}
