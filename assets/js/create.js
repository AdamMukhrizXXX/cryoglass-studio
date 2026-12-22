/* ============================================================================
   CRYO·GLASS — Create Face Football73
   4-angle face capture guide + RealityScan → Mixamo → GLB preview pipeline.
   ========================================================================== */

import { ModelViewer } from "./viewer.js";
import {
  initNav,
  initReveal,
  initYear,
  toast,
  wireDropzone,
  formatLabel,
  formatCount,
  extOf,
} from "./app.js";

const ALLOWED = ["glb", "gltf"];
const $ = (sel, root = document) => root.querySelector(sel);

initNav();
initReveal();
initYear();

/* ============================================================================
   GLB preview viewer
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

viewer.setEnvironment("studio");
viewer.setLightingMode("standard");

function renderStats(stats) {
  const v = $("#st-verts");
  const t = $("#st-tris");
  const m = $("#st-meshes");
  if (v) v.textContent = formatCount(stats.vertices || 0);
  if (t) t.textContent = formatCount(stats.triangles || 0);
  if (m) m.textContent = formatCount(stats.meshes);
}

async function handleFiles(files) {
  const file = Array.from(files).find((f) => ALLOWED.includes(extOf(f.name)));
  if (!file) {
    overlay.hidden = false;
    toast("Format tidak disokong", "Halaman Create menerima .GLB / .glTF sahaja.", { type: "error" });
    return;
  }
  try {
    overlay.hidden = true;
    const info = await viewer.loadFiles([file]);
    namePill.textContent = info.name;
    formatPill.textContent = formatLabel(info.name);
    viewer.setCameraPreset("front");
    toast("Model dimuat", info.name, { type: "info" });
  } catch (err) {
    overlay.hidden = false;
    toast("Gagal memuat", err.message || String(err), { type: "error" });
  }
}

wireDropzone(overlay, input, handleFiles);

$("#browse-reopen")?.addEventListener("click", () => {
  overlay.hidden = false;
});

const baseName = () =>
  (namePill.textContent || "model")
    .replace(/\.[^.]+$/, "")
    .replace(/[^\w\-]+/g, "-")
    .toLowerCase() || "model";

$("#act-glb")?.addEventListener("click", async () => {
  if (!viewer.hasModel) {
    toast("Tiada model", "Muat GLB dahulu sebelum muat turun.", { type: "info" });
    return;
  }
  try {
    const name = await viewer.exportGLB({ filename: `${baseName()}-football73` });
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
    a.download = `create-face-${Date.now()}.png`;
    a.click();
    toast("Screenshot disimpan", "PNG 2× resolusi", { type: "info" });
  } catch (err) {
    toast("Screenshot gagal", err.message || String(err), { type: "error" });
  }
});

/* format hint */
const hint = $("#format-warning");
if (hint) hint.textContent = ".GLB  ·  .GLTF";

window.addEventListener("load", () => viewer.resize());

/* ============================================================================
   4-angle capture slots
   ========================================================================== */
const SLOTS = [
  { key: "front", label: "Depan", angle: "0°", hint: "Mata ke kamera" },
  { key: "left", label: "Kiri 35°", angle: "−35°", hint: "Pusing ke kiri" },
  { key: "right", label: "Kanan 35°", angle: "+35°", hint: "Pusing ke kanan" },
  { key: "back", label: "Belakang", angle: "180°", hint: "Belakang kepala" },
];

const slotGrid = $("#slot-grid");
const slotState = {}; // key → { file, url }

const slotInput = document.createElement("input");
slotInput.type = "file";
slotInput.accept = "image/png,image/jpeg,.png,.jpg,.jpeg";
slotInput.className = "visually-hidden";
document.body.appendChild(slotInput);
let activeSlot = null;

function slotEl(key) {
  return slotGrid?.querySelector(`.slot[data-key="${key}"]`);
}

function renderSlot(slot) {
  const el = slotEl(slot.key);
  if (!el) return;
  const state = slotState[slot.key];
  el.innerHTML = "";
  el.classList.toggle("is-filled", !!state);

  const badge = document.createElement("span");
  badge.className = "slot__badge";
  badge.textContent = slot.angle;
  el.appendChild(badge);

  if (state) {
    const img = document.createElement("img");
    img.src = state.url;
    img.alt = slot.label;
    el.appendChild(img);

    const label = document.createElement("span");
    label.className = "slot__label";
    label.textContent = slot.label;
    el.appendChild(label);

    const clear = document.createElement("span");
    clear.className = "slot__clear";
    clear.setAttribute("role", "button");
    clear.setAttribute("aria-label", `Buang ${slot.label}`);
    clear.textContent = "×";
    clear.addEventListener("click", (e) => {
      e.stopPropagation();
      if (slotState[slot.key]?.url) URL.revokeObjectURL(slotState[slot.key].url);
      delete slotState[slot.key];
      renderSlot(slot);
      updateSlotStatus();
    });
    el.appendChild(clear);
  } else {
    const label = document.createElement("span");
    label.className = "slot__label";
    label.textContent = slot.label;
    el.appendChild(label);

    const hintEl = document.createElement("span");
    hintEl.className = "slot__hint";
    hintEl.textContent = slot.hint;
    el.appendChild(hintEl);
  }
}

SLOTS.forEach((slot) => {
  const el = document.createElement("button");
  el.type = "button";
  el.className = "slot";
  el.dataset.key = slot.key;
  el.setAttribute("aria-label", `${slot.label} (${slot.angle})`);
  el.addEventListener("click", () => {
    activeSlot = slot.key;
    slotInput.click();
  });
  slotGrid?.appendChild(el);
  renderSlot(slot);
});

slotInput.addEventListener("change", () => {
  const file = slotInput.files?.[0];
  slotInput.value = "";
  if (!file || !activeSlot) return;
  if (!/^image\/(png|jpe?g)$/i.test(file.type) && !/\.(png|jpe?g)$/i.test(file.name)) {
    toast("Format tidak disokong", "Gunakan gambar .PNG atau .JPG.", { type: "error" });
    return;
  }
  if (slotState[activeSlot]?.url) URL.revokeObjectURL(slotState[activeSlot].url);
  slotState[activeSlot] = { file, url: URL.createObjectURL(file) };
  const slot = SLOTS.find((s) => s.key === activeSlot);
  renderSlot(slot);
  updateSlotStatus();
  toast("Gambar ditetapkan", `${slot.label} · ${file.name}`, { type: "info" });
});

function updateSlotStatus() {
  const n = Object.keys(slotState).length;
  const count = $("#slot-count");
  const fill = $("#slot-bar-fill");
  if (count) count.textContent = `${n} / ${SLOTS.length}`;
  if (fill) fill.style.width = `${(n / SLOTS.length) * 100}%`;
}
updateSlotStatus();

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

$("#act-download-all")?.addEventListener("click", () => {
  const filled = SLOTS.filter((s) => slotState[s.key]);
  if (!filled.length) {
    toast("Tiada gambar", "Muat naik sekurang-kurangnya satu gambar dahulu.", { type: "info" });
    return;
  }
  filled.forEach((s, i) => {
    const { file } = slotState[s.key];
    const ext = extOf(file.name) || "png";
    setTimeout(() => downloadBlob(file, `face-${s.key}.${ext}`), i * 350);
  });
  toast("Memuat turun gambar", `${filled.length} gambar dihantar ke muat turun.`, { type: "info" });
});

$("#act-clear-slots")?.addEventListener("click", () => {
  SLOTS.forEach((slot) => {
    if (slotState[slot.key]?.url) URL.revokeObjectURL(slotState[slot.key].url);
    delete slotState[slot.key];
    renderSlot(slot);
  });
  updateSlotStatus();
  toast("Slot dikosongkan", "", { type: "info" });
});
