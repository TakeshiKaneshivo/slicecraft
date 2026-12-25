import * as THREE from 'three';

/**
 * Builds a clean procedural studio environment map so the metallic blade
 * and gold collar show realistic longitudinal sheen without external HDR files.
 */
export function createStudioEnvMap(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x282320);

  // Soft overhead studio softbox strips for crisp metallic blade reflections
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
  makePanel(0xfff8ef, 1.9, 10, 8, [-8, 7, -4], [Math.PI / 3, Math.PI / 4, 0]);
  // Subtle overhead soft fill (prevents blown-out pure white blade)
  makePanel(0xdce3ec, 0.85, 14, 4, [0, 11, 0], [Math.PI / 2, 0, 0]);
  // Dark studio side card on right -> gives crisp metallic dark-steel contrast on right half of blade
  makePanel(0x1f242b, 1.0, 14, 10, [9, 4, 2], [Math.PI / 3, -Math.PI / 2.6, 0]);
  // Warm tabletop bounce below
  makePanel(0xc89a64, 0.65, 18, 18, [0, -6, 0], [-Math.PI / 2, 0, 0]);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return rt.texture;
}

/**
 * Procedurally creates the signature slicing katana/knife:
 * - Local origin (0, 0, 0) = center of cutting edge over slab center
 * - Blade runs along -Z (pointing UP on screen when rotY = 0)
 * - Gold collar + glossy red handle extend along +Z (BOTTOM on screen when rotY = 0)
 */
export function createKnifeMesh(envMap: THREE.Texture): THREE.Group {
  const group = new THREE.Group();

  // 1. Sleek tapered katana-style metallic blade with angled bevels for crisp silver-gray contrast
  const bladeShape = new THREE.Shape();
  bladeShape.moveTo(0.0, 0.0); // Sharp cutting edge at y = 0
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

  // Position so blade starts at collar z = +2.10 and extends to -3.65, with gentle taper toward tip
  const posAttr = bladeGeom.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const rawZ = posAttr.getZ(i); // 0 .. bladeLength
    const t = rawZ / bladeLength; // 0 at collar, 1 at tip
    const zWorld = 2.10 - rawZ;
    // Slight width & height taper near tip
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
    color: new THREE.Color(0xb8c2cc),
    metalness: 0.88,
    roughness: 0.26,
    envMap,
    envMapIntensity: 1.05,
  });
  const bladeMesh = new THREE.Mesh(bladeGeom, bladeMat);
  group.add(bladeMesh);

  // Subtle brushed steel center ridge strip (cool silver, not pure white)
  const spineGeom = new THREE.BoxGeometry(0.032, 0.014, bladeLength * 0.96);
  const spineMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xd2dae2),
    metalness: 0.92,
    roughness: 0.22,
    envMap,
    envMapIntensity: 1.0,
  });
  const spineMesh = new THREE.Mesh(spineGeom, spineMat);
  spineMesh.position.set(-0.012, 0.246, 2.10 - bladeLength * 0.48);
  group.add(spineMesh);

  // 2. Gold metallic collar / ferrule (habaki) right past slab bottom/right edge
  const goldMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xe8b944),
    metalness: 0.90,
    roughness: 0.22,
    envMap,
    envMapIntensity: 1.3,
  });

  const collarGeom = new THREE.CylinderGeometry(0.088, 0.094, 0.24, 24);
  collarGeom.rotateX(Math.PI / 2);
  const collarMesh = new THREE.Mesh(collarGeom, goldMat);
  collarMesh.position.set(0, 0.135, 2.21);
  group.add(collarMesh);

  // Small stepped gold rim ring between collar and blade
  const bolsterGeom = new THREE.CylinderGeometry(0.072, 0.088, 0.06, 24);
  bolsterGeom.rotateX(Math.PI / 2);
  const bolsterMesh = new THREE.Mesh(bolsterGeom, goldMat);
  bolsterMesh.position.set(0, 0.135, 2.07);
  group.add(bolsterMesh);

  // 3. Glossy crimson-red cylindrical handle (extends neatly into frame margin / full handle in 9:16)
  const redHandleMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0xc4161e),
    metalness: 0.12,
    roughness: 0.26,
    envMap,
    envMapIntensity: 0.85,
  });

  const handleLen = 1.85;
  const handleGeom = new THREE.CylinderGeometry(0.088, 0.082, handleLen, 24);
  handleGeom.rotateX(Math.PI / 2);
  const handleMesh = new THREE.Mesh(handleGeom, redHandleMat);
  handleMesh.position.set(0, 0.135, 2.33 + handleLen / 2);
  group.add(handleMesh);

  // Signature thin gold accent band on the red handle (matches video's red handle trim)
  const bandGeom = new THREE.CylinderGeometry(0.090, 0.090, 0.045, 24);
  bandGeom.rotateX(Math.PI / 2);
  const bandMesh = new THREE.Mesh(bandGeom, goldMat);
  bandMesh.position.set(0, 0.135, 2.74);
  group.add(bandMesh);

  // Rounded gold end-cap pommel (looks handsome when fully visible in 9:16 portrait mode)
  const pommelGeom = new THREE.SphereGeometry(0.083, 20, 14);
  const pommelMesh = new THREE.Mesh(pommelGeom, goldMat);
  pommelMesh.position.set(0, 0.135, 2.33 + handleLen);
  group.add(pommelMesh);

  return group;
}
