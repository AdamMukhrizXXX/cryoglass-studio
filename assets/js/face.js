/* ============================================================================
   CRYO·GLASS — eFootball Face Preview controller
   Accepts only GLB / glTF and EFP.
   ========================================================================== */

import { ModelViewer, ENV_PRESETS } from "./viewer.js";
import { parseEFP, buildDemoEFP } from "./efp.js";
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
    a.download = `efootball-face-${Date.now()}.png`;
    a.click();
    toast("Screenshot disimpan", "PNG 2× resolusi", { type: "info" });
  } catch (err) {
    toast("Screenshot gagal", err.message || String(err), { type: "error" });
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
