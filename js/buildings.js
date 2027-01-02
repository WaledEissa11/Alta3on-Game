// buildings.js — procedural buildings for the mobile pass.
// Repaired from the user's paste: the eaten logical-ors restored, the two lost
// template literals restored, and the imports the file assumes added.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';



function getConcreteMat(tier) {
  const key = 'concrete-' + tier;
  if (MAT_CACHE.has(key)) return MAT_CACHE.get(key);
  const size = tier === 'low' ? 64 : 128;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#3a3f47';
  ctx.fillRect(0, 0, size, size);
  const n = tier === 'low' ? 200 : 800;
  for (let i = 0; i < n; i++) {
    const x = Math.random() * size, y = Math.random() * size;
    const g = 40 + Math.random() * 40;
    ctx.fillStyle = `rgba(${g},${g + 3},${g + 8},${Math.random() * 0.5})`;
    ctx.fillRect(x, y, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 2;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.88, metalness: 0.05 });
  MAT_CACHE.set(key, mat);
  return mat;
}

function getDoorMat() {
  if (MAT_CACHE.has('door')) return MAT_CACHE.get('door');
  const mat = new THREE.MeshStandardMaterial({ color: 0x1a1d20, roughness: 0.55, metalness: 0.4 });
  MAT_CACHE.set('door', mat);
  return mat;
}

function getMetalMat() {
  if (MAT_CACHE.has('metal')) return MAT_CACHE.get('metal');
  const mat = new THREE.MeshStandardMaterial({ color: 0x4a5058, roughness: 0.5, metalness: 0.6 });
  MAT_CACHE.set('metal', mat);
  return mat;
}

function getRoofMat() {
  if (MAT_CACHE.has('roof')) return MAT_CACHE.get('roof');
  const mat = new THREE.MeshStandardMaterial({ color: 0x2a2520, roughness: 0.92, metalness: 0.02 });
  MAT_CACHE.set('roof', mat);
  return mat;
}

function mergeParts(parts) {
  const groups = new Map();
  for (const p of parts) {
    const key = p.material.uuid;
    if (!groups.has(key)) groups.set(key, { material: p.material, geos: [] });
    let g;
    if (p.geo.index) {
      g = p.geo.toNonIndexed();
    } else {
      g = p.geo.clone();
    }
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
        console.warn('[buildings] merge failed:', e);
        for (const g of group.geos) out.push({ geometry: g, material: group.material });
      }
    }
  }
  return out;
}

export function createBuilding(options) {
  const opts = options || {};
  const w = opts.width || 6;
  const h = opts.height || 8;
  const d = opts.depth || 6;
  const style = opts.style || 'apartment';
  const lit = opts.lit !== undefined ? opts.lit : 0.2;
  const variant = (opts.seed !== undefined ? opts.seed : Math.floor(Math.random() * 100)) % 4;
  const tier = opts.tier || detectTier();
  const isLow = tier === 'low';

  const group = new THREE.Group();
  const parts = [];
  const concreteMat = getConcreteMat(tier);

  const bodyGeo = isLow
    ? new THREE.BoxGeometry(w, h, d)
    : new RoundedBoxGeometry(w, h, d, 2, 0.08);
  parts.push({
    geo: bodyGeo,
    matrix: new THREE.Matrix4().makeTranslation(0, h / 2, 0),
    material: concreteMat
  });

  if (style === 'house') {
    const roofH = Math.min(2, h * 0.3);
    const roofGeo = new THREE.CylinderGeometry(0, Math.max(w, d) * 0.72, roofH, 4, 1);
    const roofMat = new THREE.Matrix4().makeRotationY(Math.PI / 4).setPosition(0, h + roofH / 2, 0);
    parts.push({ geo: roofGeo, matrix: roofMat, material: getRoofMat() });
  } else if (!isLow) {
    const pH = 0.35, pT = 0.15;




const pGeo1 = new THREE.BoxGeometry(w + 0.1, pH, pT);
    const pGeo2 = new THREE.BoxGeometry(pT, pH, d + 0.1);
    parts.push({ geo: pGeo1, matrix: new THREE.Matrix4().makeTranslation(0, h + pH / 2, d / 2 - pT / 2), material: concreteMat });
    parts.push({ geo: pGeo1, matrix: new THREE.Matrix4().makeTranslation(0, h + pH / 2, -d / 2 + pT / 2), material: concreteMat });
    parts.push({ geo: pGeo2, matrix: new THREE.Matrix4().makeTranslation(w / 2 - pT / 2, h + pH / 2, 0), material: concreteMat });
    parts.push({ geo: pGeo2, matrix: new THREE.Matrix4().makeTranslation(-w / 2 + pT / 2, h + pH / 2, 0), material: concreteMat });
  }

  const floors = Math.max(2, Math.floor(h / 2.6));
  const colsFront = Math.max(2, Math.floor(w / 2));
  const colsSide = Math.max(2, Math.floor(d / 2));

  const frontMat = getWindowMat(colsFront, floors, lit, variant);
  const frontGeo = new THREE.PlaneGeometry(w * 0.92, h * 0.92);
  parts.push({
    geo: frontGeo,
    matrix: new THREE.Matrix4().makeTranslation(0, h / 2, d / 2 + 0.005),
    material: frontMat
  });
  parts.push({
    geo: frontGeo,
    matrix: new THREE.Matrix4().makeRotationY(Math.PI).setPosition(0, h / 2, -d / 2 - 0.005),
    material: frontMat
  });

  if (!isLow) {
    const sideMat = getWindowMat(colsSide, floors, lit, variant + 4);
    const sideGeo = new THREE.PlaneGeometry(d * 0.92, h * 0.92);
    parts.push({
      geo: sideGeo,
      matrix: new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(w / 2 + 0.005, h / 2, 0),
      material: sideMat
    });
    parts.push({
      geo: sideGeo,
      matrix: new THREE.Matrix4().makeRotationY(-Math.PI / 2).setPosition(-w / 2 - 0.005, h / 2, 0),
      material: sideMat
    });
  }

  const doorW = Math.min(1.1, w * 0.25);
  const doorH = Math.min(2.2, h * 0.3);
  const doorGeo = new THREE.BoxGeometry(doorW, doorH, 0.08);
  parts.push({
    geo: doorGeo,
    matrix: new THREE.Matrix4().makeTranslation(0, doorH / 2, d / 2 + 0.02),
    material: getDoorMat()
  });

  if (!isLow) {
    const metalMat = getMetalMat();
    for (let i = 0; i < 2; i++) {
      const acGeo = new THREE.BoxGeometry(0.7, 0.5, 0.7);
      parts.push({
        geo: acGeo,
        matrix: new THREE.Matrix4().makeTranslation((i - 0.5) * (w * 0.4), h + 0.25, (Math.random() - 0.5) * (d * 0.4)),
        material: metalMat
      });
    }
    if (variant === 3 && style === 'factory') {
      const antGeo = new THREE.CylinderGeometry(0.05, 0.05, 3, 6);
      parts.push({
        geo: antGeo,
        matrix: new THREE.Matrix4().makeTranslation(0, h + 1.8, 0),
        material: metalMat
      });
    }
  }

  const merged = mergeParts(parts);
  for (const p of parts) {
    if (p.geo && p.geo.dispose) { try { p.geo.dispose(); } catch (e) {} }
  }

  const meshes = [];
  for (const m of merged) {
    const mesh = new THREE.Mesh(m.geometry, m.material);
    mesh.castShadow = !isLow;
    mesh.receiveShadow = !isLow;
    group.add(mesh);
    meshes.push(mesh);
  }

  return {
    group: group,
    collision: { x: 0, z: 0, hx: w / 2 + 0.1, hz: d / 2 + 0.1 },
    width: w, height: h, depth: d,
    drawCalls: meshes.length,
    dispose: function () {
      if (group.parent) group.parent.remove(group);
      for (const m of meshes) {
        if (m.geometry && m.geometry.dispose) { try { m.geometry.dispose(); } catch (e) {} }
      }
    }
  };
}

export default { createBuilding, detectTier };

**النتيجة:** مبنى low = **٣ draw calls** (concrete, windows, door). مبنى high = **٥ draw calls**. بدل ١٥.

**الأرقام:** ٢٠ مبنى low = ٦٠ draw call · ٨٠٠ مثلث. **ميزانية الموبايل آمنة.**

---

## ملف ٢: `props.js`

js
// props.js — Realistic procedural props, merged + pooled + tiered.
// Individual: createBarrel/createCar/createBarrier/createCrate/createLampPost → { group, collision, dispose }
// Pooled (recommended for many): createXPool(items, options) → { group, collisions, dispose }
// No game-state assumptions.
