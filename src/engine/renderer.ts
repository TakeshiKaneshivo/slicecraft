import * as THREE from 'three';
import {
  createHandAssetTextures,
  createHandShadowBounds,
  createHandTexturesFromSources,
  createLeftHandAssetTextures,
  createLeftHandShadowBounds,
} from './handAssets';
import {
  createHelperHandRig,
  createPhotorealHandRig,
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
  evaluateTimeline,
  SLAB_HEIGHT,
  SLAB_SIZE,
  type EvaluateTimelineOptions,
} from './timeline';
import type {
  AspectRatio,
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

function computeShutterMotionWorld(a: TimelineState, b: TimelineState): number {
  let maxTravel = Math.abs(a.boardRotY - b.boardRotY) * 2.83;

  if (a.knife.visible || b.knife.visible) {
    // Camera views from ~80 deg overhead: compute true XZ blade-center travel + damped vertical foreshortening
    const rotA = a.knife.rotY + a.knife.yawDrift;
    const rotB = b.knife.rotY + b.knife.yawDrift;
    const cxA = a.knife.x + Math.sin(rotA) * a.knife.drawOffset;
    const czA = a.knife.z + Math.cos(rotA) * a.knife.drawOffset;
    const cxB = b.knife.x + Math.sin(rotB) * b.knife.drawOffset;
    const czB = b.knife.z + Math.cos(rotB) * b.knife.drawOffset;

    const dx = cxA - cxB;
    const dz = czA - czB;
    const dy = (a.knife.y - b.knife.y) * 0.22;
    const lin = Math.hypot(dx, dy, dz);
    const ang =
      Math.abs(rotA - rotB) * 2.1 +
      Math.abs(a.knife.pitch - b.knife.pitch) * 1.1;
    const rightTravel = lin + ang;
    if (rightTravel > maxTravel) maxTravel = rightTravel;
  }

  if (a.leftHand.visible || b.leftHand.visible) {
    const lx = a.leftHand.x - b.leftHand.x;
    const ly = (a.leftHand.y - b.leftHand.y) * 0.22;
    const lz = a.leftHand.z - b.leftHand.z;
    const leftTravel = Math.hypot(lx, ly, lz) + Math.abs(a.leftHand.rotY - b.leftHand.rotY) * 1.6;
    if (leftTravel > maxTravel) maxTravel = leftTravel;
  }

  return maxTravel;
}

export interface PreloadedSceneAssets {
  tableBitmap?: ImageBitmap | null;
  tablePbrParams?: readonly [number, number, number, number];
  tableBgHex?: number;
  handColorBitmap?: ImageBitmap | null;
  handShadowBitmap?: ImageBitmap | null;
  leftHandColorBitmap?: ImageBitmap | null;
  leftHandShadowBitmap?: ImageBitmap | null;
  matDetailBitmap?: ImageBitmap | null;
}

export interface SliceRendererOptions {
  preserveDrawingBuffer?: boolean;
  preloadedAssets?: PreloadedSceneAssets;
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

export class SliceSceneRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private readonly lightDir = new THREE.Vector3(-0.46, 0.80, -0.38).normalize();
  private readonly slabGroup: THREE.Group;
  private readonly slabMaterials: THREE.ShaderMaterial[] = [];
  private readonly slabUniforms: SlabUniforms;
  private readonly tableUniforms: TableUniforms;
  private readonly tablePlaceholderTex: THREE.DataTexture;
  private readonly handShadowPlaceholderTex: THREE.DataTexture;
  private readonly matDetailPlaceholderTex: THREE.DataTexture;
  private readonly handRig: PhotorealHandRig;
  private readonly leftHandRig: HelperLeftHandRig;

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
  private matLoadVersion = 0;
  private pendingMatPromise: Promise<void> | null = null;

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

  // Dual offscreen targets: MSAA 4x ONLY for 1-sample renders; 0x MSAA for Halton SSAA multi-sample passes
  private sceneRTMsaa: THREE.WebGLRenderTarget | null = null;
  private sceneRTNoMsaa: THREE.WebGLRenderTarget | null = null;
  private accumRT: THREE.WebGLRenderTarget | null = null;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly accumMat: THREE.ShaderMaterial;
  private readonly presentMat: THREE.ShaderMaterial;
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
    this.scene.add(tableMesh);

    // 3. Photorealistic Dual-Hand 2.5D Rigs (Left cat-claw helper + Right GPU-skinned knife hand)
    this.leftHandRig = createHelperHandRig(this.slabUniforms.uLightDir);
    this.leftHandRig.group.visible = false;
    this.scene.add(this.leftHandRig.group);

    this.handRig = createPhotorealHandRig(this.slabUniforms.uLightDir);
    this.scene.add(this.handRig.pivotGroup);

    // 4. Fullscreen accumulation + sRGB present quad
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

    this.presentMat = new THREE.ShaderMaterial({
      uniforms: {
        uAccum: { value: null },
      },
      vertexShader: ACCUM_VERTEX,
      fragmentShader: PRESENT_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });

    this.quadMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.presentMat);
    this.quadScene.add(this.quadMesh);

    this.resize(this.width, this.height, aspectRatio);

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
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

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
    }

    if (assets.handColorBitmap && assets.handShadowBitmap) {
      const { colorTex, shadowTex } = createHandTexturesFromSources(
        assets.handColorBitmap,
        assets.handShadowBitmap,
        maxAniso,
      );
      this.activeHandColorTex = colorTex;
      this.activeHandShadowTex = shadowTex;
      this.loadedHandStyle = this.handStyle;
      this.handRig.uniforms.uHandMap.value = colorTex;
      this.handRig.uniforms.uHasHandMap.value = 1;
      this.slabUniforms.uHandShadowMap.value = shadowTex;
      this.slabUniforms.uUseHandShadow.value = 1;
    }

    if (assets.leftHandColorBitmap && assets.leftHandShadowBitmap) {
      const { colorTex, shadowTex } = createHandTexturesFromSources(
        assets.leftHandColorBitmap,
        assets.leftHandShadowBitmap,
        maxAniso,
      );
      this.activeLeftHandColorTex = colorTex;
      this.activeLeftHandShadowTex = shadowTex;
      this.leftHandRig.uniforms.uHandMap.value = colorTex;
      this.leftHandRig.uniforms.uHasHandMap.value = 1;
      this.slabUniforms.uLeftHandShadowMap.value = shadowTex;
      this.slabUniforms.uUseLeftHandShadow.value = 1;
    }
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

    const version = ++this.matLoadVersion;
    const meta = getMaterialDetailMeta(style);
    this.slabUniforms.uMatDetailParams.value.set(
      meta.tilingScale,
      meta.normalStrength,
      meta.albedoStrength,
      meta.lockOrientation,
    );

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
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
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();

    const p = Promise.all([
      createHandAssetTextures(style, maxAniso),
      createLeftHandAssetTextures(style, maxAniso),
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

        this.handRig.uniforms.uHandMap.value = rightRes.colorTex;
        this.handRig.uniforms.uHasHandMap.value = 1;
        this.slabUniforms.uHandShadowMap.value = rightRes.shadowTex;
        this.slabUniforms.uUseHandShadow.value = 1;

        const prevLeftColor = this.activeLeftHandColorTex;
        const prevLeftShadow = this.activeLeftHandShadowTex;
        if (leftRes) {
          this.activeLeftHandColorTex = leftRes.colorTex;
          this.activeLeftHandShadowTex = leftRes.shadowTex;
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

  private disposeTargets(): void {
    this.sceneRTMsaa?.dispose();
    this.sceneRTNoMsaa?.dispose();
    this.accumRT?.dispose();
    this.sceneRTMsaa = null;
    this.sceneRTNoMsaa = null;
    this.accumRT = null;
  }

  private ensureSceneRTMsaa(): THREE.WebGLRenderTarget {
    if (!this.sceneRTMsaa) {
      // 2x MSAA HalfFloat stays inside TBDR on-chip tile memory (avoids 4x MSAA tile spill on Apple Silicon)
      this.sceneRTMsaa = new THREE.WebGLRenderTarget(this.width, this.height, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        samples: 2,
      });
    }
    return this.sceneRTMsaa;
  }

  private ensureMultiSampleTargets(): {
    sceneRT: THREE.WebGLRenderTarget;
    accumRT: THREE.WebGLRenderTarget;
  } {
    if (!this.sceneRTNoMsaa) {
      this.sceneRTNoMsaa = new THREE.WebGLRenderTarget(this.width, this.height, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
        samples: 0,
      });
    }
    if (!this.accumRT) {
      this.accumRT = new THREE.WebGLRenderTarget(this.width, this.height, {
        type: THREE.HalfFloatType,
        format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: false,
        stencilBuffer: false,
        samples: 0,
      });
    }
    return { sceneRT: this.sceneRTNoMsaa, accumRT: this.accumRT };
  }

  private applyState(state: TimelineState, subpixelJitter: readonly [number, number]): void {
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

    // Dual-pivot 6-DOF transform + GPU 4-zone soft anatomical deformation
    const totalRotY = state.knife.rotY + state.knife.yawDrift;
    const sinY = Math.sin(totalRotY);
    const cosY = Math.cos(totalRotY);

    const localPivotZ = state.knife.drawOffset + state.knife.pivotZ;
    const pivotWorldX = state.knife.x + sinY * localPivotZ;
    const pivotWorldZ = state.knife.z + cosY * localPivotZ;

    this.handRig.pivotGroup.visible = state.knife.visible;
    this.handRig.pivotGroup.position.set(pivotWorldX, state.knife.y, pivotWorldZ);
    this.handRig.pivotGroup.rotation.set(state.knife.pitch, totalRotY, state.knife.roll, 'YXZ');
    this.handRig.offsetGroup.position.set(0, 0, -state.knife.pivotZ);

    const isKnifeOnly = this.handStyle === 'real-knife';
    const wristBend = isKnifeOnly ? 0 : state.knife.deform.wristBend;
    const forearmLag = isKnifeOnly ? 0 : state.knife.deform.forearmLag;
    const indexPress = isKnifeOnly ? 0 : state.knife.deform.indexPress;
    const gripTension = isKnifeOnly ? 0 : state.knife.deform.gripTension;

    const liftHeight = Math.max(0, state.knife.y - SLAB_HEIGHT) + Math.max(0, -state.knife.pitch) * 0.9;
    this.handRig.uniforms.uLiftHeight.value = liftHeight;
    this.handRig.uniforms.uPitch.value = state.knife.pitch;
    this.handRig.uniforms.uRoll.value = state.knife.roll;
    this.handRig.uniforms.uWristBend.value = wristBend;
    this.handRig.uniforms.uForearmLag.value = forearmLag;
    this.handRig.uniforms.uIndexPress.value = indexPress;
    this.handRig.uniforms.uGripTension.value = gripTension;
    this.handRig.uniforms.uFlickFlash.value = state.knife.deform.flickFlash;

    // Sync world knife/hand center & bent arm parameters into shared shadow shaders
    const centerWorldX = state.knife.x + sinY * state.knife.drawOffset;
    const centerWorldZ = state.knife.z + cosY * state.knife.drawOffset;
    const effectiveShadowY = state.knife.y + Math.max(0, -state.knife.pitch) * 1.15;

    this.slabUniforms.uKnifePos.value.set(centerWorldX, effectiveShadowY, centerWorldZ);
    this.slabUniforms.uKnifeRotCS.value.set(cosY, sinY);
    this.slabUniforms.uKnifeVisible.value = state.knife.visible ? 1 : 0;
    this.slabUniforms.uWristBend.value = wristBend;
    this.slabUniforms.uForearmLag.value = forearmLag;

    // Left stabilizing hand rig & synchronized shadow
    const lh = state.leftHand;
    const hasLeftTex = this.leftHandRig.uniforms.uHasHandMap.value > 0.5;
    const showLeft = !isKnifeOnly && this.enableLeftHand && lh.visible && lh.opacity > 0.01 && hasLeftTex;
    this.leftHandRig.group.visible = showLeft;
    if (showLeft) {
      this.leftHandRig.group.position.set(lh.x, lh.y, lh.z);
      this.leftHandRig.group.rotation.set(0, lh.rotY, 0);
      this.leftHandRig.uniforms.uLiftHeight.value = Math.max(0, lh.y - SLAB_HEIGHT);
      this.leftHandRig.uniforms.uOpacity.value = lh.opacity;
      this.leftHandRig.uniforms.uPinch.value = lh.pinch;
      this.leftHandRig.uniforms.uWristBend.value = lh.wristBend;
      this.slabUniforms.uLeftHandPos.value.set(lh.x, lh.y, lh.z);
      this.slabUniforms.uLeftHandRotCS.value.set(Math.cos(lh.rotY), Math.sin(lh.rotY));
      this.slabUniforms.uLeftHandVisible.value = lh.opacity;
    } else {
      this.slabUniforms.uLeftHandVisible.value = 0;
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
  }

  private renderSinglePass(state: TimelineState): void {
    const sceneRT = this.ensureSceneRTMsaa();
    this.applyState(state, JITTER_1[0]);
    this.renderer.setRenderTarget(sceneRT);
    this.renderer.clear(true, true, false);
    this.renderer.render(this.scene, this.camera);

    this.presentMat.uniforms.uAccum.value = sceneRT.texture;
    this.quadMesh.material = this.presentMat;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);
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
   * Measures real screen-space displacement across the shutter interval [t - s/2, t, t + s/2]
   * and dynamically scales temporal samples (1 / 2 / 4 / 8 up to requested) with zero-mean SSAA.
   */
  renderExportFrame(
    schedule: TimelineSchedule,
    t: number,
    requestedSamples: MotionBlurSamples = 4,
    fps = 60,
  ): number {
    if (this.disposed) return 0;
    const evalOpts = this.getEvalOptions();

    if (requestedSamples <= 1) {
      const state = evaluateTimeline(schedule, t, evalOpts);
      this.renderSinglePass(state);
      return 1;
    }

    const shutterDuration = 0.65 / fps;
    const halfShutter = shutterDuration * 0.5;
    const tA = Math.max(0, t - halfShutter);
    const tB = Math.min(schedule.duration, t + halfShutter);

    // 3-point evaluation catches high-frequency 37.7Hz down-up chop peaks without endpoint aliasing
    const sA = evaluateTimeline(schedule, tA, evalOpts);
    const sMid = evaluateTimeline(schedule, t, evalOpts);
    const sB = evaluateTimeline(schedule, tB, evalOpts);

    const worldTravel =
      computeShutterMotionWorld(sA, sMid) + computeShutterMotionWorld(sMid, sB);
    const baseDist = this.aspectRatio === '9:16' ? 17.6 : 11.45;
    const pxPerUnit = (this.height * sMid.camera.zoomScale) / (2 * baseDist * TAN_HALF_FOV);
    const pixelSpan = worldTravel * pxPerUnit;

    const maxDim = Math.max(sMid.colsAfter, sMid.rowsAfter);
    const handsInvisible =
      !sA.knife.visible &&
      !sMid.knife.visible &&
      !sB.knife.visible &&
      !sA.leftHand.visible &&
      !sMid.leftHand.visible &&
      !sB.leftHand.visible;

    let effectiveSamples: number;
    if (handsInvisible && Math.abs(sA.boardRotY - sB.boardRotY) < 1e-4) {
      // Static outro showcase: 4x RGSS on ultra-dense 256x256 hero finish, 2x on 128, 1x otherwise
      effectiveSamples =
        maxDim >= 256
          ? Math.min(requestedSamples, 4)
          : maxDim >= 128
            ? Math.min(requestedSamples, 2)
            : 1;
    } else {
      // Calibrated Nyquist thresholds for true screen-projected shutter displacement:
      // 2x RGSS saturates hardware VideoToolbox (~75 fps) and stays silky up to ~9.5px travel;
      // fast chops, sweeps & 90-deg board turns smoothly step up to full 4x / 8x trails.
      const minFloor = maxDim >= 128 ? 2 : 1;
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
      this.renderSinglePass(sMid);
      return 1;
    }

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
    this.matDetailPlaceholderTex.dispose();
    this.handRig.dispose();
    this.leftHandRig.dispose();
    this.quadMesh.geometry.dispose();
    this.accumMat.dispose();
    this.presentMat.dispose();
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
