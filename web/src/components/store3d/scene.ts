import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { DECOR, ROOM, SLOTS, SLOT_BY_ID, baseSpots, spotAt, type ItemKind, type Slot, type Spot } from "@/lib/storeLayout";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { makePieces, type PieceKind } from "./pieces";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/* ------------------------------------------------------------------ helpers */
const rand = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7) || 7;


function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, repeat?: [number, number]) {
  const cv = document.createElement("canvas");
  cv.width = w;
  cv.height = h;
  draw(cv.getContext("2d")!);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  return t;
}

const floorTexture = () =>
  canvasTexture(1024, 1024, (c) => {
    const r = rand(11);
    c.fillStyle = "#8d8f92";
    c.fillRect(0, 0, 1024, 1024);
    const ph = 128; // plank rows
    for (let y = 0; y < 1024; y += ph) {
      let x = -((y / ph) % 3) * 170;
      while (x < 1024) {
        const len = 340 + r() * 160;
        const g = 118 + r() * 38;
        c.fillStyle = `rgb(${g},${g + 2},${g + 5})`;
        c.fillRect(x, y, len, ph);
        for (let k = 0; k < 9; k++) {
          c.strokeStyle = `rgba(60,62,66,${0.05 + r() * 0.08})`;
          c.beginPath();
          c.moveTo(x, y + r() * ph);
          c.bezierCurveTo(x + len * 0.3, y + r() * ph, x + len * 0.6, y + r() * ph, x + len, y + r() * ph);
          c.stroke();
        }
        c.strokeStyle = "rgba(55,56,60,0.55)";
        c.lineWidth = 2;
        c.strokeRect(x, y, len, ph);
        x += len;
      }
    }
  }, [5, 4]);

const brickTexture = () =>
  canvasTexture(512, 512, (c) => {
    const r = rand(5);
    c.fillStyle = "#b9bbbd";
    c.fillRect(0, 0, 512, 512);
    const bh = 32, bw = 96;
    for (let y = 0, row = 0; y < 512; y += bh, row++) {
      for (let x = row % 2 ? -bw / 2 : 0; x < 512; x += bw) {
        const g = 160 + r() * 45;
        c.fillStyle = `rgb(${g},${g + 1},${g + 3})`;
        c.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      }
    }
  }, [6, 3]);

const woodTexture = () =>
  canvasTexture(256, 256, (c) => {
    const r = rand(3);
    c.fillStyle = "#d4a35c";
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 70; i++) {
      c.strokeStyle = `rgba(${150 + r() * 40},${100 + r() * 30},${40 + r() * 20},${0.25 + r() * 0.3})`;
      c.lineWidth = 1 + r() * 2;
      const y = r() * 256;
      c.beginPath();
      c.moveTo(0, y);
      c.bezierCurveTo(80, y + r() * 10 - 5, 170, y + r() * 10 - 5, 256, y + r() * 6 - 3);
      c.stroke();
    }
  });

const graffitiTexture = () =>
  canvasTexture(1024, 512, (c) => {
    const r = rand(77);
    c.fillStyle = "#24262b";
    c.fillRect(0, 0, 1024, 512);
    const cols = ["#e94f37", "#f6c90e", "#3fbac2", "#9b5de5", "#f15bb5", "#00bbf9", "#fee440", "#ffffff"];
    for (let i = 0; i < 46; i++) {
      c.strokeStyle = cols[Math.floor(r() * cols.length)];
      c.lineWidth = 10 + r() * 28;
      c.lineCap = "round";
      c.beginPath();
      const x = r() * 1024, y = r() * 512;
      c.moveTo(x, y);
      c.bezierCurveTo(x + r() * 300 - 150, y + r() * 200 - 100, x + r() * 300 - 150, y + r() * 200 - 100, x + r() * 260 - 130, y + r() * 180 - 90);
      c.stroke();
    }
  });

/** Lit LMSA sign drawn from the logo path. */
function logoTexture(path: string, viewW: number, viewH: number, color: string, glow: string) {
  return canvasTexture(1024, Math.round((1024 * viewH) / viewW), (c) => {
    const s = 1024 / viewW;
    c.scale(s, s);
    c.shadowColor = glow;
    c.shadowBlur = 6;
    c.fillStyle = color;
    c.fill(new Path2D(path), "evenodd");
  });
}

function labelSprite(text: string, color = "#3b2f2a") {
  const tex = canvasTexture(256, 96, (c) => {
    c.fillStyle = "rgba(255,253,249,0.92)";
    const r = 30;
    c.beginPath();
    c.roundRect(6, 10, 244, 76, r);
    c.fill();
    c.strokeStyle = "rgba(194,103,74,0.55)";
    c.lineWidth = 4;
    c.stroke();
    c.fillStyle = color;
    c.font = "bold 44px system-ui, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 128, 50);
  });
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  sp.scale.set(0.62, 0.23, 1);
  sp.renderOrder = 10;
  return sp;
}

/* ------------------------------------------------------------------ instancing */
interface Inst {
  m: THREE.Matrix4;
  c: THREE.Color;
  tag: string;
}
class Builder {
  items: Partial<Record<PieceKind, Inst[]>> = {};
  tag = "";
  private o = new THREE.Object3D();
  /** One piece (garment, shoe, cap …) that ends up in its kind's instanced mesh, tagged for tapping. */
  put(kind: PieceKind, parent: THREE.Object3D, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string | THREE.Color, ry = 0, rx = 0, rz = 0) {
    const o = this.o;
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.scale.set(sx, sy, sz);
    o.updateMatrix();
    const m = new THREE.Matrix4().multiplyMatrices(parent.matrixWorld, o.matrix);
    (this.items[kind] ??= []).push({ m, c: color instanceof THREE.Color ? color.clone() : new THREE.Color(color), tag: this.tag });
  }
}

const M = {
  black: new THREE.MeshStandardMaterial({ color: 0x1d1d1f, roughness: 0.5, metalness: 0.45 }),
  slat: new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.7, metalness: 0.25 }),
  white: new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.55 }),
  glass: new THREE.MeshStandardMaterial({ color: 0xbfd6e0, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.25 }),
  wood: null as unknown as THREE.MeshStandardMaterial,
};

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

const shade = (c: string | THREE.Color, r: () => number, amt = 0.05) => new THREE.Color(c).offsetHSL(0, 0, (r() - 0.5) * amt);

function sneaker(b: Builder, g: THREE.Object3D, x: number, y: number, z: number, ry: number, upper: THREE.Color | string, sole: string) {
  b.put("shoeSole", g, x, y + 0.012, z, 0.1, 0.028, 0.29, sole, ry);
  b.put("shoeUpper", g, x, y + 0.024, z, 0.27, 0.27, 0.27, upper, ry);
}

function cap(b: Builder, g: THREE.Object3D, x: number, y: number, z: number, ry: number, crown: THREE.Color | string, brim: THREE.Color | string, tilt = 0.32, patch = true) {
  const s = 0.27;
  b.put("capCrown", g, x, y + 0.02, z, s, s, s, crown, ry, -tilt);
  b.put("capBrim", g, x, y + 0.02, z, s, s, s, brim, ry, -tilt);
  if (!patch) return;
  // small logo patch on the front panel, so it reads as a cap from any angle
  const l = new THREE.Color(crown).getHSL({ h: 0, s: 0, l: 0 }).l;
  const o = new THREE.Vector3(0, 0.2, 0.43).multiplyScalar(s).applyEuler(new THREE.Euler(-tilt, ry, 0));
  b.put("box", g, x + o.x, y + 0.02 + o.y, z + o.z, 0.055, 0.032, 0.006, l > 0.5 ? "#1b1b1d" : "#f2efe8", ry, -tilt - 0.75);
}

/* ------------------------------------------------------------------ empty fixtures */
/** Wall rack bay (black slat wall, hooks on top, hanging rail, shelf). Front faces +z. */
function wallRack(g: THREE.Group, s: Slot) {
  const w = s.w;
  // racks on the front wall are seen from behind in bird view: no back panel, so the view stays open
  if (Math.abs(Math.abs(s.rot) - Math.PI) > 0.01) g.add(box(w, 2.6, 0.03, M.slat, 0, 1.3, -0.16));
  for (const px of [-w / 2 + 0.02, w / 2 - 0.02]) g.add(box(0.04, 2.7, 0.04, M.black, px, 1.35, -0.12));
  g.add(box(w, 0.03, 0.32, M.black, 0, 2.55, -0.02)); // top shelf
  for (let i = 0; i < 3; i++) g.add(box(0.015, 0.015, 0.22, M.black, -w / 2 + (w / 3) * (i + 0.5), 2.46, -0.04)); // face-out hooks
  g.add(box(w - 0.06, 0.022, 0.022, M.black, 0, 1.42, 0.12)); // hanging rail
  for (const px of [-w / 2 + 0.05, w / 2 - 0.05]) g.add(box(0.02, 0.02, 0.28, M.black, px, 1.42, -0.02));
  g.add(box(w, 0.03, 0.42, M.black, 0, 0.5, 0.02)); // folded shelf
}

function signTexture(text: string) {
  return canvasTexture(512, 128, (c) => {
    c.fillStyle = "#1b1b1d";
    c.fillRect(0, 0, 512, 128);
    c.fillStyle = "#f3efe6";
    c.font = "900 78px system-ui, sans-serif";
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillText(text, 256, 68);
  });
}

/** Sports-clothes rack behind the counter (same wall rack, with its own sign). */
function sport(g: THREE.Group, s: Slot) {
  wallRack(g, s);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.275), new THREE.MeshBasicMaterial({ map: signTexture("SPORT") }));
  sign.position.set(0, 2.95, -0.1);
  g.add(sign);
}

/** Black cube grid for sneakers (back wall). */
function shoeWall(g: THREE.Group, s: Slot) {
  const cols = 2, rows = 5, cw = s.w / cols, ch = 0.4, y0 = 0.55;
  g.add(box(s.w, 0.45, 0.6, M.black, 0, 0.225, 0.1)); // base platform
  g.add(box(s.w, rows * ch, 0.02, M.slat, 0, y0 + (rows * ch) / 2, -0.21));
  for (let c = 0; c <= cols; c++) g.add(box(0.025, rows * ch, 0.34, M.black, -s.w / 2 + c * cw, y0 + (rows * ch) / 2, -0.05));
  for (let k = 0; k <= rows; k++) g.add(box(s.w, 0.025, 0.34, M.black, 0, y0 + k * ch, -0.05));
}

/** Wooden ladder shelf on a pillar. */
function ladder(g: THREE.Group, s: Slot) {
  for (const px of [-s.w / 2, s.w / 2]) {
    g.add(box(0.05, 2.5, 0.05, M.wood, px, 1.25, 0.12));
    g.add(box(0.05, 2.5, 0.05, M.wood, px, 1.25, -0.12));
  }
  for (let k = 0; k < 6; k++) g.add(box(s.w, 0.03, 0.3, M.wood, 0, 0.25 + k * 0.42, 0));
}

/** Wooden crate display table. */
function table(g: THREE.Group, s: Slot) {
  const cw = s.w / 2;
  for (const cx of [-cw / 2, cw / 2]) {
    g.add(box(cw - 0.02, 0.78, 0.95, M.wood, cx, 0.39, 0));
    for (const zz of [0.48, -0.48]) {
      const brace = box(0.06, 1.05, 0.02, M.wood, cx, 0.39, zz);
      brace.rotation.z = 0.62;
      g.add(brace);
      const brace2 = brace.clone();
      brace2.rotation.z = -0.62;
      g.add(brace2);
    }
  }
}

/** Free-standing double rail (black H frame) with a top shelf. */
function rack(g: THREE.Group, s: Slot) {
  for (const px of [-s.w / 2, s.w / 2]) {
    g.add(box(0.04, 1.75, 0.04, M.black, px, 0.88, 0));
    g.add(box(0.04, 0.04, 0.62, M.black, px, 0.03, 0));
  }
  for (const z of [-0.22, 0.22]) g.add(box(s.w, 0.022, 0.022, M.black, 0, 1.55, z));
  g.add(box(s.w, 0.03, 0.55, M.black, 0, 1.76, 0));
}

/** Cap shelves (back wall, left of the shoe wall). */
function caps(g: THREE.Group, s: Slot) {
  g.add(box(s.w + 0.1, 1.5, 0.02, M.slat, 0, 1.75, -0.15));
  for (let k = 0; k < 4; k++) {
    const y = 1.25 + k * 0.33;
    g.add(box(s.w, 0.022, 0.24, M.black, 0, y, -0.04));
    g.add(box(s.w, 0.02, 0.02, M.black, 0, y - 0.03, -0.16));
  }
}

const BUILD: Record<Slot["kind"], (g: THREE.Group, s: Slot) => void> = { wallrack: wallRack, sport, shoewall: shoeWall, ladder, table, rack, caps };
const SLOT_SIZE: Record<Slot["kind"], (s: Slot) => [number, number, number, number, number]> = {
  // [width, height, depth, centreY, centreZ] of the tappable box in local space
  wallrack: (s) => [s.w, 2.9, 0.55, 1.45, 0.05],
  sport: (s) => [s.w, 2.9, 0.55, 1.45, 0.05],
  shoewall: (s) => [s.w, 2.6, 0.7, 1.3, 0.05],
  ladder: (s) => [s.w + 0.1, 2.6, 0.45, 1.3, 0],
  table: (s) => [s.w + 0.1, 1.1, 1.05, 0.55, 0],
  rack: (s) => [s.w + 0.1, 1.95, 0.8, 0.97, 0],
  caps: (s) => [s.w, 1.5, 0.35, 1.7, -0.02],
};
/** Height to look at when standing in front of a fixture. */
const LOOK_Y: Record<Slot["kind"], number> = { wallrack: 1.35, sport: 1.35, shoewall: 1.4, ladder: 1.3, table: 0.85, rack: 1.2, caps: 1.75 };

/* ------------------------------------------------------------------ items and glass placeholders */
export interface PlacedItem {
  id: number;
  slot_id: string;
  pos: number;
  kind: ItemKind;
  color: string;
  qty: number;
}
export type ScenePick =
  | { type: "item"; id: number; slotId: string }
  | { type: "ghost"; slotId: string; pos: number }
  | { type: "slot"; slotId: string }
  | null;

const GARMENT_KINDS = new Set<ItemKind>(["hoodie", "tee", "jacket", "pants", "other"]);

function pileSize(s: Slot): [number, number] {
  if (s.kind === "wallrack" || s.kind === "sport") return [s.w / 3 - 0.08, 0.32];
  if (s.kind === "table" || s.kind === "rack") return [0.36, 0.3];
  return [0.26, 0.22];
}

function foldedPile(b: Builder, g: THREE.Object3D, r: () => number, x: number, y: number, z: number, w: number, d: number, layers: number, color: string) {
  for (let k = 0; k < layers; k++) {
    const t = 0.04 + r() * 0.01;
    b.put("fold", g, x + (r() - 0.5) * 0.02, y + k * 0.046 + t / 2, z + (r() - 0.5) * 0.015, w, t, d, shade(color, r, 0.07), (r() - 0.5) * 0.05);
  }
}

/** Draws one placed product at its spot, in its real colour (from the photo). */
function drawItem(b: Builder, g: THREE.Object3D, s: Slot, sp: Spot, it: PlacedItem) {
  const r = rand(hash(`item${it.id}`));
  const n = Math.max(1, Math.min(6, Math.round(it.qty)));
  const col = it.color;
  const garment = GARMENT_KINDS.has(it.kind);
  const darker = new THREE.Color(col).offsetHSL(0, 0, -0.06);
  switch (sp.cat) {
    case "faceout":
      if (it.kind === "pants") {
        b.put("pants", g, sp.x, sp.y - 0.7, sp.z, 0.08, 0.64, 0.9, col, Math.PI / 2);
      } else if (garment) {
        const k: PieceKind = it.kind === "hoodie" || it.kind === "jacket" ? it.kind : "tee";
        const h = k === "hoodie" ? 0.52 : k === "jacket" ? 0.56 : 0.5;
        b.put(k, g, sp.x, sp.y - h * (k === "hoodie" ? 1.2 : 1), sp.z, 0.42, h, 1, col);
      } else break;
      b.put("hanger", g, sp.x, sp.y - 0.02, sp.z + 0.01, 1, 1, 1.05, "#1b1b1b", Math.PI / 2);
      return;
    case "rail":
      if (!garment) break;
      for (let i = 0, m = Math.min(n, 3); i < m; i++) {
        const x = sp.x + (i - (m - 1) / 2) * 0.045;
        if (it.kind === "pants") {
          b.put("pants", g, x, sp.y - 0.06 - 0.54, sp.z, 0.07, 0.54, 0.34, shade(col, r));
        } else {
          const h = it.kind === "tee" ? 0.62 : 0.72;
          b.put("hang", g, x, sp.y - 0.05 - h, sp.z, it.kind === "jacket" ? 0.12 : 0.08, h, 0.46, shade(col, r), 0, 0, (r() - 0.5) * 0.04);
        }
        b.put("hanger", g, x, sp.y - 0.055, sp.z, 1, 1, it.kind === "pants" ? 0.85 : 1, "#1b1b1b");
      }
      return;
    case "pile": {
      if (it.kind === "shoe") {
        sneaker(b, g, sp.x - 0.06, sp.y, sp.z, Math.PI / 2 + 0.25, col, "#f4f2ec");
        sneaker(b, g, sp.x + 0.07, sp.y, sp.z + 0.03, Math.PI / 2 + 0.1, col, "#f4f2ec");
        return;
      }
      if (it.kind === "cap") {
        cap(b, g, sp.x, sp.y, sp.z, 0, col, darker);
        return;
      }
      if (it.kind === "bag") break;
      const [w, d] = pileSize(s);
      foldedPile(b, g, r, sp.x, sp.y, sp.z, w, d, Math.max(2, n), col);
      return;
    }
    case "cube":
      if (it.kind !== "shoe") break;
      if (sp.y < 0.5) {
        sneaker(b, g, sp.x, sp.y, sp.z, Math.PI / 2 + 0.3, col, "#f4f2ec"); // single shoe on the platform
      } else {
        const dir = r() < 0.5 ? -1 : 1; // toe left or right, like the real display
        sneaker(b, g, sp.x + dir * 0.02, sp.y, sp.z - 0.06, (dir * Math.PI) / 2, col, "#f4f2ec");
        sneaker(b, g, sp.x - dir * 0.03, sp.y, sp.z + 0.07, (dir * Math.PI) / 2, col, "#f4f2ec");
      }
      return;
    case "cap":
      if (it.kind !== "cap") break;
      cap(b, g, sp.x, sp.y, sp.z, (r() - 0.5) * 0.2, col, darker);
      return;
    case "box":
      if (it.kind === "shoe") {
        sneaker(b, g, sp.x, sp.y, sp.z - 0.07, Math.PI / 2, col, "#f4f2ec");
        sneaker(b, g, sp.x, sp.y, sp.z + 0.07, Math.PI / 2, col, "#f4f2ec");
        return;
      }
      if (it.kind === "cap") {
        cap(b, g, sp.x, sp.y, sp.z, 0, col, darker);
        return;
      }
      break;
  }
  // anything else: the object itself at the spot (hanging spots hang it a bit lower)
  const hanging = sp.cat === "faceout" || sp.cat === "rail";
  const y = hanging ? sp.y - 0.45 : sp.y;
  if (it.kind === "shoe") sneaker(b, g, sp.x, y, sp.z, Math.PI / 2, col, "#f4f2ec");
  else if (it.kind === "cap") cap(b, g, sp.x, y, sp.z, 0, col, darker);
  else if (it.kind === "bag") b.put("bag", g, sp.x, y + 0.19, sp.z, 0.3, 0.38, 0.17, col);
  else foldedPile(b, g, r, sp.x, y, sp.z, 0.24, 0.2, Math.max(2, Math.min(n, 4)), col);
}

/** Glass placeholder showing what can go on an empty spot. */
function drawGhost(b: Builder, g: THREE.Object3D, s: Slot, sp: Spot) {
  const c = "#ffffff";
  switch (sp.cat) {
    case "faceout":
      b.put("hoodie", g, sp.x, sp.y - 0.62, sp.z, 0.42, 0.52, 1, c);
      break;
    case "rail":
      b.put("hang", g, sp.x, sp.y - 0.05 - 0.7, sp.z, 0.07, 0.7, 0.46, c);
      break;
    case "pile": {
      const [w, d] = pileSize(s);
      b.put("fold", g, sp.x, sp.y + 0.075, sp.z, w, 0.15, d, c);
      break;
    }
    case "cube":
      if (sp.y < 0.5) sneaker(b, g, sp.x, sp.y, sp.z, Math.PI / 2 + 0.3, c, c);
      else sneaker(b, g, sp.x, sp.y, sp.z, Math.PI / 2, c, c);
      break;
    case "cap":
      cap(b, g, sp.x, sp.y, sp.z, 0, c, c, 0.32, false);
      break;
    case "box":
      b.put("box", g, sp.x, sp.y + 0.07, sp.z, 0.25, 0.14, 0.18, c);
      break;
  }
}

/* ------------------------------------------------------------------ the store */
export type ViewMode = "walk" | "bird";
export type WalkDir = "left" | "right" | "forward" | "back";

export interface StoreScene {
  setMapping(map: Record<string, string>): void;
  setItems(items: PlacedItem[]): void;
  highlight(slotIds: string[], focus?: string | null): void;
  select(slotId: string | null, pos?: number | null): void;
  focusSlot(slotId: string): void;
  setMode(mode: ViewMode): void;
  walk(dir: WalkDir): void;
  resetView(): void;
  setLabels(on: boolean): void;
  /** Draw calls / triangles of the last frame (performance checks). */
  stats(): { calls: number; triangles: number; pixelRatio: number };
  dispose(): void;
}

const ACCENT = new THREE.Color("#e9a184");
const ACCENT_STRONG = new THREE.Color("#c2674a");
const WHITE = new THREE.Color("#ffffff");
const EYE = 1.6;

export function createStore(
  container: HTMLElement,
  opts: { logoPath: string; logoView: [number, number]; onPick: (p: ScenePick) => void; onMode?: (m: ViewMode) => void },
): StoreScene {
  const { W, D, H } = ROOM;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  // shadows and real glass only on bigger screens with a mouse (PCs); phones stay smooth
  const pc = window.matchMedia("(pointer: fine)").matches && window.innerWidth >= 900;
  const shadows = pc;
  // phones: at most 1.5x pixels (sharp enough, about half the work of 2x/3x screens)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, pc ? 2 : 1.5));
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.style.display = "block";
  renderer.domElement.style.touchAction = "none";

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf4ede2);
  scene.fog = new THREE.Fog(0xf4ede2, 22, 40);

  const camera = new THREE.PerspectiveCamera(60, 1, 0.05, 100);
  const HOME_POS = new THREE.Vector3(0, 7.2, 12.5);
  const HOME_TARGET = new THREE.Vector3(0, 0.6, -0.6);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(HOME_TARGET);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.minDistance = 1.5;
  controls.maxDistance = 26;
  controls.screenSpacePanning = false;
  controls.enabled = false;

  M.wood = new THREE.MeshStandardMaterial({ map: woodTexture(), roughness: 0.75 });

  // lights: soft indoor reflections + warm key light from the ceiling
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.55;
  scene.add(new THREE.HemisphereLight(0xfff6ea, 0x6d6a66, 0.75));
  const sun = new THREE.DirectionalLight(0xfff4e6, 1.35);
  sun.position.set(3, 9, 5);
  if (shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -8;
    sun.shadow.camera.right = 8;
    sun.shadow.camera.top = 7;
    sun.shadow.camera.bottom = -7;
    sun.shadow.camera.far = 25;
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 4;
  }
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xffe8d0, 0.45);
  fill.position.set(-6, 6, -4);
  scene.add(fill);

  // room shell
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.62, metalness: 0.05 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = shadows;
  scene.add(floor);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.9, side: THREE.DoubleSide });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), wallMat);
  back.position.set(0, H / 2, -D / 2);
  scene.add(back);
  const brick = new THREE.Mesh(new THREE.PlaneGeometry(DECOR.brick.x1 - DECOR.brick.x0, H), new THREE.MeshStandardMaterial({ map: brickTexture(), roughness: 0.95 }));
  brick.position.set((DECOR.brick.x0 + DECOR.brick.x1) / 2, H / 2, -D / 2 + 0.01);
  scene.add(brick);
  const left = new THREE.Mesh(new THREE.PlaneGeometry(D, H), wallMat);
  left.rotation.y = Math.PI / 2;
  left.position.set(-W / 2, H / 2, 0);
  scene.add(left);
  const right = left.clone();
  right.rotation.y = -Math.PI / 2;
  right.position.x = W / 2;
  scene.add(right);
  // skirting
  const skirt = new THREE.MeshStandardMaterial({ color: 0x232325, roughness: 0.6 });
  scene.add(box(W, 0.08, 0.015, skirt, 0, 0.04, -D / 2 + 0.008));
  scene.add(box(0.015, 0.08, D, skirt, -W / 2 + 0.008, 0.04, 0));
  scene.add(box(0.015, 0.08, D, skirt, W / 2 - 0.008, 0.04, 0));
  const graffiti = new THREE.Mesh(new THREE.PlaneGeometry(DECOR.graffiti.z1 - DECOR.graffiti.z0, 1.6), new THREE.MeshStandardMaterial({ map: graffitiTexture(), roughness: 0.9 }));
  graffiti.rotation.y = Math.PI / 2;
  graffiti.position.set(-W / 2 + 0.01, 2.75, (DECOR.graffiti.z0 + DECOR.graffiti.z1) / 2);
  scene.add(graffiti);
  // front wall: low parts always; the upper wall only when walking inside (bird view looks over it)
  const frontMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.9 });
  const sideW = (W - DECOR.door.w) / 2;
  for (const sx of [-1, 1]) scene.add(box(sideW, 0.9, 0.12, frontMat, sx * (DECOR.door.w / 2 + sideW / 2), 0.45, D / 2));
  scene.add(box(DECOR.door.w, 2.3, 0.04, M.glass, 0, 1.15, D / 2));
  for (const dx of [-DECOR.door.w / 2, 0, DECOR.door.w / 2]) scene.add(box(0.05, 2.35, 0.08, M.black, dx, 1.17, D / 2));
  const inside = new THREE.Group(); // ceiling + upper front wall, shown in walk mode
  scene.add(inside);
  inside.userData.keep = true;
  for (const sx of [-1, 1]) inside.add(box(sideW, H - 0.9, 0.12, frontMat, sx * (DECOR.door.w / 2 + sideW / 2), 0.9 + (H - 0.9) / 2, D / 2));
  inside.add(box(DECOR.door.w, H - 2.35, 0.12, frontMat, 0, 2.35 + (H - 2.35) / 2, D / 2));
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ color: 0x1a1a1c, roughness: 0.95 }));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = H;
  inside.add(ceil);
  // black edge band + white truss + track lights
  const band = new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.9 });
  scene.add(box(W, 0.35, 0.05, band, 0, H - 0.17, -D / 2 + 0.02));
  scene.add(box(0.05, 0.35, D, band, -W / 2 + 0.02, H - 0.17, 0));
  scene.add(box(0.05, 0.35, D, band, W / 2 - 0.02, H - 0.17, 0));
  const truss = new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.4, metalness: 0.5 });
  const ceiling = new THREE.Group();
  scene.add(ceiling);
  ceiling.userData.keep = true;
  for (const tx of [-4, 4]) ceiling.add(box(0.035, 0.035, 7, truss, tx, H - 0.25, 0));
  for (const tz of [-3.5, 0, 3.5]) ceiling.add(box(8, 0.035, 0.035, truss, 0, H - 0.25, tz));
  const spot = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff2dd, emissiveIntensity: 0.0 });
  for (let i = 0; i < 15; i++) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.16, 12), spot);
    t.position.set(-3.6 + (i % 5) * 1.8, H - 0.38, [-3.5, 0, 3.5][Math.floor(i / 5)]);
    t.rotation.x = 0.5;
    ceiling.add(t);
  }

  // pillars
  for (const p of DECOR.pillars) scene.add(box(0.5, H, 0.5, new THREE.MeshStandardMaterial({ color: 0xf2eee6, roughness: 0.9 }), p.x, H / 2, p.z));

  // LMSA sign above the shoe wall (lit), TV and AC units
  const [lw, lh] = opts.logoView;
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, (1.7 * lh) / lw),
    new THREE.MeshBasicMaterial({ map: logoTexture(opts.logoPath, lw, lh, "#2b2622", "rgba(255,214,150,0.9)"), transparent: true }),
  );
  sign.position.set(1.0, 2.88, -D / 2 + 0.03);
  scene.add(sign);
  scene.add(box(0.95, 0.55, 0.06, M.black, -2.1, 2.85, -D / 2 + 0.05));
  scene.add(box(0.9, 0.28, 0.2, M.white, -0.4, 3.0, -D / 2 + 0.12));
  for (const [x, z, ry] of [[-W / 2 + 0.12, 0.5, Math.PI / 2], [W / 2 - 0.12, -1.5, -Math.PI / 2], [W / 2 - 0.12, 2.5, -Math.PI / 2]] as const) {
    const ac = box(0.9, 0.28, 0.2, M.white, x, 3.0, z);
    ac.rotation.y = ry;
    scene.add(ac);
  }
  // door mat
  scene.add(box(1.6, 0.012, 0.9, new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 1 }), 0, 0.006, D / 2 - 0.6));

  // cashier counter with the logo
  const c = DECOR.counter;
  scene.add(box(c.w, c.h, c.d, M.wood, c.x, c.h / 2, c.z));
  scene.add(box(c.w + 0.04, 0.02, c.d + 0.04, M.glass, c.x, c.h + 0.01, c.z));
  const front = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, (0.9 * lh) / lw),
    new THREE.MeshBasicMaterial({ map: logoTexture(opts.logoPath, lw, lh, "#1d1d1f", "rgba(0,0,0,0)"), transparent: true }),
  );
  front.position.set(c.x, c.h * 0.5, c.z - c.d / 2 - 0.005);
  front.rotation.y = Math.PI;
  scene.add(front);

  // mannequins dressed in a top and trousers
  const skin = new THREE.MeshStandardMaterial({ color: 0xf0eee9, roughness: 0.35 });
  const torsoGeo = new THREE.LatheGeometry(
    [[0.0, 0], [0.16, 0], [0.18, 0.12], [0.17, 0.3], [0.19, 0.48], [0.22, 0.56], [0.2, 0.62], [0.07, 0.66], [0.05, 0.72], [0, 0.72]].map(([x, y]) => new THREE.Vector2(x, y)),
    24,
  );
  torsoGeo.scale(1, 1, 0.62);
  DECOR.mannequins.forEach((m, i) => {
    const top = new THREE.Mesh(torsoGeo, new THREE.MeshStandardMaterial({ color: ["#7a2c2c", "#1f2b4d", "#c9b79c"][i % 3], roughness: 0.9 }));
    top.position.set(m.x, 0.98, m.z);
    scene.add(top);
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.5, 4, 10), top.material);
      arm.position.set(m.x + side * 0.24, 1.32, m.z);
      arm.rotation.z = side * 0.12;
      scene.add(arm);
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.075, 0.78, 4, 10), new THREE.MeshStandardMaterial({ color: "#2c2e33", roughness: 0.9 }));
      leg.position.set(m.x + side * 0.09, 0.52, m.z);
      scene.add(leg);
    }
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.105, 20, 16), skin);
    head.scale.set(1, 1.18, 1);
    head.position.set(m.x, 1.84, m.z);
    scene.add(head);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 24), M.black);
    base.position.set(m.x, 0.015, m.z);
    scene.add(base);
  });

  // empty fixtures + their tappable boxes
  const pick: THREE.Mesh[] = [];
  const slotGroup: Record<string, THREE.Group> = {};
  const slotBoxes: Record<string, THREE.Mesh> = {};
  const slotEdges: Record<string, THREE.LineSegments> = {};
  const slotCentre: Record<string, THREE.Vector3> = {};
  for (const s of SLOTS) {
    const g = new THREE.Group();
    g.position.set(s.x, 0, s.z);
    g.rotation.y = s.rot;
    scene.add(g);
    g.updateMatrixWorld(true);
    BUILD[s.kind](g, s);
    slotGroup[s.id] = g;
    const [bw, bh, bd, cy, cz] = SLOT_SIZE[s.kind](s);
    const hit = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, bd), new THREE.MeshBasicMaterial({ color: 0xc2674a, transparent: true, opacity: 0, depthWrite: false }));
    hit.position.set(0, cy, cz);
    hit.userData.slotId = s.id;
    g.add(hit);
    pick.push(hit);
    slotBoxes[s.id] = hit;
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(hit.geometry), new THREE.LineBasicMaterial({ color: 0xc2674a, transparent: true, opacity: 0 }));
    edges.position.copy(hit.position);
    g.add(edges);
    slotEdges[s.id] = edges;
    slotCentre[s.id] = hit.getWorldPosition(new THREE.Vector3());
  }
  if (shadows) scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m.material as THREE.Material).transparent) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });

  mergeStatic(scene, shadows);

  // products (real colours) and liquid-glass placeholders, rebuilt whenever the items change
  const pieces = makePieces(!pc);
  const glass = pc
    ? new THREE.MeshPhysicalMaterial({
        color: 0xffffff, roughness: 0.06, metalness: 0, transmission: 1, thickness: 0.35, ior: 1.4,
        iridescence: 0.8, iridescenceIOR: 1.3, iridescenceThicknessRange: [120, 480],
        clearcoat: 1, clearcoatRoughness: 0.04, attenuationColor: new THREE.Color("#d9ecff"), attenuationDistance: 0.6,
        envMapIntensity: 1.6, emissive: 0xffffff, emissiveIntensity: 0.035, specularIntensity: 1,
      })
    : new THREE.MeshPhysicalMaterial({
        color: 0xffffff, roughness: 0.08, metalness: 0.15, transparent: true, opacity: 0.34, depthWrite: false,
        iridescence: 1, iridescenceIOR: 1.3, clearcoat: 1, envMapIntensity: 1.8, emissive: 0xdde9f5, emissiveIntensity: 0.12,
      });
  const itemGroup = new THREE.Group();
  const ghostGroup = new THREE.Group();
  scene.add(itemGroup, ghostGroup);
  let items: PlacedItem[] = [];

  function instance(b: Builder, group: THREE.Group, mat: (k: PieceKind) => THREE.Material, cast: boolean) {
    for (const o of [...group.children]) {
      (o as THREE.InstancedMesh).dispose();
      group.remove(o);
    }
    for (const [kind, list] of Object.entries(b.items) as [PieceKind, Inst[]][]) {
      const inst = new THREE.InstancedMesh(pieces.geo[kind], mat(kind), list.length);
      list.forEach((p, i) => {
        inst.setMatrixAt(i, p.m);
        inst.setColorAt(i, p.c);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.userData.tags = list.map((p) => p.tag);
      inst.castShadow = cast;
      inst.receiveShadow = shadows;
      inst.computeBoundingSphere();
      group.add(inst);
    }
  }

  function rebuild() {
    const bi = new Builder();
    const filled = new Set<string>();
    for (const it of items) {
      const s = SLOT_BY_ID[it.slot_id];
      if (!s) continue;
      filled.add(`${it.slot_id}|${it.pos}`);
      bi.tag = `i|${it.id}|${it.slot_id}`;
      drawItem(bi, slotGroup[s.id], s, spotAt(s, it.pos), it);
    }
    instance(bi, itemGroup, (k) => pieces.mat[k], shadows);
    const bg = new Builder();
    for (const s of SLOTS) {
      baseSpots(s).forEach((sp, pos) => {
        if (filled.has(`${s.id}|${pos}`)) return;
        bg.tag = `g|${s.id}|${pos}`;
        drawGhost(bg, slotGroup[s.id], s, sp);
      });
    }
    instance(bg, ghostGroup, () => glass, false);
    recolorGhosts();
  }

  // labels with the shelf code above each mapped slot
  const labels = new THREE.Group();
  scene.add(labels);
  let labelsOn = true;

  // state
  let mode: ViewMode = "walk";
  let highlighted = new Set<string>();
  let selected: string | null = null;
  let selectedPos: number | null = null;
  let hovered: string | null = null;
  let hoverTag: string | null = null;
  let fly: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number } | null = null;

  function recolorGhosts() {
    for (const o of ghostGroup.children) {
      const inst = o as THREE.InstancedMesh;
      const tags = inst.userData.tags as string[];
      tags.forEach((t, i) => {
        const [, slot, pos] = t.split("|");
        const strong = (slot === selected && selectedPos !== null && +pos === selectedPos) || t === hoverTag;
        inst.setColorAt(i, strong ? ACCENT_STRONG : slot === selected ? ACCENT : WHITE);
      });
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    }
  }

  /* -------- walking: eye-level camera, turn 90° left/right, step forward/back */
  const walkPos = new THREE.Vector3(0, EYE, D / 2 - 1.1);
  let yaw = 0, pitch = -0.06;
  let tween: { p0: THREE.Vector3; p1: THREE.Vector3; y0: number; y1: number; q0: number; q1: number; t: number; dur: number } | null = null;
  const facing = (y: number) => new THREE.Vector3(-Math.sin(y), 0, -Math.cos(y));
  const clampRoom = (p: THREE.Vector3) => {
    p.x = THREE.MathUtils.clamp(p.x, -W / 2 + 1.3, W / 2 - 1.3);
    p.z = THREE.MathUtils.clamp(p.z, -D / 2 + 1.5, D / 2 - 0.8);
    p.y = EYE;
    return p;
  };
  const end = () => (tween ? { p: tween.p1.clone(), y: tween.y1, q: tween.q1 } : { p: walkPos.clone(), y: yaw, q: pitch });
  function goTo(p1: THREE.Vector3, y1: number, q1: number, dur = 0.85) {
    // shortest turn
    let dy = (y1 - yaw) % (Math.PI * 2);
    if (dy > Math.PI) dy -= Math.PI * 2;
    if (dy < -Math.PI) dy += Math.PI * 2;
    tween = { p0: walkPos.clone(), p1, y0: yaw, y1: yaw + dy, q0: pitch, q1, t: 0, dur };
  }
  const level = () => (camera.aspect < 0.8 ? -0.16 : -0.06); // phones: look a bit lower (less ceiling)
  const ENTRANCE = () => ({ p: new THREE.Vector3(0, EYE, D / 2 - 1.1), y: 0, q: level() });
  function walkStandFor(id: string) {
    const s = SLOT_BY_ID[id];
    const dist = s.kind === "table" ? 1.7 : s.kind === "rack" ? 1.9 : 2.1;
    const n = new THREE.Vector3(Math.sin(s.rot), 0, Math.cos(s.rot));
    const p = s.view ? new THREE.Vector3(s.view[0], EYE, s.view[1]) : clampRoom(new THREE.Vector3(s.x, EYE, s.z).addScaledVector(n, dist));
    const flat = Math.hypot(p.x - s.x, p.z - s.z);
    return { p, y: Math.atan2(-(s.x - p.x), -(s.z - p.z)), q: Math.atan2(LOOK_Y[s.kind] - EYE, flat) };
  }

  function flyTo(target: THREE.Vector3, dir?: THREE.Vector3) {
    const offset = (dir ?? camera.position.clone().sub(controls.target).normalize()).clone().setLength(4.2);
    offset.y = Math.max(offset.y, 1.8);
    fly = { from: camera.position.clone(), to: target.clone().add(offset), tFrom: controls.target.clone(), tTo: target.clone(), t: 0 };
  }
  function slotFront(id: string) {
    const s = SLOT_BY_ID[id];
    return new THREE.Vector3(Math.sin(s.rot), 0.55, Math.cos(s.rot)).normalize();
  }
  const homePos = () => (camera.aspect < 0.8 ? new THREE.Vector3(0, 15.5, 12.5) : HOME_POS.clone());
  const setFov = () => {
    camera.fov = mode === "walk" ? (camera.aspect < 0.8 ? 78 : 62) : camera.aspect < 0.8 ? 62 : 50;
    camera.updateProjectionMatrix();
  };

  function setMode(m: ViewMode) {
    if (m === mode) return;
    mode = m;
    if (m === "bird") {
      controls.enabled = true;
      controls.target.copy(walkPos).addScaledVector(facing(yaw), 3).setY(0.6);
      tween = null;
      fly = { from: camera.position.clone(), to: homePos(), tFrom: controls.target.clone(), tTo: HOME_TARGET.clone(), t: 0 };
    } else {
      controls.enabled = false;
      fly = null;
      const dir = camera.getWorldDirection(new THREE.Vector3());
      walkPos.copy(camera.position);
      yaw = Math.atan2(-dir.x, -dir.z);
      pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1));
      const e = ENTRANCE();
      goTo(e.p, e.y, e.q, 1.4);
    }
    setFov();
    opts.onMode?.(m);
  }

  // picking: products first, then glass placeholders, then the whole fixture
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down: { x: number; y: number; yaw: number; pitch: number } | null = null;
  let dragged = false;
  const toNdc = (e: PointerEvent) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  const hitTest = (e: PointerEvent): ScenePick => {
    toNdc(e);
    ray.setFromCamera(ndc, camera);
    const h = ray.intersectObjects([...itemGroup.children, ...ghostGroup.children], false)[0];
    const slotHit = ray.intersectObjects(pick, false)[0];
    if (h && h.instanceId !== undefined && (!slotHit || h.distance < slotHit.distance + 0.8)) {
      const [t, a, bb] = (h.object.userData.tags as string[])[h.instanceId].split("|");
      if (t === "i") return { type: "item", id: +a, slotId: bb };
      return { type: "ghost", slotId: a, pos: +bb };
    }
    return slotHit ? { type: "slot", slotId: slotHit.object.userData.slotId as string } : null;
  };
  const onDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY, yaw, pitch };
    dragged = false;
  };
  const onUp = (e: PointerEvent) => {
    const d = down;
    down = null;
    if (!d || dragged || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
    opts.onPick(hitTest(e));
  };
  const onMove = (e: PointerEvent) => {
    if (down && mode === "walk") {
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      if (dragged || Math.hypot(dx, dy) > 6) {
        dragged = true;
        tween = null;
        yaw = down.yaw + dx * 0.005;
        pitch = THREE.MathUtils.clamp(down.pitch + dy * 0.004, -0.75, 0.5);
      }
      return;
    }
    if (e.pointerType !== "mouse" || down) return;
    const p = hitTest(e);
    hovered = p?.slotId ?? null;
    const ht = p?.type === "ghost" ? `g|${p.slotId}|${p.pos}` : null;
    if (ht !== hoverTag) {
      hoverTag = ht;
      recolorGhosts();
    }
    renderer.domElement.style.cursor = p ? "pointer" : mode === "walk" ? "grab" : "grab";
  };
  renderer.domElement.addEventListener("pointerdown", onDown);
  renderer.domElement.addEventListener("pointerup", onUp);
  renderer.domElement.addEventListener("pointermove", onMove);

  // resize
  let firstSize = true;
  const resize = () => {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    camera.aspect = w / Math.max(h, 1);
    setFov();
    if (firstSize) {
      firstSize = false;
      camera.position.copy(walkPos);
      pitch = level();
    }
  };
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();
  rebuild();

  // render only while something changes
  let wakeUntil = 0;
  let controlsMoving = false;
  const wake = (ms = 600) => (wakeUntil = Math.max(wakeUntil, performance.now() + ms));
  controls.addEventListener("start", () => (controlsMoving = true));
  controls.addEventListener("end", () => {
    controlsMoving = false;
    wake(1200); // let damping settle
  });
  controls.addEventListener("change", () => wake());
  for (const ev of ["pointerdown", "pointermove", "wheel", "touchstart"]) renderer.domElement.addEventListener(ev, () => wake(), { passive: true });
  const ro2 = new ResizeObserver(() => wake());
  ro2.observe(container);

  // loop
  const clock = new THREE.Clock();
  let raf = 0;
  const ease = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
  const look = new THREE.Vector3();
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(clock.getDelta(), 0.05), time = clock.elapsedTime;
    // nothing moving → skip the frame (phones stay cool and smooth)
    const busy = tween || fly || highlighted.size > 0 || controlsMoving || performance.now() < wakeUntil;
    if (!busy) return;
    if (mode === "walk") {
      if (tween) {
        tween.t = Math.min(1, tween.t + dt / tween.dur);
        const k = ease(tween.t);
        walkPos.lerpVectors(tween.p0, tween.p1, k);
        yaw = THREE.MathUtils.lerp(tween.y0, tween.y1, k);
        pitch = THREE.MathUtils.lerp(tween.q0, tween.q1, k);
        if (tween.t >= 1) tween = null;
      }
      camera.position.copy(walkPos);
      look.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)).add(walkPos);
      camera.lookAt(look);
    } else {
      if (fly) {
        fly.t = Math.min(1, fly.t + dt / 0.9);
        const k = ease(fly.t);
        camera.position.lerpVectors(fly.from, fly.to, k);
        controls.target.lerpVectors(fly.tFrom, fly.tTo, k);
        if (fly.t >= 1) fly = null;
      }
      controls.update();
    }
    const pulse = 0.5 + 0.5 * Math.sin(time * 4);
    for (const s of SLOTS) {
      const on = highlighted.has(s.id), sel = selected === s.id, hov = hovered === s.id;
      (slotBoxes[s.id].material as THREE.MeshBasicMaterial).opacity = on ? 0.22 + 0.2 * pulse : sel ? 0.1 : hov ? 0.06 : 0;
      (slotEdges[s.id].material as THREE.LineBasicMaterial).opacity = on ? 0.6 + 0.4 * pulse : sel ? 0.9 : hov ? 0.5 : 0;
      // invisible tap boxes are still tappable (the raycaster ignores visibility) but cost no drawing
      slotBoxes[s.id].visible = slotEdges[s.id].visible = on || sel || hov;
    }
    const indoors = camera.position.y < H - 0.2;
    inside.visible = indoors;
    ceiling.visible = indoors || camera.position.y > H + 0.6;
    spot.emissiveIntensity = indoors ? 2.2 : 0;
    renderer.render(scene, camera);
  };
  loop();

  const api: StoreScene = {
    setMapping(map) {
      labels.clear();
      for (const [slot, code] of Object.entries(map)) {
        const p = slotCentre[slot];
        if (!p) continue;
        const sp = labelSprite(code);
        const s = SLOT_BY_ID[slot];
        sp.position.set(p.x, s.kind === "table" ? 1.45 : s.kind === "rack" ? 2.2 : 3.05, p.z);
        labels.add(sp);
      }
      labels.visible = labelsOn;
    },
    setItems(list) {
      items = list;
      rebuild();
    },
    highlight(ids, focus) {
      highlighted = new Set(ids);
      const f = focus ?? ids[0];
      if (f && slotCentre[f]) this.focusSlot(f);
    },
    select(id, pos = null) {
      selected = id;
      selectedPos = pos;
      recolorGhosts();
    },
    focusSlot(id) {
      if (!SLOT_BY_ID[id]) return;
      if (mode === "walk") {
        const s = walkStandFor(id);
        goTo(s.p, s.y, s.q, 1.1);
      } else flyTo(slotCentre[id], slotFront(id));
    },
    setMode,
    walk(dir) {
      if (mode !== "walk") return setMode("walk");
      const e = end();
      const snap = Math.round(e.y / (Math.PI / 2)) * (Math.PI / 2);
      if (dir === "left") return goTo(e.p, snap + Math.PI / 2, level(), 0.7);
      if (dir === "right") return goTo(e.p, snap - Math.PI / 2, level(), 0.7);
      const f = facing(e.y).multiplyScalar(dir === "forward" ? 2.2 : -2.2);
      const p = clampRoom(e.p.clone().add(f));
      if (p.distanceTo(e.p) < 0.15) return goTo(e.p, e.y, e.q, 0.3);
      goTo(p, e.y, level(), 0.9);
    },
    resetView() {
      if (mode === "walk") {
        const e = ENTRANCE();
        goTo(e.p, e.y, e.q, 1.2);
      } else fly = { from: camera.position.clone(), to: homePos(), tFrom: controls.target.clone(), tTo: HOME_TARGET.clone(), t: 0 };
    },
    setLabels(on) {
      labelsOn = on;
      labels.visible = on;
    },
    stats() {
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, pixelRatio: renderer.getPixelRatio() };
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointermove", onMove);
      controls.dispose();
      for (const gr of [itemGroup, ghostGroup]) for (const o of gr.children) (o as THREE.InstancedMesh).dispose();
      Object.values(pieces.geo).forEach((g) => g.dispose());
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
      });
      pmrem.dispose();
      ro2.disconnect();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
  // any change from the page redraws the scene
  for (const k of Object.keys(api) as (keyof StoreScene)[]) {
    if (k === "dispose" || k === "stats") continue;
    const f = api[k] as (...a: unknown[]) => unknown;
    (api as unknown as Record<string, unknown>)[k] = (...a: unknown[]) => {
      wake(1500);
      return f.apply(api, a);
    };
  }
  wake(2000);
  return api;
}

/** Fixtures never move: bake all plain meshes into one mesh per material (hundreds of draw calls → a few dozen). */
function mergeStatic(scene: THREE.Scene, shadows: boolean) {
  scene.updateMatrixWorld(true);
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const remove: THREE.Mesh[] = [];
  scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh || (m as unknown as THREE.InstancedMesh).isInstancedMesh || Array.isArray(m.material)) return;
    if (m.userData.slotId || m.parent?.userData.keep) return; // tap boxes stay separate
    const mat = m.material as THREE.Material;
    if (mat.transparent) return;
    if (!(m.geometry instanceof THREE.BoxGeometry)) return; // boxes are the bulk; odd shapes stay
    const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    (byMat.get(mat) ?? byMat.set(mat, []).get(mat)!).push(g);
    remove.push(m);
  });
  for (const m of remove) {
    m.geometry.dispose();
    m.removeFromParent();
  }
  for (const [mat, list] of byMat) {
    const merged = new THREE.Mesh(mergeGeometries(list)!, mat);
    list.forEach((g) => g.dispose());
    merged.castShadow = merged.receiveShadow = shadows;
    scene.add(merged);
  }
}
