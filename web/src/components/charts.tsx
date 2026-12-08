"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";

/** Tiny SVG charts in the kit's style (no chart library). Time always runs left → right. */

function useWidth(initial = 600) {
  const ref = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(initial);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(200, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

function niceMax(v: number) {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

export function Sparkline({ values, className = "h-10 w-full", color = "var(--clay)" }: { values: number[]; className?: string; color?: string }) {
  const id = useId();
  if (values.length < 2) return <div className={className} />;
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const pts = values.map((v, i) => [(i / (values.length - 1)) * 100, 28 - ((v - min) / (max - min || 1)) * 24]);
  const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(2)},${p[1].toFixed(2)}`).join(" ");
  return (
    <svg viewBox="0 0 100 30" preserveAspectRatio="none" className={className} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={color} stopOpacity="0.25" />
          <stop offset="1" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L100,30 L0,30 Z`} fill={`url(#${id})`} />
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

/** Mini bar strip (the kit's "To be packed" bars). */
export function MiniBars({ values, className = "h-12 w-full", color = "var(--clay)" }: { values: number[]; className?: string; color?: string }) {
  const max = Math.max(...values, 1);
  const n = values.length || 1;
  const peak = values.indexOf(Math.max(...values));
  return (
    <svg viewBox={`0 0 ${n * 10} 40`} preserveAspectRatio="none" className={className} aria-hidden>
      {values.map((v, i) => {
        const h = Math.max(2, (v / max) * 38);
        return <rect key={i} x={i * 10 + 2} y={40 - h} width="6" height={h} rx="2" fill={color} opacity={i === peak ? 1 : 0.35} />;
      })}
    </svg>
  );
}

/** Area/line chart with y grid, x labels and a hover tooltip. */
export function AreaChart({
  data,
  format,
  height = 240,
  second,
}: {
  data: { label: string; value: number; sub?: number }[];
  format: (n: number) => string;
  height?: number;
  /** optional second series drawn as bars behind the line */
  second?: { label: string; format: (n: number) => string };
}) {
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const [box, W] = useWidth();
  const H = height;
  const pad = { l: 48, r: 12, t: 16, b: 28 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = niceMax(Math.max(...data.map((d) => d.value), 0));
  const subMax = Math.max(...data.map((d) => d.sub ?? 0), 1);
  const n = data.length;
  const x = (i: number) => pad.l + (n <= 1 ? iw / 2 : (i / (n - 1)) * iw);
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const line = data.map((d, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(d.value).toFixed(1)}`).join(" ");
  const step = Math.max(1, Math.ceil(n / Math.max(3, Math.floor(W / 80))));
  const h = hover != null ? data[hover] : null;

  return (
    <div ref={box} className="relative" dir="ltr">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block w-full"
        style={{ height: H }}
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.clientX - r.left) / r.width) * W;
          const i = Math.round(((px - pad.l) / iw) * (n - 1));
          setHover(Math.min(n - 1, Math.max(0, i)));
        }}
        onTouchStart={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
          const px = ((e.touches[0].clientX - r.left) / r.width) * W;
          setHover(Math.min(n - 1, Math.max(0, Math.round(((px - pad.l) / iw) * (n - 1)))));
        }}
      >
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--clay)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--clay)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 0.25, 0.5, 0.75, 1].map((f) => (
          <g key={f}>
            <line x1={pad.l} x2={W - pad.r} y1={y(max * f)} y2={y(max * f)} stroke="var(--line)" strokeDasharray={f ? "3 4" : undefined} vectorEffect="non-scaling-stroke" />
            <text x={pad.l - 8} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">
              {compact(max * f)}
            </text>
          </g>
        ))}
        {second &&
          data.map((d, i) => {
            const bw = Math.max(2, (iw / Math.max(n, 1)) * 0.5);
            const bh = ((d.sub ?? 0) / subMax) * ih * 0.45;
            return <rect key={i} x={x(i) - bw / 2} y={pad.t + ih - bh} width={bw} height={bh} rx="2" fill="var(--ink)" opacity={hover === i ? 0.18 : 0.07} />;
          })}
        {n > 1 && <path d={`${line} L${x(n - 1)},${pad.t + ih} L${x(0)},${pad.t + ih} Z`} fill={`url(#${id})`} />}
        <path d={line} fill="none" stroke="var(--clay)" strokeWidth="2.25" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {data.map((d, i) =>
          (i % step === 0 && n - 1 - i >= step / 2) || i === n - 1 ? (
            <text key={i} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : i === n - 1 ? "end" : "middle"} fontSize="11" fill="var(--muted)">
              {d.label}
            </text>
          ) : null,
        )}
        {h && hover != null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + ih} stroke="var(--clay)" strokeDasharray="3 3" vectorEffect="non-scaling-stroke" opacity="0.6" />
          </g>
        )}
      </svg>
      {h && hover != null && (
        <>
          <span
            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-clay shadow"
            style={{ left: `${(x(hover) / W) * 100}%`, top: y(h.value) }}
          />
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs shadow-lg"
            style={{ left: `${Math.min(88, Math.max(12, (x(hover) / W) * 100))}%`, top: y(h.value) - 10 }}
          >
            <div className="text-muted">{h.label}</div>
            <div className="text-sm font-semibold">{format(h.value)}</div>
            {second && h.sub != null && (
              <div className="text-muted">
                {second.label}: {second.format(h.sub)}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export function compact(n: number) {
  if (Math.abs(n) >= 1e6) return `${+(n / 1e6).toFixed(1)}M`;
  if (Math.abs(n) >= 1e3) return `${+(n / 1e3).toFixed(1)}K`;
  return `${Math.round(n)}`;
}

/** Progress ring with the value in the middle. */
export function Donut({ value, label, size = 112, color = "var(--clay)" }: { value: number; label?: string; size?: number; color?: string }) {
  const r = 42;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="relative grid place-items-center" style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="var(--sand)" strokeWidth="10" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={color} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${c * v} ${c}`} />
      </svg>
      <div className="absolute text-center leading-tight">
        <div className="ltr text-xl font-semibold">{Math.round(v * 100)}%</div>
        {label && <div className="text-[11px] text-muted">{label}</div>}
      </div>
    </div>
  );
}

/** Weekday × hour grid (the kit's "Top selling items" squares). Click a square to pick it. */
export function Heatmap({
  cells,
  days,
  hours,
  valueLabel,
  hourLabel,
  rtl = false,
  selected,
  onPick,
}: {
  cells: { dow: number; hr: number; bills: number }[];
  days: string[];
  hours: number[];
  valueLabel: string;
  hourLabel: (h: number) => string;
  /** Arabic: day names on the right, hours run right → left */
  rtl?: boolean;
  selected?: { dow: number; hr: number } | null;
  onPick?: (dow: number, hr: number) => void;
}) {
  const map = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of cells) m.set(`${c.dow}-${c.hr}`, c.bills);
    return m;
  }, [cells]);
  const max = Math.max(1, ...cells.map((c) => c.bills));
  // store week starts Saturday
  const order = [6, 0, 1, 2, 3, 4, 5];
  return (
    <div dir={rtl ? "rtl" : "ltr"} className="overflow-x-auto">
      <div className="inline-grid min-w-full gap-1" style={{ gridTemplateColumns: `3.5rem repeat(${hours.length}, minmax(1.35rem, 1fr))` }}>
        {order.map((d) => (
          <div key={d} className="contents">
            <div className="truncate pe-1.5 text-end text-[11px] leading-6 text-muted">{days[d]}</div>
            {hours.map((h) => {
              const v = map.get(`${d}-${h}`) ?? 0;
              const a = v ? 0.15 + (v / max) * 0.85 : 0;
              const on = selected?.dow === d && selected?.hr === h;
              return (
                <button
                  key={h}
                  type="button"
                  disabled={!v || !onPick}
                  onClick={() => onPick?.(d, h)}
                  title={`${days[d]} · ${hourLabel(h)} · ${v} ${valueLabel}`}
                  aria-pressed={on}
                  className={`aspect-square min-h-5 rounded-[5px] transition enabled:cursor-pointer enabled:hover:scale-110 enabled:hover:ring-2 enabled:hover:ring-clay/50 ${
                    on ? "scale-110 ring-2 ring-ink ring-offset-1 ring-offset-card" : ""
                  }`}
                  style={{ background: v ? `color-mix(in oklab, var(--clay) ${Math.round(a * 100)}%, var(--sand))` : "var(--sand)" }}
                />
              );
            })}
          </div>
        ))}
        <div />
        {hours.map((h) => (
          <div key={h} className="whitespace-nowrap text-center text-[10px] text-muted">
            {h % 3 === 0 ? hourLabel(h) : ""}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Green/red change badge: ↗ +3.4% */
export function Delta({ cur, prev, invert = false }: { cur: number; prev: number; invert?: boolean }) {
  if (!prev) return null;
  const pct = ((cur - prev) / Math.abs(prev)) * 100;
  const up = pct >= 0;
  const good = invert ? !up : up;
  return (
    <span className={`ltr inline-flex items-center gap-0.5 text-xs font-medium ${good ? "text-olive" : "text-danger"}`}>
      <svg viewBox="0 0 12 12" className="h-3 w-3" aria-hidden>
        <path d={up ? "M2 9 L6 4 L8 6 L10.5 3" : "M2 3 L6 8 L8 6 L10.5 9"} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {up ? "+" : ""}
      {pct.toFixed(1)}%
    </span>
  );
}
