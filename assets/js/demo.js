/* ============================================================================
   CRYO·GLASS — procedural demo assets (no external files required)
   ========================================================================== */

import * as THREE from "three";

/** A glass "cryo orb" with a glowing core and a metallic ring. */
export function buildCryoOrb() {
  const group = new THREE.Group();
  group.name = "Cryo Orb";

  const core = new THREE.Mesh(
    new THREE.IcosahedronGeometry(0.52, 5),
    new THREE.MeshStandardMaterial({
      color: 0x0a2233,
      emissive: 0x22d3ee,
      emissiveIntensity: 1.5,
      roughness: 0.2,
      metalness: 0.4,
    })
  );
  group.add(core);

  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(0.78, 96, 96),
    new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.06,
      metalness: 0,
      transmission: 0.96,
      thickness: 0.9,
      ior: 1.45,
      clearcoat: 1,
      clearcoatRoughness: 0.05,
      iridescence: 1,
      iridescenceIOR: 1.3,
      envMapIntensity: 1.4,
      transparent: true,
    })
  );
  group.add(shell);

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(1.06, 0.028, 24, 200),
    new THREE.MeshStandardMaterial({ color: 0x9fd8ea, roughness: 0.22, metalness: 0.95 })
  );
  ring.rotation.x = Math.PI / 2.4;
  group.add(ring);

  const ring2 = new THREE.Mesh(
    new THREE.TorusGeometry(1.28, 0.014, 20, 200),
    new THREE.MeshStandardMaterial({
      color: 0x67e8f9,
      roughness: 0.3,
      metalness: 0.8,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.6,
    })
  );
  ring2.rotation.set(Math.PI / 1.7, Math.PI / 5, 0);
  group.add(ring2);

  group.userData.animate = (t) => {
    ring.rotation.z = t * 0.35;
    ring2.rotation.y = -t * 0.5;
    core.rotation.y = t * 0.4;
    shell.rotation.y = -t * 0.12;
  };
  return group;
}

/** A faceted crystal cluster — showcases env reflections. */
export function buildCrystal() {
  const group = new THREE.Group();
  group.name = "Crystal Cluster";
  const mat = new THREE.MeshPhysicalMaterial({
    color: 0xd6f7ff,
    roughness: 0.03,
    metalness: 0,
    transmission: 0.85,
    thickness: 0.6,
    ior: 1.6,
    iridescence: 0.8,
    clearcoat: 1,
    transparent: true,
  });
  const matMetal = new THREE.MeshStandardMaterial({ color: 0x2a4a5e, roughness: 0.25, metalness: 1 });

  const shards = [
    [0, 0.9, 0, 0.34, 1.7, 0.6],
    [-0.7, 0.55, 0.3, 0.26, 1.1, 0.9],
    [0.68, 0.42, -0.25, 0.22, 0.9, -0.7],
    [0.2, 0.35, 0.7, 0.18, 0.7, 0.4],
  ];
  shards.forEach(([x, y, z, r, h, rot]) => {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 6), mat);
    m.position.set(x, y, z);
    m.rotation.z = rot * 0.2;
    m.rotation.y = rot;
    group.add(m);
  });

  const base = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 1.35, 0.16, 64), matMetal);
  base.position.y = 0.02;
  base.receiveShadow = true;
  group.add(base);

  group.userData.animate = (t) => {
    group.rotation.y = t * 0.18;
  };
  return group;
}
