/* ============================================================================
   CRYO·GLASS — Convert Face Football73
   ZIP / CPK → auto-detect (.fmdl/.ftex/.dds) → extract list → GLB.
   Enjin: assets/js/pes.js (parser format PES sebenar — bukan mock).
   ========================================================================== */

import * as THREE from "three";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

import { ModelViewer } from "./viewer.js";
import {
  initNav,
  initReveal,
  initYear,
  toast,
  wireDropzone,
  formatBytes,
  formatCount,
  escapeHtml,
} from "./app.js";
import {
  unzip,
  detectKind,
  parseCPK,
  extractCPKEntry,
  parseFMDL,
  ftexToDds,
  decodeDDS,
  textureFromRGBA,
  baseName,
} from "./pes.js";

const $ = (sel, root = document) => root.querySelector(sel);

initNav();
initReveal();
initYear();

/* ============================================================================
   Viewer
   ========================================================================== */
const viewport = $("#viewport");
const input = $("#file-input");
const overlay = $("#overlay");
const bar = $("#loader-bar");
const barFill = $("#bar-fill");
const statusPill = $("#status-text");
const namePill = $("#model-name");
const formatPill = $("#model-format");

const viewer = new ModelViewer(viewport, {
  onStats: renderStats,
  onProgress: (p) => {
    bar.hidden = false;
    barFill.style.width = `${Math.round(p * 100)}%`;
    if (p >= 1) setTimeout(() => (bar.hidden = true), 450);
  },
  onStatus: (s) => {
    if (statusPill) statusPill.textContent = s;
  },
});
viewer.setEnvironment("studio");
viewer.setLightingMode("standard");

function renderStats(stats) {
  setText("#st-meshes", formatCount(stats.meshes || 0));
  setText("#st-verts", formatCount(stats.vertices || 0));
  setText("#st-tris", formatCount(stats.triangles || 0));
}
function setText(sel, value) {
  const el = $(sel);
  if (el) el.textContent = value;
}

/* ============================================================================
   State
   ========================================================================== */
const state = {
  /** @type {Array<{name:string,label:string,kind:string,bytes:Uint8Array}>} */
  items: [],
  modelObject: null,
  baseName: "football73",
};

/* ============================================================================
   Helpers
   ========================================================================== */
function readArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result));
    reader.onerror = () => reject(reader.error || new Error("Gagal membaca fail"));
    reader.readAsArrayBuffer(file);
  });
}

function isZip(bytes) {
  return bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

const KIND_LABEL = {
  cpk: "CPK",
  fmdl: "FMDL · Model",
  ftex: "FTEX · Tekstur",
  dds: "DDS · Tekstur",
  glb: "GLB · Model",
  utf: "UTF",
  crilayla: "CRILAYLA",
  efp: "EFP",
  unknown: "Fail",
};

function labelFor(kind) {
  return KIND_LABEL[kind] || "Fail";
}

function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function downloadItem(item) {
  downloadBlob(new Blob([item.bytes]), item.name);
}

/* ============================================================================
   Collect — rekursif bongkar ZIP & CPK kepada senarai fail rata
   ========================================================================== */
async function collect(name, bytes, out, depth = 0) {
  const kind = detectKind(bytes);
  if (kind === "cpk" && depth < 4) {
    try {
      const cpk = parseCPK(bytes);
      if (cpk.files?.length) {
        for (const entry of cpk.files) {
          const data = extractCPKEntry(bytes, entry);
          const childName = entry.name || entry.fileName || "entry.bin";
          await collect(childName, data, out, depth + 1);
        }
        return;
      }
    } catch (err) {
      console.warn("CPK gagal dibongkar:", name, err);
    }
  }
  out.push({ name, data: bytes, kind });
}

/** Bina peta { baseName → { fileNumber → bytes } } untuk fail .ftexs. */
function buildFtexsMap(files) {
  const map = new Map();
  for (const f of files) {
    const match = /^(.*)\.(\d+)\.ftexs$/i.exec(lastSegment(f.name));
    if (!match) continue;
    const base = match[1].toLowerCase();
    const number = Number(match[2]);
    if (!map.has(base)) map.set(base, {});
    map.get(base)[number] = f.data;
  }
  return map;
}

function lastSegment(name) {
  const slash = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
  return slash >= 0 ? name.slice(slash + 1) : name;
}

/* ============================================================================
   Process extracted files → tukar .ftex→.dds, kumpul tekstur & model
   ========================================================================== */
async function buildExtract(files) {
  const ftexsMap = buildFtexsMap(files);
  const items = [];
  const textures = []; // { name, texture }
  let fmdlBytes = null;
  let fmdlName = null;
  let glbBytes = null;
  let glbName = null;

  for (const f of files) {
    const kind = f.kind;
    if (kind === "fmdl") {
      if (!fmdlBytes) {
        fmdlBytes = f.data;
        fmdlName = f.name;
      }
      items.push({ name: f.name, label: labelFor(kind), kind, bytes: f.data });
      continue;
    }
    if (kind === "glb") {
      if (!glbBytes) {
        glbBytes = f.data;
        glbName = f.name;
      }
      items.push({ name: f.name, label: labelFor(kind), kind, bytes: f.data });
      continue;
    }
    if (kind === "ftex") {
      try {
        const base = baseName(lastSegment(f.name)).toLowerCase();
        const dds = await ftexToDds(f.data, { ftexsFiles: ftexsMap.get(base) || {} });
        const ddsName = `${baseName(lastSegment(f.name))}.dds`;
        items.push({ name: ddsName, label: "DDS · dari FTEX", kind: "dds", bytes: dds });
        const tex = safeDecodeTexture(ddsName, dds);
        if (tex) textures.push({ name: base, texture: tex });
      } catch (err) {
        console.warn("FTEX→DDS gagal:", f.name, err);
        items.push({ name: f.name, label: "FTEX · gagal tukar", kind, bytes: f.data });
      }
      continue;
    }
    if (kind === "dds") {
      items.push({ name: f.name, label: labelFor(kind), kind, bytes: f.data });
      const tex = safeDecodeTexture(f.name, f.data);
      if (tex) textures.push({ name: baseName(lastSegment(f.name)).toLowerCase(), texture: tex });
      continue;
    }
    // .ftexs & lain-lain: simpan sebagai fail mentah
    items.push({ name: f.name, label: labelFor(kind), kind, bytes: f.data });
  }

  return { items, textures, fmdlBytes, fmdlName, glbBytes, glbName };
}

function safeDecodeTexture(name, ddsBytes) {
  try {
    const { width, height, data } = decodeDDS(ddsBytes);
    if (!width || !height) return null;
    return textureFromRGBA(data, width, height, name);
  } catch (err) {
    console.warn("DDS decode gagal:", name, err);
    return null;
  }
}

/** Padankan tekstur kepada material FMDL secara usaha terbaik. */
function applyTextures(group, textures) {
  if (!textures.length) return 0;
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  let applied = 0;
  group.traverse((node) => {
    if (!node.isMesh || !node.material) return;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (!mat) continue;
      const mName = norm(mat.name);
      let tex = textures.find((t) => mName && (mName.includes(t.name) || t.name.includes(mName)))?.texture;
      if (!tex && textures.length === 1) tex = textures[0].texture;
      if (tex) {
        mat.map = tex;
        mat.color = new THREE.Color(0xffffff);
        mat.roughness = 0.6;
        mat.needsUpdate = true;
        applied++;
      }
    }
  });
  return applied;
}

/* ============================================================================
   Main pipeline
   ========================================================================== */
async function processBuffer(name, bytes) {
  statusPill.textContent = "Membongkar…";
  bar.hidden = false;
  barFill.style.width = "35%";

  const flat = [];
  if (isZip(bytes)) {
    const entries = await unzip(bytes);
    for (const e of entries) await collect(e.name, e.data, flat);
  } else {
    await collect(name, bytes, flat);
  }

  barFill.style.width = "65%";

  const result = await buildExtract(flat);
  state.items = result.items;
  renderExtractList();
  state.baseName = result.fmdlName ? baseName(lastSegment(result.fmdlName)) : baseName(lastSegment(name));

  const texCount = result.textures.length;
  setText("#st-textures", formatCount(texCount));
  const zipStatus = $("#zip-status");
  if (zipStatus) zipStatus.textContent = `✓ ${state.items.length} fail`;

  barFill.style.width = "85%";

  // Bina model untuk pratonton & eksport
  let built = false;
  if (result.fmdlBytes) {
    try {
      statusPill.textContent = "Membina FMDL…";
      const group = parseFMDL(result.fmdlBytes);
      group.rotation.x = -Math.PI / 2; // Z-up (Fox) → Y-up (three)
      const applied = applyTextures(group, result.textures);
      viewer.setObject(group);
      state.modelObject = group;
      namePill.textContent = lastSegment(result.fmdlName);
      formatPill.textContent = applied ? "FMDL + DDS" : "FMDL";
      built = true;
      toast("Model dibina", `${applied} tekstur dipadankan`, { type: "info" });
    } catch (err) {
      console.warn("FMDL gagal:", err);
      toast("FMDL gagal dihurai", err.message || String(err), { type: "error" });
    }
  }
  if (!built && result.glbBytes) {
    try {
      const file = new File([result.glbBytes], lastSegment(result.glbName), { type: "model/gltf-binary" });
      const info = await viewer.loadFiles([file]);
      state.modelObject = viewer.current;
      namePill.textContent = info.name;
      formatPill.textContent = "GLB";
      built = true;
    } catch (err) {
      toast("GLB gagal dimuat", err.message || String(err), { type: "error" });
    }
  }

  barFill.style.width = "100%";
  setTimeout(() => {
    bar.hidden = true;
    barFill.style.width = "0%";
  }, 500);

  if (!built) {
    statusPill.textContent = "Sedia";
    toast(
      "Tiada model dijumpai",
      "ZIP ini tiada .fmdl atau .glb — fail lain tetap boleh dimuat turun dari senarai ekstrak.",
      { type: "info" }
    );
  } else {
    statusPill.textContent = "Model sedia";
  }

  $("#act-glb").disabled = !built;
  $("#act-shot").disabled = !built;
  $("#act-download-all").disabled = !state.items.length;
}

/* ============================================================================
   Extract list UI
   ========================================================================== */
function renderExtractList() {
  const list = $("#extract-list");
  if (!list) return;
  list.innerHTML = "";
  setText("#extract-count", String(state.items.length));

  if (!state.items.length) {
    const p = document.createElement("p");
    p.className = "note";
    p.setAttribute("style", "color: var(--text-dim); font-size: 12px");
    p.textContent = "Belum ada fail. Lepaskan ZIP untuk mula.";
    list.appendChild(p);
    return;
  }

  state.items.forEach((item) => {
    const row = document.createElement("div");
    row.className = "extract-row";
    const isTex = item.kind === "dds";
    row.innerHTML =
      `<span class="extract-row__kind${isTex ? " is-tex" : ""}">${escapeHtml(item.label.split(" · ")[0])}</span>` +
      `<span class="extract-row__name" title="${escapeHtml(item.name)}">${escapeHtml(item.name)}</span>` +
      `<span class="extract-row__size">${formatBytes(item.bytes.length)}</span>`;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn--ghost btn--sm";
    btn.textContent = "⬇";
    btn.setAttribute("aria-label", `Muat turun ${item.name}`);
    btn.addEventListener("click", () => {
      downloadItem(item);
      toast("Dimuat turun", item.name, { type: "info" });
    });
    row.appendChild(btn);
    list.appendChild(row);
  });
}

/* ============================================================================
   File input / dropzone
   ========================================================================== */
async function handleFiles(files) {
  const file = Array.from(files)[0];
  if (!file) return;
  try {
    overlay.hidden = true;
    const bytes = await readArrayBuffer(file);
    await processBuffer(file.name, bytes);
  } catch (err) {
    overlay.hidden = false;
    statusPill.textContent = "Ralat";
    toast("Gagal memproses", err.message || String(err), { type: "error" });
  }
}

wireDropzone(overlay, input, handleFiles);

$("#act-reopen")?.addEventListener("click", () => {
  overlay.hidden = false;
});

$("#act-clear")?.addEventListener("click", () => {
  state.items = [];
  state.modelObject = null;
  viewer.clear();
  renderExtractList();
  setText("#st-textures", "0");
  setText("#st-meshes", "0");
  setText("#st-verts", "0");
  setText("#st-tris", "0");
  const zipStatus = $("#zip-status");
  if (zipStatus) zipStatus.textContent = "Tiada fail";
  namePill.textContent = "Tiada model";
  formatPill.textContent = "—";
  statusPill.textContent = "Sedia";
  $("#act-glb").disabled = true;
  $("#act-shot").disabled = true;
  $("#act-download-all").disabled = true;
  overlay.hidden = false;
  toast("Dikosongkan", "", { type: "info" });
});

/* ============================================================================
   Export
   ========================================================================== */
$("#act-glb")?.addEventListener("click", async () => {
  if (!state.modelObject) {
    toast("Tiada model", "Bina model dari ZIP dahulu.", { type: "info" });
    return;
  }
  try {
    statusPill.textContent = "Menyediakan GLB…";
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(state.modelObject, { binary: true });
    const name = `${state.baseName || "football73"}.glb`;
    downloadBlob(new Blob([result], { type: "model/gltf-binary" }), name);
    statusPill.textContent = "GLB dimuat turun";
    toast("GLB dimuat turun", name, { type: "info" });
  } catch (err) {
    toast("Eksport gagal", err.message || String(err), { type: "error" });
  }
});

$("#act-shot")?.addEventListener("click", () => {
  try {
    const url = viewer.screenshot(2);
    const a = document.createElement("a");
    a.href = url;
    a.download = `convert-face-${Date.now()}.png`;
    a.click();
    toast("Screenshot disimpan", "PNG 2× resolusi", { type: "info" });
  } catch (err) {
    toast("Screenshot gagal", err.message || String(err), { type: "error" });
  }
});

$("#act-download-all")?.addEventListener("click", () => {
  if (!state.items.length) return;
  state.items.forEach((item, i) => setTimeout(() => downloadItem(item), i * 300));
  toast("Memuat turun", `${state.items.length} fail dihantar`, { type: "info" });
});

const hint = $("#format-warning");
if (hint) hint.textContent = ".ZIP  ·  .CPK  ·  .FMDL  ·  .FTEX  ·  .DDS";

window.addEventListener("load", () => viewer.resize());
