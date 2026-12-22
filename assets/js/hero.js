/* ============================================================================
   CRYO·GLASS — landing hero mini-viewer
   ========================================================================== */

import { ModelViewer } from "./viewer.js";
import { buildCryoOrb } from "./demo.js";
import { initNav, initReveal, initYear, toast, reduceMotion } from "./app.js";

initNav();
initReveal();
initYear();

const stage = document.getElementById("hero-stage");
if (stage) {
  const viewer = new ModelViewer(stage, {
    onStatus: () => {},
  });
  viewer.setEnvironment("cryo");
  viewer.setGround(false);
  viewer.setGrid(false);
  viewer.setBloom(true);
  viewer.setLightingMode("bright");
  viewer.controls.autoRotate = !reduceMotion();
  viewer.controls.autoRotateSpeed = 0.9;
  viewer.controls.enableZoom = false;
  viewer.setObject(buildCryoOrb());
  viewer.setCameraPreset("iso");

  // gentle interactive tilt on pointer move
  let raf = 0;
  stage.addEventListener("pointermove", (e) => {
    if (reduceMotion()) return;
    const r = stage.getBoundingClientRect();
    const dx = (e.clientX - r.left) / r.width - 0.5;
    const dy = (e.clientY - r.top) / r.height - 0.5;
    viewer.camera.position.x += dx * 0.006;
    viewer.camera.position.y += -dy * 0.006;
    if (!raf) raf = requestAnimationFrame(() => (raf = 0));
  });
}

/* demo button on the landing page */
document.getElementById("hero-demo")?.addEventListener("click", () => {
  toast("Studio sedia", "Buka halaman Studio untuk memuat model anda sendiri.", { type: "info" });
});
