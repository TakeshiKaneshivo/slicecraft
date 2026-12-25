import * as THREE from 'three';

/**
 * Builds a studio PMREM environment map whose bottom bounce panel adapts to the active
 * tabletop color (oak / walnut / marble / slate / user custom table), so the steel blade
 * and gold ferrule physically reflect the real tabletop underneath.
 */
export function createStudioEnvMap(
  renderer: THREE.WebGLRenderer,
  tableBounceHex = 0xc99c68,
): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x282320);

  const makePanel = (
    color: number,
    intensity: number,
    w: number,
    h: number,
    pos: [number, number, number],
    rot: [number, number, number],
  ) => {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(color).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.set(...pos);
    mesh.rotation.set(...rot);
    envScene.add(mesh);
  };

  // Main key light strip (top-left) -> bright brushed steel catchlight on left bevel
  makePanel(0xfff8ef, 2.05, 10, 8, [-8, 7, -4], [Math.PI / 3, Math.PI / 4, 0]);
  // Crisp overhead studio softbox strip
  makePanel(0xe4eaf2, 0.95, 14, 4, [0, 11, 0], [Math.PI / 2, 0, 0]);
  // Dark studio negative-fill card on right -> crisp dark-steel bevel contrast
  makePanel(0x1b2027, 1.0, 14, 10, [9, 4, 2], [Math.PI / 3, -Math.PI / 2.6, 0]);
  // Dynamic tabletop color bounce below
  makePanel(tableBounceHex, 0.85, 20, 20, [0, -6, 0], [-Math.PI / 2, 0, 0]);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  envScene.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
  });
  return rt.texture;
}

/**
 * Generates a fine procedural longitudinal brushed-steel texture (used for roughness + bump)
 * so the blade shows realistic satin stainless micro-grain against photorealistic tabletops.
 */
function createBrushedSteelTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, w, h);

  // Deterministic PRNG for clean repeatable fine brushed steel streaks
  let seed = 0x3b9aca07;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = 0; i < 420; i++) {
    const y = rand() * h;
    const bandH = 0.6 + rand() * 1.9;
    const lum = Math.round(92 + rand() * 88);
    ctx.fillStyle = `rgba(${lum},${lum},${lum},0.42)`;
    ctx.fillRect(0, y, w, bandH);
  }

  // Slight honed bright polish band along lower cutting bevel
  const edgeGrad = ctx.createLinearGradient(0, 0, w, 0);
  edgeGrad.addColorStop(0, 'rgba(65,65,65,0.45)');
  edgeGrad.addColorStop(0.25, 'rgba(130,130,130,0.0)');
  edgeGrad.addColorStop(0.75, 'rgba(130,130,130,0.0)');
  edgeGrad.addColorStop(1, 'rgba(65,65,65,0.45)');
  ctx.fillStyle = edgeGrad;
  ctx.fillRect(0, 0, w, h);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 3);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Updates environment map across all MeshStandardMaterials inside the knife group
 * when the user switches tabletops (oak / walnut / marble / slate / custom).
 */
export function applyKnifeEnvMap(knifeGroup: THREE.Group, envMap: THREE.Texture): void {
  knifeGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
      obj.material.envMap = envMap;
      obj.material.needsUpdate = true;
    }
  });
}

/**
 * Procedurally creates the signature slicing katana/knife with brushed stainless steel bevels,
 * honed bright edge strip, gold ferrule, and glossy crimson lacquered handle.
 */
export function createKnifeMesh(envMap: THREE.Texture): THREE.Group {
  const group = new THREE.Group();
  const brushedTex = createBrushedSteelTexture();

  // 1. Sleek tapered katana-style metallic blade with crisp multi-faceted bevels
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0.0, 0.0); // Razor cutting edge at y = 0
  bladeShape.lineTo(0.022, 0.065);
  bladeShape.lineTo(0.056, 0.21);
  bladeShape.lineTo(0.028, 0.255); // Brushed spine bevel
  bladeShape.lineTo(-0.028, 0.255);
  bladeShape.lineTo(-0.056, 0.21);
  bladeShape.lineTo(-0.022, 0.065);
  bladeShape.closePath();

  const bladeLength = 5.75; // Extends from collar (z = +2.10) past far slab edge (z = -3.65)
  const bladeGeom = new THREE.ExtrudeGeometry(bladeShape, {
    depth: bladeLength,
    bevelEnabled: false,
    steps: 24,
  });

  const posAttr = bladeGeom.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const rawZ = posAttr.getZ(i);
    const t = rawZ / bladeLength;
    const zWorld = 2.10 - rawZ;
    const widthScale = 1.0 - 0.36 * Math.pow(t, 1.5);
    const heightScale = 1.0 - 0.22 * Math.pow(t, 2.2);
    posAttr.setXYZ(
      i,
      posAttr.getX(i) * widthScale,
      posAttr.getY(i) * heightScale,
      zWorld,
    );
  }
  bladeGeom.computeVertexNormals();

  const bladeMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xc1cbd5),
    metalness: 0.90,
    roughness: 0.30,
    roughnessMap: brushedTex,
    bumpMap: brushedTex,
    bumpScale: 0.0022,
    envMap,
    envMapIntensity: 1.12,
  });
  const bladeMesh = new THREE.Mesh(bladeGeom, bladeMat);
  group.add(bladeMesh);

  // Subtle brushed steel center ridge strip (cool satin silver catchlight)
  const spineGeom = new THREE.BoxGeometry(0.032, 0.014, bladeLength * 0.96);
  const spineMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xdbe2ea),
    metalness: 0.94,
    roughness: 0.20,
    envMap,
    envMapIntensity: 1.08,
  });
  const spineMesh = new THREE.Mesh(spineGeom, spineMat);
  spineMesh.position.set(-0.012, 0.246, 2.10 - bladeLength * 0.48);
  group.add(spineMesh);

  // 2. Gold metallic collar / ferrule (habaki) right past slab bottom/right edge
  const goldMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xebbd4a),
    metalness: 0.91,
    roughness: 0.21,
    roughnessMap: brushedTex,
    envMap,
    envMapIntensity: 1.32,
  });

  const collarGeom = new THREE.CylinderGeometry(0.088, 0.094, 0.24, 24);
  collarGeom.rotateX(Math.PI / 2);
  const collarMesh = new THREE.Mesh(collarGeom, goldMat);
  collarMesh.position.set(0, 0.135, 2.21);
  group.add(collarMesh);

  const bolsterGeom = new THREE.CylinderGeometry(0.072, 0.088, 0.06, 24);
  bolsterGeom.rotateX(Math.PI / 2);
  const bolsterMesh = new THREE.Mesh(bolsterGeom, goldMat);
  bolsterMesh.position.set(0, 0.135, 2.07);
  group.add(bolsterMesh);

  // 3. Glossy crimson-red lacquered cylindrical handle
  const redHandleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xc4161e),
    metalness: 0.14,
    roughness: 0.22,
    envMap,
    envMapIntensity: 0.92,
  });

  const handleLen = 1.85;
  const handleGeom = new THREE.CylinderGeometry(0.088, 0.082, handleLen, 24);
  handleGeom.rotateX(Math.PI / 2);
  const handleMesh = new THREE.Mesh(handleGeom, redHandleMat);
  handleMesh.position.set(0, 0.135, 2.33 + handleLen / 2);
  group.add(handleMesh);

  const bandGeom = new THREE.CylinderGeometry(0.090, 0.090, 0.045, 24);
  bandGeom.rotateX(Math.PI / 2);
  const bandMesh = new THREE.Mesh(bandGeom, goldMat);
  bandMesh.position.set(0, 0.135, 2.74);
  group.add(bandMesh);

  const pommelGeom = new THREE.SphereGeometry(0.083, 20, 14);
  const pommelMesh = new THREE.Mesh(pommelGeom, goldMat);
  pommelMesh.position.set(0, 0.135, 2.33 + handleLen);
  group.add(pommelMesh);

  return group;
}
