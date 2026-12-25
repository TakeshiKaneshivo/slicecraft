import * as THREE from 'three';
import { applyKnifeEnvMap, createKnifeMesh, createStudioEnvMap } from './knife';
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
import { evaluateTimeline, SLAB_HEIGHT, SLAB_SIZE } from './timeline';
import type {
  AspectRatio,
  ImagePyramid,
  KnifeMotionStyle,
  MaterialStyle,
  MotionBlurSamples,
  TableStyle,
  TimelineSchedule,
  TimelineState,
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
  // Subtle ACES-inspired highlight rolloff to prevent blown-out metallic whites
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
  private readonly slabUniforms: SlabUniforms;
  private readonly tableUniforms: TableUniforms;
  private readonly tablePlaceholderTex: THREE.DataTexture;
  private readonly knifeGroup: THREE.Group;

  private envMap: THREE.Texture;
  private activePresetTableTex: THREE.Texture | null = null;
  private customTableAsset: CustomTableAsset | null = null;
  private tableStyle: TableStyle = 'oak-craft';
  private tableLoadVersion = 0;
  private pendingTablePromise: Promise<void> | null = null;
  private onAssetReady?: () => void;

  private motionStyle: KnifeMotionStyle = 'dynamic';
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
    motionStyle: KnifeMotionStyle = 'dynamic',
    onAssetReady?: () => void,
  ) {
    this.pyramid = initialPyramid;
    this.aspectRatio = aspectRatio;
    this.tableStyle = tableStyle;
    this.motionStyle = motionStyle;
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

    const keyLight = new THREE.DirectionalLight(0xfff7ec, 2.35);
    keyLight.position.copy(this.lightDir).multiplyScalar(12);
    this.scene.add(keyLight);

    const fillLight = new THREE.HemisphereLight(0xfff5e8, 0x694225, 0.85);
    this.scene.add(fillLight);

    this.envMap = createStudioEnvMap(this.renderer, initMeta.bounceHex);

    const fallbackTex =
      initialPyramid.textures.get('1x1') ?? initialPyramid.textures.values().next().value!;
    this.slabUniforms = createSharedSlabUniforms(fallbackTex, this.lightDir, materialStyle);

    // 1. Photorealistic PBR Tabletop
    const tableGeom = new THREE.PlaneGeometry(30, 30);
    tableGeom.rotateX(-Math.PI / 2);
    const tableBuilt = createTableMaterial(
      this.slabUniforms.uLightDir,
      this.slabUniforms.uKnifePos,
      this.slabUniforms.uKnifeRotY,
      this.slabUniforms.uKnifeVisible,
    );
    this.tableUniforms = tableBuilt.uniforms;
    this.tablePlaceholderTex = tableBuilt.placeholderTex;
    const tableMesh = new THREE.Mesh(tableGeom, tableBuilt.material);
    tableMesh.position.y = 0;
    this.scene.add(tableMesh);

    // 2. 3D Slab (Top bevel plane + 4 subdivided side thickness walls)
    const slabGroup = new THREE.Group();

    const topGeom = new THREE.PlaneGeometry(SLAB_SIZE, SLAB_SIZE);
    topGeom.rotateX(-Math.PI / 2);
    const topMesh = new THREE.Mesh(topGeom, createSlabTopMaterial(this.slabUniforms));
    topMesh.position.y = SLAB_HEIGHT;
    slabGroup.add(topMesh);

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
      slabGroup.add(mesh);
    };

    makeWall(0, [0, SLAB_HEIGHT / 2, half], 0);
    makeWall(1, [half, SLAB_HEIGHT / 2, 0], Math.PI / 2);
    makeWall(2, [0, SLAB_HEIGHT / 2, -half], Math.PI);
    makeWall(3, [-half, SLAB_HEIGHT / 2, 0], -Math.PI / 2);

    this.scene.add(slabGroup);

    // 3. Brushed-Steel 3D Knife
    this.knifeGroup = createKnifeMesh(this.envMap);
    this.scene.add(this.knifeGroup);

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
  }

  private updateEnvBounce(bounceHex: number, bgHex: number): void {
    if (this.disposed) return;
    this.scene.background = new THREE.Color(bgHex);
    const nextEnv = createStudioEnvMap(this.renderer, bounceHex);
    const prevEnv = this.envMap;
    this.envMap = nextEnv;
    applyKnifeEnvMap(this.knifeGroup, nextEnv);
    prevEnv.dispose();
  }

  setPyramid(pyramid: ImagePyramid): void {
    this.pyramid = pyramid;
  }

  setMaterialStyle(style: MaterialStyle): void {
    this.slabUniforms.uMaterialIndex.value = getMaterialStyleIndex(style);
  }

  setMotionStyle(style: KnifeMotionStyle): void {
    this.motionStyle = style;
  }

  /**
   * Uploads and activates a custom user-provided tabletop image (center-cropped 1:1 cover).
   */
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
    this.updateEnvBounce(this.customTableAsset.bounceHex, this.customTableAsset.bgHex);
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
        this.updateEnvBounce(meta.bounceHex, meta.bgHex);
        prevTex?.dispose();
        this.onAssetReady?.();
      })
      .catch(() => {
        // Gracefully retain procedural oak fallback if offline asset fails
      });

    this.pendingTablePromise = p;
    return p;
  }

  async waitForAssetsReady(): Promise<void> {
    if (this.pendingTablePromise) {
      await this.pendingTablePromise;
    }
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
    this.slabUniforms.uTime.value = state.time;
    this.slabUniforms.uFirstCutTime.value = state.firstCutTime;
    this.slabUniforms.uCutInterval.value = state.cutInterval;
    this.slabUniforms.uSplitDuration.value = state.splitDuration;
    this.slabUniforms.uPassActive.value = state.passActive ? 1 : 0;

    // 6-DOF Knife transform: compose longitudinal drawOffset along active blade axis
    const totalRotY = state.knife.rotY + state.knife.yawDrift;
    const worldKnifeX = state.knife.x + Math.sin(totalRotY) * state.knife.drawOffset;
    const worldKnifeZ = state.knife.z + Math.cos(totalRotY) * state.knife.drawOffset;

    this.knifeGroup.visible = state.knife.visible;
    this.knifeGroup.position.set(worldKnifeX, state.knife.y, worldKnifeZ);
    this.knifeGroup.rotation.set(state.knife.pitch, totalRotY, state.knife.roll, 'YXZ');

    this.slabUniforms.uKnifePos.value.set(worldKnifeX, state.knife.y, worldKnifeZ);
    this.slabUniforms.uKnifeRotY.value = totalRotY;
    this.slabUniforms.uKnifeVisible.value = state.knife.visible ? 1 : 0;

    // Camera positioning: 1:1 tight framing vs 9:16 portrait framing with photorealistic tabletop margins
    const baseDist = this.aspectRatio === '9:16' ? 17.6 : 10.65;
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
    if (this.disposed || !this.sceneRT || !this.accumRT) {
      return evaluateTimeline(schedule, t, this.motionStyle);
    }

    const centerState = evaluateTimeline(schedule, t, this.motionStyle);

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
      const sampleState = evaluateTimeline(schedule, sampleT, this.motionStyle);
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
    this.sceneRT?.dispose();
    this.accumRT?.dispose();
    this.envMap.dispose();
    this.activePresetTableTex?.dispose();
    this.customTableAsset?.texture.dispose();
    this.tablePlaceholderTex.dispose();
    this.accumMat.dispose();
    this.presentMat.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m instanceof THREE.MeshStandardMaterial) {
            m.roughnessMap?.dispose();
            m.bumpMap?.dispose();
          }
          m.dispose();
        }
      }
    });
    this.renderer.dispose();
  }
}
