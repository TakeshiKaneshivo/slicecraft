import type {
  AspectRatio,
  GridResolution,
  HandStyle,
  HumanizeLevel,
  KnifeMotionStyle,
  MaterialStyle,
  MotionBlurSamples,
  SoundStyle,
  TableStyle,
  VideoDuration,
} from '../engine/types';

export type Locale = 'zh' | 'en' | 'ja';

export interface LocaleOption {
  code: Locale;
  iso: string;
  nativeLabel: string;
  buttonLabel: string;
  htmlLang: string;
}

export const DEFAULT_LOCALE: Locale = 'zh';
export const LOCALE_STORAGE_KEY = 'slicecraft.locale';

export const LOCALE_OPTIONS: readonly LocaleOption[] = [
  { code: 'zh', iso: 'ZH', nativeLabel: '中文', buttonLabel: '中文', htmlLang: 'zh-CN' },
  { code: 'en', iso: 'EN', nativeLabel: 'English', buttonLabel: 'EN', htmlLang: 'en' },
  { code: 'ja', iso: 'JA', nativeLabel: '日本語', buttonLabel: '日本語', htmlLang: 'ja' },
];

export interface ShortTitledMeta {
  label: string;
  shortLabel: string;
  vibe: string;
}

export interface MaterialLocaleMeta {
  label: string;
  shortLabel: string;
  desc: string;
}

export interface MotionLocaleMeta {
  label: string;
  shortLabel: string;
  desc: string;
}

export interface SoundLocaleMeta {
  label: string;
  tag: string;
  desc: string;
}

export interface Messages {
  brand: {
    name: string;
    subtitle: string;
    pageTitle: string;
  };
  langSwitcher: {
    ariaLabel: string;
    menuHeader: string;
    title: string;
  };
  header: {
    webCodecsReadyTitle: string;
    compatModeTitle: string;
    compatBadge: string;
    githubAriaLabel: string;
    githubTitle: string;
  };
  tabs: {
    creative: string;
    export: string;
  };
  dragOverlay: {
    dropToReplace: string;
  };
  sourceImage: {
    title: string;
    dragHint: string;
    alt: string;
    customCropStatus: string;
    defaultCropStatus: string;
    resetTitle: string;
    resetLabel: string;
    uploadTitle: string;
    replaceLabel: string;
    uploadLabel: string;
    cropTitle: string;
    cropLabel: string;
    unsupportedFormatError: string;
    loadFailedError: string;
  };
  tableMaterial: {
    title: string;
    tabletopLabel: string;
    replaceCustomTable: string;
    removeCustomTableTitle: string;
    removeCustomTable: string;
    customTableSwitchTitle: string;
    customTableAlt: string;
    customTableUploadTitle: string;
    customTableUpload: string;
    blockMaterialLabel: string;
    tables: Record<TableStyle, ShortTitledMeta>;
    materials: Record<MaterialStyle, MaterialLocaleMeta>;
  };
  knifeAudio: {
    title: string;
    handKnifeLabel: string;
    motionLabel: string;
    motionSublabel: string;
    humanizeLabel: string;
    humanize: Record<HumanizeLevel, string>;
    turnModeTitle: string;
    turnModeLabel: string;
    turnBoard90: string;
    turnWrist: string;
    leftHandTitle: string;
    leftHandLabel: string;
    leftHandDisabledKnifeOnly: string;
    leftHandEnabled: string;
    leftHandSingle: string;
    soundLabel: string;
    soundListAriaLabel: string;
    auditionItemTitle: (label: string) => string;
    auditionStopItemTitle: (label: string) => string;
    auditionCurrentTitle: string;
    auditionStopCurrentTitle: string;
    auditionPlaying: string;
    auditionIdle: string;
    hands: Record<HandStyle, ShortTitledMeta>;
    motions: Record<KnifeMotionStyle, MotionLocaleMeta>;
    sounds: Record<SoundStyle, SoundLocaleMeta>;
  };
  formatExport: {
    section01Title: string;
    aspectRatioLabel: string;
    aspects: Record<AspectRatio, { title: string; use: string }>;
    gridPrecisionLabel: string;
    grids: Record<GridResolution, { tag: string; desc: string }>;
    durationLabel: string;
    durationReadout: (sec: VideoDuration, pace: string) => string;
    durationPace: (sec: VideoDuration) => string;
    quickDurations: Record<30 | 45 | 60, string>;
    section02Title: string;
    hwAccelBadge: string;
    compatBadge: string;
    resolutionLabel: string;
    fpsLabel: string;
    motionBlurLabel: string;
    motionBlurHint: string;
    motionBlurOptions: Record<MotionBlurSamples, string>;
  };
  exportFooter: {
    toSpecs: string;
    toScene: string;
    exportButton: (totalFrames: number) => string;
    compatExportButton: (totalFrames: number) => string;
    renderingPct: (pct: number) => string;
    muxing: string;
    preparing: string;
    hwAccel: string;
    swEncode: string;
    offscreenTag: string;
    framesCounter: (current: number, total: number) => string;
    initializing: string;
    etaRemaining: (formattedEta: string) => string;
    cancelExport: string;
    doneSummary: (elapsedSec: string, fpsRate?: number) => string;
    hwShort: string;
    swShort: string;
    doneAutoDownload: (encoderText: string) => string;
    exportFailed: (errorMessage?: string) => string;
    encoderHardwareH264: string;
    encoderSoftwareH264: string;
    encoderWorkerMode: string;
    encoderMainThreadMode: string;
  };
  playback: {
    pause: string;
    play: string;
    restart: string;
    unmute: string;
    mute: string;
    progressAriaLabel: string;
    stageJumpTitle: string;
    jumpPrefix: string;
    stageDone: (cols: number, rows: number) => string;
  };
  cropModal: {
    title: string;
    subtitle: string;
    closeAriaLabel: string;
    previewAlt: string;
    resetCenter: string;
    cancel: string;
    confirm: string;
  };
}
