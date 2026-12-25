import * as THREE from 'three';
import {
  createHandAssetTextures,
  createHandShadowBounds,
  createLeftHandAssetTextures,
  createLeftHandShadowBounds,
} from './handAssets';
import {
  createHelperHandRig,
  createPhotorealHandRig,
  type HelperLeftHandRig,
  type PhotorealHandRig,
} from './handKnifeRig';
import { createMaterialDetailTexture, getMaterialDetailMeta } from './materialAssets';
import {
  createSharedSlabUniforms,
  createSlabSideMaterial,
  createSlabTopMaterial,
  getMaterialStyleIndex,
  type SlabUniforms,
} from './slabShader';
import {
  createCustomTableAsset,
  createPresetTableTexture,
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

// Halton sequence (bases 2, 3) for crisp sub-pixel SSAA jitter during multi-sample accumulation
const HALTON_2_3: ReadonlyArray<readonly [number, number]> = [
  [0.0, 0.0],
  [0.5, 0.333333],
  [0.25, 0.666667],
  [0.75, 0.111111],
  [0.125, 0.444444],
  [0.625, 0.777778],
  [0.375, 0.222222],
  [0.875, 0.555556],
];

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
  private tableLoadVersion = 0;
  private pendingTablePromise: Promise<void> | null = null;

  private activeHandColorTex: THREE.Texture | null = null;
  private activeHandShadowTex: THREE.Texture | null = null;
  private activeLeftHandColorTex: THREE.Texture | null = null;
  private activeLeftHandShadowTex: THREE.Texture | null = null;
  private handStyle: HandStyle = 'bare-chef';
  private handLoadVersion = 0;
  private pendingHandPromise: Promise<void> | null = null;

  private materialStyle: MaterialStyle = 'chocolate';
  private activeMatDetailTex: THREE.Texture | null = null;
  private matLoadVersion = 0;
  private pendingMatPromise: Promise<void> | null = null;

  private onAssetReady?: () => void;

  private motionStyle: KnifeMotionStyle = 'draw-slice';
  private humanizeLevel: HumanizeLevel = 'vivid';
  private turnMode: TurnMode = 'board-turn';
  private enableLeftHand = true;
  private pyramid: ImagePyramid;
  private aspectRatio: AspectRatio = '1:1';
  private width = 720;
  private height = 720;

  private sceneRT: THREE.WebGLRenderTarget | null = null;
  private accumRT: THREE.WebGLRenderTarget | null = null;
  private readonly quadScene = new THREE.Scene();
  private readonly quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly accumMat: THREE.ShaderMaterial;
  private readonly presentMat: THREE.ShaderMaterial;
  private readonly quadMesh: THREE.Mesh;

  private disposed = false;

  constructor(
    canvas: HTMLCanvasElement,
    initialPyramid: ImagePyramid,
    materialStyle: MaterialStyle = 'chocolate',
    aspectRatio: AspectRatio = '1:1',
    tableStyle: TableStyle = 'oak-craft',
    handStyle: HandStyle = 'bare-chef',
    motionStyle: KnifeMotionStyle = 'draw-slice',
    onAssetReady?: () => void,
    humanizeLevel: HumanizeLevel = 'vivid',
    turnMode: TurnMode = 'board-turn',
    enableLeftHand = true,
  ) {
    this.pyramid = initialPyramid;
    this.materialStyle = materialStyle;
    this.aspectRatio = aspectRatio;
    this.tableStyle = tableStyle;
    this.handStyle = handStyle;
    this.motionStyle = motionStyle;
    this.humanizeLevel = humanizeLevel;
    this.turnMode = turnMode;
    this.enableLeftHand = enableLeftHand;
    this.onAssetReady = onAssetReady;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(1);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    const initMeta = getTablePreset(tableStyle === 'custom' ? 'oak-craft' : tableStyle);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(initMeta.bgHex);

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

    // 1. Photorealistic PBR Tabletop (shares slab shadow & board-rotation uniforms)
    const tableGeom = new THREE.PlaneGeometry(30, 30);
    tableGeom.rotateX(-Math.PI / 2);
    const tableBuilt = createTableMaterial(this.slabUniforms);
    this.tableUniforms = tableBuilt.uniforms;
    this.tablePlaceholderTex = tableBuilt.placeholderTex;
    const tableMesh = new THREE.Mesh(tableGeom, tableBuilt.material);
    tableMesh.position.y = 0;
    this.scene.add(tableMesh);

    // 2. 3D Slab (Top bevel plane + 4 subdivided side thickness walls)
    this.slabGroup = new THREE.Group();

    const topGeom = new THREE.PlaneGeometry(SLAB_SIZE, SLAB_SIZE);
    topGeom.rotateX(-Math.PI / 2);
    const topMesh = new THREE.Mesh(topGeom, createSlabTopMaterial(this.slabUniforms));
    topMesh.position.y = SLAB_HEIGHT;
    this.slabGroup.add(topMesh);

    const half = SLAB_SIZE / 2;
    const makeWall = (
      sideType: 0 | 1 | 2 | 3,
      pos: [number, number, number],
      rotY: number,
    ) => {
      const geom = new THREE.PlaneGeometry(SLAB_SIZE, SLAB_HEIGHT);
      const mesh = new THREE.Mesh(geom, createSlabSideMaterial(this.slabUniforms, sideType));
      mesh.position.set(...pos);
      mesh.rotation.y = rotY;
      this.slabGroup.add(mesh);
    };

    makeWall(0, [0, SLAB_HEIGHT / 2, half], 0);
    makeWall(1, [half, SLAB_HEIGHT / 2, 0], Math.PI / 2);
    makeWall(2, [0, SLAB_HEIGHT / 2, -half], Math.PI);
    makeWall(3, [-half, SLAB_HEIGHT / 2, 0], -Math.PI / 2);

    this.scene.add(this.slabGroup);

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
    void this.setTableStyle(tableStyle);
    void this.setHandStyle(handStyle);
    void this.setMaterialStyle(materialStyle);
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
    this.materialStyle = style;
    const version = ++this.matLoadVersion;
    const meta = getMaterialDetailMeta(style);

    this.slabUniforms.uMaterialIndex.value = getMaterialStyleIndex(style);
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
        this.slabUniforms.uMatDetailMap.value = texture;
        this.slabUniforms.uHasMatDetailMap.value = 1;
        prev?.dispose();
        this.onAssetReady?.();
      })
      .catch(() => {
        // Retain graceful procedural fallback if texture load fails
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
        // Keep previous texture if loading fails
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
    this.tableStyle = style;
    const version = ++this.tableLoadVersion;

    if (style === 'custom') {
      if (this.customTableAsset) {
        this.applyCustomTableActive();
      }
      this.pendingTablePromise = Promise.resolve();
      return this.pendingTablePromise;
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
        this.tableUniforms.uTableMap.value = texture;
        this.tableUniforms.uHasTableMap.value = 1;
        this.tableUniforms.uTablePbrParams.value.set(...meta.pbrParams);
        this.scene.background = new THREE.Color(meta.bgHex);
        prevTex?.dispose();
        this.onAssetReady?.();
      })
      .catch(() => {
        // Retain procedural oak fallback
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
    this.width = Math.max(16, Math.round(width));
    this.height = Math.max(16, Math.round(height));
    this.aspectRatio = aspectRatio;

    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    this.recreateTargets();
  }

  private recreateTargets(): void {
    this.sceneRT?.dispose();
    this.accumRT?.dispose();

    const rtOpts: THREE.RenderTargetOptions = {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    };

    this.sceneRT = new THREE.WebGLRenderTarget(this.width, this.height, {
      ...rtOpts,
      samples: 4,
    });

    this.accumRT = new THREE.WebGLRenderTarget(this.width, this.height, {
      ...rtOpts,
      depthBuffer: false,
      samples: 0,
    });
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
    this.slabUniforms.uAxis.value = state.axis === 'vertical' ? 0 : 1;
    this.slabUniforms.uSweepDir.value = state.sweepDir;
    this.slabUniforms.uZipDir.value = state.zipDir;
    this.slabUniforms.uBoardRotY.value = state.boardRotY;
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
    this.slabUniforms.uKnifeRotY.value = totalRotY;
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
      this.slabUniforms.uLeftHandRotY.value = lh.rotY;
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
        subpixelJitter[0] - 0.5,
        subpixelJitter[1] - 0.5,
        this.width,
        this.height,
      );
    } else {
      this.camera.clearViewOffset();
    }
    this.camera.updateMatrixWorld();
  }

  renderFrame(
    schedule: TimelineSchedule,
    t: number,
    samples: MotionBlurSamples = 1,
    fps = 60,
  ): TimelineState {
    const evalOpts = this.getEvalOptions();
    if (this.disposed || !this.sceneRT || !this.accumRT) {
      return evaluateTimeline(schedule, t, evalOpts);
    }

    const centerState = evaluateTimeline(schedule, t, evalOpts);

    if (samples <= 1) {
      this.applyState(centerState, [0, 0]);
      this.renderer.setRenderTarget(this.sceneRT);
      this.renderer.clear(true, true, false);
      this.renderer.render(this.scene, this.camera);

      this.presentMat.uniforms.uAccum.value = this.sceneRT.texture;
      this.quadMesh.material = this.presentMat;
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.quadScene, this.quadCam);
      return centerState;
    }

    const shutterDuration = 0.65 / fps;
    const weight = 1.0 / samples;

    this.renderer.setRenderTarget(this.accumRT);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear(true, false, false);

    for (let k = 0; k < samples; k++) {
      const frac = (k + 0.5) / samples - 0.5;
      const sampleT = Math.max(0, Math.min(schedule.duration, t + frac * shutterDuration));
      const sampleState = evaluateTimeline(schedule, sampleT, evalOpts);
      const jitter = HALTON_2_3[k % HALTON_2_3.length];

      this.applyState(sampleState, jitter);

      this.renderer.setRenderTarget(this.sceneRT);
      this.renderer.clear(true, true, false);
      this.renderer.render(this.scene, this.camera);

      this.accumMat.uniforms.uSource.value = this.sceneRT.texture;
      this.accumMat.uniforms.uWeight.value = weight;
      this.quadMesh.material = this.accumMat;
      this.renderer.setRenderTarget(this.accumRT);
      this.renderer.render(this.quadScene, this.quadCam);
    }

    this.presentMat.uniforms.uAccum.value = this.accumRT.texture;
    this.quadMesh.material = this.presentMat;
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.quadScene, this.quadCam);

    return centerState;
  }

  dispose(): void {
    this.disposed = true;
    this.tableLoadVersion++;
    this.handLoadVersion++;
    this.matLoadVersion++;
    this.sceneRT?.dispose();
    this.accumRT?.dispose();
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
