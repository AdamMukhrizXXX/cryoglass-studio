/* ============================================================================
   CRYO·GLASS — ModelViewer core
   A reusable three.js viewer: multi-format loading, IBL environments,
   premium lighting, orbit controls, optional bloom, stats & screenshots.
   ========================================================================== */

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { KTX2Loader } from "three/addons/loaders/KTX2Loader.js";
import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";
import { OBJLoader } from "three/addons/loaders/OBJLoader.js";
import { MTLLoader } from "three/addons/loaders/MTLLoader.js";
import { FBXLoader } from "three/addons/loaders/FBXLoader.js";
import { STLLoader } from "three/addons/loaders/STLLoader.js";
import { PLYLoader } from "three/addons/loaders/PLYLoader.js";
import { USDLoader } from "three/addons/loaders/USDLoader.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { GLTFExporter } from "three/addons/exporters/GLTFExporter.js";

import { extOf, reduceMotion } from "./app.js";

/* ---------- Environment presets (procedural equirect gradient) ---------- */
const ENV_PRESETS = {
  cryo: {
    label: "Cryogenic",
    intensity: 1.05,
    sky: ["#0a1b2f", "#12405c", "#67e8f9", "#eafcff"],
    ground: "#060c16",
    softbox: "rgba(255,255,255,0.95)",
  },
  studio: {
    label: "Studio",
    intensity: 1.15,
    sky: ["#4a5568", "#8e9bb0", "#e9eef5", "#ffffff"],
    ground: "#2b3442",
    softbox: "rgba(255,255,255,1)",
  },
  ice: {
    label: "Glacier",
    intensity: 1.2,
    sky: ["#123047", "#2f6f96", "#bff0ff", "#ffffff"],
    ground: "#0a1a26",
    softbox: "rgba(230,252,255,0.95)",
  },
  dusk: {
    label: "Aurora Dusk",
    intensity: 1,
    sky: ["#1b1030", "#5b2a5e", "#ff9e6d", "#ffe0b3"],
    ground: "#0c0a14",
    softbox: "rgba(255,214,170,0.9)",
  },
  night: {
    label: "Deep Night",
    intensity: 0.85,
    sky: ["#05070e", "#0f1d33", "#3b6ea5", "#9fd0ff"],
    ground: "#03060b",
    softbox: "rgba(200,230,255,0.85)",
  },
};

function makeEquirectTexture(preset) {
  const W = 1024;
  const H = 512;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  const g = ctx.createLinearGradient(0, 0, 0, H);
  const cols = preset.sky;
  g.addColorStop(0, cols[0]);
  g.addColorStop(0.42, cols[1]);
  g.addColorStop(0.52, cols[2]);
  g.addColorStop(0.64, cols[3]);
  g.addColorStop(1, preset.ground);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // soft key highlight (simulates a large softbox)
  const blob = (x, y, r, alpha) => {
    const rg = ctx.createRadialGradient(x, y, 0, x, y, r);
    rg.addColorStop(0, preset.softbox.replace(/[\d.]+\)$/, `${alpha})`));
    rg.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = rg;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  };
  blob(W * 0.26, H * 0.3, 190, 0.9);
  blob(W * 0.72, H * 0.22, 140, 0.55);

  const tex = new THREE.CanvasTexture(canvas);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/* ---------- file read with progress ---------- */
function readFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total);
    };
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error("File read failed"));
    reader.readAsArrayBuffer(file);
  });
}

/* ---------- Viewer ---------- */
export class ModelViewer {
  /**
   * @param {HTMLElement} container host element (positioned)
   * @param {{ formatFilter?: string[], onStats?: Function, onProgress?: Function, onStatus?: Function, postProcessing?: boolean }} [opts]
   */
  constructor(container, opts = {}) {
    this.container = container;
    this.formatFilter = opts.formatFilter || null;
    this.onStats = opts.onStats || (() => {});
    this.onProgress = opts.onProgress || (() => {});
    this.onStatus = opts.onStatus || (() => {});
    this.modelCenter = new THREE.Vector3();
    this.modelSize = new THREE.Vector3(1, 1, 1);
    this.root = new THREE.Group();
    this.current = null;
    this._mixers = [];
    this._disposables = [];
    this._wireframe = false;

    this._initRenderer();
    this._initScene();
    this._initControls();
    this._initLoaders();
    this._initPost();

    this._timer = new THREE.Timer();
    this._resizeObs = new ResizeObserver(() => this.resize());
    this._resizeObs.observe(container);
    this.resize();

    this.renderer.setAnimationLoop(() => this._tick());
  }

  /* ----- setup ----- */
  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute("aria-label", "3D model viewport");
    this.renderer.domElement.setAttribute("role", "img");
    this.container.appendChild(this.renderer.domElement);
  }

  _initScene() {
    this.scene = new THREE.Scene();
    this.scene.add(this.root);

    this.camera = new THREE.PerspectiveCamera(42, 1, 0.01, 2000);
    this.camera.position.set(2.4, 1.6, 3.2);

    // IBL environment
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this._envPreset = "cryo";
    this.setEnvironment("cryo");

    // lights
    this.hemi = new THREE.HemisphereLight(0xcfeaff, 0x0a1422, 0.55);
    this.scene.add(this.hemi);

    this.key = new THREE.DirectionalLight(0xffffff, 2.2);
    this.key.position.set(3.2, 5.4, 3.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    this.key.shadow.bias = -0.0006;
    this.key.shadow.normalBias = 0.02;
    this.scene.add(this.key);

    this.rim = new THREE.DirectionalLight(0x8fd8ff, 1.1);
    this.rim.position.set(-4, 2.4, -3.4);
    this.scene.add(this.rim);

    // shadow catcher
    this.ground = new THREE.Mesh(
      new THREE.CircleGeometry(7, 64),
      new THREE.ShadowMaterial({ color: 0x020a14, opacity: 0.5 })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.y = -0.001;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    // grid
    this.grid = new THREE.GridHelper(14, 28, 0x2ec9e0, 0x184055);
    this.grid.material.transparent = true;
    this.grid.material.opacity = 0.34;
    this.grid.visible = false;
    this.scene.add(this.grid);
  }

  _initControls() {
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.autoRotateSpeed = 1.1;
    this.controls.minDistance = 0.15;
    this.controls.maxDistance = 60;
    this.controls.target.set(0, 0.5, 0);
    this.controls.autoRotate = !reduceMotion();
    this.controls.update();
  }

  _initLoaders() {
    this.gltfLoader = new GLTFLoader()
      .setDRACOLoader(new DRACOLoader())
      .setKTX2Loader(new KTX2Loader().detectSupport(this.renderer))
      .setMeshoptDecoder(MeshoptDecoder);
  }

  _initPost() {
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.26, 0.7, 0.86);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.postEnabled = true;
  }

  /* ----- env ----- */
  setEnvironment(name) {
    const preset = ENV_PRESETS[name] || ENV_PRESETS.cryo;
    this._envPreset = name in ENV_PRESETS ? name : "cryo";
    if (!this._envTexture) this._envTexture = {};
    if (!this._envTexture[this._envPreset]) {
      const tex = makeEquirectTexture(preset);
      this._envTexture[this._envPreset] = this.pmrem.fromEquirectangular(tex).texture;
      tex.dispose();
    }
    this.scene.environment = this._envTexture[this._envPreset];
    this.scene.environmentIntensity = preset.intensity;
  }

  /* ----- loading ----- */
  /**
   * Load one or more dropped files.
   * @param {File[]|FileList} fileList
   * @returns {Promise<{name:string, format:string}>}
   */
  async loadFiles(fileList) {
    const files = Array.from(fileList);
    if (!files.length) throw new Error("Tiada fail dipilih.");
    const primary =
      files.find((f) => /\.(glb|gltf|obj|fbx|stl|ply|usdz?|efp|vrm)$/i.test(f.name)) || files[0];
    const ext = extOf(primary.name);

    if (this.formatFilter && !this.formatFilter.includes(ext)) {
      throw new Error(
        `Format .${ext || "?"} tidak disokong di sini. Benarkan: ${this.formatFilter
          .map((e) => "." + e.toUpperCase())
          .join(", ")}.`
      );
    }

    this.onStatus("Membaca fail…");
    this.lastMeta = null;
    this.onProgress(0.06);
    const buffer = await readFile(primary, (p) => this.onProgress(0.06 + p * 0.34));

    this.onStatus("Mengurai model…");
    this.onProgress(0.45);
    await new Promise((r) => requestAnimationFrame(r));

    const object = await this._parse(ext, buffer, primary, files);
    this.onProgress(0.92);
    this.setObject(object);
    this.onProgress(1);
    this.onStatus("Sedia");
    return { name: primary.name, format: ext };
  }

  /** Load from a URL (same-origin or CORS-enabled). */
  async loadURL(url) {
    const ext = extOf(url);
    if (this.formatFilter && !this.formatFilter.includes(ext)) {
      throw new Error(
        `Format .${ext} tidak disokong di sini. Benarkan: ${this.formatFilter
          .map((e) => "." + e.toUpperCase())
          .join(", ")}.`
      );
    }
    this.onStatus("Memuat turun…");
    this.lastMeta = null;
    this.onProgress(0.15);
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} — gagal memuat ${url}`);
    const total = Number(res.headers.get("content-length")) || 0;
    let buf;
    if (total && res.body) {
      const reader = res.body.getReader();
      const chunks = [];
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        received += value.length;
        this.onProgress(0.15 + 0.6 * (received / total));
      }
      buf = new Blob(chunks).arrayBuffer();
      buf = await buf;
    } else {
      buf = await res.arrayBuffer();
    }
    this.onProgress(0.8);
    this.onStatus("Mengurai model…");
    const object = await this._parse(ext, buf, { name: url.split("/").pop() }, []);
    this.setObject(object);
    this.onProgress(1);
    this.onStatus("Sedia");
    return { name: url.split("/").pop(), format: ext };
  }

  async _parse(ext, buffer, primary, files) {
    switch (ext) {
      case "glb":
      case "gltf":
      case "vrm": {
        const gltf = await this.gltfLoader.parseAsync(buffer, "");
        if (gltf.animations?.length) {
          this._pendingAnimations = gltf.animations;
          this._animRoot = gltf.scene;
        }
        return gltf.scene;
      }
      case "obj": {
        let object;
        const mtlFile = files.find((f) => extOf(f.name) === "mtl");
        const loader = new OBJLoader();
        const text = new TextDecoder().decode(buffer);
        if (mtlFile) {
          try {
            const mtlText = await mtlFile.text();
            const materials = new MTLLoader().parse(mtlText);
            materials.preload();
            loader.setMaterials(materials);
          } catch {
            /* material library optional */
          }
        }
        object = loader.parse(text);
        object.traverse((c) => {
          if (c.isMesh && !c.material) {
            c.material = new THREE.MeshStandardMaterial({ color: 0xbcd4e0, roughness: 0.45, metalness: 0.15 });
          }
        });
        return object;
      }
      case "fbx": {
        const object = new FBXLoader().parse(buffer, "");
        if (object.animations?.length) {
          this._pendingAnimations = object.animations;
          this._animRoot = object;
        }
        return object;
      }
      case "stl": {
        const geometry = new STLLoader().parse(buffer);
        geometry.computeVertexNormals();
        const mesh = new THREE.Mesh(
          geometry,
          new THREE.MeshStandardMaterial({ color: 0xc8dbe6, roughness: 0.38, metalness: 0.22 })
        );
        return mesh;
      }
      case "ply": {
        const geometry = new PLYLoader().parse(buffer);
        for (const name of Object.keys(geometry.attributes)) {
          const attr = geometry.getAttribute(name);
          if (attr.array instanceof Float64Array) {
            geometry.setAttribute(
              name,
              new THREE.Float32BufferAttribute(attr.array, attr.itemSize)
            );
          }
        }
        if (!geometry.hasAttribute("normal")) geometry.computeVertexNormals();
        const mesh = new THREE.Mesh(
          geometry,
          new THREE.MeshStandardMaterial({
            color: 0xc8dbe6,
            roughness: 0.4,
            metalness: 0.18,
            vertexColors: geometry.hasAttribute("color"),
          })
        );
        return mesh;
      }
      case "usd":
      case "usdz": {
        return new USDLoader().parse(buffer, "");
      }
      case "efp": {
        if (this.formatFilter && !this.formatFilter.includes("efp")) {
          throw new Error("Fail EFP hanya disokong pada halaman Face Football73.");
        }
        const { parseEFP } = await import("./efp.js");
        const result = await parseEFP(buffer);
        this.lastMeta = result.meta;
        return result.object;
      }
      default:
        throw new Error(`Format .${ext} tidak dikenali.`);
    }
  }

  /* ----- object ----- */
  setObject(object) {
    this.clear();
    this.current = object;
    this.root.add(object);

    // shadows + collect disposables
    object.traverse((child) => {
      if (child.isMesh || child.isSkinnedMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
        this._disposables.push(child.geometry);
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => {
          if (!m) return;
          this._disposables.push(m);
          Object.values(m).forEach((v) => {
            if (v && v.isTexture) this._disposables.push(v);
          });
        });
      }
    });

    // animations
    this._mixers = [];
    this.animations = this._pendingAnimations || [];
    if (this._pendingAnimations?.length && this._animRoot) {
      const mixer = new THREE.AnimationMixer(this._animRoot);
      this._pendingAnimations.forEach((clip) => mixer.clipAction(clip).play());
      this._mixers.push(mixer);
    }
    this._pendingAnimations = null;
    this._animRoot = null;

    this.applyWireframe(this._wireframe);
    this.frameObject();
    this._emitStats();
    this.hasModel = true;
  }

  clear() {
    if (this.current) {
      this.root.remove(this.current);
      this._disposables.forEach((d) => d?.dispose?.());
      this._disposables = [];
      this._mixers = [];
      this.current = null;
      this.hasModel = false;
    }
  }

  frameObject(factor = 1.55) {
    const obj = this.current;
    if (!obj) return;
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty()) return;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    this.modelCenter.copy(center);
    this.modelSize.copy(size);

    const maxDim = Math.max(size.x, size.y, size.z) || 1;
    const fov = (this.camera.fov * Math.PI) / 180;
    const dist = (maxDim / (2 * Math.tan(fov / 2))) * factor;

    const dir = new THREE.Vector3(0.85, 0.5, 1).normalize();
    this.camera.position.copy(center).add(dir.multiplyScalar(dist));
    this.camera.near = Math.max(dist / 500, 0.01);
    this.camera.far = dist * 60 + maxDim * 10;
    this.camera.updateProjectionMatrix();
    this.controls.target.copy(center);
    this.controls.minDistance = maxDim * 0.15;
    this.controls.maxDistance = dist * 8;
    this.controls.update();

    // fit shadow + ground to model
    const rad = maxDim * 0.9;
    this.ground.scale.setScalar(Math.max(rad, 0.6));
    this.ground.position.y = box.min.y - maxDim * 0.001;
    this.key.position.set(center.x + maxDim * 2.2, box.max.y + maxDim * 3, center.z + maxDim * 2.4);
    this.key.target.position.copy(center);
    this.key.target.updateMatrixWorld();
    const cam = this.key.shadow.camera;
    cam.left = -maxDim * 2;
    cam.right = maxDim * 2;
    cam.top = maxDim * 2;
    cam.bottom = -maxDim * 2;
    cam.near = 0.1;
    cam.far = maxDim * 12;
    cam.updateProjectionMatrix();

    const gridStep = Math.max(0.25, Math.round((maxDim / 6) * 4) / 4);
    if (this._gridStep !== gridStep) {
      this.scene.remove(this.grid);
      this.grid.geometry.dispose();
      this.grid.material.dispose();
      this.grid = new THREE.GridHelper(gridStep * 12, 24, 0x2ec9e0, 0x184055);
      this.grid.material.transparent = true;
      this.grid.material.opacity = 0.34;
      this.grid.visible = this._gridVisible || false;
      this.grid.position.y = box.min.y;
      this.scene.add(this.grid);
      this._gridStep = gridStep;
    }
  }

  _emitStats() {
    let meshes = 0;
    let vertices = 0;
    let triangles = 0;
    let materials = 0;
    const matSet = new Set();
    this.current?.traverse((child) => {
      if (child.userData.decal) return;
      if (child.isMesh || child.isSkinnedMesh) {
        meshes += 1;
        const g = child.geometry;
        if (g) {
          const pos = g.getAttribute("position");
          if (pos) vertices += pos.count;
          if (g.index) triangles += g.index.count / 3;
          else if (pos) triangles += pos.count / 3;
        }
        const mats = Array.isArray(child.material) ? child.material : [child.material];
        mats.forEach((m) => {
          if (m && !matSet.has(m.uuid)) {
            matSet.add(m.uuid);
            materials += 1;
          }
        });
      }
    });
    this.onStats({
      meshes,
      vertices: Math.round(vertices),
      triangles: Math.round(triangles),
      materials,
      animations: this._mixers.length,
      size: this.modelSize.clone(),
    });
  }

  /* ----- controls / toggles ----- */
  setAutoRotate(on) {
    this.controls.autoRotate = !!on;
  }
  setGrid(on) {
    this._gridVisible = !!on;
    this.grid.visible = !!on;
  }
  setGround(on) {
    this.ground.visible = !!on;
  }
  setBloom(on) {
    this.postEnabled = !!on;
  }
  setPostStrength(v) {
    this.bloomPass.strength = v;
  }
  setExposure(v) {
    this.renderer.toneMappingExposure = v;
  }
  setEnvIntensity(v) {
    this.scene.environmentIntensity = v;
  }
  applyWireframe(on) {
    this._wireframe = !!on;
    this.current?.traverse((c) => {
      if (c.isMesh && !c.userData.decal) {
        const mats = Array.isArray(c.material) ? c.material : [c.material];
        mats.forEach((m) => {
          if (m) m.wireframe = !!on;
        });
      }
    });
  }
  setLightingMode(mode) {
    if (mode === "bright") {
      this.key.intensity = 3.2;
      this.hemi.intensity = 0.85;
      this.scene.environmentIntensity = 1.6;
    } else if (mode === "soft") {
      this.key.intensity = 1.1;
      this.hemi.intensity = 0.7;
      this.scene.environmentIntensity = 1.2;
    } else {
      this.key.intensity = 2.2;
      this.hemi.intensity = 0.55;
      this.scene.environmentIntensity = 1.0;
    }
  }
  setCameraPreset(preset) {
    const c = this.modelCenter;
    const s = this.modelSize;
    const maxDim = Math.max(s.x, s.y, s.z) || 1;
    const fov = (this.camera.fov * Math.PI) / 180;
    const dist = (maxDim / (2 * Math.tan(fov / 2))) * 1.55;
    const dirs = {
      front: new THREE.Vector3(0, 0.12, 1),
      side: new THREE.Vector3(1, 0.12, 0),
      top: new THREE.Vector3(0.001, 1, 0.001),
      iso: new THREE.Vector3(0.85, 0.5, 1),
    };
    const dir = (dirs[preset] || dirs.iso).clone().normalize();
    this.camera.position.copy(c).add(dir.multiplyScalar(dist));
    this.controls.target.copy(c);
    this.controls.update();
  }

  /**
   * Raycast the model from a screen position (clientX/clientY).
   * Returns the surface hit (point, world normal, mesh) of the nearest
   * plain mesh — rig helpers and existing decals are ignored.
   * @returns {{ point: THREE.Vector3, normal: THREE.Vector3, mesh: THREE.Mesh }|null}
   */
  pick(clientX, clientY) {
    if (!this.current) return null;
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hits = ray.intersectObject(this.current, true);
    for (const hit of hits) {
      const o = hit.object;
      if (!o.isMesh || o.userData.decal) continue;
      const normal = hit.face
        ? hit.face.normal.clone().transformDirection(o.matrixWorld).normalize()
        : new THREE.Vector3(0, 0, 1).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
      return { point: hit.point.clone(), normal, mesh: o };
    }
    return null;
  }

  screenshot(scale = 2) {
    const { width, height } = this.renderer.domElement;
    const prevRatio = this.renderer.getPixelRatio();
    this.renderer.setPixelRatio(scale * this.renderer.getPixelRatio());
    this.renderer.setSize(width, height, false);
    this._render();
    const url = this.renderer.domElement.toDataURL("image/png");
    this.renderer.setPixelRatio(prevRatio);
    this.renderer.setSize(width, height, false);
    this._render();
    return url;
  }

  /**
   * Export the current model as a binary .glb file and trigger a download.
   * Tattoo decals are included; animation clips (if any) are preserved.
   * @param {{ filename?: string }} [opts]
   * @returns {Promise<string>} the download filename
   */
  async exportGLB(opts = {}) {
    if (!this.current) throw new Error("Tiada model untuk dimuat turun.");
    this.onStatus("Menyediakan GLB…");
    await new Promise((r) => requestAnimationFrame(r));
    const exporter = new GLTFExporter();
    const result = await exporter.parseAsync(this.current, {
      binary: true,
      onlyVisible: false,
      animations: this.animations || [],
    });
    const blob = new Blob([result], { type: "model/gltf-binary" });
    let name = (opts.filename || "cryoglass-model").trim() || "cryoglass-model";
    if (!/\.glb$/i.test(name)) name += ".glb";
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    this.onStatus("GLB dimuat turun");
    return name;
  }

  /* ----- loop ----- */
  _tick() {
    this._timer.update();
    const dt = this._timer.getDelta();
    this._elapsed = (this._elapsed || 0) + dt;
    this._mixers.forEach((m) => m.update(dt));
    const animate = this.current?.userData?.animate;
    if (animate) animate(this._elapsed);
    this.controls.update();
    this._render();
  }

  _render() {
    if (this.postEnabled) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this._resizeObs.disconnect();
    this.clear();
    this.controls.dispose();
    this.grid.geometry.dispose();
    this.grid.material.dispose();
    this.ground.geometry.dispose();
    this.ground.material.dispose();
    this.pmrem.dispose();
    Object.values(this._envTexture || {}).forEach((t) => t.dispose?.());
    this.gltfLoader.dracoLoader?.dispose?.();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

export { ENV_PRESETS };
