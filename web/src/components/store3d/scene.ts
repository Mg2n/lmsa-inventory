import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { DECOR, ROOM, SLOTS, type Slot } from "@/lib/storeLayout";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { makePieces, type PieceKind } from "./pieces";

/* ------------------------------------------------------------------ helpers */
const rand = (seed: number) => () => {
  seed = (seed * 16807) % 2147483647;
  return (seed - 1) / 2147483646;
};
const hash = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 2147483647, 7) || 7;

// garment colours seen in the photos: lots of black / grey / navy / cream, some colour accents
const GARMENT = ["#1c1c1e", "#2b2d31", "#45484e", "#6b6f76", "#9a9ea4", "#d8d4cc", "#efebe3", "#1f2b4d", "#33456b", "#5b6b45", "#7a2c2c", "#8a5a3c", "#c4b49a", "#2e6fb5", "#e0702a", "#556b2f", "#3d3d55"];
const FOLDED = ["#2a2c30", "#4a4d52", "#7a7e84", "#cfcabf", "#e9e4da", "#3b4a6b", "#8b9a6e", "#b09a7c", "#5b7aa6", "#2d3e5c"];
const PANTS = ["#1e1f22", "#2c2e33", "#4b4e55", "#7d8188", "#c9bfa9", "#5a6544", "#3e5577", "#8a7a63"];
const SHOE = ["#f4f2ec", "#f4f2ec", "#e9e4d8", "#1b1b1d", "#8f949a", "#c9b79c", "#3d4248", "#b8c4cf", "#6d5a46"];
const SOLE = ["#fbfaf7", "#fbfaf7", "#efe7d6", "#1b1b1d", "#c79b62"];
const CAPS = ["#1b1b1d", "#1b1b1d", "#f2efe8", "#c9b79c", "#25304d", "#5b6b45", "#7a2c2c", "#8a8f96", "#b5562b"];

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

/* ------------------------------------------------------------------ geometry builders */
class Builder {
  items: Partial<Record<PieceKind, { m: THREE.Matrix4; c: THREE.Color }[]>> = {};
  private o = new THREE.Object3D();
  /** One realistic piece (garment, shoe, cap …) that ends up in its kind's instanced mesh. */
  put(kind: PieceKind, parent: THREE.Object3D, x: number, y: number, z: number, sx: number, sy: number, sz: number, color: string | THREE.Color, ry = 0, rx = 0, rz = 0) {
    const o = this.o;
    o.position.set(x, y, z);
    o.rotation.set(rx, ry, rz);
    o.scale.set(sx, sy, sz);
    o.updateMatrix();
    const m = new THREE.Matrix4().multiplyMatrices(parent.matrixWorld, o.matrix);
    (this.items[kind] ??= []).push({ m, c: color instanceof THREE.Color ? color : new THREE.Color(color) });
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

const pickC = (r: () => number, list: string[]) => list[Math.floor(r() * list.length)];
const shade = (hex: string, r: () => number, amt = 0.06) => new THREE.Color(hex).offsetHSL(0, 0, (r() - 0.5) * amt);

/** Pile of folded garments: individual layers, slightly misaligned. */
function pile(b: Builder, g: THREE.Object3D, r: () => number, x: number, y: number, z: number, w: number, d: number, layers: number, colors = FOLDED) {
  const base = pickC(r, colors);
  const mixed = r() < 0.35;
  for (let k = 0; k < layers; k++) {
    const t = 0.04 + r() * 0.012;
    b.put("fold", g, x + (r() - 0.5) * 0.025, y + k * 0.046 + t / 2, z + (r() - 0.5) * 0.02, w, t, d, mixed ? shade(pickC(r, colors), r) : shade(base, r), (r() - 0.5) * 0.06);
  }
}

/** Row of garments hanging from a rail, seen side-on, each on its hanger. */
function hangRow(b: Builder, g: THREE.Object3D, r: () => number, x0: number, x1: number, railY: number, z: number, pants = false) {
  let x = x0;
  while (x < x1) {
    const thick = pants ? 0.035 : 0.025 + r() * 0.035;
    if (pants) {
      const h = 0.5 + r() * 0.08;
      b.put("pants", g, x, railY - 0.06 - h, z, thick * 2, h, 0.34, shade(pickC(r, PANTS), r));
    } else {
      const h = 0.62 + r() * 0.16;
      b.put("hang", g, x, railY - 0.05 - h, z, thick * 2, h, 0.44 + r() * 0.06, shade(pickC(r, GARMENT), r), 0, 0, (r() - 0.5) * 0.04);
    }
    b.put("hanger", g, x, railY - 0.055, z, 1, 1, pants ? 0.85 : 1, "#1b1b1b");
    x += thick + 0.018 + r() * 0.02;
  }
}

/** Face-out garment on a hook with its hanger. */
function faceOut(b: Builder, g: THREE.Object3D, r: () => number, x: number, topY: number, z: number) {
  const kind = pickC(r, ["hoodie", "hoodie", "tee", "jacket"]) as PieceKind;
  const h = kind === "hoodie" ? 0.52 : kind === "jacket" ? 0.56 : 0.5;
  b.put(kind, g, x, topY - h * (kind === "hoodie" ? 1.2 : 1), z, 0.42, h, 1, shade(pickC(r, GARMENT), r));
  b.put("hanger", g, x, topY - 0.02, z + 0.01, 1, 1, 1.05, "#1b1b1b", Math.PI / 2);
}

function sneaker(b: Builder, g: THREE.Object3D, x: number, y: number, z: number, ry: number, upper: THREE.Color | string, sole: string) {
  b.put("shoeSole", g, x, y + 0.012, z, 0.1, 0.028, 0.29, sole, ry);
  b.put("shoeUpper", g, x, y + 0.024, z, 0.27, 0.27, 0.27, upper, ry);
}

function cap(b: Builder, g: THREE.Object3D, x: number, y: number, z: number, ry: number, crown: THREE.Color | string, brim: THREE.Color | string, tilt = 0.32) {
  const s = 0.27;
  b.put("capCrown", g, x, y + 0.02, z, s, s, s, crown, ry, -tilt);
  b.put("capBrim", g, x, y + 0.02, z, s, s, s, brim, ry, -tilt);
  // small logo patch on the front panel, so it reads as a cap from any angle
  const c = new THREE.Color(crown);
  const patch = c.getHSL({ h: 0, s: 0, l: 0 }).l > 0.5 ? "#1b1b1d" : "#f2efe8";
  const o = new THREE.Vector3(0, 0.2, 0.43).multiplyScalar(s).applyEuler(new THREE.Euler(-tilt, ry, 0));
  b.put("box", g, x + o.x, y + 0.02 + o.y, z + o.z, 0.055, 0.032, 0.006, patch, ry, -tilt - 0.75);
}

/** Wall rack bay (black slat wall, face-outs on top, hanging rail, folded shelf). Front faces +z. */
function wallRack(g: THREE.Group, s: Slot, b: Builder) {
  const r = rand(hash(s.id));
  const w = s.w;
  // racks on the front wall are seen from behind: no back panel, so the view into the store stays open
  if (Math.abs(Math.abs(s.rot) - Math.PI) > 0.01) g.add(box(w, 2.6, 0.03, M.slat, 0, 1.3, -0.16));
  for (const px of [-w / 2 + 0.02, w / 2 - 0.02]) g.add(box(0.04, 2.7, 0.04, M.black, px, 1.35, -0.12));
  g.add(box(w, 0.03, 0.32, M.black, 0, 2.55, -0.02)); // top shelf
  for (let i = 0; i < 2; i++) b.put("bag", g, -w / 4 + i * (w / 2), 2.75, -0.03, 0.3, 0.38, 0.17, shade(pickC(r, ["#1c1c1e", "#2b2d31", "#45484e", "#6b6f76", "#c4b49a"]), r), (r() - 0.5) * 0.3);
  // face-outs on hooks
  for (let i = 0; i < 3; i++) {
    const x = -w / 2 + (w / 3) * (i + 0.5);
    g.add(box(0.015, 0.015, 0.22, M.black, x, 2.46, -0.04));
    faceOut(b, g, r, x, 2.47, 0.08);
  }
  // hanging rail
  g.add(box(w - 0.06, 0.022, 0.022, M.black, 0, 1.42, 0.12));
  for (const px of [-w / 2 + 0.05, w / 2 - 0.05]) g.add(box(0.02, 0.02, 0.28, M.black, px, 1.42, -0.02));
  hangRow(b, g, r, -w / 2 + 0.07, w / 2 - 0.07, 1.42, 0.12, r() < 0.3);
  // folded shelf + floor piles
  g.add(box(w, 0.03, 0.42, M.black, 0, 0.5, 0.02));
  for (let i = 0; i < 3; i++) {
    const x = -w / 2 + (w / 3) * (i + 0.5);
    pile(b, g, r, x, 0.515, 0.02, w / 3 - 0.08, 0.32, 2 + Math.floor(r() * 5));
    pile(b, g, r, x, 0, 0.1, w / 3 - 0.06, 0.34, 2 + Math.floor(r() * 6));
  }
}

/** Black cube grid with sneakers (back wall). */
function shoeWall(g: THREE.Group, s: Slot, b: Builder) {
  const r = rand(hash(s.id));
  const cols = 2, rows = 5, cw = s.w / cols, ch = 0.4, y0 = 0.55;
  g.add(box(s.w, 0.45, 0.6, M.black, 0, 0.225, 0.1)); // base platform
  for (let c = 0; c <= cols; c++) g.add(box(0.025, rows * ch, 0.34, M.black, -s.w / 2 + c * cw, y0 + (rows * ch) / 2, -0.05));
  for (let k = 0; k <= rows; k++) g.add(box(s.w, 0.025, 0.34, M.black, 0, y0 + k * ch, -0.05));
  for (let c = 0; c < cols; c++)
    for (let k = 0; k < rows; k++) {
      if (r() < 0.1) continue;
      const x = -s.w / 2 + cw * (c + 0.5), y = y0 + k * ch + 0.013;
      const up = shade(pickC(r, SHOE), r), sole = pickC(r, SOLE);
      const dir = r() < 0.5 ? -1 : 1; // toe left or right, like the real display
      sneaker(b, g, x + dir * 0.02, y, -0.1, dir * Math.PI / 2 + (r() - 0.5) * 0.15, up, sole);
      sneaker(b, g, x - dir * 0.03, y, 0.03, dir * Math.PI / 2 + (r() - 0.5) * 0.15, up, sole);
    }
  for (let i = 0; i < 4; i++) {
    const up = shade(pickC(r, SHOE), r);
    sneaker(b, g, -s.w / 2 + 0.25 + i * 0.3, 0.45, 0.22, Math.PI / 2 + 0.3, up, pickC(r, SOLE)); // shoes on the platform
  }
}

/** Wooden ladder shelf (on the pillars): shoe boxes, sneakers and caps. */
function ladder(g: THREE.Group, s: Slot, b: Builder) {
  const r = rand(hash(s.id));
  for (const px of [-s.w / 2, s.w / 2]) {
    g.add(box(0.05, 2.5, 0.05, M.wood, px, 1.25, 0.12));
    g.add(box(0.05, 2.5, 0.05, M.wood, px, 1.25, -0.12));
  }
  for (let k = 0; k < 6; k++) {
    const y = 0.25 + k * 0.42;
    g.add(box(s.w, 0.03, 0.3, M.wood, 0, y, 0));
    if (k >= 4) {
      for (let i = 0; i < 3; i++) cap(b, g, -s.w / 2 + 0.17 + i * 0.28, y + 0.02, 0, 0, shade(pickC(r, CAPS), r), pickC(r, CAPS));
    } else if (k === 3) {
      for (let i = 0; i < 2; i++) sneaker(b, g, -s.w / 4 + i * (s.w / 2), y + 0.015, 0, Math.PI / 2 + (i ? 0.2 : -0.2), shade(pickC(r, SHOE), r), pickC(r, SOLE));
    } else {
      for (let i = 0; i < 3; i++) {
        const col = pickC(r, ["#c8322b", "#c8322b", "#f1efe9", "#1d1d1f", "#e46b2b"]);
        const bx = -s.w / 2 + 0.16 + i * 0.29;
        const hgt = 0.11 + (k === 0 ? 0.02 : 0);
        b.put("box", g, bx, y + 0.015 + hgt / 2, 0, 0.25, hgt, 0.18, col);
        b.put("box", g, bx, y + 0.015 + hgt + 0.01, 0, 0.26, 0.02, 0.19, col === "#f1efe9" ? "#1d1d1f" : "#f1efe9");
      }
    }
  }
}

/** Wooden crate display table with piles of folded clothes. */
function table(g: THREE.Group, s: Slot, b: Builder) {
  const r = rand(hash(s.id));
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
  for (let i = 0; i < 8; i++) {
    const x = -s.w / 2 + 0.25 + (i % 4) * ((s.w - 0.5) / 3), z = i < 4 ? -0.22 : 0.22;
    pile(b, g, r, x, 0.78, z, 0.36, 0.3, 2 + Math.floor(r() * 6), [...FOLDED, "#2e6fb5", "#e0702a", "#3b5998"]);
  }
}

/** Free-standing double rail (black H frame) with hanging garments. */
function rack(g: THREE.Group, s: Slot, b: Builder) {
  const r = rand(hash(s.id));
  for (const px of [-s.w / 2, s.w / 2]) {
    g.add(box(0.04, 1.75, 0.04, M.black, px, 0.88, 0));
    g.add(box(0.04, 0.04, 0.62, M.black, px, 0.03, 0));
  }
  const pants = r() < 0.4;
  for (const z of [-0.22, 0.22]) {
    g.add(box(s.w, 0.022, 0.022, M.black, 0, 1.55, z));
    hangRow(b, g, r, -s.w / 2 + 0.06, s.w / 2 - 0.06, 1.55, z, pants);
  }
  g.add(box(s.w, 0.03, 0.55, M.black, 0, 1.76, 0));
  for (let i = 0; i < 3; i++) pile(b, g, r, -s.w / 3 + i * (s.w / 3), 1.775, 0, 0.36, 0.3, 2 + Math.floor(r() * 3));
}

/** Cap shelves on the wall behind the counter. */
function caps(g: THREE.Group, s: Slot, b: Builder) {
  const r = rand(hash(s.id));
  for (let k = 0; k < 4; k++) {
    const y = 1.25 + k * 0.33;
    const sw = s.w * (k % 2 ? 0.8 : 1);
    g.add(box(sw, 0.022, 0.24, M.black, 0, y, -0.04));
    g.add(box(sw, 0.02, 0.02, M.black, 0, y - 0.03, -0.16));
    const n = k % 2 ? 4 : 5;
    for (let i = 0; i < n; i++) {
      const crown = shade(pickC(r, CAPS), r);
      cap(b, g, -sw / 2 + 0.17 + i * ((sw - 0.34) / (n - 1)), y + 0.012, -0.09, (r() - 0.5) * 0.25, crown, r() < 0.7 ? crown : pickC(r, CAPS));
    }
  }
}

const BUILD: Record<Slot["kind"], (g: THREE.Group, s: Slot, b: Builder) => void> = { wallrack: wallRack, shoewall: shoeWall, ladder, table, rack, caps };
const SLOT_SIZE: Record<Slot["kind"], (s: Slot) => [number, number, number, number, number]> = {
  // [width, height, depth, centreY, centreZ] of the clickable box in local space
  wallrack: (s) => [s.w, 2.9, 0.55, 1.45, 0.05],
  shoewall: (s) => [s.w, 2.6, 0.7, 1.3, 0.05],
  ladder: (s) => [s.w + 0.1, 2.6, 0.45, 1.3, 0],
  table: (s) => [s.w + 0.1, 1.1, 1.05, 0.55, 0],
  rack: (s) => [s.w + 0.1, 1.95, 0.8, 0.97, 0],
  caps: (s) => [s.w, 1.5, 0.35, 1.7, -0.02],
};

/* ------------------------------------------------------------------ the store */
export interface StoreScene {
  setMapping(map: Record<string, string>): void;
  highlight(slotIds: string[], focus?: string | null): void;
  select(slotId: string | null): void;
  resetView(): void;
  setLabels(on: boolean): void;
  dispose(): void;
}

export function createStore(container: HTMLElement, opts: { logoPath: string; logoView: [number, number]; onPick: (slotId: string | null) => void }): StoreScene {
  const { W, D, H } = ROOM;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  // shadows only on bigger screens with a mouse (PCs); phones stay smooth
  const shadows = window.matchMedia("(pointer: fine)").matches && window.innerWidth >= 900;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.style.display = "block";
  renderer.domElement.style.touchAction = "none";

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xf4ede2);
  scene.fog = new THREE.Fog(0xf4ede2, 22, 40);

  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  const HOME_POS = new THREE.Vector3(0, 7.2, 12.5);
  const HOME_TARGET = new THREE.Vector3(0, 0.6, -0.6);
  camera.position.copy(HOME_POS);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(HOME_TARGET);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.minDistance = 1.5;
  controls.maxDistance = 26;
  controls.screenSpacePanning = false;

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

  // room shell: floor, walls (open on the camera side so you can see in), black ceiling frame
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 0.85 }));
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
  const graffiti = new THREE.Mesh(new THREE.PlaneGeometry(DECOR.graffiti.z1 - DECOR.graffiti.z0, 1.6), new THREE.MeshStandardMaterial({ map: graffitiTexture(), roughness: 0.9 }));
  graffiti.rotation.y = Math.PI / 2;
  graffiti.position.set(-W / 2 + 0.01, 2.75, (DECOR.graffiti.z0 + DECOR.graffiti.z1) / 2);
  scene.add(graffiti);
  // front wall: low parts only (so the camera can look in), glass door in the middle
  const frontMat = new THREE.MeshStandardMaterial({ color: 0xe9e2d4, roughness: 0.9 });
  const sideW = (W - DECOR.door.w) / 2;
  for (const sx of [-1, 1]) scene.add(box(sideW, 0.9, 0.12, frontMat, sx * (DECOR.door.w / 2 + sideW / 2), 0.45, D / 2));
  scene.add(box(DECOR.door.w, 2.3, 0.04, M.glass, 0, 1.15, D / 2));
  for (const dx of [-DECOR.door.w / 2, 0, DECOR.door.w / 2]) scene.add(box(0.05, 2.35, 0.08, M.black, dx, 1.17, D / 2));
  // ceiling: black edge band + white truss + track lights (ceiling itself left open for the view)
  const band = new THREE.MeshStandardMaterial({ color: 0x151517, roughness: 0.9 });
  scene.add(box(W, 0.35, 0.05, band, 0, H - 0.17, -D / 2 + 0.02));
  scene.add(box(0.05, 0.35, D, band, -W / 2 + 0.02, H - 0.17, 0));
  scene.add(box(0.05, 0.35, D, band, W / 2 - 0.02, H - 0.17, 0));
  const truss = new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.4, metalness: 0.5 });
  const ceiling = new THREE.Group(); // hidden when the camera comes down to shelf level
  scene.add(ceiling);
  for (const tx of [-4, 4]) ceiling.add(box(0.035, 0.035, 7, truss, tx, H - 0.25, 0));
  for (const tz of [-3.5, 0, 3.5]) ceiling.add(box(8, 0.035, 0.035, truss, 0, H - 0.25, tz));
  const spot = new THREE.MeshStandardMaterial({ color: 0x111111, emissive: 0xfff2dd, emissiveIntensity: 0.0 });
  for (let i = 0; i < 10; i++) {
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.16, 12), spot);
    t.position.set(-3.6 + (i % 5) * 1.8, H - 0.38, i < 5 ? -3.5 : 3.5);
    t.rotation.x = 0.5;
    ceiling.add(t);
  }

  // pillars
  for (const p of DECOR.pillars) scene.add(box(0.5, H, 0.5, new THREE.MeshStandardMaterial({ color: 0xf2eee6, roughness: 0.9 }), p.x, H / 2, p.z));

  // LMSA sign above the shoe wall (lit), TV and AC on the brick wall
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

  // cashier counter with the logo
  const c = DECOR.counter;
  const counter = box(c.w, c.h, c.d, M.wood, c.x, c.h / 2, c.z);
  scene.add(counter);
  scene.add(box(c.w + 0.04, 0.02, c.d + 0.04, M.glass, c.x, c.h + 0.01, c.z));
  const front = new THREE.Mesh(
    new THREE.PlaneGeometry(0.9, (0.9 * lh) / lw),
    new THREE.MeshBasicMaterial({ map: logoTexture(opts.logoPath, lw, lh, "#1d1d1f", "rgba(0,0,0,0)"), transparent: true }),
  );
  front.position.set(c.x, c.h * 0.5, c.z - c.d / 2 - 0.005);
  front.rotation.y = Math.PI;
  scene.add(front);

  // mannequins dressed in a hoodie and trousers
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

  // fixtures + their clickable boxes
  const b = new Builder();
  const pick: THREE.Mesh[] = [];
  const slotBoxes: Record<string, THREE.Mesh> = {};
  const slotEdges: Record<string, THREE.LineSegments> = {};
  const slotCentre: Record<string, THREE.Vector3> = {};
  for (const s of SLOTS) {
    const g = new THREE.Group();
    g.position.set(s.x, 0, s.z);
    g.rotation.y = s.rot;
    scene.add(g);
    g.updateMatrixWorld(true);
    BUILD[s.kind](g, s, b);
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
  // all garments / piles / shoes as one instanced mesh (fast on phones)
  // every garment / shoe / cap kind as one instanced mesh (fast on phones)
  const pieces = makePieces();
  for (const [kind, list] of Object.entries(b.items) as [PieceKind, { m: THREE.Matrix4; c: THREE.Color }[]][]) {
    const inst = new THREE.InstancedMesh(pieces.geo[kind], pieces.mat[kind], list.length);
    list.forEach((p, i) => {
      inst.setMatrixAt(i, p.m);
      inst.setColorAt(i, p.c);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.castShadow = shadows;
    inst.receiveShadow = shadows;
    scene.add(inst);
  }
  if (shadows) scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m.material as THREE.Material).transparent) {
      m.castShadow = true;
      m.receiveShadow = true;
    }
  });

  // labels with the shelf code above each mapped slot
  const labels = new THREE.Group();
  scene.add(labels);
  let labelsOn = true;

  // state
  let highlighted = new Set<string>();
  let selected: string | null = null;
  let hovered: string | null = null;
  let fly: { from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; t: number } | null = null;

  function flyTo(target: THREE.Vector3, dir?: THREE.Vector3) {
    const offset = (dir ?? camera.position.clone().sub(controls.target).normalize()).clone().setLength(4.2);
    offset.y = Math.max(offset.y, 1.8);
    fly = { from: camera.position.clone(), to: target.clone().add(offset), tFrom: controls.target.clone(), tTo: target.clone(), t: 0 };
  }
  function slotFront(id: string) {
    const s = SLOTS.find((x) => x.id === id)!;
    return new THREE.Vector3(Math.sin(s.rot), 0.55, Math.cos(s.rot)).normalize();
  }

  // picking
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down: { x: number; y: number } | null = null;
  const toNdc = (e: PointerEvent) => {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  const hitSlot = (e: PointerEvent) => {
    toNdc(e);
    ray.setFromCamera(ndc, camera);
    const h = ray.intersectObjects(pick, false)[0];
    return (h?.object.userData.slotId as string) ?? null;
  };
  const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return (down = null);
    down = null;
    opts.onPick(hitSlot(e));
  };
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    hovered = hitSlot(e);
    renderer.domElement.style.cursor = hovered ? "pointer" : "grab";
  };
  renderer.domElement.addEventListener("pointerdown", onDown);
  renderer.domElement.addEventListener("pointerup", onUp);
  renderer.domElement.addEventListener("pointermove", onMove);

  // resize
  const resize = () => {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    camera.aspect = w / Math.max(h, 1);
    camera.fov = camera.aspect < 0.8 ? 62 : 50;
    camera.updateProjectionMatrix();
    if (firstSize) {
      firstSize = false;
      camera.position.copy(homePos());
    }
  };
  let firstSize = true;
  // portrait phones need the camera further back and higher to see the whole floor
  const homePos = () => (camera.aspect < 0.8 ? new THREE.Vector3(0, 15.5, 12.5) : HOME_POS.clone());
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  resize();

  // loop
  const clock = new THREE.Clock();
  let raf = 0;
  const loop = () => {
    raf = requestAnimationFrame(loop);
    const dt = clock.getDelta(), time = clock.elapsedTime;
    if (fly) {
      fly.t = Math.min(1, fly.t + dt / 0.9);
      const k = fly.t < 0.5 ? 4 * fly.t ** 3 : 1 - (-2 * fly.t + 2) ** 3 / 2;
      camera.position.lerpVectors(fly.from, fly.to, k);
      controls.target.lerpVectors(fly.tFrom, fly.tTo, k);
      if (fly.t >= 1) fly = null;
    }
    const pulse = 0.5 + 0.5 * Math.sin(time * 4);
    for (const s of SLOTS) {
      const on = highlighted.has(s.id), sel = selected === s.id, hov = hovered === s.id;
      (slotBoxes[s.id].material as THREE.MeshBasicMaterial).opacity = on ? 0.22 + 0.2 * pulse : sel ? 0.16 : hov ? 0.08 : 0;
      (slotEdges[s.id].material as THREE.LineBasicMaterial).opacity = on ? 0.6 + 0.4 * pulse : sel ? 0.9 : hov ? 0.5 : 0;
    }
    ceiling.visible = camera.position.y > H + 0.6;
    controls.update();
    renderer.render(scene, camera);
  };
  loop();

  return {
    setMapping(map) {
      labels.clear();
      for (const [slot, code] of Object.entries(map)) {
        const p = slotCentre[slot];
        if (!p) continue;
        const sp = labelSprite(code);
        const s = SLOTS.find((x) => x.id === slot)!;
        sp.position.set(p.x, s.kind === "table" ? 1.45 : s.kind === "rack" ? 2.2 : 3.05, p.z);
        labels.add(sp);
      }
      labels.visible = labelsOn;
    },
    highlight(ids, focus) {
      highlighted = new Set(ids);
      const f = focus ?? ids[0];
      if (f && slotCentre[f]) flyTo(slotCentre[f], slotFront(f));
    },
    select(id) {
      selected = id;
    },
    resetView() {
      fly = { from: camera.position.clone(), to: homePos(), tFrom: controls.target.clone(), tTo: HOME_TARGET.clone(), t: 0 };
    },
    setLabels(on) {
      labelsOn = on;
      labels.visible = on;
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("pointermove", onMove);
      controls.dispose();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => x.dispose());
      });
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
