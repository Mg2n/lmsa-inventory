/**
 * LMSA shop floor, modelled from the owner's photos and floor sketch (2026-12-05).
 * Units: metres. Origin: middle of the floor. x → right (seen from the door),
 * z → towards the door (front wall at +D/2, back "LMSA" brick wall at −D/2), y → up.
 * Sizes are estimates until real measurements arrive; change them here.
 *
 * Each SLOT is a fixture section a shelf code (A1, B4 …) can be placed on.
 * Slot ids are stored in public.store_layout_slots, so do not rename them.
 */
export const ROOM = { W: 14, D: 10, H: 3.4 };
import { t } from "@/lib/i18n";

export type SlotKind = "wallrack" | "sport" | "shoewall" | "ladder" | "table" | "rack" | "caps";

export interface Slot {
  id: string;
  label: string; // Arabic name shown in the app
  kind: SlotKind;
  x: number;
  z: number;
  w: number; // width along its front
  rot: number; // radians around y; 0 = front faces the door (+z)
  view?: [number, number]; // where to stand when walking to it (x, z), if the straight-on spot is blocked
}

const HALF_W = ROOM.W / 2;
const HALF_D = ROOM.D / 2;
const WALL_GAP = 0.28; // rack depth from the wall
const BAY = 1.25;

const bays = (prefix: string, label: string, n: number, place: (i: number) => Omit<Slot, "id" | "label" | "kind" | "w">, kind: SlotKind = "wallrack", w = BAY) =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i + 1}`, label: `${label} ${i + 1}`, kind, w, ...place(i) }));

export const SLOTS: Slot[] = [
  // back wall: shoe cubes under the LMSA sign, racks on both sides
  ...bays("BACK-SHOE", t("جدار الأحذية — قسم"), 4, (i) => ({ x: -1.95 + i * 1.3, z: -HALF_D + 0.25, rot: 0 }), "shoewall", 1.3),
  ...bays("BACK-L", t("الجدار الخلفي يسار — رف"), 1, () => ({ x: -HALF_W + 1.0, z: -HALF_D + WALL_GAP, rot: 0 })),
  // caps: on the back wall just left of the shoe wall (owner, 2026-12-06)
  { id: "BACK-CAPS", label: t("رفوف الكابات — يسار جدار الأحذية"), kind: "caps", x: -4.35, z: -HALF_D + 0.16, w: 1.8, rot: 0 },
  ...bays("BACK-R", t("الجدار الخلفي يمين — رف"), 2, (i) => ({ x: HALF_W - 1.0 - i * BAY, z: -HALF_D + WALL_GAP, rot: 0 })),
  // wooden ladder shelves on the two pillars
  { id: "PILLAR-L", label: t("رف خشبي — العمود الأيسر"), kind: "ladder", x: -2.45, z: -2.95, w: 0.9, rot: 0 },
  { id: "PILLAR-R", label: t("رف خشبي — العمود الأيمن"), kind: "ladder", x: 2.45, z: -2.95, w: 0.9, rot: 0 },
  // long side walls (1 = near the back)
  ...bays("LEFT", t("الجدار الأيسر — رف"), 6, (i) => ({ x: -HALF_W + WALL_GAP, z: -3.4 + i * BAY, rot: Math.PI / 2 })),
  ...bays("RIGHT", t("الجدار الأيمن — رف"), 6, (i) => ({ x: HALF_W - WALL_GAP, z: -3.4 + i * BAY, rot: -Math.PI / 2 })),
  // front wall either side of the door
  ...bays("FRONT-L", t("الواجهة يسار — رف"), 3, (i) => ({ x: -1.95 - i * BAY, z: HALF_D - WALL_GAP, rot: Math.PI })),
  { id: "FRONT-R-SPORT", label: t("الملابس الرياضية — خلف الكاشير"), kind: "sport", x: 4.6, z: HALF_D - WALL_GAP, w: 2.2, rot: Math.PI, view: [2.75, 3.05] }, // beside the counter
  // middle of the floor
  { id: "TABLE-1", label: t("الطاولة الخشبية الخلفية"), kind: "table", x: 0, z: -1.45, w: 2.0, rot: 0 },
  { id: "TABLE-2", label: t("الطاولة الخشبية الأمامية"), kind: "table", x: 0, z: 0.75, w: 2.0, rot: 0 },
  { id: "RACK-1", label: t("الستاند الأيسر الخلفي"), kind: "rack", x: -3.7, z: -0.9, w: 1.4, rot: Math.PI / 2 },
  { id: "RACK-2", label: t("الستاند الأيسر الأمامي"), kind: "rack", x: -3.7, z: 1.5, w: 1.4, rot: Math.PI / 2 },
  { id: "RACK-3", label: t("الستاند الأيمن الخلفي"), kind: "rack", x: 3.7, z: -0.9, w: 1.4, rot: Math.PI / 2 },
  { id: "RACK-4", label: t("الستاند الأيمن الأمامي"), kind: "rack", x: 3.7, z: 1.5, w: 1.4, rot: Math.PI / 2 },
];

export const SLOT_BY_ID = Object.fromEntries(SLOTS.map((s) => [s.id, s])) as Record<string, Slot>;

/** Fixed furniture and decor (not shelf slots). */
export const DECOR = {
  pillars: [
    { x: -2.45, z: -3.45 },
    { x: 2.45, z: -3.45 },
  ],
  counter: { x: 4.6, z: 3.55, w: 2.0, d: 0.75, h: 1.05 },
  door: { x: 0, w: 2.6 },
  mannequins: [
    { x: -1.9, z: 4.1 },
    { x: 2.3, z: 4.2 },
    { x: 6.4, z: 3.6 },
  ],
  brick: { x0: -3.0, x1: 3.0 }, // brick section of the back wall
  graffiti: { z0: -4.9, z1: -2.2 }, // art panel on the left wall, near the back
};

/** Codes that are not on the shop floor (back storage). */
export const isStorageCode = (code: string) => /^(STO|STR)\b|^(STO|STR)-/i.test(code);

/* --------------------------------------------------------------- spots on fixtures */
/** Where on a fixture an item can sit (local space of the fixture; front faces +z). */
export type SpotCat = "faceout" | "rail" | "pile" | "cube" | "cap" | "box";
export interface Spot {
  cat: SpotCat;
  x: number;
  y: number;
  z: number;
}

/** The visible spots of a fixture, in fill order (face-outs first, then rail, then piles …). */
export function baseSpots(s: Slot): Spot[] {
  const w = s.w;
  const out: Spot[] = [];
  const along = (n: number, x0: number, x1: number) => Array.from({ length: n }, (_, i) => x0 + ((x1 - x0) * (i + 0.5)) / n);
  switch (s.kind) {
    case "wallrack":
    case "sport":
      along(3, -w / 2, w / 2).forEach((x) => out.push({ cat: "faceout", x, y: 2.47, z: 0.08 }));
      along(8, -w / 2 + 0.05, w / 2 - 0.05).forEach((x) => out.push({ cat: "rail", x, y: 1.42, z: 0.12 }));
      along(3, -w / 2, w / 2).forEach((x) => out.push({ cat: "pile", x, y: 0.515, z: 0.02 }));
      along(3, -w / 2, w / 2).forEach((x) => out.push({ cat: "pile", x, y: 0, z: 0.1 }));
      break;
    case "shoewall": {
      const cw = w / 2;
      for (let k = 4; k >= 0; k--) for (let c = 0; c < 2; c++) out.push({ cat: "cube", x: -w / 2 + cw * (c + 0.5), y: 0.55 + k * 0.4 + 0.013, z: -0.04 });
      along(4, -w / 2, w / 2).forEach((x) => out.push({ cat: "cube", x, y: 0.45, z: 0.2 }));
      break;
    }
    case "caps":
      for (let k = 3; k >= 0; k--) along(5, -w / 2 + 0.05, w / 2 - 0.05).forEach((x) => out.push({ cat: "cap", x, y: 1.25 + k * 0.33 + 0.012, z: -0.07 }));
      break;
    case "ladder":
      for (let k = 5; k >= 0; k--) along(3, -w / 2, w / 2).forEach((x) => out.push({ cat: "box", x, y: 0.25 + k * 0.42 + 0.015, z: 0 }));
      break;
    case "table":
      for (const z of [-0.22, 0.22]) along(4, -w / 2 + 0.1, w / 2 - 0.1).forEach((x) => out.push({ cat: "pile", x, y: 0.78, z }));
      break;
    case "rack":
      for (const z of [0.22, -0.22]) along(7, -w / 2 + 0.06, w / 2 - 0.06).forEach((x) => out.push({ cat: "rail", x, y: 1.55, z }));
      along(3, -w / 2, w / 2).forEach((x) => out.push({ cat: "pile", x, y: 1.775, z: 0 }));
      break;
  }
  return out;
}

/** Spot for any position number: past the visible spots items keep stacking (unlimited). */
export function spotAt(s: Slot, pos: number): Spot {
  const base = baseSpots(s);
  const b = base[pos % base.length];
  const layer = Math.floor(pos / base.length);
  if (!layer) return b;
  switch (b.cat) {
    case "pile":
      return { ...b, y: b.y + layer * 0.28 };
    case "rail":
      return { ...b, x: b.x + (layer % 2 ? 1 : -1) * 0.035 * Math.ceil(layer / 2) };
    case "faceout":
      return { ...b, z: b.z + layer * 0.035 };
    default:
      return { ...b, x: b.x + (layer % 2 ? 0.06 : -0.06), y: b.y + 0.02 * layer };
  }
}

export type ItemKind = "hoodie" | "tee" | "jacket" | "pants" | "cap" | "shoe" | "bag" | "other";
export const KIND_LABEL: Record<ItemKind, string> = {
  hoodie: t("هودي / سويتر"), tee: t("تيشيرت / قميص"), jacket: t("جاكيت"), pants: t("بنطلون / شورت"), cap: t("كاب"), shoe: t("حذاء"), bag: t("شنطة"), other: t("أخرى"),
};

/** Guess the item type from its Arabic / English name in Spark Tech. */
export function kindFromName(name: string | null | undefined, cat?: SpotCat): ItemKind {
  const n = (name ?? "").toLowerCase();
  const has = (...w: string[]) => w.some((x) => n.includes(x));
  if (has("كاب", "قبع", "طاقي", "cap", "hat")) return "cap";
  if (has("حذاء", "جزم", "كوتش", "سنيكر", "شوز", "صندل", "shoe", "sneak", "boot")) return "shoe";
  if (has("شنط", "حقيب", "bag")) return "bag";
  if (has("بنطلون", "بنطال", "جينز", "شورت", "ترنج", "سروال", "pant", "jean", "short", "jogger")) return "pants";
  if (has("جاكيت", "جاكت", "معطف", "بالطو", "jacket", "coat", "puffer")) return "jacket";
  if (has("هودي", "هوديز", "سويتر", "سويت", "بلوفر", "كنزة", "hood", "sweat")) return "hoodie";
  if (has("تيشيرت", "تي شيرت", "تيشرت", "قميص", "بولو", "فانيلة", "طقم", "shirt", "tee", "polo")) return "tee";
  if (cat === "cap") return "cap";
  if (cat === "cube" || cat === "box") return "shoe";
  return "hoodie";
}
