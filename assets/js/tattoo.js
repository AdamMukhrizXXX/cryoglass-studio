/* ============================================================================
   CRYO·GLASS — Studio Tattoo (khas halaman Face)
   ----------------------------------------------------------------------------
   Meletakkan tattoo "sebenar" pada permukaan muka menggunakan DecalGeometry
   (unjuran decal yang mengikut lengkung mesh). Boleh diletak di mana-mana
   bahagian muka, berbilang tattoo, dengan saiz / putaran / kelegapan.
   ========================================================================== */

import * as THREE from "three";
import { DecalGeometry } from "three/addons/geometries/DecalGeometry.js";

/* ---------- pustaka reka bentuk (SVG putih, latar lutsinar) ---------- */
const SVG_HEAD = '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">';

export const TATTOO_LIBRARY = [
  {
    id: "tribal",
    label: "Tribal",
    svg:
      SVG_HEAD +
      '<g fill="#fff"><path d="M256 58c46 62 84 96 104 158 20 62 2 132-58 174 30-52 36-112 16-162-20-50-44-90-62-170Z"/>' +
      '<path d="M256 58c-46 62-84 96-104 158-20 62-2 132 58 174-30-52-36-112-16-162 20-50 44-90 62-170Z"/>' +
      '<path d="M256 152c30 42 44 84 36 134-8-30-24-60-36-80-12 20-28 50-36 80-8-50 6-92 36-134Z"/></g></svg>',
  },
  {
    id: "star",
    label: "Bintang",
    svg:
      SVG_HEAD +
      '<path fill="#fff" d="M256 66l45 132 138 4-110 84 40 132-113-77-113 77 40-132-110-84 138-4Z"/></svg>',
  },
  {
    id: "cross",
    label: "Salib",
    svg:
      SVG_HEAD +
      '<path fill="#fff" d="M232 56h48v122h122v48H280v230h-48V226H110v-48h122Z"/>' +
      '<circle cx="256" cy="202" r="30" fill="none" stroke="#fff" stroke-width="14"/></svg>',
  },
  {
    id: "anchor",
    label: "Sauh",
    svg:
      SVG_HEAD +
      '<g fill="#fff"><circle cx="256" cy="86" r="32" fill="none" stroke="#fff" stroke-width="20"/>' +
      '<rect x="243" y="118" width="26" height="312" rx="9"/>' +
      '<rect x="146" y="184" width="220" height="22" rx="11"/>' +
      '<path d="M112 296c0 96 64 148 144 148s144-52 144-148c-24 40-70 66-144 66s-120-26-144-66Z"/></g></svg>',
  },
  {
    id: "rose",
    label: "Ros",
    svg:
      SVG_HEAD +
      '<g fill="none" stroke="#fff" stroke-width="14" stroke-linecap="round" stroke-linejoin="round">' +
      '<path d="M256 112c-52 0-96 42-96 96 0 66 62 120 96 156 34-36 96-90 96-156 0-54-44-96-96-96Z"/>' +
      '<path d="M256 168c-28 0-50 22-50 50 0 36 30 66 50 86 20-20 50-50 50-86 0-28-22-50-50-50Z"/>' +
      '<path d="M256 214c-14 0-26 12-26 26 0 18 16 32 26 44 10-12 26-26 26-44 0-14-12-26-26-26Z"/></g></svg>',
  },
  {
    id: "heart",
    label: "Hati",
    svg:
      SVG_HEAD +
      '<path fill="#fff" d="M256 436C116 334 66 252 66 190 66 128 118 88 174 88c38 0 66 20 82 50 16-30 44-50 82-50 56 0 108 40 108 102 0 62-50 144-190 246Z"/></svg>',
  },
  {
    id: "tear",
    label: "Air mata",
    svg:
      SVG_HEAD +
      '<path fill="#fff" d="M256 74c52 88 84 140 84 196 0 56-38 96-84 96s-84-40-84-96c0-56 32-108 84-196Z"/>' +
      '<path fill="none" stroke="rgba(0,0,0,.28)" stroke-width="10" d="M256 150c26 46 46 82 46 118 0 30-20 52-46 52-26 0-46-22-46-52 0-36 20-72 46-118Z"/></svg>',
  },
  {
    id: "moon",
    label: "Bulan",
    svg:
      SVG_HEAD +
      '<path fill="#fff" d="M306 62a196 196 0 1 0 0 388 158 158 0 0 1 0-388Z"/></svg>',
  },
];

/* ---------- raster: SVG / imej → CanvasTexture ---------- */
function drawToCanvas(source, size, w, h) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const scale = Math.min(size / w, size / h);
  const dw = w * scale;
  const dh = h * scale;
  ctx.drawImage(source, (size - dw) / 2, (size - dh) / 2, dw, dh);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

export async function svgToTexture(svg, size = 512) {
  const img = new Image();
  img.decoding = "async";
  const src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await new Promise((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("Gagal memproses reka bentuk tattoo."));
    img.src = src;
  });
  return drawToCanvas(img, size, 512, 512);
}

/* ---------- buang latar belakang automatik (chroma/luminance key) ---------- */
/**
 * Buang latar belakang pepejal (putih / hitam / hijau / biru) secara automatik.
 * Menganalisis warna di empat penjuru imej; jika seragam, semua piksel yang
 * hampir sama dijadikan lutsinar (dengan tepi lembut untuk anti-alias).
 */
function keyOutBackground(ctx, w, h) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const corners = [
    [0, 0],
    [w - 1, 0],
    [0, h - 1],
    [w - 1, h - 1],
  ];
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let sa = 0;
  for (const [x, y] of corners) {
    const i = (y * w + x) * 4;
    sr += d[i];
    sg += d[i + 1];
    sb += d[i + 2];
    sa += d[i + 3];
  }
  const n = corners.length;
  const kr = sr / n;
  const kg = sg / n;
  const kb = sb / n;
  const ka = sa / n;

  // Sudah lutsinar → tiada apa untuk dibuang.
  if (ka < 24) return;

  // Penjuru mesti seragam, jika tidak imej ini foto (jangan teka).
  let dev = 0;
  for (const [x, y] of corners) {
    const i = (y * w + x) * 4;
    dev = Math.max(
      dev,
      Math.abs(d[i] - kr),
      Math.abs(d[i + 1] - kg),
      Math.abs(d[i + 2] - kb),
      Math.abs(d[i + 3] - ka)
    );
  }
  if (dev > 42) return;

  const hard = 20; // sepenuhnya lutsinar
  const soft = 48; // tepi lembut
  for (let i = 0; i < d.length; i += 4) {
    const dist = Math.sqrt((d[i] - kr) ** 2 + (d[i + 1] - kg) ** 2 + (d[i + 2] - kb) ** 2);
    if (dist <= hard) {
      d[i + 3] = 0;
    } else if (dist < soft) {
      d[i + 3] = Math.round(d[i + 3] * ((dist - hard) / (soft - hard)));
    }
  }
  ctx.putImageData(img, 0, 0);
}

/**
 * Tukar fail PNG (File/Blob/Image) kepada CanvasTexture dan buang latar
 * belakang pepejal secara automatik.
 * @param {File|Blob|HTMLImageElement} source
 * @param {number} size saiz tekstur
 */
export async function pngToTexture(source, size = 512) {
  const img = source instanceof Blob ? await createImageBitmap(source) : source;
  const w = img.width || size;
  const h = img.height || size;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const scale = Math.min(size / w, size / h);
  const dw = w * scale;
  const dh = h * scale;
  ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
  if (img instanceof ImageBitmap) img.close?.();
  keyOutBackground(ctx, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/* ---------- koleksi tattoo tersuai (LocalStorage) ---------- */
const STORE_KEY = "cryoglass.tattoo.library";
const STORE_MAX = 24;

export function loadTattooLibrary() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

/**
 * Simpan tattoo tersuai ke LocalStorage.
 * @param {{ id:string, label:string, data:string, ownColors?:boolean }} entry
 * @returns {boolean} berjaya atau tidak (storan penuh → false)
 */
export function saveTattooToLibrary(entry) {
  const list = loadTattooLibrary().filter((e) => e.id !== entry.id);
  list.unshift(entry);
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list.slice(0, STORE_MAX)));
    return true;
  } catch {
    return false;
  }
}

export function removeTattooFromLibrary(id) {
  const list = loadTattooLibrary().filter((e) => e.id !== id);
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(list));
  } catch {
    /* storan tidak tersedia */
  }
  return list;
}

/* ---------- Studio Tattoo ---------- */
const _up = new THREE.Vector3(0, 1, 0);

export class TattooStudio {
  constructor(viewer) {
    this.viewer = viewer;
    this.items = []; // { mesh, point, normal, decal, material }
    this.texture = null;
    this.ownColors = false; // imej tersuai mengekalkan warna asal
    this.size = 0.34;
    this.rotation = 0;
    this.opacity = 0.92;
    this.ink = new THREE.Color(0x0e1116);
  }

  get count() {
    return this.items.length;
  }

  setTexture(tex, ownColors = false) {
    this.texture = tex;
    this.ownColors = ownColors;
  }

  setSize(v) {
    this.size = v;
    this._restyleLast();
  }
  setRotation(deg) {
    this.rotation = (deg * Math.PI) / 180;
    this._restyleLast();
  }
  setOpacity(v) {
    this.opacity = v;
    this.items.forEach((it) => (it.material.opacity = v));
  }
  setInk(hex) {
    this.ink.set(hex);
    if (!this.ownColors) this.items.forEach((it) => it.material.color.copy(this.ink));
  }

  /**
   * Letak tattoo pada titik hentaman raycast.
   * @param {THREE.Vector3} point  titik dunia
   * @param {THREE.Vector3} normal normal dunia
   * @param {THREE.Mesh} mesh      mesh yang ditembak
   */
  place(point, normal, mesh) {
    if (!this.texture) return null;
    const item = { mesh, point: point.clone(), normal: normal.clone(), decal: null, material: null };
    this._build(item);
    if (!item.decal) return null;
    this.items.push(item);
    if (!this.ownColors) item.material.color.copy(this.ink);
    return item.decal;
  }

  _build(item) {
    const { mesh, point, normal } = item;
    mesh.updateWorldMatrix(true, false);

    const up = Math.abs(normal.dot(_up)) > 0.94 ? new THREE.Vector3(1, 0, 0) : _up;
    // +Z unjuran menghala keluar (elak imej tercermin)
    const look = new THREE.Matrix4().lookAt(point.clone().add(normal), point, up);
    const q = new THREE.Quaternion().setFromRotationMatrix(look);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.rotation));
    const orientation = new THREE.Euler().setFromQuaternion(q);

    const size = new THREE.Vector3(this.size, this.size, Math.max(this.size * 1.9, 0.5));
    const geo = new DecalGeometry(mesh, point, orientation, size);
    const pos = geo.getAttribute("position");
    if (!pos || pos.count === 0) {
      geo.dispose();
      return;
    }

    let material = item.material;
    if (!material) {
      material = new THREE.MeshStandardMaterial({
        map: this.texture,
        transparent: true,
        opacity: this.opacity,
        color: this.ownColors ? 0xffffff : this.ink.clone(),
        roughness: 0.52,
        metalness: 0.0,
        depthWrite: false,
        alphaTest: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -6,
        polygonOffsetUnits: -6,
        side: THREE.FrontSide,
      });
      item.material = material;
    }

    const decal = new THREE.Mesh(geo, material);
    decal.name = "tattoo";
    decal.userData.decal = true;
    decal.renderOrder = 6;
    // geometri decal berada dalam ruang dunia → kekalkan kedudukan bila model berputar
    decal.matrixAutoUpdate = false;
    decal.matrix.copy(new THREE.Matrix4().copy(mesh.matrixWorld).invert());

    if (item.decal) {
      item.decal.parent?.remove(item.decal);
      item.decal.geometry.dispose();
    }
    mesh.add(decal);
    item.decal = decal;
  }

  _restyleLast() {
    const last = this.items[this.items.length - 1];
    if (last) this._build(last);
  }

  undo() {
    const item = this.items.pop();
    if (!item) return false;
    item.decal.parent?.remove(item.decal);
    item.decal.geometry.dispose();
    item.material.dispose();
    return true;
  }

  clear() {
    while (this.items.length) this.undo();
  }

  /** Buang semua tattoo milik satu mesh (dipanggil sebelum muat model baharu). */
  dispose() {
    this.clear();
    this.texture?.dispose?.();
    this.texture = null;
  }
}
