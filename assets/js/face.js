/* ============================================================================
   CRYO·GLASS — Face Football73 Preview controller
   Accepts only GLB / glTF and EFP. Tattoo (PNG, auto-remove background,
   saved to LocalStorage) + GLB export.
   ========================================================================== */

import { ModelViewer, ENV_PRESETS } from "./viewer.js";
import { parseEFP, buildDemoEFP } from "./efp.js";
import {
  TattooStudio,
  TATTOO_LIBRARY,
  svgToTexture,
  pngToTexture,
  loadTattooLibrary,
  saveTattooToLibrary,
  removeTattooFromLibrary,
} from "./tattoo.js";
import {
  initNav,
  initReveal,
  initYear,
  toast,
  wireDropzone,
  formatBytes,
  formatCount,
  formatLabel,
  extOf,
} from "./app.js";

const ALLOWED = ["glb", "gltf", "efp"];

const $ = (sel, root = document) => root.querySelector(sel);

initNav();
initReveal();
initYear();

const viewport = $("#viewport");
const input = $("#file-input");
const overlay = $("#overlay");
const bar = $("#loader-bar");
const barFill = $("#bar-fill");
const statusPill = $("#status-text");
const namePill = $("#model-name");
const formatPill = $("#model-format");

// face-focused default view
const viewer = new ModelViewer(viewport, {
  formatFilter: ALLOWED,
  onStats: renderStats,
  onProgress: (p) => {
    bar.hidden = false;
    barFill.style.width = `${Math.round(p * 100)}%`;
    if (p >= 1) setTimeout(() => (bar.hidden = true), 450);
  },
  onStatus: (s) => {
    statusPill.textContent = s;
  },
});

viewer.camera.fov = 30;
viewer.camera.updateProjectionMatrix();
viewer.setEnvironment("ice");
viewer.setLightingMode("soft");
viewer.setGround(false);
viewer.controls.minPolarAngle = 0;
viewer.controls.maxPolarAngle = Math.PI;

function renderStats(stats) {
  $("#st-verts").textContent = formatCount(stats.vertices || 0);
  $("#st-tris").textContent = formatCount(stats.triangles || 0);
  $("#st-meshes").textContent = formatCount(stats.meshes);
}

function renderFaceMeta(meta, fileSize) {
  if (!meta) {
    $("#meta-variant").textContent = "GLB / glTF";
    $("#meta-verts").textContent = "—";
    $("#meta-tris").textContent = "—";
  } else {
    const variants = {
      "efp-container": "EFP container v1",
      glb: "EFP → GLB payload",
      obj: "EFP → OBJ payload",
    };
    $("#meta-variant").textContent = variants[meta.variant] || meta.variant;
    $("#meta-verts").textContent = meta.vertices ? formatCount(meta.vertices) : "—";
    $("#meta-tris").textContent = meta.triangles ? formatCount(meta.triangles) : "—";
  }
  $("#meta-texture").textContent = meta?.texture || (meta ? "embedded" : "—");
  $("#meta-size").textContent = fileSize ? formatBytes(fileSize) : "—";
}

const baseName = () =>
  (namePill.textContent || "model")
    .replace(/\.[^.]+$/, "")
    .replace(/[^\w\-]+/g, "-")
    .toLowerCase() || "model";

async function handleFiles(files) {
  const file = Array.from(files)[0];
  const ext = extOf(file?.name || "");
  if (!ALLOWED.includes(ext)) {
    overlay.hidden = false;
    toast(
      "Format tidak disokong di halaman ini",
      `.${ext || "?"} — halaman Face hanya menerima .GLB, .glTF dan .EFP.`,
      { type: "error" }
    );
    return;
  }
  try {
    overlay.hidden = true;
    resetEnhancements();
    const info = await viewer.loadFiles(files);
    namePill.textContent = info.name;
    formatPill.textContent = formatLabel(info.name);
    renderFaceMeta(viewer.lastMeta, file.size);
    faceControls.centerOnFace();
    toast("Muka dimuat", `${formatLabel(info.name)} · ${info.name}`, { type: "info" });
  } catch (err) {
    overlay.hidden = false;
    toast("Gagal memuat", err.message || String(err), { type: "error" });
  }
}

wireDropzone(overlay, input, handleFiles);

/* ---------- demo EFP ---------- */
$("#demo-efp")?.addEventListener("click", async () => {
  try {
    overlay.hidden = true;
    resetEnhancements();
    statusPill.textContent = "Menjana demo EFP…";
    const buffer = await buildDemoEFP();
    const result = await parseEFP(buffer);
    viewer.lastMeta = result.meta;
    viewer.setObject(result.object);
    namePill.textContent = result.meta.name;
    formatPill.textContent = "EFP";
    renderFaceMeta(result.meta, buffer.byteLength);
    faceControls.centerOnFace();
    statusPill.textContent = "Sedia";
    toast("Demo EFP dimuat", "Kontena EFP v1 (mesh + tekstur PNG)", { type: "info" });
  } catch (err) {
    overlay.hidden = false;
    toast("Demo gagal", err.message || String(err), { type: "error" });
  }
});

$("#browse-reopen")?.addEventListener("click", () => {
  overlay.hidden = false;
});

/* ---------- controls ---------- */
const envSelect = $("#env-select");
Object.entries(ENV_PRESETS).forEach(([key, p]) => {
  const opt = document.createElement("option");
  opt.value = key;
  opt.textContent = p.label;
  envSelect.appendChild(opt);
});
envSelect.value = "ice";
envSelect.addEventListener("change", () => viewer.setEnvironment(envSelect.value));

function bindRange(sel, fn, initial) {
  const el = $(sel);
  if (!el) return;
  const out = document.querySelector(`[data-out="${el.id}"]`);
  el.value = initial;
  if (out) out.textContent = Number(initial).toFixed(2);
  el.addEventListener("input", () => {
    fn(Number(el.value));
    if (out) out.textContent = Number(el.value).toFixed(2);
  });
}

const faceControls = {
  centerOnFace() {
    viewer.frameObject(1.9);
    // aim slightly above centre so the head reads as a portrait
    const c = viewer.modelCenter.clone();
    c.y += viewer.modelSize.y * 0.12;
    // pull to a near-frontal portrait angle (the face looks toward +Z)
    const dist = viewer.camera.position.distanceTo(viewer.controls.target);
    const dir = { x: 0.3, y: 0.16, z: 1 };
    const len = Math.hypot(dir.x, dir.y, dir.z);
    viewer.camera.position.set(
      c.x + (dir.x / len) * dist,
      c.y + (dir.y / len) * dist,
      c.z + (dir.z / len) * dist
    );
    viewer.controls.target.copy(c);
    viewer.controls.update();
  },
};

function initSeg(name, onPick, initial) {
  const group = document.querySelector(`[data-seg="${name}"]`);
  if (!group) return;
  const buttons = [...group.querySelectorAll("button")];
  const set = (v) => buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === v)));
  buttons.forEach((b) =>
    b.addEventListener("click", () => {
      set(b.dataset.value);
      onPick(b.dataset.value);
    })
  );
  set(initial);
}

initSeg("lighting", (v) => viewer.setLightingMode(v), "soft");
initSeg("lens", (v) => {
  viewer.camera.fov = Number(v);
  viewer.camera.updateProjectionMatrix();
}, "30");

bindRange("#exposure", (v) => viewer.setExposure(v), 1.12);
bindRange("#env-intensity", (v) => viewer.setEnvIntensity(v), 1.2);
bindRange("#spin", (v) => {
  viewer.controls.autoRotateSpeed = v;
}, 1.1);

function bindToggle(sel, fn) {
  const el = $(sel);
  if (!el) return;
  const on0 = el.dataset.initial === "true";
  el.setAttribute("aria-pressed", String(on0));
  fn(on0);
  el.addEventListener("click", () => {
    const on = el.getAttribute("aria-pressed") !== "true";
    el.setAttribute("aria-pressed", String(on));
    fn(on);
  });
}

bindToggle("#t-auto", (on) => viewer.setAutoRotate(on));
bindToggle("#t-wire", (on) => viewer.applyWireframe(on));
bindToggle("#t-grid", (on) => viewer.setGrid(on));
bindToggle("#t-bloom", (on) => viewer.setBloom(on));

$("#act-shot")?.addEventListener("click", () => {
  try {
    const url = viewer.screenshot(2);
    const a = document.createElement("a");
    a.href = url;
    a.download = `football73-face-${Date.now()}.png`;
    a.click();
    toast("Screenshot disimpan", "PNG 2× resolusi", { type: "info" });
  } catch (err) {
    toast("Screenshot gagal", err.message || String(err), { type: "error" });
  }
});

$("#act-glb")?.addEventListener("click", async () => {
  if (!viewer.hasModel) {
    toast("Tiada model", "Muat muka dahulu sebelum muat turun GLB.", { type: "info" });
    return;
  }
  try {
    const name = await viewer.exportGLB({ filename: `${baseName()}-football73` });
    toast("GLB dimuat turun", name, { type: "info" });
  } catch (err) {
    toast("Eksport gagal", err.message || String(err), { type: "error" });
  }
});

$("#act-reset")?.addEventListener("click", () => {
  faceControls.centerOnFace();
  toast("Pandangan direset", "", { type: "info" });
});

/* format hint */
const hint = $("#format-warning");
if (hint) hint.textContent = ".GLB  ·  .GLTF  ·  .EFP";

window.addEventListener("load", () => viewer.resize());

/* ============================================================================
   Tattoo Studio — letak tattoo sebenar pada muka (DecalGeometry)
   Import PNG sahaja · buang latar belakang automatik · koleksi LocalStorage
   ========================================================================== */
const studio = new TattooStudio(viewer);

const tattooHint = $("#tattoo-hint");
const tattooGrid = $("#tattoo-grid");
const customGrid = $("#tattoo-custom");

function updateHint(text, live = false) {
  if (!tattooHint) return;
  if (text) tattooHint.innerHTML = text;
  tattooHint.classList.toggle("is-live", !!live);
}

function updateTattooCount() {
  const el = $("#tattoo-count");
  if (el) el.textContent = String(studio.count);
}

function setActiveSwatch(id) {
  document
    .querySelectorAll("#tattoo-grid .tattoo-swatch, #tattoo-custom .tattoo-swatch")
    .forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === id)));
}

async function selectDesign(design) {
  try {
    const tex = await svgToTexture(design.svg);
    studio.setTexture(tex, false);
    setActiveSwatch(design.id);
    updateHint(`"<strong>${design.label}</strong>" dipilih — klik pada muka untuk meletakkan.`, true);
  } catch (err) {
    toast("Reka bentuk gagal", err.message || String(err), { type: "error" });
  }
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Imej tidak sah."));
    img.src = src;
  });
}

async function selectCustom(entry) {
  try {
    const tex = await pngToTexture(await loadImage(entry.data));
    studio.setTexture(tex, true); // imej tersuai: kekalkan warna asal
    setActiveSwatch(entry.id);
    updateHint(`"<strong>${entry.label}</strong>" dipilih — klik pada muka untuk meletakkan.`, true);
  } catch (err) {
    toast("Gagal memuat imej", err.message || String(err), { type: "error" });
  }
}

// bina grid swatch terbina dalam
TATTOO_LIBRARY.forEach((design) => {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "tattoo-swatch";
  b.dataset.id = design.id;
  b.title = design.label;
  b.setAttribute("aria-label", design.label);
  b.setAttribute("aria-pressed", "false");
  b.innerHTML = design.svg;
  b.addEventListener("click", () => selectDesign(design));
  tattooGrid?.appendChild(b);
});

// grid koleksi tersuai (LocalStorage)
function renderCustomLibrary() {
  if (!customGrid) return;
  const list = loadTattooLibrary();
  customGrid.innerHTML = "";
  if (!list.length) {
    const empty = document.createElement("p");
    empty.className = "note";
    empty.style.cssText = "color: var(--text-dim); font-size: 12px; margin: 4px 0";
    empty.textContent = "Belum ada koleksi — import PNG untuk disimpan automatik.";
    customGrid.appendChild(empty);
    return;
  }
  list.forEach((entry) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tattoo-swatch tattoo-swatch--img";
    b.dataset.id = entry.id;
    b.title = entry.label;
    b.setAttribute("aria-label", entry.label);
    b.setAttribute("aria-pressed", "false");
    const img = document.createElement("img");
    img.src = entry.data;
    img.alt = entry.label;
    b.appendChild(img);
    const del = document.createElement("span");
    del.className = "tattoo-swatch__del";
    del.setAttribute("role", "button");
    del.setAttribute("aria-label", `Buang ${entry.label}`);
    del.textContent = "×";
    del.addEventListener("click", (ev) => {
      ev.stopPropagation();
      removeTattooFromLibrary(entry.id);
      renderCustomLibrary();
      toast("Dibuang dari koleksi", entry.label, { type: "info" });
    });
    b.appendChild(del);
    b.addEventListener("click", () => selectCustom(entry));
    customGrid.appendChild(b);
  });
}
renderCustomLibrary();

// pilih reka bentuk pertama sebagai lalai
if (TATTOO_LIBRARY.length) selectDesign(TATTOO_LIBRARY[0]);

// letak tattoo: klik (tanpa seret) pada muka
let pointerStart = null;
const canvas = viewer.renderer.domElement;
canvas.addEventListener("pointerdown", (e) => {
  pointerStart = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener("pointerup", (e) => {
  if (!pointerStart) return;
  const moved = Math.hypot(e.clientX - pointerStart.x, e.clientY - pointerStart.y);
  pointerStart = null;
  if (moved > 6) return; // seretan = putar kamera
  if (!viewer.hasModel) return;
  if (!studio.texture) {
    toast("Pilih reka bentuk tattoo", "Klik salah satu corak di panel Tattoo Studio.", { type: "info" });
    return;
  }
  const hit = viewer.pick(e.clientX, e.clientY);
  if (!hit) {
    toast("Tiada permukaan", "Klik terus pada muka model.", { type: "info" });
    return;
  }
  if (studio.place(hit.point, hit.normal, hit.mesh)) {
    updateTattooCount();
    updateHint("Tattoo diletakkan. Klik di tempat lain untuk menambah lagi.", true);
  }
});

bindRange("#tattoo-size", (v) => studio.setSize(v), 0.34);
bindRange("#tattoo-rot", (v) => studio.setRotation(v), 0);
bindRange("#tattoo-opacity", (v) => studio.setOpacity(v), 0.92);

$("#tattoo-ink")?.addEventListener("input", (e) => studio.setInk(e.target.value));

$("#tattoo-upload")?.addEventListener("click", () => $("#tattoo-file")?.click());

/** Baca PNG → dataURL kecil (256px) untuk disimpan dalam LocalStorage. */
async function fileToStoredDataURL(file, max = 256) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d").drawImage(bitmap, 0, 0, w, h);
  bitmap.close?.();
  return c.toDataURL("image/png");
}

$("#tattoo-file")?.addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = "";
  if (!file) return;
  if (file.type !== "image/png" && !/\.png$/i.test(file.name)) {
    toast("Hanya PNG", "Sistem tattoo menerima fail .PNG sahaja.", { type: "error" });
    return;
  }
  try {
    const tex = await pngToTexture(file); // buang latar belakang automatik
    studio.setTexture(tex, true); // kekalkan warna asal
    const entry = {
      id: `png-${Date.now().toString(36)}`,
      label: file.name.replace(/\.[^.]+$/, "").slice(0, 24) || "Tattoo",
      data: await fileToStoredDataURL(file),
      ownColors: true,
    };
    const saved = saveTattooToLibrary(entry);
    renderCustomLibrary();
    setActiveSwatch(entry.id);
    updateHint(
      saved
        ? `PNG "<strong>${entry.label}</strong>" sedia (latar dibuang, disimpan). Klik pada muka untuk meletakkan.`
        : `PNG "<strong>${entry.label}</strong>" sedia (storan penuh). Klik pada muka untuk meletakkan.`,
      true
    );
    toast(saved ? "PNG diimport & disimpan" : "PNG diimport", file.name, { type: "info" });
  } catch (err) {
    toast("Gagal memuat imej", err.message || String(err), { type: "error" });
  }
});

$("#tattoo-undo")?.addEventListener("click", () => {
  if (studio.undo()) {
    updateTattooCount();
    toast("Tattoo terakhir dibuang", "", { type: "info" });
  }
});
$("#tattoo-clear")?.addEventListener("click", () => {
  studio.clear();
  updateTattooCount();
  toast("Semua tattoo dipadam", "", { type: "info" });
});

function resetEnhancements() {
  studio.clear();
  updateTattooCount();
}
