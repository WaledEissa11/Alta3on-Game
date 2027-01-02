import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const MAT_CACHE = new Map();




function detectTier() {
  if (typeof navigator === 'undefined') return 'high';
  try {
    const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints > 0);
    if (isTouch) return 'low';
    const cores = navigator.hardwareConcurrency || 4;
    return cores <= 2 ? 'low' : 'high';
  } catch (e) { return 'high'; }
}

function mergeParts(parts) {
  const groups = new Map();
  for (const p of parts) {
    const key = p.material.uuid;
    if (!groups.has(key)) groups.set(key, { material: p.material, geos: [] });
    let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (p.matrix) g.applyMatrix4(p.matrix);
    groups.get(key).geos.push(g);
  }
  const out = [];
  for (const [, group] of groups) {
    if (group.geos.length === 1) {
      out.push({ geometry: group.geos[0], material: group.material });
    } else {
      try {
        const merged = BufferGeometryUtils.mergeGeometries(group.geos, false);
        group.geos.forEach(function (g) { g.dispose(); });
        out.push({ geometry: merged, material: group.material });
      } catch (e) {
        console.warn('[props] merge failed:', e);
        for (const g of group.geos) out.push({ geometry: g, material: group.material });
      }
    }
  }
  return out;
}

function getColorMat(key, color, roughness, metalness) {
  const fullKey = `${key}-${color}`;
  if (MAT_CACHE.has(fullKey)) return MAT_CACHE.get(fullKey);
  const mat = new THREE.MeshStandardMaterial({ color: color, roughness: roughness, metalness: metalness });
  MAT_CACHE.set(fullKey, mat);
  return mat;
}

function aabbForRot(hx, hz, rotY) {
  const c = Math.abs(Math.cos(rotY || 0));
  const s = Math.abs(Math.sin(rotY || 0));
  return { hx: hx * c + hz * s, hz: hx * s + hz * c };
}

// ---- Barrel ----
function buildBarrelParts(color, tier, whiteMat) {
  const isLow = tier === 'low';
  const segs = isLow ? 6 : 12;
  const ringRad = isLow ? 6 : 8;
  const ringTube = isLow ? 4 : 6;
  const mat = whiteMat || getColorMat('barrel', color, 0.6, 0.5);
  const parts = [];

  const bodyGeo = new THREE.CylinderGeometry(0.35, 0.35, 1.0, segs, 1);
  parts.push({ geo: bodyGeo, matrix: new THREE.Matrix4().makeTranslation(0, 0.5, 0), material: mat });

  const lidGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.05, segs);
  parts.push({ geo: lidGeo, matrix: new THREE.Matrix4().makeTranslation(0, 1.0, 0), material: mat });

  const ringGeo = new THREE.TorusGeometry(0.36, 0.03, ringTube, ringRad);
  parts.push({
    geo: ringGeo,
    matrix: new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.3, 0),
    material: mat
  });
  parts.push({
    geo: ringGeo,
    matrix: new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(0, 0.7, 0),
    material: mat
  });

  return parts;
}

export function createBarrel(options) {
  const opts = options || {};
  const tier = opts.tier || detectTier();
  const isLow = tier === 'low';
  const color = opts.color || 0x4a5058;
  const parts = buildBarrelParts(color, tier, null);
  const merged = mergeParts(parts);
  for (const p of parts) if (p.geo && p.geo.dispose) try { p.geo.dispose(); } catch (e) {}

  const group = new THREE.Group();
  const meshes = [];
  for (const m of merged) {
    const mesh = new THREE.Mesh(m.geometry, m.material);
    mesh.castShadow = !isLow;
    mesh.receiveShadow = !isLow;
    group.add(mesh);
    meshes.push(mesh);
  }
  group.position.set(opts.x || 0, 0, opts.z || 0);
  if (opts.rotY) group.rotation.y = opts.rotY;

  return {
    group: group,
    collision: { x: opts.x || 0, z: opts.z || 0, hx: 0.4, hz: 0.4 },
    dispose: function () {
      if (group.parent) group.parent.remove(group);
      for (const m of meshes) if (m.geometry) try { m.geometry.dispose(); } catch (e) {}
    }
  };
}

export function createBarrelPool(items, options) {
  items = items || [];
  const opts = options || {};
  const tier = opts.tier || detectTier();
  const group = new THREE.Group();
  const collisions = [];

  if (items.length === 0) {
    return { group: group, collisions: collisions, dispose: function () {} };
  }




const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.5 });
  const parts = buildBarrelParts(0, tier, whiteMat);
  const merged = mergeParts(parts);
  for (const p of parts) if (p.geo && p.geo.dispose) try { p.geo.dispose(); } catch (e) {}

  const geo = merged[0].geometry;
  const mesh = new THREE.InstancedMesh(geo, whiteMat, items.length);
  mesh.castShadow = tier === 'high';
  mesh.receiveShadow = tier === 'high';
  mesh.frustumCulled = false;

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.x || 0, 0, it.z || 0);
    dummy.rotation.set(0, it.rotY || 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    tmpColor.setHex(it.color || 0x4a5058);
    mesh.setColorAt(i, tmpColor);
    collisions.push({ x: it.x || 0, z: it.z || 0, hx: 0.4, hz: 0.4 });
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  group.add(mesh);

  return {
    group: group,
    collisions: collisions,
    dispose: function () {
      if (group.parent) group.parent.remove(group);
      try { mesh.dispose(); } catch (e) {}
      try { geo.dispose(); } catch (e) {}
    }
  };
}

// ---- Barrier ----
function buildBarrierParts(color, tier, whiteMat) {
  const mat = whiteMat || getColorMat('barrier', color, 0.7, 0.4);
  const parts = [];
  const postGeo = new THREE.BoxGeometry(0.15, 1.0, 0.15);
  parts.push({ geo: postGeo, matrix: new THREE.Matrix4().makeTranslation(0, 0.5, -0.5), material: mat });
  parts.push({ geo: postGeo, matrix: new THREE.Matrix4().makeTranslation(0, 0.5, 0.5), material: mat });
  const barGeo = new THREE.BoxGeometry(0.08, 0.08, 1.0);
  parts.push({ geo: barGeo, matrix: new THREE.Matrix4().makeTranslation(0, 0.4, 0), material: mat });
  parts.push({ geo: barGeo, matrix: new THREE.Matrix4().makeTranslation(0, 0.7, 0), material: mat });
  return parts;
}

export function createBarrier(options) {
  const opts = options || {};
  const tier = opts.tier || detectTier();
  const isLow = tier === 'low';
  const color = opts.color || 0x3a3f47;
  const parts = buildBarrierParts(color, tier, null);
  const merged = mergeParts(parts);
  for (const p of parts) if (p.geo && p.geo.dispose) try { p.geo.dispose(); } catch (e) {}
  const group = new THREE.Group();
  const meshes = [];
  for (const m of merged) {
    const mesh = new THREE.Mesh(m.geometry, m.material);
    mesh.castShadow = !isLow;
    group.add(mesh);
    meshes.push(mesh);
  }
  group.position.set(opts.x || 0, 0, opts.z || 0);
  if (opts.rotY) group.rotation.y = opts.rotY;
  return {
    group: group,
    collision: { x: opts.x || 0, z: opts.z || 0, hx: 0.1, hz: 0.6 },
    dispose: function () {
      if (group.parent) group.parent.remove(group);
      for (const m of meshes) if (m.geometry) try { m.geometry.dispose(); } catch (e) {}
    }
  };
}

export function createBarrierPool(items, options) {
  items = items || [];
  const opts = options || {};
  const tier = opts.tier || detectTier();
  const group = new THREE.Group();
  const collisions = [];
  if (items.length === 0) return { group: group, collisions: collisions, dispose: function () {} };

  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0.4 });
  const parts = buildBarrierParts(0, tier, whiteMat);
  const merged = mergeParts(parts);
  for (const p of parts) if (p.geo && p.geo.dispose) try { p.geo.dispose(); } catch (e) {}
  const geo = merged[0].geometry;

  const mesh = new THREE.InstancedMesh(geo, whiteMat, items.length);
  mesh.castShadow = tier === 'high';
  mesh.frustumCulled = false;
  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();




for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.x || 0, 0, it.z || 0);
    dummy.rotation.set(0, it.rotY || 0, 0);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    tmpColor.setHex(it.color || 0x3a3f47);
    mesh.setColorAt(i, tmpColor);
    const aabb = aabbForRot(0.1, 0.6, it.rotY || 0);
    collisions.push({ x: it.x || 0, z: it.z || 0, hx: aabb.hx, hz: aabb.hz });
  }
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  group.add(mesh);
  return {
    group: group,
    collisions: collisions,
    dispose: function () {
      if (group.parent) group.parent.remove(group);
      try { mesh.dispose(); } catch (e) {}
      try { geo.dispose(); } catch (e) {}
    }
  };
}

// ---- Crate ----
function buildCrateParts(size, tier, whiteMat) {
  const woodMat = whiteMat || getColorMat('crate-wood', 0x6b5a42, 0.85, 0.05);
  const metalMat = whiteMat || getColorMat('crate-metal', 0x2a2520, 0.7, 0.3);
  const parts = [];
  const box = new THREE.BoxGeometry(size, size, size);
  parts.push({ geo: box, matrix: new THREE.Matrix4().makeTranslation(0, size / 2, 0), material: woodMat });
  const halfS = size / 2;
  const barW = 0.05, barT = 0.02;
  const vBarGeo = new THREE.BoxGeometry(barW, size, barT);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push({
        geo: vBarGeo,
        matrix: new THREE.Matrix4().makeTranslation(sx * (halfS + 0.001), size / 2, sz * halfS),
        material: metalMat
      });
    }
  }
  const hBarGeo = new THREE.BoxGeometry(size, barW, barT);
  for (const y of [0.02, size - 0.02]) {
    parts.push({
      geo: hBarGeo,
      matrix: new THREE.Matrix4().makeTranslation(0, y, halfS + 0.001),
      material: metalMat
    });
  }
  return parts;
}

export function createCrate(options) {
  const opts = options || {};
  const tier = opts.tier || detectTier();
  const isLow = tier === 'low';
  const size = opts.size || 0.8;
  const parts = buildCrateParts(size, tier, null);
  const merged = mergeParts(parts);
  for (const p of parts) if (p.geo && p.geo.dispose) try { p.geo.dispose(); } catch (e) {}
  const group = new THREE.Group();
  const meshes = [];
  for (const m of merged) {
    const mesh = new THREE.Mesh(m.geometry, m.material);
    mesh.castShadow = !isLow;
    mesh.receiveShadow = !isLow;
    group.add(mesh);
    meshes.push(mesh);
  }
  group.position.set(opts.x || 0, 0, opts.z || 0);
  if (opts.rotY) group.rotation.y = opts.rotY;
  const halfS = size / 2;
  return {
    group: group,
    collision: { x: opts.x || 0, z: opts.z || 0, hx: halfS + 0.05, hz: halfS + 0.05 },
    dispose: function () {
      if (group.parent) group.parent.remove(group);
      for (const m of meshes) if (m.geometry) try { m.geometry.dispose(); } catch (e) {}
    }
  };
}

export function createCratePool(items, options) {
  items = items || [];
  const opts = options || {};
  const tier = opts.tier || detectTier();
  const size = opts.size || 0.8;
  const group = new THREE.Group();
  const collisions = [];
  if (items.length === 0) return { group: group, collisions: collisions, dispose: function () {} };

  const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b5a42, roughness: 0.85, metalness: 0.05 });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x2a2520, roughness: 0.7, metalness: 0.3 });
  const woodParts = [];
  const metalParts = [];
  const box = new THREE.BoxGeometry(size, size, size);
  woodParts.push({ geo: box, matrix: new THREE.Matrix4().makeTranslation(0, size / 2, 0), material: woodMat });
  const halfS = size / 2;
  const barW = 0.05, barT = 0.02;
  const vBarGeo = new THREE.BoxGeometry(barW, size, barT);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {




metalParts.push({
        geo: vBarGeo,
        matrix: new THREE.Matrix4().makeTranslation(sx * (halfS + 0.001), size / 2, sz * halfS),
        material: metalMat
      });
    }
  }
  const hBarGeo = new THREE.BoxGeometry(size, barW, barT);
  for (const y of [0.02, size - 0.02]) {
    metalParts.push({
      geo: hBarGeo,
      matrix: new THREE.Matrix4().makeTranslation(0, y, halfS + 0.001),
      material: metalMat
    });
  }
  const woodMerged = mergeParts(woodParts);
  const metalMerged = mergeParts(metalParts);
  for (const p of woodParts) if (p.geo && p.geo.dispose) try { p.geo.dispose(); } catch (e) {}
  for (const p of metalParts) if (p.geo && p.geo.dispose) try { p.geo.dispose(); } catch (e) {}

  const dummy = new THREE.Object3D();
  const woodMesh = new THREE.InstancedMesh(woodMerged[0].geometry, woodMat, items.length);
  const metalMesh = new THREE.InstancedMesh(metalMerged[0].geometry, metalMat, items.length);
  woodMesh.castShadow = metalMesh.castShadow = tier === 'high';
  woodMesh.frustumCulled = metalMesh.frustumCulled = false;

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    dummy.position.set(it.x || 0, 0, it.z || 0);
    dummy.rotation.set(0, it.rotY || 0, 0);
    dummy.updateMatrix();
    woodMesh.setMatrixAt(i, dummy.matrix);
    metalMesh.setMatrixAt(i, dummy.matrix);
    const aabb = aabbForRot(halfS + 0.05, halfS + 0.05, it.rotY || 0);
    collisions.push({ x: it.x || 0, z: it.z || 0, hx: aabb.hx, hz: aabb.hz });
  }
  woodMesh.instanceMatrix.needsUpdate = true;
  metalMesh.instanceMatrix.needsUpdate = true;
  group.add(woodMesh);
  group.add(metalMesh);

  return {
    group: group,
    collisions: collisions,
    dispose: function () {
      if (group.parent) group.parent.remove(group);
      try { woodMesh.dispose(); } catch (e) {}
      try { metalMesh.dispose(); } catch (e) {}
      try { woodMerged[0].geometry.dispose(); } catch (e) {}
      try { metalMerged[0].geometry.dispose(); } catch (e) {}
    }
  };
}

// ---- Car ----
function buildCarParts(color, tier, whiteBodyMat) {
  const isLow = tier === 'low';
  const segs = isLow ? 8 : 12;
  const bodyMat = whiteBodyMat || getColorMat('car-body', color, 0.5, 0.6);
  const tireMat = getColorMat('car-tire', 0x0a0a0a, 0.9, 0.1);
  const glassMat = getColorMat('car-glass', 0x0a1018, 0.1, 0.9);
  // head and tail lamps get their own materials: mutating a cached one would
  // leak the emissive into every car sharing that cache key
  const headMat = new THREE.MeshStandardMaterial({
    color: 0x000000, roughness: 0.5, metalness: 0.5,
    emissive: new THREE.Color(0xfff0c0), emissiveIntensity: 0.8
  });
  const tailMat = new THREE.MeshStandardMaterial({
    color: 0x000000, roughness: 0.5, metalness: 0.5,
    emissive: new THREE.Color(0xcc2020), emissiveIntensity: 0.6
  });

  const groups = { body: [], tires: [], glass: [], head: [], tail: [] };

  const body = isLow
    ? new THREE.BoxGeometry(4.2, 0.7, 1.8)
    : new RoundedBoxGeometry(4.2, 0.7, 1.8, 2, 0.08);
  groups.body.push({ geo: body, matrix: new THREE.Matrix4().makeTranslation(0, 0.65, 0), material: bodyMat });

  const cabin = isLow
    ? new THREE.BoxGeometry(2.2, 0.7, 1.6)
    : new RoundedBoxGeometry(2.2, 0.7, 1.6, 2, 0.06);
  groups.body.push({ geo: cabin, matrix: new THREE.Matrix4().makeTranslation(0, 1.25, 0), material: bodyMat });

  const wheelGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.25, segs);
  for (const [x, z] of [[1.4, 0.85], [1.4, -0.85], [-1.4, 0.85], [-1.4, -0.85]]) {
    groups.tires.push({
      geo: wheelGeo,
      matrix: new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(x, 0.35, z),
      material: tireMat
    });
  }

  const glassGeo = new THREE.BoxGeometry(0.05, 0.55, 1.5);
  groups.glass.push({
    geo: glassGeo,
    matrix: new THREE.Matrix4().makeRotationZ(0.3).setPosition(1.1, 1.25, 0),
    material: glassMat
  });
  groups.glass.push({
    geo: glassGeo,
    matrix: new THREE.Matrix4().makeRotationZ(-0.3).setPosition(-1.1, 1.25, 0),
    material: glassMat
  });
  const sideGlass = new THREE.BoxGeometry(1.8, 0.5, 0.05);
  for (const sz of [-0.8, 0.8]) {
    groups.glass.push({
      geo: sideGlass,
      matrix: new THREE.Matrix4().makeTranslation(0, 1.25, sz),
      material: glassMat
    });
  }




const lightGeo = new THREE.BoxGeometry(0.1, 0.2, 0.4);
  for (const sz of [-0.6, 0.6]) {
    groups.head.push({ geo: lightGeo, matrix: new THREE.Matrix4().makeTranslation(2.1, 0.65, sz), material: headMat });
    groups.tail.push({ geo: lightGeo, matrix: new THREE.Matrix4().makeTranslation(-2.1, 0.65, sz), material: tailMat });
  }

  return groups;
}

export function createCar(options) {
  const opts = options || {};
  const tier = opts.tier || detectTier();
  const isLow = tier === 'low';
  const color = opts.color || 0x4a2020;
  const groups = buildCarParts(color, tier, null);
  const group = new THREE.Group();
  const meshes = [];
  for (const key in groups) {
    const merged = mergeParts(groups[key]);
    for (const p of groups[key]) if (p.geo && p.geo.dispose) try { p.geo.dispose(); } catch (e) {}
    for (const m of merged) {
      const mesh = new THREE.Mesh(m.geometry, m.material);
      mesh.castShadow = !isLow;
      mesh.receiveShadow = !isLow;
      group.add(mesh);
      meshes.push(mesh);
    }
  }
  group.position.set(opts.x || 0, 0, opts.z || 0);
  if (opts.rotY) group.rotation.y = opts.rotY;

  return {
    group: group,
    collision: { x: opts.x || 0, z: opts.z || 0, hx: 2.2, hz: 1.0 },
    drawCalls: meshes.length,
    dispose: function () {
      if (group.parent) group.parent.remove(group);
      for (const m of meshes) if (m.geometry) try { m.geometry.dispose(); } catch (e) {}
    }
  };
}

export function createCarPool(items, options) {
  items = items || [];
  const opts = options || {};
  const tier = opts.tier || detectTier();
  const group = new THREE.Group();
  const collisions = [];
  if (items.length === 0) return { group: group, collisions: collisions, dispose: function () {} };

  const bodyWhite = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.6 });
  const groups = buildCarParts(0, tier, bodyWhite);
  const mergedByKey = {};
  for (const key in groups) {
    mergedByKey[key] = mergeParts(groups[key]);
    for (const p of groups[key]) if (p.geo && p.geo.dispose) try { p.geo.dispose(); } catch (e) {}
  }

  const dummy = new THREE.Object3D();
  const tmpColor = new THREE.Color();
  const instancedMeshes = [];

  for (const key in mergedByKey) {
    for (const m of mergedByKey[key]) {
      const im = new THREE.InstancedMesh(m.geometry, m.material, items.length);
      im.castShadow = tier === 'high';
      im.frustumCulled = false;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        dummy.position.set(it.x || 0, 0, it.z || 0);
        dummy.rotation.set(0, it.rotY || 0, 0);
        dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
        if (key === 'body') {
          tmpColor.setHex(it.color || 0x4a2020);
          im.setColorAt(i, tmpColor);
        }
      }
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      group.add(im);
      instancedMeshes.push(im);
    }
  }

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const aabb = aabbForRot(2.2, 1.0, it.rotY || 0);
    collisions.push({ x: it.x || 0, z: it.z || 0, hx: aabb.hx, hz: aabb.hz });
  }

  return {
    group: group,
    collisions: collisions,
    dispose: function () {
      if (group.parent) group.parent.remove(group);
      for (const im of instancedMeshes) {
        try { im.dispose(); } catch (e) {}
        if (im.geometry) try { im.geometry.dispose(); } catch (e) {}
      }
    }
  };
}

// ---- Lamp post ----
export function createLampPost(options) {
  const opts = options || {};
  const tier = opts.tier || detectTier();
  const isLow = tier === 'low';
  const color = opts.color || 0xffa64d;
  const intensity = opts.intensity !== undefined ? opts.intensity : (isLow ? 14 : 22);
  const distance = opts.distance !== undefined ? opts.distance : 14;
  const withLight = opts.withLight !== false && !isLow;




const group = new THREE.Group();
  const parts = [];
  const poleMat = getColorMat('lamp-pole', 0x1c1e20, 0.7, 0.6);
  const bulbMat = new THREE.MeshBasicMaterial({ color: color });

  const pole = new THREE.CylinderGeometry(0.06, 0.08, 3.5, isLow ? 6 : 8);
  parts.push({ geo: pole, matrix: new THREE.Matrix4().makeTranslation(0, 1.75, 0), material: poleMat });

  const base = new THREE.CylinderGeometry(0.15, 0.18, 0.3, isLow ? 6 : 8);
  parts.push({ geo: base, matrix: new THREE.Matrix4().makeTranslation(0, 0.15, 0), material: poleMat });

  const head = new THREE.BoxGeometry(0.35, 0.15, 0.35);
  parts.push({ geo: head, matrix: new THREE.Matrix4().makeTranslation(0, 3.5, 0), material: poleMat });

  const bulb = new THREE.SphereGeometry(0.12, isLow ? 6 : 8, isLow ? 4 : 6);
  parts.push({ geo: bulb, matrix: new THREE.Matrix4().makeTranslation(0, 3.4, 0), material: bulbMat });

  const merged = mergeParts(parts);
  for (const p of parts) if (p.geo && p.geo.dispose) try { p.geo.dispose(); } catch (e) {}

  const meshes = [];
  for (const m of merged) {
    const mesh = new THREE.Mesh(m.geometry, m.material);
    mesh.castShadow = !isLow;
    group.add(mesh);
    meshes.push(mesh);
  }
  group.position.set(opts.x || 0, 0, opts.z || 0);
  if (opts.rotY) group.rotation.y = opts.rotY;

  let light = null;
  if (withLight) {
    light = new THREE.PointLight(color, intensity, distance, 1.8);
    light.position.set(0, 3.3, 0);
    group.add(light);
  }

  return {
    group: group,
    light: light,
    collision: { x: opts.x || 0, z: opts.z || 0, hx: 0.15, hz: 0.15 },
    dispose: function () {
      if (group.parent) group.parent.remove(group);
      for (const m of meshes) if (m.geometry) try { m.geometry.dispose(); } catch (e) {}
      if (light) try { light.dispose && light.dispose(); } catch (e) {}
    }
  };
}

export default {
  detectTier,
  createBarrel, createBarrelPool,
  createCar, createCarPool,
  createBarrier, createBarrierPool,
  createCrate, createCratePool,
  createLampPost
};

---

## جدول القرار — ماذا تستخدم

| الحالة | استخدم |
|--------|--------|
| ١-٥ براميل | `createBarrel` × ٥ (٥ draw calls) |
| ١٠+ براميل | `createBarrelPool` (١ draw call) |
| ١-٥ حواجز | `createBarrier` × ٥ |
| ١٠+ حواجز | `createBarrierPool` (١ draw call) |
| ١-٣ صناديق | `createCrate` × ٣ (٦ draw calls) |
| ٥+ صناديق | `createCratePool` (٢ draw calls) |
| ١-٣ عربيات | `createCar` × ٣ (١٥ draw call) |
| ٤+ عربيات | `createCarPool` (٥ draw calls) |
| ١-٦ لمبات | `createLampPost` (٦-١٨ draw call) |
| ٦+ لمبات | فردي، لكن مع `withLight: false` للموبايل |

---

## التركيب

js
import { createBuilding, detectTier as buildingTier } from './buildings.js';
import { createCarPool, createBarrelPool, createBarrierPool, createCratePool, createLampPost, detectTier as propTier } from './props.js';

const tier = buildingTier();  // 'low' أو 'high'

// مباني
for (const b of buildingPlan) {
  const obj = createBuilding({ width: b.w, height: b.h, depth: b.d, style: b.style, lit: b.lit, seed: b.seed, tier });
  obj.group.position.set(b.x, 0, b.z);
  obj.group.rotation.y = b.rotY || 0;
  scene.add(obj.group);
  const aabb = aabbForRot(obj.collision.hx, obj.collision.hz, b.rotY || 0);
  colliders.push({ x: b.x, z: b.z, hx: aabb.hx, hz: aabb.hz });
}

// props — pools
const barrels = createBarrelPool(barrelPositions, { tier });
scene.add(barrels.group);
colliders.push(...barrels.collisions);

const cars = createCarPool(carPositions, { tier });
scene.add(cars.group);
colliders.push(...cars.collisions);

// لمبات — فردي
for (const pos of lampPositions) {
  const lamp = createLampPost({ x: pos.x, z: pos.z, tier });
  scene.add(lamp.group);
  colliders.push(lamp.collision);
}
`

---

## الأرقام النهائية

| المشهد | Draw calls (low) | Draw calls (high) |
|--------|------------------|-------------------|
| ٢٠ مبنى | ٦٠ | ١٠٠ |
| ١٠ عربيات (pool) | ٥ | ٥ |
| ٢٠ برميل (pool) | ١ | ١ |
| ٢٠ حاجز (pool) | ١ | ١ |
| ١٠ صناديق (pool) | ٢ | ٢ |
| ٦ لمبات (فردي) | ١٢ | ١٨ |
| الإجمالي | ~٨١ | ~١٢٧ |

ميزانية الموبايل ١٠٠-١٥٠: ✗ آمنة جدًا.




ميزانية الكمبيوتر ٣٠٠+: ✗ آمنة جدًا.

---

## التحقق بعد التركيب

// اطبع الإحصائيات:
console.log('Tier:', detectTier());
console.log('Total draw calls:', renderer.info.render.calls);
console.log('Total triangles:', renderer.info.render.triangles);

// المتوقع على الموبايل (low):
// draw calls: < 120
// triangles: < 50,000
// fps: > 30

// المتوقع على الكمبيوتر (high):
// draw calls: < 200
// triangles: < 150,000
// fps: 60
لو الـdraw calls أعلى من المتوقع → في مكان تاني في الكود بيرسم boxes (fallback للمدينة أو حاجة تانية). دور على InstancedMesh أو BoxGeometry قديمة في اللعبة وبدّلها.




كده ملكش حجه بقا يخلص كله بكره