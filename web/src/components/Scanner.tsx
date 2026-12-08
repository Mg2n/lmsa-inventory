"use client";

import { useEffect, useRef, useState } from "react";
import type { IScannerControls } from "@zxing/browser";
import { t } from "@/lib/i18n";

interface Props {
  /** Called once per detected code (debounced for repeats of the same code). */
  onDetected: (code: string) => void;
  /** When false the camera is stopped (saves battery while a result is shown). */
  active: boolean;
  className?: string;
}

const REPEAT_MS = 2500;

/**
 * Camera barcode scanner (ZXing). Reads Code 128, Code 39, EAN-13, EAN-8,
 * UPC-A and QR, including alphanumeric codes. Loaded lazily so the dashboard
 * never pays for it.
 */
export function Scanner({ onDetected, active, className = "" }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const controlsRef = useRef<IScannerControls | null>(null);
  const lastRef = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const cbRef = useRef(onDetected);
  const [error, setError] = useState<string | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null);

  useEffect(() => {
    cbRef.current = onDetected;
  }, [onDetected]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;

    (async () => {
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import("@zxing/browser"),
          import("@zxing/library"),
        ]);
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [
          BarcodeFormat.CODE_128,
          BarcodeFormat.CODE_39,
          BarcodeFormat.EAN_13,
          BarcodeFormat.EAN_8,
          BarcodeFormat.UPC_A,
          BarcodeFormat.QR_CODE,
        ]);
        hints.set(DecodeHintType.TRY_HARDER, true);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 120 });
        if (cancelled || !videoRef.current) return;

        const controls = await reader.decodeFromConstraints(
          {
            audio: false,
            video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
          },
          videoRef.current,
          (result) => {
            if (!result) return;
            const code = result.getText();
            const now = Date.now();
            if (code === lastRef.current.code && now - lastRef.current.at < REPEAT_MS) return;
            lastRef.current = { code, at: now };
            cbRef.current(code);
          },
        );
        if (cancelled) {
          controls.stop();
          return;
        }
        controlsRef.current = controls;
        setTorch(controls.switchTorch ? false : null);
        setError(null);
      } catch (e) {
        const name = (e as Error)?.name;
        setError(
          name === "NotAllowedError"
            ? t("لم يُسمح باستخدام الكاميرا. فعّل الإذن من إعدادات المتصفح، أو أدخل الرمز يدوياً.")
            : t("تعذّر تشغيل الكاميرا. أدخل الرمز يدوياً."),
        );
      }
    })();

    return () => {
      cancelled = true;
      controlsRef.current?.stop();
      controlsRef.current = null;
    };
  }, [active]);

  async function toggleTorch() {
    const c = controlsRef.current;
    if (!c?.switchTorch) return;
    const next = !torch;
    await c.switchTorch(next).catch(() => {});
    setTorch(next);
  }

  return (
    <div className={`relative overflow-hidden rounded-3xl bg-[#0c0d0c] ${className}`}>
      <video ref={videoRef} className="h-full w-full object-cover" muted playsInline autoPlay />
      {/* aiming frame: orange corner brackets + moving scan line (kit style) */}
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        <div className="relative h-[46%] w-[78%] rounded-3xl shadow-[0_0_0_2000px_rgba(0,0,0,0.45)]">
          <span className="absolute start-0 top-0 h-9 w-9 rounded-ss-3xl border-s-[3px] border-t-[3px] border-clay" />
          <span className="absolute end-0 top-0 h-9 w-9 rounded-se-3xl border-e-[3px] border-t-[3px] border-clay" />
          <span className="absolute bottom-0 start-0 h-9 w-9 rounded-es-3xl border-b-[3px] border-s-[3px] border-clay" />
          <span className="absolute bottom-0 end-0 h-9 w-9 rounded-ee-3xl border-b-[3px] border-e-[3px] border-clay" />
          {active && !error && <span className="scanline absolute inset-x-6 h-0.5 rounded-full bg-clay shadow-[0_0_14px_4px_color-mix(in_oklab,var(--clay)_70%,transparent)]" />}
        </div>
      </div>
      {torch !== null && (
        <button
          onClick={toggleTorch}
          className={`absolute end-3 top-3 rounded-full px-3 py-2 text-sm font-medium backdrop-blur ${torch ? "bg-clay text-onaccent" : "bg-black/45 text-onaccent"}`}
        >
          {torch ? t("إطفاء الضوء") : t("🔦 ضوء")}
        </button>
      )}
      {!active && <div className="absolute inset-0 grid place-items-center bg-black/60 text-onaccent">{t("الكاميرا متوقفة")}</div>}
      {error && <div className="absolute inset-x-3 bottom-3 rounded-2xl bg-black/70 p-3 text-center text-sm text-[#ffb4a2] backdrop-blur">{error}</div>}
    </div>
  );
}
