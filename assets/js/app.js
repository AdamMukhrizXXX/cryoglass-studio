/* ============================================================================
   CRYO·GLASS — shared UI helpers
   ========================================================================== */

/* ---------- Toasts ---------- */
let toastStack = null;

function ensureToastStack() {
  if (!toastStack) {
    toastStack = document.createElement("div");
    toastStack.className = "toast-stack";
    toastStack.setAttribute("role", "status");
    toastStack.setAttribute("aria-live", "polite");
    document.body.appendChild(toastStack);
  }
  return toastStack;
}

/**
 * Show a glass toast.
 * @param {string} title
 * @param {string} [message]
 * @param {{ type?: "info"|"error", duration?: number }} [opts]
 */
export function toast(title, message = "", opts = {}) {
  const { type = "info", duration = 4200 } = opts;
  const stack = ensureToastStack();
  const el = document.createElement("div");
  el.className = `toast glass--strong${type === "error" ? " toast--error" : ""}`;
  const dot = document.createElement("span");
  dot.className = "toast__dot";
  dot.setAttribute("aria-hidden", "true");
  const body = document.createElement("div");
  const t = document.createElement("p");
  t.className = "toast__title";
  t.textContent = title;
  body.appendChild(t);
  if (message) {
    const m = document.createElement("p");
    m.className = "toast__msg";
    m.textContent = message;
    body.appendChild(m);
  }
  el.append(dot, body);
  stack.appendChild(el);

  const remove = () => {
    el.classList.add("is-out");
    el.addEventListener("animationend", () => el.remove(), { once: true });
    setTimeout(() => el.remove(), 500);
  };
  const timer = setTimeout(remove, duration);
  el.addEventListener("click", () => {
    clearTimeout(timer);
    remove();
  });
  return el;
}

/* ---------- Navigation ---------- */
export function initNav() {
  const toggle = document.querySelector("[data-nav-toggle]");
  const links = document.querySelector("[data-nav-links]");
  if (toggle && links) {
    toggle.addEventListener("click", () => {
      const open = links.classList.toggle("is-open");
      toggle.setAttribute("aria-expanded", String(open));
    });
    links.addEventListener("click", (e) => {
      if (e.target.closest("a")) {
        links.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
    document.addEventListener("click", (e) => {
      if (!links.contains(e.target) && !toggle.contains(e.target)) {
        links.classList.remove("is-open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  // mark active page
  const path = location.pathname.split("/").pop() || "index.html";
  document.querySelectorAll("[data-nav-link]").forEach((a) => {
    const href = a.getAttribute("href");
    if (href === path || (path === "" && href === "index.html")) {
      a.setAttribute("aria-current", "page");
    }
  });
}

/* ---------- Reveal on scroll ---------- */
export function initReveal(root = document) {
  const els = root.querySelectorAll(".reveal");
  if (!("IntersectionObserver" in window)) {
    els.forEach((el) => el.classList.add("is-visible"));
    return;
  }
  const io = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add("is-visible");
          io.unobserve(entry.target);
        }
      });
    },
    { threshold: 0.12, rootMargin: "0px 0px -8% 0px" }
  );
  els.forEach((el) => io.observe(el));
}

/* ---------- Format helpers ---------- */
export const FORMATS = {
  glb: { label: "GLB", kind: "gltf", accent: "hot" },
  gltf: { label: "glTF", kind: "gltf", accent: "hot" },
  obj: { label: "OBJ", kind: "obj" },
  fbx: { label: "FBX", kind: "fbx" },
  stl: { label: "STL", kind: "stl" },
  ply: { label: "PLY", kind: "ply" },
  usdz: { label: "USDZ", kind: "usd" },
  usd: { label: "USD", kind: "usd" },
  efp: { label: "EFP", kind: "efp", accent: "gold" },
  vrm: { label: "VRM", kind: "gltf" },
};

export function extOf(name = "") {
  const m = String(name).toLowerCase().match(/\.([a-z0-9]+)(?:\?.*)?$/);
  return m ? m[1] : "";
}

export function formatLabel(name) {
  const ext = extOf(name);
  return FORMATS[ext]?.label || (ext ? ext.toUpperCase() : "—");
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, i);
  return `${value >= 10 || i === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[i]}`;
}

export function formatCount(n) {
  if (!Number.isFinite(n)) return "—";
  return new Intl.NumberFormat("en-US").format(n);
}

export function escapeHtml(str = "") {
  return String(str).replace(/[&<>"']/g, (c) => {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}

/**
 * Wire a dropzone + hidden file input.
 * @param {HTMLElement} zone
 * @param {HTMLInputElement} input
 * @param {(files: FileList) => void} onFiles
 */
export function wireDropzone(zone, input, onFiles) {
  const openPicker = () => input.click();
  zone.addEventListener("click", (e) => {
    if (e.target.closest("button, a, input")) return;
    openPicker();
  });
  zone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openPicker();
    }
  });
  { const btn = zone.querySelector("[data-pick]"); if (btn) btn.addEventListener("click", openPicker); }

  ["dragenter", "dragover"].forEach((ev) =>
    zone.addEventListener(ev, (e) => {
      e.preventDefault();
      zone.classList.add("is-over");
    })
  );
  ["dragleave", "drop"].forEach((ev) =>
    zone.addEventListener(ev, (e) => {
      e.preventDefault();
      if (ev === "dragleave" && zone.contains(e.relatedTarget)) return;
      zone.classList.remove("is-over");
    })
  );
  zone.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) onFiles(e.dataTransfer.files);
  });
  input.addEventListener("change", () => {
    if (input.files?.length) onFiles(input.files);
    input.value = "";
  });

  // also allow dropping anywhere on the viewport
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => {
    if (e.target.closest("[data-drop]")) return;
    e.preventDefault();
    if (e.dataTransfer?.files?.length) onFiles(e.dataTransfer.files);
  });
}

/* ---------- Misc ---------- */
export const reduceMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function initYear() {
  document.querySelectorAll("[data-year]").forEach((el) => {
    el.textContent = String(new Date().getFullYear());
  });
}
