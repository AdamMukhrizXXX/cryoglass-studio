/* ============================================================================
   CRYO·GLASS — Studio page controller
   ========================================================================== */

import { ModelViewer, ENV_PRESETS } from "./viewer.js";
import {
  initNav,
  initReveal,
  initYear,
  toast,
  wireDropzone,
  formatCount,
  formatLabel,
} from "./app.js";
import { buildCryoOrb, buildCrystal } from "./demo.js";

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
const warning = $("#format-warning");

const viewer = new ModelViewer(viewport, {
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

/* ---------- stats ---------- */
function renderStats(stats) {
  $("#st-meshes").textContent = formatCount(stats.meshes);
  $("#st-verts").textContent = formatCount(stats.vertices);
  $("#st-tris").textContent = formatCount(stats.triangles);
  $("#st-mats").textContent = formatCount(stats.materials);
  $("#st-anim").textContent = formatCount(stats.animations);
  const s = stats.size;
  $("#st-size").textContent = `${s.x.toFixed(2)} × ${s.y.toFixed(2)} × ${s.z.toFixed(2)}`;
}

/* ---------- loading ---------- */
async function handleFiles(files) {
  try {
    overlay.hidden = true;
    const info = await viewer.loadFiles(files);
    namePill.textContent = info.name;
    formatPill.textContent = formatLabel(info.name);
    toast("Model dimuat", `${formatLabel(info.name)} · ${info.name}`, { type: "info" });
  } catch (err) {
    overlay.hidden = false;
    toast("Gagal memuat model", err.message || String(err), { type: "error" });
  }
}

wireDropzone(overlay, input, handleFiles);

/* ---------- demo models ---------- */
function loadDemo(builder) {
  const obj = builder();
  viewer.setObject(obj);
  viewer.setCameraPreset("iso");
  namePill.textContent = obj.name;
  formatPill.textContent = "DEMO";
  overlay.hidden = true;
  toast("Demo dimuat", obj.name, { type: "info" });
}
$("#demo-orb")?.addEventListener("click", () => loadDemo(buildCryoOrb));
$("#demo-crystal")?.addEventListener("click", () => loadDemo(buildCrystal));
$("#browse-reopen")?.addEventListener("click", () => {
  overlay.hidden = false;
});

/* ---------- URL load ---------- */
$("#url-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const url = $("#url-input").value.trim();
  if (!url) return;
  try {
    overlay.hidden = true;
    const info = await viewer.loadURL(url);
    namePill.textContent = info.name;
    formatPill.textContent = formatLabel(info.name);
    toast("Model dimuat", info.name, { type: "info" });
  } catch (err) {
    overlay.hidden = false;
    toast("Gagal memuat URL", err.message || String(err), { type: "error" });
  }
});

/* ---------- control panel ---------- */
function initEnvSelect() {
  const sel = $("#env-select");
  if (!sel) return;
  Object.entries(ENV_PRESETS).forEach(([key, p]) => {
    const opt = document.createElement("option");
    opt.value = key;
    opt.textContent = p.label;
    sel.appendChild(opt);
  });
  sel.value = viewer._envPreset;
  sel.addEventListener("change", () => viewer.setEnvironment(sel.value));
}

function initSeg(name, onPick, initial) {
  const group = document.querySelector(`[data-seg="${name}"]`);
  if (!group) return;
  const buttons = [...group.querySelectorAll("button")];
  const set = (value) => {
    buttons.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.value === value)));
  };
  buttons.forEach((b) =>
    b.addEventListener("click", () => {
      set(b.dataset.value);
      onPick(b.dataset.value);
    })
  );
  set(initial);
}

initEnvSelect();

initSeg("lighting", (v) => viewer.setLightingMode(v), "standard");
initSeg("camera", (v) => viewer.setCameraPreset(v), "iso");
initSeg("background", (v) => {
  viewport.dataset.bg = v;
}, "aurora");

/* range sliders */
bindRange("#exposure", (v) => viewer.setExposure(v), 1.02);
bindRange("#env-intensity", (v) => viewer.setEnvIntensity(v), 1.05);
bindRange("#bloom", (v) => viewer.setPostStrength(v), 0.26);

function bindRange(sel, fn, initial) {
  const el = $(sel);
  if (!el) return;
  const out = document.querySelector(`[data-out="${el.id}"]`);
  const apply = (v) => {
    if (out) out.textContent = Number(v).toFixed(2);
  };
  el.value = initial;
  apply(initial);
  el.addEventListener("input", () => {
    fn(Number(el.value));
    apply(el.value);
  });
}

/* toggles */
bindToggle("#t-auto", (on) => viewer.setAutoRotate(on));
bindToggle("#t-grid", (on) => viewer.setGrid(on));
bindToggle("#t-ground", (on) => viewer.setGround(on));
bindToggle("#t-wire", (on) => viewer.applyWireframe(on));
bindToggle("#t-bloom", (on) => viewer.setBloom(on));

function bindToggle(sel, fn) {
  const el = $(sel);
  if (!el) return;
  el.setAttribute("aria-pressed", String(el.dataset.initial === "true"));
  fn(el.dataset.initial === "true");
  el.addEventListener("click", () => {
    const on = el.getAttribute("aria-pressed") !== "true";
    el.setAttribute("aria-pressed", String(on));
    fn(on);
  });
}

/* actions */
$("#act-shot")?.addEventListener("click", () => {
  try {
    const url = viewer.screenshot(2);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cryo-studio-${Date.now()}.png`;
    a.click();
    toast("Screenshot disimpan", "PNG 2× resolusi", { type: "info" });
  } catch (err) {
    toast("Screenshot gagal", err.message || String(err), { type: "error" });
  }
});

const baseName = () =>
  (namePill.textContent || "model")
    .replace(/\.[^.]+$/, "")
    .replace(/[^\w\-]+/g, "-")
    .toLowerCase() || "model";

$("#act-glb")?.addEventListener("click", async () => {
  if (!viewer.hasModel) {
    toast("Tiada model", "Muat model dahulu sebelum muat turun GLB.", { type: "info" });
    return;
  }
  try {
    const name = await viewer.exportGLB({ filename: baseName() });
    toast("GLB dimuat turun", name, { type: "info" });
  } catch (err) {
    toast("Eksport gagal", err.message || String(err), { type: "error" });
  }
});

$("#act-reset")?.addEventListener("click", () => {
  viewer.frameObject();
  viewer.setCameraPreset("iso");
  toast("Pandangan direset", "", { type: "info" });
});

$("#act-fullscreen")?.addEventListener("click", () => {
  const el = viewport;
  if (document.fullscreenElement) document.exitFullscreen();
  else el.requestFullscreen?.();
});

/* ---------- format hint ---------- */
const ALLOWED = ["glb", "gltf", "obj", "fbx", "stl", "ply", "usdz", "usd", "vrm"];
if (warning) warning.textContent = ALLOWED.map((e) => "." + e.toUpperCase()).join("  ·  ");

/* keep the renderer sized when the panel scrolls on mobile */
window.addEventListener("load", () => viewer.resize());
