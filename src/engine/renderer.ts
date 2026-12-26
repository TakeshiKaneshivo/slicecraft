import * as THREE from 'three';
import {
  createHandAssetTextures,
  createHandShadowBounds,
  createHandTexturesFromSources,
  createLeftHandAssetTextures,
  createLeftHandShadowBounds,
  type PreprocessedHandData,
} from './handAssets';
import {
  createHelperHandRig,
  createPhotorealHandRig,
  type HandLocalBounds,
  type HelperLeftHandRig,
  type PhotorealHandRig,
} from './handKnifeRig';
import {
  createMaterialDetailTexture,
  createMaterialDetailTextureFromSource,
  getMaterialDetailMeta,
} from './materialAssets';
import {
  createSharedSlabUniforms,
  createSlabSideMaterial,
  createSlabTopMaterial,
  fillBevelParams,
  getMaterialStyleIndex,
  type SlabUniforms,
} from './slabShader';
import {
  createCustomTableAsset,
  createPresetTableTexture,
  createTableTextureFromSource,
  CUSTOM_TABLE_PBR,
  getTablePreset,
  type CustomTableAsset,
  type PresetTableStyle,
} from './tableAssets';
import { createTableMaterial, type TableUniforms } from './tableShader';
import {
  evaluateShutterProbe,
  evaluateTimeline,
  SLAB_HEIGHT,
  SLAB_SIZE,
  type EvaluateTimelineOptions,
  type ShutterMotionProbe,
} from './timeline';
import type {
  AspectRatio,
  ExportRenderPathCounts,
  HandStyle,
  HumanizeLevel,
  ImagePyramid,
  KnifeMotionStyle,
  MaterialStyle,
  MotionBlurSamples,
  TableStyle,
  TimelineSchedule,
  TimelineState,
  TurnMode,
} from './types';
import { createVoronoiLutTexture } from './voronoiLut';

// Exact zero-mean sub-pixel SSAA patterns so transitioning between 1x/2x/4x/8x never shifts the frame
const JITTER_1: ReadonlyArray<readonly [number, number]> = [[0, 0]];
const JITTER_2: ReadonlyArray<readonly [number, number]> = [
  [-0.25, -0.25],
  [0.25, 0.25],
];
// Classic 4x Rotated Grid Super-Sampling (RGSS), exact zero mean
const JITTER_4: ReadonlyArray<readonly [number, number]> = [
  [-0.375, -0.125],
  [0.125, -0.375],
  [0.375, 0.125],
  [-0.125, 0.375],
];
// Zero-mean Halton (2, 3) 8-sample sequence
const JITTER_8: ReadonlyArray<readonly [number, number]> = [
  [-0.4375, -0.388889],
  [0.0625, -0.055556],
  [-0.1875, 0.277778],
  [0.3125, -0.277778],
  [-0.3125, 0.055556],
  [0.1875, 0.388889],
  [-0.0625, -0.166667],
  [0.4375, 0.166667],
];

const TAN_HALF_FOV = Math.tan((26 * Math.PI) / 360); // tan(13 deg)

function getJitterTable(samples: number): ReadonlyArray<readonly [number, number]> {
  if (samples <= 1) return JITTER_1;
  if (samples === 2) return JITTER_2;
  if (samples <= 4) return JITTER_4;
  return JITTER_8;
}

function computeShutterMotionFromProbe(
  probe: ShutterMotionProbe,
  mid: TimelineState,
): number {
  let maxTravel = Math.abs(probe.boardRotY - mid.boardRotY) * 2.83;

  if (probe.knifeVisible || mid.knife.visible) {
    // Camera views from ~80 deg overhead: compute true XZ blade-center travel + damped vertical foreshortening
    const rotA = probe.knifeRotY + probe.knifeYawDrift;
    const rotB = mid.knife.rotY + mid.knife.yawDrift;
    const cxA = probe.knifeX + Math.sin(rotA) * probe.knifeDrawOffset;
    const czA = probe.knifeZ + Math.cos(rotA) * probe.knifeDrawOffset;
    const cxB = mid.knife.x + Math.sin(rotB) * mid.knife.drawOffset;
    const czB = mid.knife.z + Math.cos(rotB) * mid.knife.drawOffset;

    const dx = cxA - cxB;
    const dz = czA - czB;
    const dy = (probe.knifeY - mid.knife.y) * 0.22;
    const lin = Math.hypot(dx, dy, dz);
    const ang =
      Math.abs(rotA - rotB) * 2.1 +
      Math.abs(probe.knifePitch - mid.knife.pitch) * 1.1;
    const rightTravel = lin + ang;
    if (rightTravel > maxTravel) maxTravel = rightTravel;
  }

  if (probe.leftVisible || mid.leftHand.visible) {
    const lx = probe.leftX - mid.leftHand.x;
    const ly = (probe.leftY - mid.leftHand.y) * 0.22;
    const lz = probe.leftZ - mid.leftHand.z;
    const leftTravel =
      Math.hypot(lx, ly, lz) + Math.abs(probe.leftRotY - mid.leftHand.rotY) * 1.6;
    if (leftTravel > maxTravel) maxTravel = leftTravel;
  }

  return maxTravel;
}

function projectLocalBoundsToWorldAabb(
  bounds: HandLocalBounds,
  centerX: number,
  centerZ: number,
  rotY: number,
  margin: number,
  out: Float64Array,
): void {
  const x0 = bounds[0] - margin;
  const x1 = bounds[1] + margin;
  const z0 = bounds[2] - margin;
  const z1 = bounds[3] + margin;
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);

  // Three.js Y-rotation maps local (x, z) -> world (x*c + z*s, -x*s + z*c)
  const wx0 = centerX + x0 * c + z0 * s;
  const wz0 = centerZ - x0 * s + z0 * c;
  const wx1 = centerX + x1 * c + z0 * s;
  const wz1 = centerZ - x1 * s + z0 * c;
  const wx2 = centerX + x0 * c + z1 * s;
  const wz2 = centerZ - x0 * s + z1 * c;
  const wx3 = centerX + x1 * c + z1 * s;
  const wz3 = centerZ - x1 * s + z1 * c;

  out[0] = Math.min(wx0, wx1, wx2, wx3);
  out[1] = Math.max(wx0, wx1, wx2, wx3);
  out[2] = Math.min(wz0, wz1, wz2, wz3);
  out[3] = Math.max(wz0, wz1, wz2, wz3);
}

export interface PreloadedSceneAssets {
  tableBitmap?: ImageBitmap | null;
  tablePbrParams?: readonly [number, number, number, number];
  tableBgHex?: number;
  handColorData?: PreprocessedHandData | null;
  handShadowBitmap?: ImageBitmap | null;
  leftHandColorData?: PreprocessedHandData | null;
  leftHandShadowBitmap?: ImageBitmap | null;
  matDetailBitmap?: ImageBitmap | null;
}

export interface SliceRendererOptions {
  preserveDrawingBuffer?: boolean;
  preloadedAssets?: PreloadedSceneAssets;
  maxAnisotropyCap?: number;
  enableMsaa?: boolean;
}

const ACCUM_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const ACCUM_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uSource;
uniform float uWeight;
varying vec2 vUv;
void main() {
  vec4 c = texture2D(uSource, vUv);
  gl_FragColor = vec4(c.rgb * uWeight, 1.0);
}
`;

const ACCUM_RGBA_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uSource;
uniform float uWeight;
varying vec2 vUv;
void main() {
  gl_FragColor = texture2D(uSource, vUv) * uWeight;
}
`;

const PRESENT_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uAccum;
varying vec2 vUv;

vec3 linearToSrgb(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  vec3 low = clamped * 12.92;
  vec3 high = 1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, step(clamped, vec3(0.0031308)));
}

void main() {
  vec3 linearCol = texture2D(uAccum, vUv).rgb;
  linearCol = linearCol / (vec3(1.0) + linearCol * 0.12);
  vec3 srgb = clamp(linearToSrgb(linearCol), 0.0, 1.0);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

const PRESENT_COMPOSITE_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uBg;
uniform sampler2D uHandAccum;
varying vec2 vUv;

vec3 linearToSrgb(vec3 c) {
  vec3 clamped = max(c, vec3(0.0));
  vec3 low = clamped * 12.92;
  vec3 high = 1.055 * pow(clamped, vec3(1.0 / 2.4)) - 0.055;
  return mix(high, low, step(clamped, vec3(0.0031308)));
}

void main() {
  vec3 bg = texture2D(uBg, vUv).rgb;
  vec4 hand = texture2D(uHandAccum, vUv);
  vec3 linearCol = bg * max(0.0, 1.0 - hand.a) + hand.rgb;
  linearCol = linearCol / (vec3(1.0) + linearCol * 0.12);
  vec3 srgb = clamp(linearToSrgb(linearCol), 0.0, 1.0);
  gl_FragColor = vec4(srgb, 1.0);
}
`;

export class SliceSceneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private readonly lightDir = new THREE.Vector3(-0.46, 0.80, -0.38).normalize();
  private readonly slabGroup: THREE.Group;
  private readonly tableMesh: THREE.Mesh;
  private readonly slabMaterials: THREE.ShaderMaterial[] = [];
  private readonly slabUniforms: SlabUniforms;
  private readonly tableUniforms: TableUniforms;
  private readonly tablePlaceholderTex: THREE.DataTexture;
  private readonly handShadowPlaceholderTex: THREE.DataTexture;
  private readonly matDetailPlaceholderTex: THREE.DataTexture;
  private readonly handRig: PhotorealHandRig;
  private readonly leftHandRig: HelperLeftHandRig;
  private readonly maxAnisoCap: number;
  private readonly rtType: THREE.TextureDataType;
  private readonly supportedMsaaSamples: number;
  private msaaSamples: number;
  private readonly rightAabbTmp = new Float64Array(4);
  private readonly leftAabbTmp = new Float64Array(4);

  private activePresetTableTex: THREE.Texture | null = null;
  private customTableAsset: CustomTableAsset | null = null;
  private tableStyle: TableStyle = 'oak-craft';
  private loadedTableStyle: PresetTableStyle | null = null;
  private tableLoadVersion = 0;
  private pendingTablePromise: Promise<void> | null = null;

  private activeHandColorTex: THREE.Texture | null = null;
  private activeHandShadowTex: THREE.Texture | null = null;
  private activeLeftHandColorTex: THREE.Texture | null = null;
  private activeLeftHandShadowTex: THREE.Texture | null = null;
  private handStyle: HandStyle = 'glove-chef';
  private loadedHandStyle: HandStyle | null = null;
  private handLoadVersion = 0;
  private pendingHandPromise: Promise<void> | null = null;

  private materialStyle: MaterialStyle = 'jelly';
  private loadedMaterialStyle: MaterialStyle | null = null;
  private materialIndex = 1;
  private activeMatDetailTex: THREE.Texture | null = null;
  private voronoiLutTex: THREE.DataTexture | null = null;
  private matLoadVersion = 0;
  private pendingMatPromise: Promise<void> | null = null;
  private exportStats: ExportRenderPathCounts = {
    singleDirect: 0,
    singleRt: 0,
    splitDirect: 0,
    splitOverlap: 0,
    fullMulti: 0,
    totalSamples: 0,
  };

  private lastBevelBeforeKey = '';
  private lastBevelAfterKey = '';

  private onAssetReady?: () => void;

  private motionStyle: KnifeMotionStyle = 'draw-slice';
  private humanizeLevel: HumanizeLevel = 'vivid';
  private turnMode: TurnMode = 'board-turn';
  private enableLeftHand = true;
  private pyramid: ImagePyramid;
  private aspectRatio: AspectRatio = '1:1';
  private width = 720;
  private height = 720;

  // Offscreen render targets (lazily allocated, capability-safe HalfFloat + MSAA)
  private sceneRTMsaa: THREE.WebGLRenderTarget | null = null;
  private sceneRTNoMsaa: THREE.WebGLRenderTarget | null = null;
  private accumRT: THREE.WebGLRenderTarget | null = null;
  private handRT: THREE.WebGLRenderTarget | null = null;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly accumMat: THREE.ShaderMaterial;
  private readonly accumRgbaMat: THREE.ShaderMaterial;
  private readonly presentMat: THREE.ShaderMaterial;
  private readonly presentCompositeMat: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;

  private disposed = false;

  constructor(
    canvas: HTMLCanvasElement | OffscreenCanvas,
    initialPyramid: ImagePyramid,
    materialStyle: MaterialStyle = 'jelly',
    aspectRatio: AspectRatio = '1:1',
    tableStyle: TableStyle = 'oak-craft',
    handStyle: HandStyle = 'glove-chef',
    motionStyle: KnifeMotionStyle = 'draw-slice',
    onAssetReady?: () => void,
    humanizeLevel: HumanizeLevel = 'vivid',
    turnMode: TurnMode = 'board-turn',
    enableLeftHand = true,
    options?: SliceRendererOptions,
  ) {
    this.pyramid = initialPyramid;
    this.materialStyle = materialStyle;
    this.materialIndex = getMaterialStyleIndex(materialStyle);
    this.aspectRatio = aspectRatio;
    this.tableStyle = tableStyle;
    this.handStyle = handStyle;
    this.motionStyle = motionStyle;
    this.humanizeLevel = humanizeLevel;
    this.turnMode = turnMode;
    this.enableLeftHand = enableLeftHand;
    this.onAssetReady = onAssetReady;

    // 3D scene always renders into offscreen RT and presents a fullscreen quad -> default FB MSAA is dead weight
    this.renderer = new THREE.WebGLRenderer({
      canvas: canvas as HTMLCanvasElement,
      antialias: false,
      alpha: false,
      preserveDrawingBuffer: options?.preserveDrawingBuffer ?? true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    // Critical for multi-sample additive accumulation into accumRT:
    // default autoClear=true wipes accumRT to black before every sample k, destroying all prior samples
    // and causing 1/N brightness flicker when effectiveSamples changes dynamically per frame.
    // Main 3D scene clears explicitly via clear(true, true, false) and scene.background; fullscreen quads overwrite.
    this.renderer.autoClear = false;
    this.maxAnisoCap = Math.max(1, Math.min(4, options?.maxAnisotropyCap ?? 4));

    const gl = this.renderer.getContext();
    const isWebGL2 = this.renderer.capabilities.isWebGL2;
    const supportsHalfFloatRT =
      isWebGL2 &&
      Boolean(
        gl.getExtension('EXT_color_buffer_float') ||
          gl.getExtension('EXT_color_buffer_half_float'),
      );
    this.rtType = supportsHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType;
    const maxSamples = isWebGL2
      ? Number(gl.getParameter((gl as WebGL2RenderingContext).MAX_SAMPLES) || 0)
      : 0;
    this.supportedMsaaSamples = isWebGL2 && maxSamples >= 2 ? 2 : 0;
    this.msaaSamples = options?.enableMsaa === false ? 0 : this.supportedMsaaSamples;

    const initMeta = getTablePreset(tableStyle === 'custom' ? 'oak-craft' : tableStyle);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(options?.preloadedAssets?.tableBgHex ?? initMeta.bgHex);

    this.camera = new THREE.PerspectiveCamera(26, 1, 0.5, 80);

    this.handShadowPlaceholderTex = new THREE.DataTexture(
      new Uint8Array([0, 0, 0, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    this.handShadowPlaceholderTex.needsUpdate = true;

    // Exact 128/255 mid-gray placeholder so (tex.r - 0.5) = 0 while async material map loads
    this.matDetailPlaceholderTex = new THREE.DataTexture(
      new Uint8Array([128, 128, 128, 255]),
      1,
      1,
      THREE.RGBAFormat,
    );
    this.matDetailPlaceholderTex.needsUpdate = true;

    const fallbackTex =
      initialPyramid.textures.get('1x1') ?? initialPyramid.textures.values().next().value!;
    this.slabUniforms = createSharedSlabUniforms(
      fallbackTex,
      this.lightDir,
      materialStyle,
      this.handShadowPlaceholderTex,
      createHandShadowBounds(),
      createLeftHandShadowBounds(),
      this.matDetailPlaceholderTex,
    );

    // 1. 3D Slab FIRST for hardware Early-Z rejection (~50% tabletop pixels skipped!)
    this.slabGroup = new THREE.Group();

    const topGeom = new THREE.PlaneGeometry(SLAB_SIZE, SLAB_SIZE);
    topGeom.rotateX(-Math.PI / 2);
    const topMat = createSlabTopMaterial(this.slabUniforms, this.materialIndex);
    this.slabMaterials.push(topMat);
    const topMesh = new THREE.Mesh(topGeom, topMat);
    topMesh.position.y = SLAB_HEIGHT;
    topMesh.renderOrder = -2;
    this.slabGroup.add(topMesh);

    const half = SLAB_SIZE / 2;
    const makeWall = (
      sideType: 0 | 1 | 2 | 3,
      pos: [number, number, number],
      rotY: number,
    ) => {
      const geom = new THREE.PlaneGeometry(SLAB_SIZE, SLAB_HEIGHT);
      const sideMat = createSlabSideMaterial(this.slabUniforms, sideType, this.materialIndex);
      this.slabMaterials.push(sideMat);
      const mesh = new THREE.Mesh(geom, sideMat);
      mesh.position.set(...pos);
      mesh.rotation.y = rotY;
      mesh.renderOrder = -1;
      this.slabGroup.add(mesh);
    };

    makeWall(0, [0, SLAB_HEIGHT / 2, half], 0);
    makeWall(1, [half, SLAB_HEIGHT / 2, 0], Math.PI / 2);
    makeWall(2, [0, SLAB_HEIGHT / 2, -half], Math.PI);
    makeWall(3, [-half, SLAB_HEIGHT / 2, 0], -Math.PI / 2);

    this.scene.add(this.slabGroup);

    // 2. Photorealistic PBR Tabletop drawn AFTER slab so Early-Z culls hidden pixels underneath
    const tableGeom = new THREE.PlaneGeometry(30, 30);
    tableGeom.rotateX(-Math.PI / 2);
    const tableBuilt = createTableMaterial(this.slabUniforms, this.materialIndex);
    this.tableUniforms = tableBuilt.uniforms;
    this.tablePlaceholderTex = tableBuilt.placeholderTex;
    const tableMesh = new THREE.Mesh(tableGeom, tableBuilt.material);
    tableMesh.position.y = 0;
    tableMesh.renderOrder = 0;
    this.tableMesh = tableMesh;
    this.scene.add(tableMesh);

    // 3. Photorealistic Dual-Hand 2.5D Rigs (Left cat-claw helper + Right GPU-skinned knife hand)
    this.leftHandRig = createHelperHandRig(this.slabUniforms.uLightDir);
    this.leftHandRig.group.visible = false;
    this.scene.add(this.leftHandRig.group);

    this.handRig = createPhotorealHandRig(this.slabUniforms.uLightDir);
    this.scene.add(this.handRig.pivotGroup);

    // 4. Fullscreen accumulation + sRGB present quads
    this.accumMat = new THREE.ShaderMaterial({
      uniforms: {
        uSource: { value: null },
        uWeight: { value: 1.0 },
      },
      vertexShader: ACCUM_VERTEX,
      fragmentShader: ACCUM_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      transparent: true,
    });

    this.accumRgbaMat = new THREE.ShaderMaterial({
      uniforms: {
        uSource: { value: null },
        uWeight: { value: 1.0 },
      },
      vertexShader: ACCUM_VERTEX,
      fragmentShader: ACCUM_RGBA_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      blendEquationAlpha: THREE.AddEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
      transparent: true,
    });

    this.presentMat = new THREE.ShaderMaterial({
      uniforms: {
        uAccum: { value: null },
      },
      vertexShader: ACCUM_VERTEX,
      fragmentShader: PRESENT_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.presentCompositeMat = new THREE.ShaderMaterial({
      uniforms: {
        uBg: { value: null },
        uHandAccum: { value: null },
      },
      vertexShader: ACCUM_VERTEX,
      fragmentShader: PRESENT_COMPOSITE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.presentMat);
    this.quadScene.add(this.quadMesh);

    this.resize(this.width, this.height, aspectRatio);
    this.ensureVoronoiLutIfNeeded(Boolean(options?.preloadedAssets));

    if (options?.preloadedAssets) {
      this.applyPreloadedAssets(options.preloadedAssets, materialStyle, tableStyle);
    } else {
      void this.setTableStyle(tableStyle);
      void this.setHandStyle(handStyle);
      void this.setMaterialStyle(materialStyle);
    }
  }

  private applyPreloadedAssets(
    assets: PreloadedSceneAssets,
    materialStyle: MaterialStyle,
    tableStyle: TableStyle,
  ): void {
    const maxAniso = Math.min(this.maxAnisoCap, this.renderer.capabilities.getMaxAnisotropy());

    const matMeta = getMaterialDetailMeta(materialStyle);
    this.slabUniforms.uMatDetailParams.value.set(
      matMeta.tilingScale,
      matMeta.normalStrength,
      matMeta.albedoStrength,
      matMeta.lockOrientation,
    );
    if (assets.matDetailBitmap) {
      const tex = createMaterialDetailTextureFromSource(assets.matDetailBitmap, maxAniso);
      this.activeMatDetailTex = tex;
      this.loadedMaterialStyle = materialStyle;
      this.slabUniforms.uMatDetailMap.value = tex;
      this.slabUniforms.uHasMatDetailMap.value = 1;
      this.renderer.initTexture(tex);
    }

    if (assets.tableBitmap) {
      const tex = createTableTextureFromSource(assets.tableBitmap, maxAniso);
      this.activePresetTableTex = tex;
      if (tableStyle !== 'custom') {
        this.loadedTableStyle = tableStyle;
      }
      this.tableUniforms.uTableMap.value = tex;
      this.tableUniforms.uHasTableMap.value = 1;
      const pbr =
        assets.tablePbrParams ??
        (tableStyle === 'custom'
          ? CUSTOM_TABLE_PBR
          : getTablePreset(tableStyle).pbrParams);
      this.tableUniforms.uTablePbrParams.value.set(...pbr);
      this.renderer.initTexture(tex);
    }

    if (assets.handColorData && assets.handShadowBitmap) {
      const { colorTex, shadowTex } = createHandTexturesFromSources(
        assets.handColorData,
        assets.handShadowBitmap,
        maxAniso,
        this.maxAnisoCap,
      );
      this.activeHandColorTex = colorTex;
      this.activeHandShadowTex = shadowTex;
      this.loadedHandStyle = this.handStyle;
      this.handRig.setUvBounds(assets.handColorData.uvBounds);
      this.handRig.uniforms.uHandMap.value = colorTex;
      this.handRig.uniforms.uHasHandMap.value = 1;
      this.slabUniforms.uHandShadowMap.value = shadowTex;
      this.slabUniforms.uUseHandShadow.value = 1;
      this.renderer.initTexture(colorTex);
      this.renderer.initTexture(shadowTex);
    }

    if (assets.leftHandColorData && assets.leftHandShadowBitmap) {
      const { colorTex, shadowTex } = createHandTexturesFromSources(
        assets.leftHandColorData,
        assets.leftHandShadowBitmap,
        maxAniso,
        this.maxAnisoCap,
      );
      this.activeLeftHandColorTex = colorTex;
      this.activeLeftHandShadowTex = shadowTex;
      this.leftHandRig.setUvBounds(assets.leftHandColorData.uvBounds);
      this.leftHandRig.uniforms.uHandMap.value = colorTex;
      this.leftHandRig.uniforms.uHasHandMap.value = 1;
      this.slabUniforms.uLeftHandShadowMap.value = shadowTex;
      this.slabUniforms.uUseLeftHandShadow.value = 1;
      this.renderer.initTexture(colorTex);
      this.renderer.initTexture(shadowTex);
    }
  }

  private ensureVoronoiLutIfNeeded(eagerInit = false): void {
    if (this.materialIndex !== 2) return;
    if (!this.voronoiLutTex) {
      this.voronoiLutTex = createVoronoiLutTexture();
      this.slabUniforms.uVoronoiMap.value = this.voronoiLutTex;
      if (eagerInit) {
        this.renderer.initTexture(this.voronoiLutTex);
      }
    }
  }

  resetExportStats(): void {
    this.exportStats = {
      singleDirect: 0,
      singleRt: 0,
      splitDirect: 0,
      splitOverlap: 0,
      fullMulti: 0,
      totalSamples: 0,
    };
  }

  getExportStats(): ExportRenderPathCounts {
    return { ...this.exportStats };
  }

  getCustomTableAsset(): CustomTableAsset | null {
    return this.customTableAsset;
  }

  getSceneConfigSnapshot(): {
    materialStyle: MaterialStyle;
    tableStyle: TableStyle;
    handStyle: HandStyle;
    motionStyle: KnifeMotionStyle;
    humanizeLevel: HumanizeLevel;
    turnMode: TurnMode;
    enableLeftHand: boolean;
  } {
    return {
      materialStyle: this.materialStyle,
      tableStyle: this.tableStyle,
      handStyle: this.handStyle,
      motionStyle: this.motionStyle,
      humanizeLevel: this.humanizeLevel,
      turnMode: this.turnMode,
      enableLeftHand: this.enableLeftHand,
    };
  }

  private getEvalOptions(): EvaluateTimelineOptions {
    return {
      motionStyle: this.motionStyle,
      materialStyle: this.materialStyle,
      humanizeLevel: this.humanizeLevel,
      turnMode: this.turnMode,
      enableLeftHand: this.enableLeftHand && this.handStyle !== 'real-knife',
    };
  }

  setPyramid(pyramid: ImagePyramid): void {
    this.pyramid = pyramid;
  }

  setMaterialStyle(style: MaterialStyle): Promise<void> {
    if (style === this.materialStyle) {
      if (this.pendingMatPromise !== null) return this.pendingMatPromise;
      if (this.loadedMaterialStyle === style && this.activeMatDetailTex !== null) {
        return Promise.resolve();
      }
    }
    this.materialStyle = style;
    const nextIdx = getMaterialStyleIndex(style);
    if (nextIdx !== this.materialIndex) {
      this.materialIndex = nextIdx;
      this.lastBevelBeforeKey = '';
      this.lastBevelAfterKey = '';
      this.tableUniforms.uMaterialStyle.value = nextIdx;
      for (const mat of this.slabMaterials) {
        mat.defines.MATERIAL_STYLE = nextIdx;
        mat.needsUpdate = true;
      }
    }
    this.ensureVoronoiLutIfNeeded(false);

    const version = ++this.matLoadVersion;
    const meta = getMaterialDetailMeta(style);
    this.slabUniforms.uMatDetailParams.value.set(
      meta.tilingScale,
      meta.normalStrength,
      meta.albedoStrength,
      meta.lockOrientation,
    );

    const maxAniso = Math.min(this.maxAnisoCap, this.renderer.capabilities.getMaxAnisotropy());
    const p = createMaterialDetailTexture(style, maxAniso)
      .then(({ texture }) => {
        if (this.disposed || version !== this.matLoadVersion) {
          texture.dispose();
          return;
        }
        const prev = this.activeMatDetailTex;
        this.activeMatDetailTex = texture;
        this.loadedMaterialStyle = style;
        this.slabUniforms.uMatDetailMap.value = texture;
        this.slabUniforms.uHasMatDetailMap.value = 1;
        prev?.dispose();
        this.onAssetReady?.();
      })
      .catch(() => {
        // Retain graceful procedural fallback if texture load fails; allow future retry
      })
      .finally(() => {
        if (this.pendingMatPromise === p) {
          this.pendingMatPromise = null;
        }
      });

    this.pendingMatPromise = p;
    return p;
  }

  setMotionStyle(style: KnifeMotionStyle): void {
    this.motionStyle = style;
  }

  setHumanizeLevel(level: HumanizeLevel): void {
    this.humanizeLevel = level;
  }

  setTurnMode(mode: TurnMode): void {
    this.turnMode = mode;
  }

  setEnableLeftHand(enabled: boolean): void {
    this.enableLeftHand = enabled;
  }

  setHandStyle(style: HandStyle): Promise<void> {
    if (style === this.handStyle) {
      if (this.pendingHandPromise !== null) return this.pendingHandPromise;
      if (this.loadedHandStyle === style && this.activeHandColorTex !== null) {
        return Promise.resolve();
      }
    }
    this.handStyle = style;
    const version = ++this.handLoadVersion;
    const maxAniso = Math.min(this.maxAnisoCap, this.renderer.capabilities.getMaxAnisotropy());

    const p = Promise.all([
      createHandAssetTextures(style, maxAniso, this.maxAnisoCap),
      createLeftHandAssetTextures(style, maxAniso, this.maxAnisoCap),
    ])
      .then(([rightRes, leftRes]) => {
        if (this.disposed || version !== this.handLoadVersion) {
          rightRes.colorTex.dispose();
          rightRes.shadowTex.dispose();
          leftRes?.colorTex.dispose();
          leftRes?.shadowTex.dispose();
          return;
        }

        const prevColor = this.activeHandColorTex;
        const prevShadow = this.activeHandShadowTex;
        this.activeHandColorTex = rightRes.colorTex;
        this.activeHandShadowTex = rightRes.shadowTex;
        this.loadedHandStyle = style;

        this.handRig.setUvBounds(rightRes.uvBounds);
        this.handRig.uniforms.uHandMap.value = rightRes.colorTex;
        this.handRig.uniforms.uHasHandMap.value = 1;
        this.slabUniforms.uHandShadowMap.value = rightRes.shadowTex;
        this.slabUniforms.uUseHandShadow.value = 1;

        const prevLeftColor = this.activeLeftHandColorTex;
        const prevLeftShadow = this.activeLeftHandShadowTex;
        if (leftRes) {
          this.activeLeftHandColorTex = leftRes.colorTex;
          this.activeLeftHandShadowTex = leftRes.shadowTex;
          this.leftHandRig.setUvBounds(leftRes.uvBounds);
          this.leftHandRig.uniforms.uHandMap.value = leftRes.colorTex;
          this.leftHandRig.uniforms.uHasHandMap.value = 1;
          this.slabUniforms.uLeftHandShadowMap.value = leftRes.shadowTex;
          this.slabUniforms.uUseLeftHandShadow.value = 1;
        } else {
          this.activeLeftHandColorTex = null;
          this.activeLeftHandShadowTex = null;
          this.leftHandRig.uniforms.uHandMap.value = this.leftHandRig.placeholderTex;
          this.leftHandRig.uniforms.uHasHandMap.value = 0;
          this.slabUniforms.uLeftHandShadowMap.value = this.handShadowPlaceholderTex;
          this.slabUniforms.uUseLeftHandShadow.value = 0;
        }

        prevColor?.dispose();
        prevShadow?.dispose();
        prevLeftColor?.dispose();
        prevLeftShadow?.dispose();
        this.onAssetReady?.();
      })
      .catch(() => {
        // Keep previous texture if loading fails; allow future retry
      })
      .finally(() => {
        if (this.pendingHandPromise === p) {
          this.pendingHandPromise = null;
        }
      });

    this.pendingHandPromise = p;
    return p;
  }

  setCustomTableImage(source: HTMLImageElement | HTMLCanvasElement | null): string | null {
    if (this.disposed) return null;
    if (this.customTableAsset) {
      if (this.tableUniforms.uTableMap.value === this.customTableAsset.texture) {
        this.tableUniforms.uTableMap.value = this.tablePlaceholderTex;
        this.tableUniforms.uHasTableMap.value = 0;
      }
      this.customTableAsset.texture.dispose();
      this.customTableAsset = null;
    }

    if (!source) {
      if (this.tableStyle === 'custom') {
        void this.setTableStyle('oak-craft');
      }
      return null;
    }

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const asset = createCustomTableAsset(source, maxAniso);
    this.customTableAsset = asset;

    if (this.tableStyle === 'custom') {
      this.applyCustomTableActive();
    }
    return asset.thumbUrl;
  }

  private applyCustomTableActive(): void {
    if (!this.customTableAsset || this.disposed) return;
    this.tableUniforms.uTableMap.value = this.customTableAsset.texture;
    this.tableUniforms.uHasTableMap.value = 1;
    this.tableUniforms.uTablePbrParams.value.set(...CUSTOM_TABLE_PBR);
    this.scene.background = new THREE.Color(this.customTableAsset.bgHex);
    this.onAssetReady?.();
  }

  setTableStyle(style: TableStyle): Promise<void> {
    if (style !== 'custom' && style === this.tableStyle) {
      if (this.pendingTablePromise !== null) return this.pendingTablePromise;
      if (this.loadedTableStyle === style && this.activePresetTableTex !== null) {
        return Promise.resolve();
      }
    }
    this.tableStyle = style;
    const version = ++this.tableLoadVersion;

    if (style === 'custom') {
      if (this.customTableAsset) {
        this.applyCustomTableActive();
      }
      this.pendingTablePromise = null;
      return Promise.resolve();
    }

    const presetId: PresetTableStyle = style;
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    const p = createPresetTableTexture(presetId, maxAniso)
      .then(({ texture, meta }) => {
        if (this.disposed || version !== this.tableLoadVersion) {
          texture.dispose();
          return;
        }
        const prevTex = this.activePresetTableTex;
        this.activePresetTableTex = texture;
        this.loadedTableStyle = presetId;
        this.tableUniforms.uTableMap.value = texture;
        this.tableUniforms.uHasTableMap.value = 1;
        this.tableUniforms.uTablePbrParams.value.set(...meta.pbrParams);
        this.scene.background = new THREE.Color(meta.bgHex);
        prevTex?.dispose();
        this.onAssetReady?.();
      })
      .catch(() => {
        // Retain procedural oak fallback; allow future retry
      })
      .finally(() => {
        if (this.pendingTablePromise === p) {
          this.pendingTablePromise = null;
        }
      });

    this.pendingTablePromise = p;
    return p;
  }

  async waitForAssetsReady(): Promise<void> {
    await Promise.all([
      this.pendingTablePromise ?? Promise.resolve(),
      this.pendingHandPromise ?? Promise.resolve(),
      this.pendingMatPromise ?? Promise.resolve(),
    ]);
  }

  resize(width: number, height: number, aspectRatio: AspectRatio): void {
    const nextW = Math.max(16, Math.round(width));
    const nextH = Math.max(16, Math.round(height));
    const dimsChanged = nextW !== this.width || nextH !== this.height;
    this.width = nextW;
    this.height = nextH;
    this.aspectRatio = aspectRatio;

    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    if (dimsChanged) {
      this.disposeTargets();
    }
  }

  /**
   * Releases offscreen RenderTargets (recreated lazily on next render) to free GPU VRAM
   * on the idle preview renderer while an offscreen export Worker is running.
   */
  releaseTransientTargets(): void {
    this.disposeTargets();
  }

  /**
   * Toggles offscreen HalfFloat MSAA (disabled during export to save ~15-35% GPU time & ~50MB mobile VRAM,
   * restored on interactive preview).
   */
  setMsaaEnabled(enabled: boolean): void {
    const next = enabled ? this.supportedMsaaSamples : 0;
    if (next === this.msaaSamples) return;
    this.msaaSamples = next;
    this.sceneRTMsaa?.dispose();
    this.sceneRTMsaa = null;
  }

  private disposeTargets(): void {
    this.sceneRTMsaa?.dispose();
    this.sceneRTNoMsaa?.dispose();
    this.accumRT?.dispose();
    this.handRT?.dispose();
    this.sceneRTMsaa = null;
    this.sceneRTNoMsaa = null;
    this.accumRT = null;
    this.handRT = null;
  }

  private ensureSceneRTMsaa(): THREE.WebGLRenderTarget {
    if (!this.sceneRTMsaa) {
      // 2x MSAA HalfFloat stays inside TBDR on-chip tile memory (capability-guarded fallback)
      this.sceneRTMsaa = new THREE.WebGLRenderTarget(this.width, this.height, {
        type: this.rtType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        samples: this.msaaSamples,
      });
    }
    return this.sceneRTMsaa;
  }

  private ensureAccumRT(): THREE.WebGLRenderTarget {
    if (!this.accumRT) {
      this.accumRT = new THREE.WebGLRenderTarget(this.width, this.height, {
        type: this.rtType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
        samples: 0,
      });
    }
    return this.accumRT;
  }

  private ensureHandRT(): THREE.WebGLRenderTarget {
    if (!this.handRT) {
      this.handRT = new THREE.WebGLRenderTarget(this.width, this.height, {
        type: this.rtType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
        samples: 0,
      });
    }
    return this.handRT;
  }

  private ensureMultiSampleTargets(): {
    sceneRT: THREE.WebGLRenderTarget;
    accumRT: THREE.WebGLRenderTarget;
  } {
    if (!this.sceneRTNoMsaa) {
      this.sceneRTNoMsaa = new THREE.WebGLRenderTarget(this.width, this.height, {
        type: this.rtType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        samples: 0,
      });
    }
    return { sceneRT: this.sceneRTNoMsaa, accumRT: this.ensureAccumRT() };
  }

  private applySlabAndShadowState(state: TimelineState): void {
    const texBefore =
      this.pyramid.textures.get(state.texBeforeKey) ??
      this.pyramid.textures.get('1x1')!;
    const texAfter = this.pyramid.textures.get(state.texAfterKey) ?? texBefore;

    this.slabUniforms.uTexBefore.value = texBefore;
    this.slabUniforms.uTexAfter.value = texAfter;
    this.slabUniforms.uGridBefore.value.set(state.colsBefore, state.rowsBefore);
    this.slabUniforms.uGridAfter.value.set(state.colsAfter, state.rowsAfter);

    const beforeKey = `${state.colsBefore}x${state.rowsBefore}:${this.materialIndex}`;
    if (beforeKey !== this.lastBevelBeforeKey) {
      this.lastBevelBeforeKey = beforeKey;
      fillBevelParams(
        this.slabUniforms.uBevelBefore.value,
        state.colsBefore,
        state.rowsBefore,
        this.materialIndex,
      );
    }
    const afterKey = `${state.colsAfter}x${state.rowsAfter}:${this.materialIndex}`;
    if (afterKey !== this.lastBevelAfterKey) {
      this.lastBevelAfterKey = afterKey;
      fillBevelParams(
        this.slabUniforms.uBevelAfter.value,
        state.colsAfter,
        state.rowsAfter,
        this.materialIndex,
      );
    }
    this.slabUniforms.uAxis.value = state.axis === 'vertical' ? 0 : 1;
    this.slabUniforms.uSweepDir.value = state.sweepDir;
    this.slabUniforms.uZipDir.value = state.zipDir;
    this.slabUniforms.uBoardRotCS.value.set(Math.cos(state.boardRotY), Math.sin(state.boardRotY));
    this.slabUniforms.uTime.value = state.time;
    this.slabUniforms.uFirstCutTime.value = state.firstCutTime;
    this.slabUniforms.uCutInterval.value = state.cutInterval;
    this.slabUniforms.uSplitDuration.value = state.splitDuration;
    this.slabUniforms.uSliceZipDelay.value = state.sliceZipDelay;
    this.slabUniforms.uPassActive.value = state.passActive ? 1 : 0;

    // Rotate 3D slab group smoothly during 90° board-turn transitions!
    this.slabGroup.rotation.y = state.boardRotY;

    const isKnifeOnly = this.handStyle === 'real-knife';
    const totalRotY = state.knife.rotY + state.knife.yawDrift;
    const sinY = Math.sin(totalRotY);
    const cosY = Math.cos(totalRotY);
    const centerWorldX = state.knife.x + sinY * state.knife.drawOffset;
    const centerWorldZ = state.knife.z + cosY * state.knife.drawOffset;
    const effectiveShadowY = state.knife.y + Math.max(0, -state.knife.pitch) * 1.15;

    this.slabUniforms.uKnifePos.value.set(centerWorldX, effectiveShadowY, centerWorldZ);
    this.slabUniforms.uKnifeRotCS.value.set(cosY, sinY);
    this.slabUniforms.uKnifeVisible.value = state.knife.visible ? 1 : 0;
    this.slabUniforms.uWristBend.value = isKnifeOnly ? 0 : state.knife.deform.wristBend;
    this.slabUniforms.uForearmLag.value = isKnifeOnly ? 0 : state.knife.deform.forearmLag;

    const lh = state.leftHand;
    const hasLeftTex = this.leftHandRig.uniforms.uHasHandMap.value > 0.5;
    const showLeft = !isKnifeOnly && this.enableLeftHand && lh.visible && lh.opacity > 0.01 && hasLeftTex;
    if (showLeft) {
      this.slabUniforms.uLeftHandPos.value.set(lh.x, lh.y, lh.z);
      this.slabUniforms.uLeftHandRotCS.value.set(Math.cos(lh.rotY), Math.sin(lh.rotY));
      this.slabUniforms.uLeftHandVisible.value = lh.opacity;
    } else {
      this.slabUniforms.uLeftHandVisible.value = 0;
    }
  }

  private applyHandsAndCameraState(
    state: TimelineState,
    subpixelJitter: readonly [number, number],
  ): { showRight: boolean; showLeft: boolean } {
    // Dual-pivot 6-DOF transform + GPU 4-zone soft anatomical deformation
    const totalRotY = state.knife.rotY + state.knife.yawDrift;
    const sinY = Math.sin(totalRotY);
    const cosY = Math.cos(totalRotY);

    const localPivotZ = state.knife.drawOffset + state.knife.pivotZ;
    const pivotWorldX = state.knife.x + sinY * localPivotZ;
    const pivotWorldZ = state.knife.z + cosY * localPivotZ;

    const showRight = state.knife.visible && this.handRig.uniforms.uHasHandMap.value > 0.5;
    this.handRig.pivotGroup.visible = state.knife.visible;
    if (state.knife.visible) {
      this.handRig.pivotGroup.position.set(pivotWorldX, state.knife.y, pivotWorldZ);
      this.handRig.pivotGroup.rotation.set(state.knife.pitch, totalRotY, state.knife.roll, 'YXZ');
      this.handRig.offsetGroup.position.set(0, 0, -state.knife.pivotZ);

      const isKnifeOnly = this.handStyle === 'real-knife';
      const wristBend = isKnifeOnly ? 0 : state.knife.deform.wristBend;
      const forearmLag = isKnifeOnly ? 0 : state.knife.deform.forearmLag;
      const indexPress = isKnifeOnly ? 0 : state.knife.deform.indexPress;
      const gripTension = isKnifeOnly ? 0 : state.knife.deform.gripTension;

      const liftHeight =
        Math.max(0, state.knife.y - SLAB_HEIGHT) + Math.max(0, -state.knife.pitch) * 0.9;
      this.handRig.uniforms.uLiftHeight.value = liftHeight;
      this.handRig.uniforms.uPitch.value = state.knife.pitch;
      this.handRig.uniforms.uRoll.value = state.knife.roll;
      this.handRig.uniforms.uWristBend.value = wristBend;
      this.handRig.uniforms.uForearmLag.value = forearmLag;
      this.handRig.uniforms.uIndexPress.value = indexPress;
      this.handRig.uniforms.uGripTension.value = gripTension;
      this.handRig.uniforms.uFlickFlash.value = state.knife.deform.flickFlash;
    }

    const isKnifeOnly = this.handStyle === 'real-knife';
    const lh = state.leftHand;
    const hasLeftTex = this.leftHandRig.uniforms.uHasHandMap.value > 0.5;
    const showLeft =
      !isKnifeOnly && this.enableLeftHand && lh.visible && lh.opacity > 0.01 && hasLeftTex;
    this.leftHandRig.group.visible = showLeft;
    if (showLeft) {
      this.leftHandRig.group.position.set(lh.x, lh.y, lh.z);
      this.leftHandRig.group.rotation.set(0, lh.rotY, 0);
      this.leftHandRig.uniforms.uLiftHeight.value = Math.max(0, lh.y - SLAB_HEIGHT);
      this.leftHandRig.uniforms.uOpacity.value = lh.opacity;
      this.leftHandRig.uniforms.uPinch.value = lh.pinch;
      this.leftHandRig.uniforms.uWristBend.value = lh.wristBend;
    }

    // Camera framing: 1:1 frames both hands & slab naturally; 9:16 full portrait
    const baseDist = this.aspectRatio === '9:16' ? 17.6 : 11.45;
    const dist = baseDist / state.camera.zoomScale;

    const camX = -0.032 * dist + state.camera.offsetX;
    const camY = 0.985 * dist;
    const camZ = 0.165 * dist + state.camera.offsetZ;

    this.camera.position.set(camX, camY, camZ);
    this.camera.up.set(Math.sin(state.camera.roll), 0, -Math.cos(state.camera.roll));
    this.camera.lookAt(0, 0.09, 0.03);

    if (subpixelJitter[0] !== 0 || subpixelJitter[1] !== 0) {
      this.camera.setViewOffset(
        this.width,
        this.height,
        subpixelJitter[0],
        subpixelJitter[1],
        this.width,
        this.height,
      );
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateMatrixWorld();

    return { showRight, showLeft };
  }

  private applyState(state: TimelineState, subpixelJitter: readonly [number, number]): void {
    this.applySlabAndShadowState(state);
    this.applyHandsAndCameraState(state, subpixelJitter);
  }

  private handsOverlapForPose(
    knifeVisible: boolean,
    knifeX: number,
    knifeZ: number,
    knifeRotY: number,
    knifeDrawOffset: number,
    leftVisible: boolean,
    leftX: number,
    leftZ: number,
    leftRotY: number,
  ): boolean {
    if (!knifeVisible || !leftVisible) return false;
    const centerX = knifeX + Math.sin(knifeRotY) * knifeDrawOffset;
    const centerZ = knifeZ + Math.cos(knifeRotY) * knifeDrawOffset;
    projectLocalBoundsToWorldAabb(
      this.handRig.getLocalBounds(),
      centerX,
      centerZ,
      knifeRotY,
      0.22,
      this.rightAabbTmp,
    );
    projectLocalBoundsToWorldAabb(
      this.leftHandRig.getLocalBounds(),
      leftX,
      leftZ,
      leftRotY,
      0.18,
      this.leftAabbTmp,
    );
    return (
      this.rightAabbTmp[0] <= this.leftAabbTmp[1] &&
      this.rightAabbTmp[1] >= this.leftAabbTmp[0] &&
      this.rightAabbTmp[2] <= this.leftAabbTmp[3] &&
      this.rightAabbTmp[3] >= this.leftAabbTmp[2]
    );
  }

  private configureHandDirectAccum(weight: number | null): void {
    const mats = [this.handRig.material, this.leftHandRig.material];
    const uniforms = [this.handRig.uniforms, this.leftHandRig.uniforms];
    if (weight !== null) {
      for (let i = 0; i < mats.length; i++) {
        const m = mats[i];
        m.blending = THREE.CustomBlending;
        m.blendEquation = THREE.AddEquation;
        m.blendSrc = THREE.OneFactor;
        m.blendDst = THREE.OneFactor;
        m.blendEquationAlpha = THREE.AddEquation;
        m.blendSrcAlpha = THREE.OneFactor;
        m.blendDstAlpha = THREE.OneFactor;
        uniforms[i].uPremultWeight.value = weight;
      }
    } else {
      for (let i = 0; i < mats.length; i++) {
        mats[i].blending = THREE.NormalBlending;
        uniforms[i].uPremultWeight.value = 0;
      }
    }
  }

  private renderSinglePass(state: TimelineState, recordStats = false): void {
    this.slabUniforms.uTemporalShadow.value = 0;
    this.applySlabAndShadowState(state);
    const { showRight, showLeft } = this.applyHandsAndCameraState(state, JITTER_1[0]);

    // Zero-regression direct default-FB output: strictly when MSAA is off (export) AND no translucent
    // hands are drawn (30x30 opaque tabletop covers 100% of viewport in 1:1 & 9:16; no alpha blending).
    if (this.msaaSamples === 0 && !showRight && !showLeft) {
      this.slabUniforms.uDirectPresent.value = 1;
      try {
        this.renderer.setRenderTarget(null);
        this.renderer.clear(true, true, false);
        this.renderer.render(this.scene, this.camera);
      } finally {
        this.slabUniforms.uDirectPresent.value = 0;
      }
      if (recordStats) {
        this.exportStats.singleDirect++;
        this.exportStats.totalSamples++;
      }
      return;
    }

    const sceneRT = this.ensureSceneRTMsaa();
    this.renderer.setRenderTarget(sceneRT);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.scene, this.camera);

    this.presentMat.uniforms.uAccum.value = sceneRT.texture;
    this.quadMesh.material = this.presentMat;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);
    if (recordStats) {
      this.exportStats.singleRt++;
      this.exportStats.totalSamples++;
    }
  }

  /**
   * Two-layer split motion-blur pass for stationary-board frames (~88% of video):
   * renders expensive slab + table ONCE (with 2x MSAA + 3-tap temporal soft shadow),
   * then accumulates ONLY the fast-moving foreground hand(s) across N shutter samples.
   * Uses zero-copy direct premultiplied accumulation whenever hands do not overlap.
   */
  private renderSplitMotionBlurPass(
    schedule: TimelineSchedule,
    t: number,
    sMid: TimelineState,
    probeA: ShutterMotionProbe,
    probeB: ShutterMotionProbe,
    effectiveSamples: number,
    shutterDuration: number,
    pixelSpan: number,
    evalOpts: EvaluateTimelineOptions,
  ): void {
    const bgRT = this.ensureSceneRTMsaa();
    const handAccumRT = this.ensureAccumRT();
    const weight = 1.0 / effectiveSamples;
    const jitterTable = getJitterTable(effectiveSamples);

    const savedBg = this.scene.background;

    try {
      // 1. Background pass (1x): render slab + tabletop with optional 3-tap temporal soft shadow
      this.applySlabAndShadowState(sMid);
      this.applyHandsAndCameraState(sMid, JITTER_1[0]);

      if (pixelSpan > 6.0) {
        this.slabUniforms.uTemporalShadow.value = 1;
        if (probeA.knifeVisible) {
          const rotA = probeA.knifeRotY + probeA.knifeYawDrift;
          const sinA = Math.sin(rotA);
          const cosA = Math.cos(rotA);
          this.slabUniforms.uKnifePosA.value.set(
            probeA.knifeX + sinA * probeA.knifeDrawOffset,
            probeA.knifeY + Math.max(0, -probeA.knifePitch) * 1.15,
            probeA.knifeZ + cosA * probeA.knifeDrawOffset,
          );
          this.slabUniforms.uKnifeRotCSA.value.set(cosA, sinA);
        } else {
          this.slabUniforms.uKnifePosA.value.copy(this.slabUniforms.uKnifePos.value);
          this.slabUniforms.uKnifeRotCSA.value.copy(this.slabUniforms.uKnifeRotCS.value);
        }
        if (probeB.knifeVisible) {
          const rotB = probeB.knifeRotY + probeB.knifeYawDrift;
          const sinB = Math.sin(rotB);
          const cosB = Math.cos(rotB);
          this.slabUniforms.uKnifePosB.value.set(
            probeB.knifeX + sinB * probeB.knifeDrawOffset,
            probeB.knifeY + Math.max(0, -probeB.knifePitch) * 1.15,
            probeB.knifeZ + cosB * probeB.knifeDrawOffset,
          );
          this.slabUniforms.uKnifeRotCSB.value.set(cosB, sinB);
        } else {
          this.slabUniforms.uKnifePosB.value.copy(this.slabUniforms.uKnifePos.value);
          this.slabUniforms.uKnifeRotCSB.value.copy(this.slabUniforms.uKnifeRotCS.value);
        }

        if (probeA.leftVisible) {
          this.slabUniforms.uLeftHandPosA.value.set(probeA.leftX, probeA.leftY, probeA.leftZ);
          this.slabUniforms.uLeftHandRotCSA.value.set(
            Math.cos(probeA.leftRotY),
            Math.sin(probeA.leftRotY),
          );
        } else {
          this.slabUniforms.uLeftHandPosA.value.copy(this.slabUniforms.uLeftHandPos.value);
          this.slabUniforms.uLeftHandRotCSA.value.copy(this.slabUniforms.uLeftHandRotCS.value);
        }
        if (probeB.leftVisible) {
          this.slabUniforms.uLeftHandPosB.value.set(probeB.leftX, probeB.leftY, probeB.leftZ);
          this.slabUniforms.uLeftHandRotCSB.value.set(
            Math.cos(probeB.leftRotY),
            Math.sin(probeB.leftRotY),
          );
        } else {
          this.slabUniforms.uLeftHandPosB.value.copy(this.slabUniforms.uLeftHandPos.value);
          this.slabUniforms.uLeftHandRotCSB.value.copy(this.slabUniforms.uLeftHandRotCS.value);
        }
      } else {
        this.slabUniforms.uTemporalShadow.value = 0;
      }

      this.handRig.pivotGroup.visible = false;
      this.leftHandRig.group.visible = false;
      this.slabGroup.visible = true;
      this.tableMesh.visible = true;
      this.scene.background = savedBg;

      this.renderer.setRenderTarget(bgRT);
      this.renderer.clear(true, true, false);
      this.renderer.render(this.scene, this.camera);

      // 2. Foreground hands pass (N x): hide background and skip depth buffer completely
      this.slabGroup.visible = false;
      this.tableMesh.visible = false;
      this.scene.background = null;

      const isKnifeOnly = this.handStyle === 'real-knife';
      const canShowLeft =
        !isKnifeOnly && this.enableLeftHand && this.leftHandRig.uniforms.uHasHandMap.value > 0.5;
      const mayOverlap =
        canShowLeft &&
        (this.handsOverlapForPose(
          probeA.knifeVisible,
          probeA.knifeX,
          probeA.knifeZ,
          probeA.knifeRotY + probeA.knifeYawDrift,
          probeA.knifeDrawOffset,
          probeA.leftVisible,
          probeA.leftX,
          probeA.leftZ,
          probeA.leftRotY,
        ) ||
          this.handsOverlapForPose(
            sMid.knife.visible,
            sMid.knife.x,
            sMid.knife.z,
            sMid.knife.rotY + sMid.knife.yawDrift,
            sMid.knife.drawOffset,
            sMid.leftHand.visible && sMid.leftHand.opacity > 0.01,
            sMid.leftHand.x,
            sMid.leftHand.z,
            sMid.leftHand.rotY,
          ) ||
          this.handsOverlapForPose(
            probeB.knifeVisible,
            probeB.knifeX,
            probeB.knifeZ,
            probeB.knifeRotY + probeB.knifeYawDrift,
            probeB.knifeDrawOffset,
            probeB.leftVisible,
            probeB.leftX,
            probeB.leftZ,
            probeB.leftRotY,
          ));

      this.renderer.setClearColor(0x000000, 0);

      if (!mayOverlap) {
        this.exportStats.splitDirect++;
        this.exportStats.totalSamples += effectiveSamples;
        // Fast path: render hand(s) directly into handAccumRT with premultiplied additive weight
        // (eliminates intermediate handRT + all N fullscreen accumulation bandwidth passes!)
        this.renderer.setRenderTarget(handAccumRT);
        this.renderer.clear(true, false, false);
        this.configureHandDirectAccum(weight);

        for (let k = 0; k < effectiveSamples; k++) {
          const frac = (k + 0.5) / effectiveSamples - 0.5;
          const sampleT = Math.max(0, Math.min(schedule.duration, t + frac * shutterDuration));
          const sampleState = evaluateTimeline(schedule, sampleT, evalOpts);
          const jitter = jitterTable[k % jitterTable.length];

          const { showRight, showLeft } = this.applyHandsAndCameraState(sampleState, jitter);
          if (showRight || showLeft) {
            this.renderer.render(this.scene, this.camera);
          }
        }
      } else {
        this.exportStats.splitOverlap++;
        this.exportStats.totalSamples += effectiveSamples;
        // Exact overlap path: composite left -> right per sample into handRT, then accumulate RGBA
        const handRT = this.ensureHandRT();
        this.configureHandDirectAccum(null);

        for (let k = 0; k < effectiveSamples; k++) {
          const frac = (k + 0.5) / effectiveSamples - 0.5;
          const sampleT = Math.max(0, Math.min(schedule.duration, t + frac * shutterDuration));
          const sampleState = evaluateTimeline(schedule, sampleT, evalOpts);
          const jitter = jitterTable[k % jitterTable.length];

          this.applyHandsAndCameraState(sampleState, jitter);

          this.renderer.setRenderTarget(handRT);
          this.renderer.clear(true, false, false);
          this.renderer.render(this.scene, this.camera);

          if (k === 0) {
            this.accumRgbaMat.blending = THREE.NoBlending;
          } else if (k === 1) {
            this.accumRgbaMat.blending = THREE.CustomBlending;
          }
          this.accumRgbaMat.uniforms.uSource.value = handRT.texture;
          this.accumRgbaMat.uniforms.uWeight.value = weight;
          this.quadMesh.material = this.accumRgbaMat;
          this.renderer.setRenderTarget(handAccumRT);
          this.renderer.render(this.quadScene, this.quadCam);
        }
      }

      // 3. Single combined composite + tonemap + sRGB present pass
      this.presentCompositeMat.uniforms.uBg.value = bgRT.texture;
      this.presentCompositeMat.uniforms.uHandAccum.value = handAccumRT.texture;
      this.quadMesh.material = this.presentCompositeMat;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.quadScene, this.quadCam);
    } finally {
      this.configureHandDirectAccum(null);
      this.slabUniforms.uTemporalShadow.value = 0;
      this.slabGroup.visible = true;
      this.tableMesh.visible = true;
      this.scene.background = savedBg;
      this.renderer.setClearColor(0x000000, 1);
    }
  }

  private renderMultiSamplePass(
    schedule: TimelineSchedule,
    t: number,
    effectiveSamples: number,
    shutterDuration: number,
    evalOpts: EvaluateTimelineOptions,
  ): void {
    const { sceneRT, accumRT } = this.ensureMultiSampleTargets();
    const weight = 1.0 / effectiveSamples;
    const jitterTable = getJitterTable(effectiveSamples);
    this.slabUniforms.uTemporalShadow.value = 0;

    for (let k = 0; k < effectiveSamples; k++) {
      const frac = (k + 0.5) / effectiveSamples - 0.5;
      const sampleT = Math.max(0, Math.min(schedule.duration, t + frac * shutterDuration));
      const sampleState = evaluateTimeline(schedule, sampleT, evalOpts);
      const jitter = jitterTable[k % jitterTable.length];

      this.applyState(sampleState, jitter);

      this.renderer.setRenderTarget(sceneRT);
      this.renderer.clear(true, true, false);
      this.renderer.render(this.scene, this.camera);

      // Overwrite directly on sample 0 to skip full-screen accumRT clear & additive blend read-modify-write
      if (k === 0) {
        this.accumMat.blending = THREE.NoBlending;
      } else if (k === 1) {
        this.accumMat.blending = THREE.AdditiveBlending;
      }

      this.accumMat.uniforms.uSource.value = sceneRT.texture;
      this.accumMat.uniforms.uWeight.value = weight;
      this.quadMesh.material = this.accumMat;
      this.renderer.setRenderTarget(accumRT);
      this.renderer.render(this.quadScene, this.quadCam);
    }

    this.presentMat.uniforms.uAccum.value = accumRT.texture;
    this.quadMesh.material = this.presentMat;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);
  }

  /**
   * Nyquist motion-adaptive export renderer:
   * Measures real screen-space displacement across the shutter interval [t - s/2, t, t + s/2],
   * dynamically scales temporal samples (1 / 2 / 4 / 8 up to requested), and routes stationary-board
   * frames through the two-layer split motion-blur fast path.
   */
  renderExportFrame(
    schedule: TimelineSchedule,
    t: number,
    requestedSamples: MotionBlurSamples = 4,
    fps = 60,
  ): number {
    if (this.disposed) return 0;
    const evalOpts: EvaluateTimelineOptions = {
      ...this.getEvalOptions(),
      skipStageLabel: true,
    };

    if (requestedSamples <= 1) {
      const state = evaluateTimeline(schedule, t, evalOpts);
      this.renderSinglePass(state, true);
      return 1;
    }

    const shutterDuration = 0.65 / fps;
    const halfShutter = shutterDuration * 0.5;
    const tA = Math.max(0, t - halfShutter);
    const tB = Math.min(schedule.duration, t + halfShutter);

    // Lightweight 3-point probe avoids 2 extra full timeline evaluations per frame
    const probeA = evaluateShutterProbe(schedule, tA, evalOpts);
    const sMid = evaluateTimeline(schedule, t, evalOpts);
    const probeB = evaluateShutterProbe(schedule, tB, evalOpts);

    const worldTravel =
      computeShutterMotionFromProbe(probeA, sMid) +
      computeShutterMotionFromProbe(probeB, sMid);
    const baseDist = this.aspectRatio === '9:16' ? 17.6 : 11.45;
    const pxPerUnit = (this.height * sMid.camera.zoomScale) / (2 * baseDist * TAN_HALF_FOV);
    const pixelSpan = worldTravel * pxPerUnit;

    const maxDim = Math.max(sMid.colsAfter, sMid.rowsAfter);
    const boardMoving =
      Math.abs(probeA.boardRotY - sMid.boardRotY) >= 1e-4 ||
      Math.abs(probeB.boardRotY - sMid.boardRotY) >= 1e-4;
    const handsInvisible =
      !probeA.knifeVisible &&
      !sMid.knife.visible &&
      !probeB.knifeVisible &&
      !probeA.leftVisible &&
      !(sMid.leftHand.visible && sMid.leftHand.opacity > 0.01) &&
      !probeB.leftVisible;

    let effectiveSamples: number;
    if (handsInvisible && !boardMoving) {
      // Analytical Binomial-Tent + 2x MSAA keep <=128 static outros razor-clean at 1x;
      // reserve 2x RGSS only for ultra-dense 256x256 hero finish.
      effectiveSamples = maxDim >= 256 ? Math.min(requestedSamples, 2) : 1;
    } else {
      const minFloor = maxDim >= 256 ? 2 : 1;
      if (pixelSpan < 1.5) {
        effectiveSamples = Math.min(requestedSamples, minFloor);
      } else if (pixelSpan < 9.5) {
        effectiveSamples = Math.min(requestedSamples, 2);
      } else if (pixelSpan < 26.0) {
        effectiveSamples = Math.min(requestedSamples, 4);
      } else {
        effectiveSamples = requestedSamples;
      }
    }

    if (effectiveSamples <= 1) {
      this.renderSinglePass(sMid, true);
      return 1;
    }

    if (!boardMoving && !handsInvisible) {
      this.renderSplitMotionBlurPass(
        schedule,
        t,
        sMid,
        probeA,
        probeB,
        effectiveSamples,
        shutterDuration,
        pixelSpan,
        evalOpts,
      );
      return effectiveSamples;
    }

    this.exportStats.fullMulti++;
    this.exportStats.totalSamples += effectiveSamples;
    this.renderMultiSamplePass(schedule, t, effectiveSamples, shutterDuration, evalOpts);
    return effectiveSamples;
  }

  renderFrame(
    schedule: TimelineSchedule,
    t: number,
    samples: MotionBlurSamples = 1,
    fps = 60,
  ): TimelineState {
    const evalOpts = this.getEvalOptions();
    const centerState = evaluateTimeline(schedule, t, evalOpts);
    if (this.disposed) {
      return centerState;
    }

    if (samples <= 1) {
      this.renderSinglePass(centerState);
      return centerState;
    }

    const shutterDuration = 0.65 / fps;
    this.renderMultiSamplePass(schedule, t, samples, shutterDuration, evalOpts);
    return centerState;
  }

  dispose(): void {
    this.disposed = true;
    this.tableLoadVersion++;
    this.handLoadVersion++;
    this.matLoadVersion++;
    this.disposeTargets();
    this.activePresetTableTex?.dispose();
    this.customTableAsset?.texture.dispose();
    this.tablePlaceholderTex.dispose();
    this.activeHandColorTex?.dispose();
    this.activeHandShadowTex?.dispose();
    this.activeLeftHandColorTex?.dispose();
    this.activeLeftHandShadowTex?.dispose();
    this.handShadowPlaceholderTex.dispose();
    this.activeMatDetailTex?.dispose();
    this.voronoiLutTex?.dispose();
    this.matDetailPlaceholderTex.dispose();
    this.handRig.dispose();
    this.leftHandRig.dispose();
    this.quadMesh.geometry.dispose();
    this.accumMat.dispose();
    this.accumRgbaMat.dispose();
    this.presentMat.dispose();
    this.presentCompositeMat.dispose();
    this.scene.traverse((obj) => {
      if (
        obj instanceof THREE.Mesh &&
        obj !== this.handRig.mesh &&
        obj !== this.leftHandRig.mesh
      ) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          m.dispose();
        }
      }
    });
    this.renderer.dispose();
  }
}
