/* ============================================================================
   CRYO·GLASS — Sistem Dinamik Muka (khas halaman Face)
   ----------------------------------------------------------------------------
   Blink (kelip mata), Mouth (mulut bercakap) dan Head (kepala bergerak) seperti
   "talking face" Prosopo.

   Dua mod, dipilih automatik:
     • morph  — model GLB/glTF mempunyai morph target (shape key) bernama
                blink / jawOpen / mouthOpen … → dipandu terus (paling tepat).
     • rig    — model tanpa morph target (cth. mesh eFootball statik) → dilekap
                rig prosedural (kelopak mata + rongga mulut) yang mengikut
                lengkung permukaan muka.

   Head motion berfungsi untuk semua model (putaran halus pada pangsi model).
   ========================================================================== */

import * as THREE from "three";

const BLINK_RE = /(blink|eye[_ ]?close|eye[_ ]?shut|eyelid|wink)/i;
const MOUTH_RE = /(jaw|mouth|viseme|lip|phoneme)/i;

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = (t) => t * t * (3 - 2 * t);

/* ---------- tekstur kelopak mata (alpha lembut) ---------- */
function lidTexture() {
  const W = 64;
  const H = 128;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.72, "rgba(255,255,255,1)");
  g.addColorStop(0.9, "rgba(255,255,255,0.55)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // garis lipatan (creasemargin) di bahagian bawah
  ctx.fillStyle = "rgba(120,86,70,0.5)";
  ctx.fillRect(0, H - 12, W, 5);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/* ---------- warna kulit purata daripada tekstur model ---------- */
function sampleSkinColor(material) {
  const fallback = (material?.color?.clone?.() || new THREE.Color(0xd9b49a)).clone();
  const map = material?.map;
  const img = map?.image;
  if (!img || !img.width) return fallback;
  try {
    const S = 32;
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const ctx = c.getContext("2d");
    ctx.drawImage(img, 0, 0, S, S);
    const data = ctx.getImageData(0, 0, S, S).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 40) continue;
      const lum = (0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2]) / 255;
      if (lum < 0.3 || lum > 0.97) continue; // buang kawasan gelap / terlalu cerah
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      n += 1;
    }
    if (!n) return fallback;
    return new THREE.Color(`rgb(${(r / n) | 0},${(g / n) | 0},${(b / n) | 0})`);
  } catch {
    return fallback;
  }
}

/* ---------- Rig ---------- */
export class FaceRig {
  constructor(viewer) {
    this.viewer = viewer;
    this.model = null;
    this.headTarget = null;
    this.mode = "none";
    this.morphBlink = [];
    this.morphMouth = [];
    this.parts = [];
    this.textures = [];
    this.hasBlink = false;
    this.hasMouth = false;

    // keadaan
    this.dynamic = true;
    this.blinkOn = true;
    this.mouthOn = true;
    this.headOn = true;
    this.speed = 1;
    this.headIntensity = 1;
    this.mouthAmp = 0.85;

    this._t = 0;
    this._last = 0;
    this._blinkNext = rand(1.6, 3.4);
    this._blinkAnim = -1;
    this._blinkAmount = 0;
    this._mouth = 0;
    this._baseRot = new THREE.Euler();
    this._raycaster = new THREE.Raycaster();
  }

  /* ----- lampiran pada model ----- */
  attach(model) {
    this.detach();
    this.model = model;
    this.headTarget = this.viewer.current || model;
    this._baseRot.copy(this.headTarget.rotation);

    // 1. kumpul morph target
    const blink = [];
    const mouth = [];
    model.traverse((o) => {
      const dict = o.morphTargetDictionary;
      if (!dict || !o.morphTargetInfluences) return;
      for (const [name, idx] of Object.entries(dict)) {
        if (BLINK_RE.test(name)) blink.push({ mesh: o, idx });
        else if (MOUTH_RE.test(name)) mouth.push({ mesh: o, idx });
      }
    });
    this.morphBlink = blink;
    this.morphMouth = mouth;

    // 2. rig prosedural untuk saluran yang tiada morph
    const needBlink = blink.length === 0;
    const needMouth = mouth.length === 0;
    let rigged = false;
    if (needBlink || needMouth) rigged = this._buildProcedural(needBlink, needMouth);

    this.hasBlink = blink.length > 0 || this._lidPivot != null;
    this.hasMouth = mouth.length > 0 || this._mouthGroup != null;

    this.mode = blink.length || mouth.length ? (rigged ? "morph+rig" : "morph") : rigged ? "rig" : "head";

    // 3. pasang gelung animasi
    this._last = 0;
    this.headTarget.userData.animate = (t) => this.update(t);

    return { mode: this.mode, blink: this.hasBlink, mouth: this.hasMouth };
  }

  detach() {
    this.parts.forEach((p) => {
      p.parent?.remove(p);
      p.traverse?.((c) => {
        if (c.isMesh) {
          c.geometry?.dispose?.();
          const mats = Array.isArray(c.material) ? c.material : [c.material];
          mats.forEach((m) => m?.dispose?.());
        }
      });
    });
    this.parts = [];
    this.textures.forEach((t) => t.dispose?.());
    this.textures = [];
    this._lidPivot = null;
    this._mouthGroup = null;
    if (this.headTarget) {
      this.headTarget.userData.animate = null;
      this.headTarget.rotation.copy(this._baseRot);
    }
    this.model = null;
    this.headTarget = null;
    this.morphBlink = [];
    this.morphMouth = [];
    this.mode = "none";
  }

  _buildProcedural(needBlink, needMouth) {
    const model = this.model;
    if (!model) return false;

    // mesh kulit = mesh terbesar
    let skin = null;
    let best = 0;
    model.traverse((o) => {
      if (!o.isMesh) return;
      const box = new THREE.Box3().setFromObject(o);
      const v = box.getSize(new THREE.Vector3());
      const volume = v.x * v.y * v.z;
      if (volume > best) {
        best = volume;
        skin = o;
      }
    });
    if (!skin) return false;

    model.updateWorldMatrix(true, false);
    skin.updateWorldMatrix(true, false);

    const box = new THREE.Box3().setFromObject(skin);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const toLocal = new THREE.Matrix4().copy(model.matrixWorld).invert();

    const q = new THREE.Quaternion();
    model.getWorldQuaternion(q);
    const front = new THREE.Vector3(0, 0, 1).applyQuaternion(q).normalize();
    const eps = Math.max(size.y * 0.004, 0.0015);
    const skinColor = sampleSkinColor(Array.isArray(skin.material) ? skin.material[0] : skin.material);

    const surface = (worldPt) => {
      const origin = worldPt.clone().add(front.clone().multiplyScalar(size.length()));
      this._raycaster.set(origin, front.clone().negate());
      this._raycaster.firstHitOnly = false;
      const hit = this._raycaster.intersectObject(skin, false)[0];
      const p = hit ? hit.point.clone() : worldPt.clone();
      const n = hit
        ? hit.face.normal.clone().transformDirection(hit.object.matrixWorld).normalize()
        : front.clone();
      return { point: p.applyMatrix4(toLocal), normal: n.applyQuaternion(q.clone().invert()).normalize() };
    };

    const centerWorld = center.clone();
    let rigged = false;

    if (needBlink) rigged = this._buildEyes(skin, size, center, centerWorld, surface, skinColor, eps) || rigged;
    if (needMouth) rigged = this._buildMouth(skin, size, center, centerWorld, surface, eps) || rigged;
    return rigged;
  }

  _buildEyes(skin, size, center, centerWorld, surface, skinColor, eps) {
    const eyeDX = size.x * 0.185;
    const eyeY = size.y * 0.1;
    const lidW = size.x * 0.30;
    const lidH = size.y * 0.16;

    const lidTex = lidTexture();
    this.textures.push(lidTex);
    const mat = new THREE.MeshStandardMaterial({
      map: lidTex,
      color: skinColor.clone().multiplyScalar(0.96),
      transparent: true,
      opacity: 1,
      roughness: 0.62,
      metalness: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      side: THREE.DoubleSide,
    });

    const makeLid = (side) => {
      const world = centerWorld.clone().add(new THREE.Vector3(side * eyeDX, eyeY, 0));
      const { point, normal } = surface(world);
      const up = Math.abs(normal.dot(new THREE.Vector3(0, 1, 0))) > 0.94 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
      const look = new THREE.Matrix4().lookAt(point.clone().add(normal), point, up);
      const qq = new THREE.Quaternion().setFromRotationMatrix(look);
      const localUp = new THREE.Vector3(0, 1, 0).applyQuaternion(qq);

      const pivot = new THREE.Group();
      pivot.position.copy(point).addScaledVector(normal, eps).addScaledVector(localUp, lidH * 0.62);
      pivot.quaternion.copy(qq);
      pivot.scale.y = 0.02;

      const plane = new THREE.Mesh(new THREE.PlaneGeometry(lidW, lidH), mat);
      plane.position.set(0, -lidH / 2, 0);
      plane.userData.rig = true;
      plane.renderOrder = 4;
      pivot.add(plane);
      pivot.userData.rig = true;

      this.model.add(pivot);
      this.parts.push(pivot);
      return pivot;
    };

    this._lidPivot = [makeLid(-1), makeLid(1)];
    return true;
  }

  _buildMouth(skin, size, center, centerWorld, surface, eps) {
    const mouthY = -size.y * 0.25;
    const world = centerWorld.clone().add(new THREE.Vector3(0, mouthY, 0));
    const { point, normal } = surface(world);
    const up = Math.abs(normal.dot(new THREE.Vector3(0, 1, 0))) > 0.94 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const look = new THREE.Matrix4().lookAt(point.clone().add(normal), point, up);
    const qq = new THREE.Quaternion().setFromRotationMatrix(look);

    const group = new THREE.Group();
    group.position.copy(point).addScaledVector(normal, eps);
    group.quaternion.copy(qq);
    group.userData.rig = true;

    const w = size.x * 0.30;
    const h = size.y * 0.17;

    const interior = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({
        color: 0x250a0e,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
        side: THREE.DoubleSide,
      })
    );
    interior.userData.rig = true;
    interior.renderOrder = 4;
    group.add(interior);

    const teeth = new THREE.Mesh(
      new THREE.PlaneGeometry(w * 0.82, h * 0.22),
      new THREE.MeshBasicMaterial({ color: 0xf3efe6, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide })
    );
    teeth.position.set(0, h * 0.4, 0.0002);
    teeth.userData.rig = true;
    teeth.renderOrder = 5;
    group.add(teeth);

    group.scale.y = 0.05;
    this._mouthGroup = group;
    this.model.add(group);
    this.parts.push(group);
    return true;
  }

  /* ----- kawalan ----- */
  setEnabled(on) {
    this.dynamic = !!on;
    if (!on) this._relax();
  }
  setBlink(on) {
    this.blinkOn = !!on;
    if (!on) this._applyBlink(0);
  }
  setMouth(on) {
    this.mouthOn = !!on;
    if (!on) this._applyMouth(0);
  }
  setHead(on) {
    this.headOn = !!on;
    if (!on && this.headTarget) this.headTarget.rotation.copy(this._baseRot);
  }
  setSpeed(v) {
    this.speed = clamp(v, 0.2, 2.6);
  }
  setHeadIntensity(v) {
    this.headIntensity = clamp(v, 0, 2);
  }
  setMouthAmp(v) {
    this.mouthAmp = clamp(v, 0, 1);
  }
  triggerBlink() {
    this._blinkAnim = 0;
  }

  _relax() {
    this._applyBlink(0);
    this._applyMouth(0);
    if (this.headTarget) this.headTarget.rotation.copy(this._baseRot);
  }

  /* ----- gelung ----- */
  update(t) {
    const dt = clamp(t - this._last, 0, 0.05);
    this._last = t;
    this._t = t;

    if (!this.dynamic || !this.headTarget) return;

    // --- Blink ---
    if (this.blinkOn) {
      if (this._blinkAnim < 0) {
        this._blinkNext -= dt * this.speed;
        if (this._blinkNext <= 0) {
          this._blinkAnim = 0;
          this._blinkNext = rand(1.8, 4.6);
        }
      }
      if (this._blinkAnim >= 0) {
        this._blinkAnim += dt / 0.15; // ~150 ms
        if (this._blinkAnim >= 1) this._blinkAnim = -1;
      }
    }
    const amount = this._blinkAnim >= 0 ? smooth(Math.sin(Math.PI * clamp(this._blinkAnim, 0, 1))) : 0;
    this._applyBlink(amount);

    // --- Mouth (bercakap) ---
    let openness = 0;
    if (this.mouthOn) {
      const s =
        Math.sin(t * 8.6) * 0.5 + Math.sin(t * 13.1 + 1.7) * 0.3 + Math.sin(t * 4.2 + 0.5) * 0.2;
      const env = 0.5 + 0.5 * Math.sin(t * 1.3); // buka-tutup perlahan
      openness = clamp(Math.max(0, s) * env * this.mouthAmp * this.speed, 0, 1);
    }
    this._mouth += (openness - this._mouth) * clamp(dt * 12, 0, 1);
    this._applyMouth(this._mouth);

    // --- Head ---
    if (this.headOn) {
      const i = this.headIntensity;
      const yaw = (Math.sin(t * 0.42) * 0.1 + Math.sin(t * 0.17 + 1.1) * 0.05) * i;
      const pitch = Math.sin(t * 0.33 + 0.7) * 0.06 * i;
      const roll = Math.sin(t * 0.23 + 2.1) * 0.03 * i;
      this.headTarget.rotation.set(
        this._baseRot.x + pitch,
        this._baseRot.y + yaw,
        this._baseRot.z + roll
      );
    }
  }

  _applyBlink(v) {
    if (this.morphBlink.length) {
      this.morphBlink.forEach((m) => {
        m.mesh.morphTargetInfluences[m.idx] = v;
      });
    }
    if (this._lidPivot) {
      const s = 0.02 + v * 0.98;
      this._lidPivot[0].scale.y = s;
      this._lidPivot[1].scale.y = s;
    }
  }

  _applyMouth(v) {
    if (this.morphMouth.length) {
      this.morphMouth.forEach((m) => {
        m.mesh.morphTargetInfluences[m.idx] = v;
      });
    }
    if (this._mouthGroup) this._mouthGroup.scale.y = 0.05 + v * 0.95;
  }
}
