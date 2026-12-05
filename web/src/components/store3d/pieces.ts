import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * Reusable shapes for the 3D store. Each is built once at unit-ish size and drawn
 * many times through one InstancedMesh per kind (cheap on phones).
 */
export type PieceKind =
  | "tee" // face-out t-shirt
  | "hoodie" // face-out hoodie
  | "jacket" // face-out puffer / jacket
  | "hang" // garment seen from the side on a rail (shirt / hoodie)
  | "pants" // trousers folded over a hanger
  | "hanger"
  | "fold" // one folded garment (piles are stacks of these)
  | "shoeUpper"
  | "shoeSole"
  | "capCrown"
  | "capBrim"
  | "bag"
  | "box"; // shoe boxes, lids, misc

const shirtShape = (hood: boolean, long: boolean) => {
  // front silhouette, width 1 (x −0.5..0.5), height 1 (y 0..1), shoulders at the top
  const s = new THREE.Shape();
  const sl = long ? 0.62 : 0.3; // sleeve length (down the side)
  s.moveTo(-0.33, 0);
  s.lineTo(-0.34, 0.68);
  s.lineTo(-0.5, 0.78 - sl * 0.9); // sleeve bottom outer
  s.lineTo(-0.58, 0.82 - sl * 0.9);
  s.quadraticCurveTo(-0.56, 0.86, -0.46, 0.95); // shoulder
  s.lineTo(-0.17, 1.0);
  if (hood) {
    s.quadraticCurveTo(-0.2, 1.17, 0, 1.2);
    s.quadraticCurveTo(0.2, 1.17, 0.17, 1.0);
  } else {
    s.quadraticCurveTo(0, 0.9, 0.17, 1.0); // neckline
  }
  s.lineTo(0.46, 0.95);
  s.quadraticCurveTo(0.56, 0.86, 0.58, 0.82 - sl * 0.9);
  s.lineTo(0.5, 0.78 - sl * 0.9);
  s.lineTo(0.34, 0.68);
  s.lineTo(0.33, 0);
  s.quadraticCurveTo(0, -0.02, -0.33, 0);
  return s;
};

let LOW = false; // phones: fewer curve segments (same look from shopping distance)
function extrude(shape: THREE.Shape, depth: number, bevel = 0.012) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: LOW ? 1 : 2, curveSegments: LOW ? 4 : 10 });
  g.translate(0, 0, -depth / 2);
  return g;
}

function hangProfile() {
  // garment seen from the side: x = front-back (−0.5..0.5), y = height 0..1; thickness along z
  const s = new THREE.Shape();
  s.moveTo(-0.42, 0);
  s.quadraticCurveTo(-0.47, 0.5, -0.4, 0.92);
  s.quadraticCurveTo(-0.3, 1.0, -0.05, 1.0);
  s.lineTo(0.05, 1.0);
  s.quadraticCurveTo(0.3, 1.0, 0.4, 0.92);
  s.quadraticCurveTo(0.47, 0.5, 0.42, 0);
  s.quadraticCurveTo(0, -0.03, -0.42, 0);
  const g = extrude(s, 1, 0.08);
  g.scale(1, 1, 0.5);
  g.rotateY(Math.PI / 2); // thickness now runs along the rail (x)
  return g;
}

function pantsProfile() {
  const s = new THREE.Shape();
  s.moveTo(-0.3, 0);
  s.lineTo(-0.34, 0.92);
  s.quadraticCurveTo(0, 1.04, 0.34, 0.92);
  s.lineTo(0.3, 0);
  s.lineTo(0.03, 0);
  s.lineTo(0, 0.12);
  s.lineTo(-0.03, 0);
  s.closePath();
  const g = extrude(s, 1, 0.06);
  g.scale(1, 1, 0.5);
  g.rotateY(Math.PI / 2);
  return g;
}

function hanger() {
  const hook = new THREE.TorusGeometry(0.035, 0.006, LOW ? 3 : 6, LOW ? 6 : 14, Math.PI * 1.3);
  hook.rotateZ(Math.PI * 0.85);
  hook.translate(0, 0.06, 0);
  const bar = new THREE.CylinderGeometry(0.008, 0.008, 0.4, LOW ? 3 : 6);
  bar.rotateZ(Math.PI / 2);
  const l = new THREE.CylinderGeometry(0.008, 0.008, 0.21, LOW ? 3 : 6);
  l.rotateZ(Math.PI / 2 + 0.42);
  l.translate(-0.1, 0.045, 0);
  const r = l.clone();
  r.rotateY(Math.PI);
  const g = mergeGeometries([hook, bar, l, r])!;
  g.rotateY(Math.PI / 2); // lies across the rail direction like the garment
  return g;
}

function shoeUpper() {
  // side profile of a sneaker (length along z after rotation), unit length 1
  const s = new THREE.Shape();
  s.moveTo(-0.5, 0.0);
  s.lineTo(0.5, 0.0);
  s.quadraticCurveTo(0.56, 0.12, 0.4, 0.2); // toe
  s.quadraticCurveTo(0.15, 0.3, -0.05, 0.42); // laces
  s.lineTo(-0.3, 0.48); // collar
  s.quadraticCurveTo(-0.5, 0.46, -0.52, 0.3); // heel
  s.closePath();
  const g = extrude(s, 0.36, 0.04);
  g.rotateY(-Math.PI / 2);
  return g;
}

function capCrown() {
  const g = new THREE.SphereGeometry(0.5, LOW ? 12 : 20, LOW ? 6 : 12, 0, Math.PI * 2, 0, Math.PI / 2);
  g.scale(1, 0.72, 1.08);
  const btn = new THREE.SphereGeometry(0.05, 8, 6);
  btn.translate(0, 0.36, 0);
  return mergeGeometries([g, btn])!;
}

function capBrim() {
  const s = new THREE.Shape();
  s.absarc(0, 0, 0.5, Math.PI * 0.05, Math.PI * 0.95, false);
  s.quadraticCurveTo(0, 0.12, 0.5 * Math.cos(Math.PI * 0.05), 0.5 * Math.sin(Math.PI * 0.05));
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: !LOW, bevelThickness: 0.01, bevelSize: 0.01, bevelSegments: 1, curveSegments: LOW ? 8 : 16 });
  g.rotateX(Math.PI / 2); // flat, pointing forward (+z)
  g.translate(0, 0.03, 0.42); // starts at the front edge of the crown
  return g;
}

function bag() {
  const body = new RoundedBoxGeometry(1, 1, 1, 3, 0.18);
  const pocket = new RoundedBoxGeometry(0.72, 0.42, 0.3, 2, 0.1);
  pocket.translate(0, -0.18, 0.55);
  return mergeGeometries([body, pocket])!;
}

/** Subtle woven-fabric texture (white, tinted per instance). */
function fabricMap() {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 128;
  const c = cv.getContext("2d")!;
  c.fillStyle = "#f4f4f4";
  c.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 2) {
    c.fillStyle = `rgba(0,0,0,${0.03 + Math.random() * 0.035})`;
    c.fillRect(0, y, 128, 1);
  }
  for (let x = 0; x < 128; x += 2) {
    c.fillStyle = `rgba(0,0,0,${0.02 + Math.random() * 0.03})`;
    c.fillRect(x, 0, 1, 128);
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function makePieces(low = false) {
  LOW = low;
  const fabric = fabricMap();
  const cloth = new THREE.MeshStandardMaterial({ map: fabric, roughness: 0.92, metalness: 0 });
  const plastic = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.1 });
  const leather = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.02 });
  const rubber = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const card = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  const fold = new RoundedBoxGeometry(1, 1, 1, low ? 1 : 2, 0.22);

  const geo: Record<PieceKind, THREE.BufferGeometry> = {
    tee: extrude(shirtShape(false, false), 0.06),
    hoodie: extrude(shirtShape(true, true), 0.09),
    jacket: extrude(shirtShape(false, true), 0.16, 0.03),
    hang: hangProfile(),
    pants: pantsProfile(),
    hanger: hanger(),
    fold,
    shoeUpper: shoeUpper(),
    shoeSole: new RoundedBoxGeometry(1, 1, 1, low ? 1 : 2, 0.3),
    capCrown: capCrown(),
    capBrim: capBrim(),
    bag: bag(),
    box: new THREE.BoxGeometry(1, 1, 1),
  };
  const mat: Record<PieceKind, THREE.Material> = {
    tee: cloth, hoodie: cloth, jacket: cloth, hang: cloth, pants: cloth, fold: cloth,
    hanger: plastic, shoeUpper: leather, shoeSole: rubber, capCrown: cloth, capBrim: cloth, bag: cloth, box: card,
  };
  return { geo, mat };
}
