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

export type SlotKind = "wallrack" | "shoewall" | "ladder" | "table" | "rack" | "caps";

export interface Slot {
  id: string;
  label: string; // Arabic name shown in the app
  kind: SlotKind;
  x: number;
  z: number;
  w: number; // width along its front
  rot: number; // radians around y; 0 = front faces the door (+z)
}

const HALF_W = ROOM.W / 2;
const HALF_D = ROOM.D / 2;
const WALL_GAP = 0.28; // rack depth from the wall
const BAY = 1.25;

const bays = (prefix: string, label: string, n: number, place: (i: number) => Omit<Slot, "id" | "label" | "kind" | "w">, kind: SlotKind = "wallrack", w = BAY) =>
  Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i + 1}`, label: `${label} ${i + 1}`, kind, w, ...place(i) }));

export const SLOTS: Slot[] = [
  // back wall: shoe cubes under the LMSA sign, racks on both sides
  ...bays("BACK-SHOE", "جدار الأحذية — قسم", 4, (i) => ({ x: -1.95 + i * 1.3, z: -HALF_D + 0.25, rot: 0 }), "shoewall", 1.3),
  ...bays("BACK-L", "الجدار الخلفي يسار — رف", 2, (i) => ({ x: -HALF_W + 1.0 + i * BAY, z: -HALF_D + WALL_GAP, rot: 0 })),
  ...bays("BACK-R", "الجدار الخلفي يمين — رف", 2, (i) => ({ x: HALF_W - 1.0 - i * BAY, z: -HALF_D + WALL_GAP, rot: 0 })),
  // wooden ladder shelves on the two pillars
  { id: "PILLAR-L", label: "رف خشبي — العمود الأيسر", kind: "ladder", x: -2.45, z: -2.95, w: 0.9, rot: 0 },
  { id: "PILLAR-R", label: "رف خشبي — العمود الأيمن", kind: "ladder", x: 2.45, z: -2.95, w: 0.9, rot: 0 },
  // long side walls (1 = near the back)
  ...bays("LEFT", "الجدار الأيسر — رف", 6, (i) => ({ x: -HALF_W + WALL_GAP, z: -3.4 + i * BAY, rot: Math.PI / 2 })),
  ...bays("RIGHT", "الجدار الأيمن — رف", 6, (i) => ({ x: HALF_W - WALL_GAP, z: -3.4 + i * BAY, rot: -Math.PI / 2 })),
  // front wall either side of the door
  ...bays("FRONT-L", "الواجهة يسار — رف", 3, (i) => ({ x: -1.95 - i * BAY, z: HALF_D - WALL_GAP, rot: Math.PI })),
  { id: "FRONT-R-CAPS", label: "رفوف الكابات خلف الكاشير", kind: "caps", x: 4.6, z: HALF_D - 0.16, w: 2.2, rot: Math.PI },
  // middle of the floor
  { id: "TABLE-1", label: "الطاولة الخشبية الخلفية", kind: "table", x: 0, z: -1.45, w: 2.0, rot: 0 },
  { id: "TABLE-2", label: "الطاولة الخشبية الأمامية", kind: "table", x: 0, z: 0.75, w: 2.0, rot: 0 },
  { id: "RACK-1", label: "الستاند الأيسر الخلفي", kind: "rack", x: -3.7, z: -0.9, w: 1.4, rot: Math.PI / 2 },
  { id: "RACK-2", label: "الستاند الأيسر الأمامي", kind: "rack", x: -3.7, z: 1.5, w: 1.4, rot: Math.PI / 2 },
  { id: "RACK-3", label: "الستاند الأيمن الخلفي", kind: "rack", x: 3.7, z: -0.9, w: 1.4, rot: Math.PI / 2 },
  { id: "RACK-4", label: "الستاند الأيمن الأمامي", kind: "rack", x: 3.7, z: 1.5, w: 1.4, rot: Math.PI / 2 },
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
