/* ============================================================================
   CRYO·GLASS — EFP (eFootball Face Package) reader
   ----------------------------------------------------------------------------
   The .efp face container used by eFootball / PES face mods is not publicly
   specified, so this module implements a small, documented container plus
   detection for the payload shapes that appear in the wild:

     1. "EFP" container  — magic "EFP\x01" or "EFPF" (layout documented below)
     2. glTF/GLB payload — many packs ship GLB bytes under a .efp name
     3. OBJ text payload — some packs ship a plain-text OBJ mesh

   Container layout (little-endian, every block 4-byte aligned):
     [0..3]    magic              "EFP\x01" | "EFPF"
     [4..7]    flags              uint32  (bit0 = normals, bit1 = uv)
     [8..11]   vertexCount        uint32
     [12..15]  indexCount         uint32  (multiple of 3)
     [16..19]  indexType          uint32  (2 = uint16, 4 = uint32)
     [20..23]  textureFormat      uint32  (0 none, 1 PNG, 2 JPEG)
     [24..27]  textureByteLength  uint32
     [28..31]  nameLength         uint32
     [32..]    name (utf-8) | pad | texture | pad | positions f32[x3]
               | normals f32[x3] | uv f32[x2] | pad | indices
   ========================================================================== */

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";

const MAGIC_OBJ = "EFP\u0001";
const MAGIC_OBJ_ALT = "EFPF";
const GLB_MAGIC = 0x46546c67; // "glTF"

const align4 = (n) => (n + 3) & ~3;

/* ---------- texture from raw bytes ---------- */
async function textureFromBytes(bytes, format) {
  const mime = format === 1 ? "image/png" : "image/jpeg";
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  try {
    const tex = await new THREE.TextureLoader().loadAsync(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    // container UVs follow the three.js convention (flipY = true)
    tex.flipY = true;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.anisotropy = 8;
    return tex;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---------- container ---------- */
function parseContainer(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic !== MAGIC_OBJ && magic !== MAGIC_OBJ_ALT) {
    throw new Error("Bukan kontena EFP yang dikenali.");
  }

  let o = 4;
  const flags = view.getUint32(o, true); o += 4;
  const vertexCount = view.getUint32(o, true); o += 4;
  const indexCount = view.getUint32(o, true); o += 4;
  const indexType = view.getUint32(o, true); o += 4;
  const texFormat = view.getUint32(o, true); o += 4;
  const texLen = view.getUint32(o, true); o += 4;
  const nameLen = view.getUint32(o, true); o += 4;

  if (!vertexCount || vertexCount > 5_000_000) {
    throw new Error("Bilangan verteks EFP di luar julat yang munasabah.");
  }

  const decoder = new TextDecoder();
  const name = nameLen ? decoder.decode(bytes.subarray(o, o + nameLen)) : "Face";
  o = align4(o + nameLen);

  let texBytes = null;
  if (texFormat && texLen) texBytes = bytes.subarray(o, o + texLen).slice();
  o = align4(o + texLen);

  const hasNormals = (flags & 1) !== 0;
  const hasUV = (flags & 2) !== 0;

  const positions = new Float32Array(buffer, o, vertexCount * 3).slice(); o += vertexCount * 12;
  let normals = null;
  if (hasNormals) {
    normals = new Float32Array(buffer, o, vertexCount * 3).slice();
    o += vertexCount * 12;
  }
  let uvs = null;
  if (hasUV) {
    uvs = new Float32Array(buffer, o, vertexCount * 2).slice();
    o += vertexCount * 8;
  }
  o = align4(o);

  const indices =
    indexType === 2
      ? new Uint16Array(buffer, o, indexCount).slice()
      : new Uint32Array(buffer, o, indexCount).slice();

  return { name, positions, normals, uvs, indices, texBytes, texFormat, hasNormals, hasUV };
}

/* ---------- OBJ text payload ---------- */
function looksLikeOBJ(bytes) {
  const head = new TextDecoder("utf-8", { fatal: false }).decode(bytes.subarray(0, 4096));
  return /(^|\n)\s*v\s+[-\d.]/.test(head);
}

function countTextures(object) {
  let n = 0;
  object.traverse((c) => {
    if (!c.isMesh) return;
    const mats = Array.isArray(c.material) ? c.material : [c.material];
    mats.forEach((m) => {
      if (m && (m.map || m.emissiveMap)) n += 1;
    });
  });
  return n;
}

/* ---------- main entry ---------- */
/**
 * Parse an .efp file into a THREE.Object3D.
 * @param {ArrayBuffer} buffer
 * @returns {Promise<{ object: THREE.Object3D, meta: object }>}
 */
export async function parseEFP(buffer) {
  const bytes = new Uint8Array(buffer);

  // 1. glTF / GLB payload masquerading as .efp
  if (buffer.byteLength >= 4 && new DataView(buffer).getUint32(0, false) === GLB_MAGIC) {
    const gltf = await new GLTFLoader().parseAsync(buffer, "");
    return {
      object: gltf.scene,
      meta: {
        variant: "glb",
        name: "eFootball Face (GLB payload)",
        vertices: null,
        triangles: null,
        texture: "embedded",
        textures: countTextures(gltf.scene),
      },
    };
  }

  // 2. documented EFP container
  const magic = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]);
  if (magic === MAGIC_OBJ || magic === MAGIC_OBJ_ALT) {
    const parsed = parseContainer(buffer);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(parsed.positions, 3));
    if (parsed.normals) geometry.setAttribute("normal", new THREE.BufferAttribute(parsed.normals, 3));
    else geometry.computeVertexNormals();
    if (parsed.uvs) geometry.setAttribute("uv", new THREE.BufferAttribute(parsed.uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(parsed.indices, 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    let map = null;
    if (parsed.texBytes) {
      try {
        map = await textureFromBytes(parsed.texBytes, parsed.texFormat);
      } catch {
        map = null;
      }
    }
    const material = new THREE.MeshPhysicalMaterial({
      color: map ? 0xffffff : 0xd9b49a,
      map,
      roughness: 0.6,
      metalness: 0.02,
      clearcoat: 0.18,
      clearcoatRoughness: 0.5,
      sheen: 0.25,
      sheenColor: new THREE.Color(0xffd9c0),
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = parsed.name || "Face";
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    return {
      object: mesh,
      meta: {
        variant: "efp-container",
        name: parsed.name || "Face",
        vertices: parsed.positions.length / 3,
        triangles: parsed.indices.length / 3,
        texture: parsed.texFormat === 1 ? "PNG" : parsed.texFormat === 2 ? "JPEG" : "—",
        textures: map ? 1 : 0,
      },
    };
  }

  // 3. OBJ text payload
  if (looksLikeOBJ(bytes)) {
    const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
    const object = new OBJLoader().parse(text);
    object.traverse((c) => {
      if (c.isMesh && !c.material) {
        c.material = new THREE.MeshStandardMaterial({ color: 0xd9b49a, roughness: 0.62, metalness: 0.03 });
      }
    });
    return {
      object,
      meta: { variant: "obj", name: "eFootball Face (OBJ payload)", vertices: null, triangles: null, texture: "—", textures: countTextures(object) },
    };
  }

  // 4. unknown
  throw new Error("Fail EFP tidak dapat dihurai — versi kontena ini tidak dikenali oleh pembaca bawaan.");
}

/* ============================================================================
   Demo asset generator — builds a valid EFP v1 container with a head mesh and
   a procedural skin texture, so the Face preview works out of the box.
   ========================================================================== */

function buildHeadGeometry() {
  const g = new THREE.SphereGeometry(1, 128, 96);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    v.fromBufferAttribute(pos, i);
    v.y *= 1.24;
    const lower = THREE.MathUtils.smoothstep(-v.y, 0.0, 1.15);
    const taper = 1 - 0.34 * lower;
    v.x *= taper;
    v.z *= taper;
    if (v.z < 0) v.z *= 0.9;
    v.z += Math.exp(-(v.x * v.x * 6 + (v.y - 0.34) * (v.y - 0.34) * 40)) * 0.05;
    const nose = Math.exp(
      -(v.x * v.x * 26 + (v.y + 0.02) * (v.y + 0.02) * 26 + (v.z - 0.98) * (v.z - 0.98) * 40)
    );
    v.z += nose * 0.17;
    v.y -= Math.exp(-(v.x * v.x * 14 + (v.z - 0.72) * (v.z - 0.72) * 12)) * 0.06;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

function buildSkinTexture() {
  const S = 512;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const ctx = canvas.getContext("2d");

  const grad = ctx.createRadialGradient(S * 0.4, S * 0.34, S * 0.05, S * 0.5, S * 0.5, S * 0.75);
  grad.addColorStop(0, "#f2cdb0");
  grad.addColorStop(0.55, "#d8a884");
  grad.addColorStop(1, "#a9765a");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 4200; i += 1) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    ctx.fillStyle = `rgba(${(120 + Math.random() * 60) | 0},${(80 + Math.random() * 50) | 0},${
      (60 + Math.random() * 40) | 0
    },${0.03 + Math.random() * 0.05})`;
    ctx.fillRect(x, y, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }

  // features are centred on u = 0.25 (the mesh front, +Z) so the face
  // reads upright and symmetric when framed as a portrait
  const eye = (cx, cy) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = "#f6efe8";
    ctx.beginPath();
    ctx.ellipse(0, 0, 40, 21, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#4b6b8a";
    ctx.beginPath();
    ctx.arc(0, 0, 17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#141b24";
    ctx.beginPath();
    ctx.arc(0, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.beginPath();
    ctx.arc(-5, -6, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };
  eye(S * 0.165, S * 0.43);
  eye(S * 0.335, S * 0.43);

  ctx.strokeStyle = "rgba(60,40,28,0.78)";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(S * 0.1, S * 0.37);
  ctx.quadraticCurveTo(S * 0.165, S * 0.33, S * 0.23, S * 0.37);
  ctx.moveTo(S * 0.27, S * 0.37);
  ctx.quadraticCurveTo(S * 0.335, S * 0.33, S * 0.4, S * 0.37);
  ctx.stroke();

  // nose shadow
  ctx.strokeStyle = "rgba(150,110,86,0.4)";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(S * 0.25, S * 0.46);
  ctx.quadraticCurveTo(S * 0.275, S * 0.56, S * 0.25, S * 0.58);
  ctx.stroke();

  ctx.strokeStyle = "rgba(150,70,70,0.72)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(S * 0.2, S * 0.66);
  ctx.quadraticCurveTo(S * 0.25, S * 0.71, S * 0.3, S * 0.66);
  ctx.stroke();

  return canvas;
}

function canvasToPNG(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => resolve(new Uint8Array(await blob.arrayBuffer())), "image/png");
  });
}

/**
 * Build a demo EFP v1 container (ArrayBuffer) with a head mesh + skin texture.
 * @returns {Promise<ArrayBuffer>}
 */
export async function buildDemoEFP() {
  const geo = buildHeadGeometry();
  const positions = geo.getAttribute("position").array;
  const normals = geo.getAttribute("normal").array;
  const uvs = geo.getAttribute("uv").array;
  const index = geo.getIndex().array;
  const vertexCount = geo.getAttribute("position").count;
  const indexCount = index.length;
  const indexType = vertexCount > 65535 ? 4 : 2;

  const png = await canvasToPNG(buildSkinTexture());
  const nameBytes = new TextEncoder().encode("Demo Face");

  let off = 32;
  const nameOff = off; off = align4(off + nameBytes.length);
  const texOff = off; off = align4(off + png.length);
  const posOff = off; off += positions.byteLength;
  const normOff = off; off += normals.byteLength;
  const uvOff = off; off += uvs.byteLength;
  off = align4(off);
  const idxOff = off; off += indexCount * indexType;

  const buffer = new ArrayBuffer(off);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  bytes[0] = 0x45; bytes[1] = 0x46; bytes[2] = 0x50; bytes[3] = 0x01; // "EFP\x01"
  view.setUint32(4, 3, true); // flags: normals + uv
  view.setUint32(8, vertexCount, true);
  view.setUint32(12, indexCount, true);
  view.setUint32(16, indexType, true);
  view.setUint32(20, 1, true); // PNG
  view.setUint32(24, png.length, true);
  view.setUint32(28, nameBytes.length, true);

  bytes.set(nameBytes, nameOff);
  bytes.set(png, texOff);
  bytes.set(new Uint8Array(positions.buffer, positions.byteOffset, positions.byteLength), posOff);
  bytes.set(new Uint8Array(normals.buffer, normals.byteOffset, normals.byteLength), normOff);
  bytes.set(new Uint8Array(uvs.buffer, uvs.byteOffset, uvs.byteLength), uvOff);
  if (indexType === 2) new Uint16Array(buffer, idxOff, indexCount).set(index);
  else new Uint32Array(buffer, idxOff, indexCount).set(index);

  geo.dispose();
  return buffer;
}
