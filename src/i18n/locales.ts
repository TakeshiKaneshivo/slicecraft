import { DEFAULT_VIDEO_DURATION, type VideoDuration } from '../engine/types';
import type { Locale, Messages } from './types';

function zhDurationPace(sec: VideoDuration): string {
  if (sec <= 30) return '紧凑快切';
  if (sec === 35) return '明快';
  if (sec === 40) return '流畅';
  if (sec === DEFAULT_VIDEO_DURATION) return '舒缓默认';
  if (sec === 50) return '从容';
  if (sec === 55) return '深度解压';
  return '超长沉浸';
}

function enDurationPace(sec: VideoDuration): string {
  if (sec <= 30) return 'Brisk';
  if (sec === 35) return 'Crisp';
  if (sec === 40) return 'Smooth';
  if (sec === DEFAULT_VIDEO_DURATION) return 'Default';
  if (sec === 50) return 'Relaxed';
  if (sec === 55) return 'Deep ASMR';
  return 'Immersive';
}

function jaDurationPace(sec: VideoDuration): string {
  if (sec <= 30) return 'テンポ速め';
  if (sec === 35) return '軽快';
  if (sec === 40) return 'なめらか';
  if (sec === DEFAULT_VIDEO_DURATION) return '標準';
  if (sec === 50) return 'ゆったり';
  if (sec === 55) return '深めASMR';
  return 'じっくり没入';
}

export const MESSAGES: Record<Locale, Messages> = {
  zh: {
    brand: {
      name: 'SliceCraft',
      subtitle: '一刀切出像素画',
      pageTitle: 'SliceCraft · 一刀切出像素画',
    },
    langSwitcher: {
      ariaLabel: '切换界面语言',
      menuHeader: 'Language · 语言 · 言語',
      title: '切换语言 (中文 / English / 日本語)',
    },
    header: {
      webCodecsReadyTitle: 'WebCodecs H.264 硬件导出就绪',
      compatModeTitle: 'MediaRecorder 兼容模式',
      compatBadge: '兼容',
    },
    tabs: {
      creative: '创作与画面',
      export: '画幅与导出',
    },
    dragOverlay: {
      dropToReplace: '松开替换底图',
    },
    sourceImage: {
      title: '切割底图',
      dragHint: '支持拖拽到画布',
      alt: '当前切割底图',
      customCropStatus: '自定义底图 · 1:1 裁切',
      defaultCropStatus: '默认示例人像 · 1:1 裁切',
      resetTitle: '恢复默认示例人像',
      resetLabel: '恢复默认',
      uploadTitle: '上传本地图片（也支持直接拖拽到右侧预览舞台）',
      replaceLabel: '更换底图',
      uploadLabel: '上传图片',
      cropTitle: '调整 1:1 裁切区域',
      cropLabel: '裁切',
    },
    tableMaterial: {
      title: '桌面与方块材质',
      tabletopLabel: '实景桌面',
      replaceCustomTable: '换自传图',
      removeCustomTableTitle: '移除自定义桌面图片',
      removeCustomTable: '移除',
      customTableSwitchTitle: '切换至已上传的自定义桌面',
      customTableAlt: '自定义桌面',
      customTableUploadTitle: '上传自己的实景桌面图片',
      customTableUpload: '上传',
      blockMaterialLabel: '小方块物理质感',
      tables: {
        'oak-craft': {
          label: '暖橡木手工砧板',
          shortLabel: '暖橡木',
          vibe: '温润木纹 · 百搭自然',
        },
        'walnut-studio': {
          label: '胡桃木烘焙台',
          shortLabel: '胡桃木',
          vibe: '深褐醇厚 · 质感暗调',
        },
        'carrara-marble': {
          label: '意式卡拉拉大理石',
          shortLabel: '大理石',
          vibe: '亮白石纹 · 极简清爽',
        },
        'slate-atelier': {
          label: '深灰手工岩板',
          shortLabel: '深岩板',
          vibe: '哑光岩面 · 电影大片',
        },
        custom: {
          label: '自定义桌面',
          shortLabel: '自定义',
          vibe: '已应用自定义实景桌面',
        },
      },
      materials: {
        chocolate: {
          label: '经典黑巧',
          shortLabel: '黑巧',
          desc: '调温可可脂丝绸缎光、深邃浓黑对比与细腻脆切倒角微屑',
        },
        jelly: {
          label: '水晶果冻',
          shortLabel: '果冻',
          desc: '饱满水润弯月高光、右下内部彩色折射焦散、3D 悬浮球形气泡与 Q 弹切感',
        },
        'sugar-frost': {
          label: '磨砂冰糖',
          shortLabel: '冰糖',
          desc: '多面几何晶体解理面、定向冰晶切面反光与霜白脆裂边缘',
        },
        ceramic: {
          label: '窑变釉瓷',
          shortLabel: '釉瓷',
          desc: '双层厚釉玻璃清漆浮于哥窑冰裂开片之上，温润清脆',
        },
        clay: {
          label: '软陶黏土',
          shortLabel: '软陶',
          desc: '手工指腹微起伏、宽润刀压圆肩与天鹅绒微蜡哑光',
        },
        'kinetic-sand': {
          label: '太空动力沙',
          shortLabel: '动力沙',
          desc: '压实石英细沙同色系微影、松散微粒切边与干松解压触感',
        },
        'metallic-candy': {
          label: '糖果金属',
          shortLabel: '糖果金属',
          desc: 'CNC 发丝拉丝铝板、垂直各向异性金属光带与锋利阳极倒角',
        },
        'jade-stone': {
          label: '温润玉石',
          shortLabel: '温润玉石',
          desc: '极润油光抛光表层、深层和田羊脂棉絮与边缘奶油透光',
        },
      },
    },
    knifeAudio: {
      title: '刀具演出与落刀音效',
      handKnifeLabel: '出镜手型与刀具',
      motionLabel: '切刀动作风格',
      motionSublabel: '手腕与落刃轨迹',
      humanizeLabel: '真人微动作',
      humanize: {
        vivid: '生动',
        subtle: '细腻',
        off: '关闭',
      },
      turnModeTitle: '切换竖转横时的换向方式：顺手旋转方块 90° 或传统右手转腕 90°',
      turnModeLabel: '换向方式',
      turnBoard90: '顺手转板 90°',
      turnWrist: '传统转腕切',
      leftHandTitle: '大块切割与转板时左手猫爪协同扶稳并自动退指避让',
      leftHandLabel: '左手猫爪扶稳',
      leftHandDisabledKnifeOnly: '纯刀模式关闭',
      leftHandEnabled: '已开启协同',
      leftHandSingle: '单手模式',
      soundLabel: '落刀音效',
      soundListAriaLabel: '落刀音效列表',
      auditionItemTitle: (label) => `试听 ${label}`,
      auditionCurrentTitle: '试听当前选中音效',
      auditionPlaying: '播放中',
      auditionIdle: '试听',
      hands: {
        'bare-chef': {
          label: '真实人手 + 实拍牛刀',
          shortLabel: '真实人手',
          vibe: '自然居家感',
        },
        'glove-chef': {
          label: '黑手套主厨 + 实拍牛刀',
          shortLabel: '黑手套主厨',
          vibe: '料理大片感',
        },
        'real-knife': {
          label: '实拍日式牛刀（无手）',
          shortLabel: '仅实拍真刀',
          vibe: '极简无遮挡',
        },
      },
      motions: {
        'draw-slice': {
          label: '推拉片切（默认）',
          shortLabel: '推拉片切',
          desc: '手腕前探落刃后丝滑后拉，切缝逐段拉链式切开',
        },
        'rock-chop': {
          label: '主厨摇切',
          shortLabel: '主厨摇切',
          desc: '刀尖贴远端为支点，手掌高抬 25° 半月弧滚切',
        },
        'press-cut': {
          label: '甜品稳压',
          shortLabel: '甜品稳压',
          desc: '轻触表层顿挫 70ms 感受阻力，再两段脆压切透',
        },
        'chef-tap': {
          label: '厨师连剁',
          shortLabel: '厨师连剁',
          desc: '右肘圆心自然微弧移位 + 4/4 强拍手腕弹性快剁',
        },
        'score-glide': {
          label: '斜刃轻划',
          shortLabel: '斜刃轻划',
          desc: '刀身侧倾 14° 斜刃入刀，刃尖渐进划切挑腕收尾',
        },
        'push-slice': {
          label: '前推直切',
          shortLabel: '前推直切',
          desc: '贴近端蓄势前推滑切，切缝由近及远顺刃破开',
        },
      },
      sounds: {
        bamboo: {
          label: '竹韵空灵',
          tag: '默认 · 治愈',
          desc: '清脆竹筒叩击 + 拇指琴竹风铃',
        },
        'jelly-mochi': {
          label: 'Q 弹糯果冻',
          tag: '软糯 · 水润Q弹',
          desc: '湿滑凝胶回弹 + 露滴 Fmaj7 泛音',
        },
        'ice-crackle': {
          label: '冰糖碎晶',
          tag: '极脆 · 冰裂清甜',
          desc: '双段冰糖脆裂 + 钢片琴 Gmaj9 泛音',
        },
        'jade-chime': {
          label: '温润玉磬',
          tag: '温润 · 高级治愈',
          desc: '和田玉珠圆润轻叩 + 宫调玉磬空灵石韵',
        },
        'kinetic-crunch': {
          label: '沙沙动力沙',
          tag: '解压 · 颗粒沙脆',
          desc: '五粒级联石英干松沙裂 + 暖木轻律动',
        },
        'porcelain-rain': {
          label: '青瓷雨滴',
          tag: '清透 · 滴答上瘾',
          desc: '青瓷杯沿叮咚脆叩 + 水滴上扬治愈雨声',
        },
        'candy-musicbox': {
          label: '糖果八音盒',
          tag: '清脆 · 金属乐盒',
          desc: '金属拨片脆点 + 钢齿音梳 Dmaj9 琶音',
        },
        crystal: {
          label: '晶脆糖果',
          tag: '清甜 · 乐感',
          desc: '焦糖脆壳双响 + 玻璃马林巴 Maj9',
        },
        mahjong: {
          label: '麻将脆轴',
          tag: '机械 · 解压',
          desc: '客制化麻将音雨滴轴 + 玉石脆点',
        },
        'crispy-asmr': {
          label: '极脆黑巧',
          tag: '写实 · 强触发',
          desc: '多颗粒脆裂 + 近场真实橡木砧板',
        },
        bubble: {
          label: '气泡脆珠',
          tag: 'Q弹 · 明快',
          desc: 'Q弹气泡脆破 + 亮丽 Lydian 拨弦',
        },
        musical: {
          label: '原版木琴',
          tag: '经典 · 干声',
          desc: '经典干声 C 大调木琴',
        },
        mute: {
          label: '静音导出',
          tag: '无音轨',
          desc: '无音效预览与导出，方便后期自配 BGM',
        },
      },
    },
    formatExport: {
      section01Title: '画幅与切割细腻度',
      aspectRatioLabel: '视频画幅比例',
      aspects: {
        '1:1': { title: '1:1 方形', use: '小红书 / INS / 头像' },
        '9:16': { title: '9:16 竖屏', use: '抖音 / Reels / 视频号' },
      },
      gridPrecisionLabel: '最终像素网格精度',
      grids: {
        64: { tag: '复古粗颗粒', desc: '方格明显，切割轮次少、节奏更干脆' },
        128: { tag: '均衡推荐', desc: '像素感与清晰度黄金平衡，默认首选' },
        256: { tag: '超清细密', desc: '极致还原原图细节，后段切分更绵密' },
      },
      durationLabel: '成片总时长',
      durationReadout: (sec, pace) => `${sec}秒 · ${pace}`,
      durationPace: zhDurationPace,
      quickDurations: {
        30: '30s 紧凑快切',
        45: '45s 舒缓默认',
        60: '60s 超长沉浸',
      },
      section02Title: '导出清晰度与抗锯齿',
      hwAccelBadge: '硬件加速',
      compatBadge: '兼容模式',
      resolutionLabel: '分辨率',
      fpsLabel: '帧率',
      motionBlurLabel: '甩刀动态模糊 + 超采样',
      motionBlurHint: '越高越丝滑',
      motionBlurOptions: {
        1: '关闭 · 极速',
        4: '4× 推荐',
        8: '8× 影院',
      },
    },
    exportFooter: {
      toSpecs: '调规格',
      toScene: '回画面',
      exportButton: (totalFrames) => `生成并导出 MP4（${totalFrames} 帧）`,
      renderingPct: (pct) => `渲染中 ${pct}%`,
      muxing: '正在封装 MP4...',
      preparing: '准备渲染...',
      hwAccel: '硬件加速',
      swEncode: '软件编码',
      offscreenTag: ' · 离屏',
      framesCounter: (current, total) => `${current}/${total} 帧`,
      initializing: '初始化...',
      etaRemaining: (formattedEta) => ` · 剩余 ${formattedEta}`,
      cancelExport: '取消导出',
      doneSummary: (elapsedSec, fpsRate) =>
        `导出完成（耗时 ${elapsedSec}s${fpsRate ? ` · ${fpsRate} fps` : ''}）`,
      hwShort: '硬件',
      swShort: '软件',
      doneAutoDownload: (encoderText) => `${encoderText}，已自动触发下载。`,
      exportFailed: (errorMessage) => `导出失败：${errorMessage ?? ''}`,
      encoderHardwareH264: '硬件 H.264',
      encoderSoftwareH264: '软件 H.264',
      encoderWorkerMode: '离屏',
      encoderMainThreadMode: '主线程',
    },
    playback: {
      pause: '暂停',
      play: '播放',
      restart: '从头播放',
      unmute: '开启声音播放',
      mute: '静音',
      progressAriaLabel: '播放进度',
      stageJumpTitle: '点击快速跳转切割阶段',
      jumpPrefix: '跳转',
      stageDone: (cols, rows) => `${cols}×${rows} 完成`,
    },
    cropModal: {
      title: '1:1 底图裁切',
      subtitle: '拖拽移动画面，滚轮或滑块调整缩放范围',
      closeAriaLabel: '关闭',
      previewAlt: '裁切预览',
      resetCenter: '居中重置',
      cancel: '取消',
      confirm: '确认应用',
    },
  },

  en: {
    brand: {
      name: 'SliceCraft',
      subtitle: 'Slice Art into Pixels',
      pageTitle: 'SliceCraft · Slice Art into Pixels',
    },
    langSwitcher: {
      ariaLabel: 'Switch interface language',
      menuHeader: 'Language · 语言 · 言語',
      title: 'Switch Language (中文 / English / 日本語)',
    },
    header: {
      webCodecsReadyTitle: 'WebCodecs H.264 hardware export ready',
      compatModeTitle: 'MediaRecorder compatibility mode',
      compatBadge: 'Compat',
    },
    tabs: {
      creative: 'Create & Scene',
      export: 'Format & Export',
    },
    dragOverlay: {
      dropToReplace: 'Drop to replace image',
    },
    sourceImage: {
      title: 'Source Image',
      dragHint: 'Drag & drop ready',
      alt: 'Current source image',
      customCropStatus: 'Custom · 1:1 Crop',
      defaultCropStatus: 'Default Portrait · 1:1 Crop',
      resetTitle: 'Restore default portrait',
      resetLabel: 'Reset',
      uploadTitle: 'Upload an image (or drag & drop directly onto the preview stage)',
      replaceLabel: 'Replace',
      uploadLabel: 'Upload Image',
      cropTitle: 'Adjust 1:1 crop area',
      cropLabel: 'Crop',
    },
    tableMaterial: {
      title: 'Table & Material',
      tabletopLabel: 'Tabletop',
      replaceCustomTable: 'Replace',
      removeCustomTableTitle: 'Remove custom tabletop image',
      removeCustomTable: 'Remove',
      customTableSwitchTitle: 'Switch to uploaded custom tabletop',
      customTableAlt: 'Custom tabletop',
      customTableUploadTitle: 'Upload your own tabletop photo',
      customTableUpload: 'Upload',
      blockMaterialLabel: 'Block Material',
      tables: {
        'oak-craft': {
          label: 'Warm Oak Board',
          shortLabel: 'Oak',
          vibe: 'Warm grain · Natural',
        },
        'walnut-studio': {
          label: 'Walnut Bench',
          shortLabel: 'Walnut',
          vibe: 'Rich brown · Moody',
        },
        'carrara-marble': {
          label: 'Carrara Marble',
          shortLabel: 'Marble',
          vibe: 'Bright stone · Minimal',
        },
        'slate-atelier': {
          label: 'Matte Slate',
          shortLabel: 'Slate',
          vibe: 'Matte rock · Cinematic',
        },
        custom: {
          label: 'Custom Surface',
          shortLabel: 'Custom',
          vibe: 'Custom tabletop active',
        },
      },
      materials: {
        chocolate: {
          label: 'Dark Chocolate',
          shortLabel: 'Choco',
          desc: 'Tempered cocoa satin sheen, deep contrast & crisp beveled crumbs',
        },
        jelly: {
          label: 'Crystal Jelly',
          shortLabel: 'Jelly',
          desc: 'Glossy highlights, internal color caustics, 3D bubbles & bouncy slice',
        },
        'sugar-frost': {
          label: 'Frosted Sugar',
          shortLabel: 'Sugar',
          desc: 'Faceted crystal cleavage planes, crisp reflections & frosty edges',
        },
        ceramic: {
          label: 'Glazed Ceramic',
          shortLabel: 'Glaze',
          desc: 'Thick glassy double glaze over crackled celadon porcelain',
        },
        clay: {
          label: 'Polymer Clay',
          shortLabel: 'Clay',
          desc: 'Handcrafted micro-texture, soft knife-pressed shoulders & velvety matte',
        },
        'kinetic-sand': {
          label: 'Kinetic Sand',
          shortLabel: 'Sand',
          desc: 'Compacted quartz grains, crumbly edges & dry ASMR satisfaction',
        },
        'metallic-candy': {
          label: 'Metallic Candy',
          shortLabel: 'Metal',
          desc: 'Brushed CNC aluminum sheen, anisotropic highlights & crisp chamfers',
        },
        'jade-stone': {
          label: 'Hetian Jade',
          shortLabel: 'Jade',
          desc: 'Silky oil-polished surface, deep jade inclusions & creamy translucency',
        },
      },
    },
    knifeAudio: {
      title: 'Knife Motion & Audio',
      handKnifeLabel: 'Hand & Knife',
      motionLabel: 'Slicing Style',
      motionSublabel: 'Wrist & blade path',
      humanizeLabel: 'Micro-Motion',
      humanize: {
        vivid: 'Vivid',
        subtle: 'Subtle',
        off: 'Off',
      },
      turnModeTitle: 'Switch orientation transition: rotate board 90° or traditional right-wrist turn',
      turnModeLabel: 'Turn Style',
      turnBoard90: 'Rotate Board 90°',
      turnWrist: 'Wrist Turn 90°',
      leftHandTitle: 'Left cat-claw hand stabilizes large cuts and retreats safely from the blade',
      leftHandLabel: 'Left Claw Guide',
      leftHandDisabledKnifeOnly: 'Off (Knife Only)',
      leftHandEnabled: 'Synced Assist',
      leftHandSingle: 'Single Hand',
      soundLabel: 'Slice Sound',
      soundListAriaLabel: 'Slice sound presets',
      auditionItemTitle: (label) => `Preview ${label}`,
      auditionCurrentTitle: 'Preview selected sound',
      auditionPlaying: 'Playing',
      auditionIdle: 'Test',
      hands: {
        'bare-chef': {
          label: 'Real Hand + Chef Knife',
          shortLabel: 'Real Hand',
          vibe: 'Warm & natural',
        },
        'glove-chef': {
          label: 'Black Glove Chef + Knife',
          shortLabel: 'Black Glove',
          vibe: 'Cinematic studio',
        },
        'real-knife': {
          label: 'Japanese Knife Only',
          shortLabel: 'Knife Only',
          vibe: 'Minimal & clear',
        },
      },
      motions: {
        'draw-slice': {
          label: 'Draw Slice (Default)',
          shortLabel: 'Draw Slice',
          desc: 'Forward entry followed by a smooth backward pull, unzipping the seam',
        },
        'rock-chop': {
          label: 'Chef Rock Chop',
          shortLabel: 'Rock Chop',
          desc: 'Tip anchored forward with a 25° crescent rolling motion',
        },
        'press-cut': {
          label: 'Dessert Press Cut',
          shortLabel: 'Press Cut',
          desc: '70ms tactile surface pause before a clean two-stage press through',
        },
        'chef-tap': {
          label: 'Chef Rapid Tap',
          shortLabel: 'Rapid Tap',
          desc: 'Natural elbow arc travel with rhythmic 4/4 springy wrist chops',
        },
        'score-glide': {
          label: 'Angled Score Glide',
          shortLabel: 'Score Glide',
          desc: '14° tilted blade entry with a progressive tip glide and wrist flick',
        },
        'push-slice': {
          label: 'Forward Push Slice',
          shortLabel: 'Push Slice',
          desc: 'Loaded near-edge push gliding cleanly from front to back',
        },
      },
      sounds: {
        bamboo: {
          label: 'Zen Bamboo',
          tag: 'Default · Calm',
          desc: 'Crisp bamboo tap + kalimba wind chime',
        },
        'jelly-mochi': {
          label: 'Bouncy Jelly',
          tag: 'Soft · Juicy',
          desc: 'Elastic gel bounce + Fmaj7 dewdrop chimes',
        },
        'ice-crackle': {
          label: 'Rock Sugar',
          tag: 'Crisp · Icy',
          desc: 'Dual sugar crackle + Gmaj9 celesta sparkle',
        },
        'jade-chime': {
          label: 'Jade Chime',
          tag: 'Warm · Serene',
          desc: 'Smooth jade bead tap + airy stone chime',
        },
        'kinetic-crunch': {
          label: 'Kinetic Sand',
          tag: 'ASMR · Crunch',
          desc: 'Cascading quartz crunch + warm wood groove',
        },
        'porcelain-rain': {
          label: 'Celadon Rain',
          tag: 'Clear · Dewy',
          desc: 'Porcelain rim clink + uplifting raindrop tones',
        },
        'candy-musicbox': {
          label: 'Candy Music Box',
          tag: 'Bright · Chime',
          desc: 'Metallic pluck + Dmaj9 steel-comb arpeggio',
        },
        crystal: {
          label: 'Crystal Candy',
          tag: 'Sweet · Melodic',
          desc: 'Double caramel snap + Maj9 glass marimba',
        },
        mahjong: {
          label: 'Thocky Keys',
          tag: 'Tactile · Click',
          desc: 'Custom mahjong switches + crisp stone tap',
        },
        'crispy-asmr': {
          label: 'Dark Choco Snap',
          tag: 'Real · Bold',
          desc: 'Multi-grain snap + close-mic oak chopping board',
        },
        bubble: {
          label: 'Bubble Pop',
          tag: 'Bouncy · Bright',
          desc: 'Crisp bubble pops + sparkling Lydian plucks',
        },
        musical: {
          label: 'Classic Marimba',
          tag: 'Clean · Dry',
          desc: 'Classic dry C-major wooden marimba',
        },
        mute: {
          label: 'Mute Export',
          tag: 'No Audio',
          desc: 'Silent preview & export for adding your own BGM',
        },
      },
    },
    formatExport: {
      section01Title: 'Format & Grid Precision',
      aspectRatioLabel: 'Aspect Ratio',
      aspects: {
        '1:1': { title: '1:1 Square', use: 'IG / Feed / Avatar' },
        '9:16': { title: '9:16 Vertical', use: 'TikTok / Reels / Shorts' },
      },
      gridPrecisionLabel: 'Final Pixel Grid',
      grids: {
        64: { tag: 'Retro Bold', desc: 'Chunky blocks, fewer rounds & punchy pacing' },
        128: { tag: 'Balanced', desc: 'Golden balance of pixel charm & clarity (default)' },
        256: { tag: 'Ultra Fine', desc: 'Maximum source detail with denser finale slices' },
      },
      durationLabel: 'Total Duration',
      durationReadout: (sec, pace) => `${sec}s · ${pace}`,
      durationPace: enDurationPace,
      quickDurations: {
        30: '30s Fast',
        45: '45s Default',
        60: '60s Chill',
      },
      section02Title: 'Export Quality & AA',
      hwAccelBadge: 'Hardware',
      compatBadge: 'Compat',
      resolutionLabel: 'Resolution',
      fpsLabel: 'Frame Rate',
      motionBlurLabel: 'Motion Blur + SSAA',
      motionBlurHint: 'Higher = smoother',
      motionBlurOptions: {
        1: 'Off · Fast',
        4: '4× Rec',
        8: '8× Cinema',
      },
    },
    exportFooter: {
      toSpecs: 'Specs',
      toScene: 'Scene',
      exportButton: (totalFrames) => `Export MP4 (${totalFrames} frames)`,
      renderingPct: (pct) => `Rendering ${pct}%`,
      muxing: 'Muxing MP4...',
      preparing: 'Preparing...',
      hwAccel: 'HW Accel',
      swEncode: 'SW Encode',
      offscreenTag: ' · Worker',
      framesCounter: (current, total) => `${current}/${total} f`,
      initializing: 'Initializing...',
      etaRemaining: (formattedEta) => ` · ETA ${formattedEta}`,
      cancelExport: 'Cancel Export',
      doneSummary: (elapsedSec, fpsRate) =>
        `Exported in ${elapsedSec}s${fpsRate ? ` · ${fpsRate} fps` : ''}`,
      hwShort: 'HW',
      swShort: 'SW',
      doneAutoDownload: (encoderText) => `${encoderText} · Download started.`,
      exportFailed: (errorMessage) => `Export failed: ${errorMessage ?? ''}`,
      encoderHardwareH264: 'HW H.264',
      encoderSoftwareH264: 'SW H.264',
      encoderWorkerMode: 'Worker',
      encoderMainThreadMode: 'Main',
    },
    playback: {
      pause: 'Pause',
      play: 'Play',
      restart: 'Restart',
      unmute: 'Unmute audio',
      mute: 'Mute',
      progressAriaLabel: 'Playback progress',
      stageJumpTitle: 'Jump to slicing stage',
      jumpPrefix: 'Jump',
      stageDone: (cols, rows) => `${cols}×${rows} Done`,
    },
    cropModal: {
      title: '1:1 Image Crop',
      subtitle: 'Drag to reposition, scroll or slide to zoom',
      closeAriaLabel: 'Close',
      previewAlt: 'Crop preview',
      resetCenter: 'Reset Center',
      cancel: 'Cancel',
      confirm: 'Apply Crop',
    },
  },

  ja: {
    brand: {
      name: 'SliceCraft',
      subtitle: '切って描くピクセル画',
      pageTitle: 'SliceCraft · 切って描くピクセル画',
    },
    langSwitcher: {
      ariaLabel: '表示言語を切り替え',
      menuHeader: 'Language · 语言 · 言語',
      title: '言語を切り替え (中文 / English / 日本語)',
    },
    header: {
      webCodecsReadyTitle: 'WebCodecs H.264 ハードウェア書き出し対応',
      compatModeTitle: 'MediaRecorder 互換モード',
      compatBadge: '互換',
    },
    tabs: {
      creative: '作成・シーン',
      export: '比率・書き出し',
    },
    dragOverlay: {
      dropToReplace: 'ドロップして画像を差し替え',
    },
    sourceImage: {
      title: '元画像',
      dragHint: 'キャンバスにD&D可',
      alt: '現在の元画像',
      customCropStatus: 'カスタム · 1:1 切抜',
      defaultCropStatus: '標準サンプル · 1:1 切抜',
      resetTitle: '標準サンプル画像に戻す',
      resetLabel: '元に戻す',
      uploadTitle: '画像をアップロード（プレビュー画面へ直接ドロップ可）',
      replaceLabel: '画像を変更',
      uploadLabel: '画像をアップロード',
      cropTitle: '1:1 切抜範囲を調整',
      cropLabel: '切抜',
    },
    tableMaterial: {
      title: '天板とブロック質感',
      tabletopLabel: 'テーブル面',
      replaceCustomTable: '変更',
      removeCustomTableTitle: 'カスタム天板画像を削除',
      removeCustomTable: '削除',
      customTableSwitchTitle: 'アップロード済みのカスタム天板に切替',
      customTableAlt: 'カスタム天板',
      customTableUploadTitle: 'お好みのテーブル画像をアップロード',
      customTableUpload: '追加',
      blockMaterialLabel: 'ブロックの質感',
      tables: {
        'oak-craft': {
          label: '温もりオークまな板',
          shortLabel: 'オーク',
          vibe: '温かな木目・自然',
        },
        'walnut-studio': {
          label: 'クルミの作業台',
          shortLabel: 'クルミ',
          vibe: '深みブラウン・上質',
        },
        'carrara-marble': {
          label: 'カララ大理石',
          shortLabel: '大理石',
          vibe: '白石模様・ミニマル',
        },
        'slate-atelier': {
          label: 'ダークスレート',
          shortLabel: '黒岩板',
          vibe: 'マット岩肌・映画風',
        },
        custom: {
          label: 'カスタム天板',
          shortLabel: '独自',
          vibe: 'カスタム背景を適用中',
        },
      },
      materials: {
        chocolate: {
          label: 'ビターチョコ',
          shortLabel: 'チョコ',
          desc: 'テンパリング艶・深いコントラスト・繊細な断面欠け',
        },
        jelly: {
          label: 'クリスタルゼリー',
          shortLabel: 'ゼリー',
          desc: '瑞々しいハイライト・内部屈折光・気泡と弾む切れ味',
        },
        'sugar-frost': {
          label: 'すり氷砂糖',
          shortLabel: '氷砂糖',
          desc: '多面結晶のきらめき・氷晶反射・霜のような脆い縁',
        },
        ceramic: {
          label: '貫入釉磁器',
          shortLabel: '磁器',
          desc: '二重厚釉のガラス光沢と繊細な貫入（ひび模様）',
        },
        clay: {
          label: 'クレイ粘土',
          shortLabel: '粘土',
          desc: '手仕事感のある質感・柔らかな切断面・ベルベット艶消し',
        },
        'kinetic-sand': {
          label: 'キネティック砂',
          shortLabel: '造形砂',
          desc: '締まった石英細砂・ほろりと崩れる切断面・心地よい乾感',
        },
        'metallic-candy': {
          label: 'キャンディメタル',
          shortLabel: 'メタル',
          desc: 'ヘアライン加工アルミ・異方性金属光沢・シャープな面取り',
        },
        'jade-stone': {
          label: '翡翠ストーン',
          shortLabel: '翡翠',
          desc: 'しっとりと艶やかな研磨面・奥深い玉質感・柔らかな透光',
        },
      },
    },
    knifeAudio: {
      title: '包丁演出と効果音',
      handKnifeLabel: '手と包丁のスタイル',
      motionLabel: '切り方スタイル',
      motionSublabel: '手首と刃の軌道',
      humanizeLabel: '微細モーション',
      humanize: {
        vivid: '自然',
        subtle: '繊細',
        off: 'オフ',
      },
      turnModeTitle: '縦横の切替方式：まな板を90°回転、または従来の手首回転',
      turnModeLabel: '方向転換',
      turnBoard90: 'まな板 90° 回転',
      turnWrist: '手首を回転',
      leftHandTitle: '大きなカットや回転時に左手が猫の手で添え、刃を自動で避けます',
      leftHandLabel: '左手ネコの手添え',
      leftHandDisabledKnifeOnly: '包丁のみ時オフ',
      leftHandEnabled: '連動サポート中',
      leftHandSingle: '片手モード',
      soundLabel: '効果音',
      soundListAriaLabel: '効果音プリセット一覧',
      auditionItemTitle: (label) => `${label} を試聴`,
      auditionCurrentTitle: '選択中の効果音を試聴',
      auditionPlaying: '再生中',
      auditionIdle: '試聴',
      hands: {
        'bare-chef': {
          label: '素手＋実写牛刀',
          shortLabel: '素手・包丁',
          vibe: '自然な手元感',
        },
        'glove-chef': {
          label: '黒手袋シェフ＋牛刀',
          shortLabel: '黒手袋シェフ',
          vibe: 'プロ料理映像風',
        },
        'real-knife': {
          label: '実写和包丁のみ（手なし）',
          shortLabel: '包丁のみ',
          vibe: 'すっきり見やすい',
        },
      },
      motions: {
        'draw-slice': {
          label: '引き切り（標準）',
          shortLabel: '引き切り',
          desc: '刃先を前に置いて滑らかに手前へ引き、順に切り開く',
        },
        'rock-chop': {
          label: 'ロック切り',
          shortLabel: 'ロック切り',
          desc: '切先を軸に25°持ち上げて半月弧を描くローリング切り',
        },
        'press-cut': {
          label: 'スイーツ押し切り',
          shortLabel: '押し切り',
          desc: '表面で一瞬ためてから二段階で気持ちよく押し切る',
        },
        'chef-tap': {
          label: 'シェフ連続刻み',
          shortLabel: '連続刻み',
          desc: '肘を軸にした自然な軌道＋4/4拍子の小気味よい連続刻み',
        },
        'score-glide': {
          label: '斜め刃スライド',
          shortLabel: '斜め入れ',
          desc: '刃を14°傾けて入り、切先で滑らせて手首を返して仕上げ',
        },
        'push-slice': {
          label: '突き切り',
          shortLabel: '突き切り',
          desc: '手前から勢いをつけて前へ押し込み、奥へ向かって切り開く',
        },
      },
      sounds: {
        bamboo: {
          label: '竹の響き',
          tag: '標準・癒し',
          desc: '澄んだ竹の叩き音＋カリンバ風鈴',
        },
        'jelly-mochi': {
          label: 'ぷるぷるゼリー',
          tag: 'もち・瑞々しい',
          desc: '弾むゼリーの反響＋Fmaj7の雫音',
        },
        'ice-crackle': {
          label: '氷砂糖クラック',
          tag: '極脆・透明感',
          desc: '二段階の氷割れ音＋Gmaj9チェレスタ',
        },
        'jade-chime': {
          label: '翡翠の磬音',
          tag: '穏やか・上質',
          desc: '玉石の柔らかな打音＋澄んだ石磬の余韻',
        },
        'kinetic-crunch': {
          label: 'さらさら造形砂',
          tag: 'ASMR・粒感',
          desc: '細かな石英砂の砕け音＋柔らかな木音',
        },
        'porcelain-rain': {
          label: '青磁の雨雫',
          tag: '清澄・癒し',
          desc: '磁器の澄んだ打音＋雨雫のヒーリング音',
        },
        'candy-musicbox': {
          label: 'キャンディオルゴール',
          tag: '軽快・金属音',
          desc: '金属ピックの弾き音＋Dmaj9オルゴール',
        },
        crystal: {
          label: 'クリスタル飴',
          tag: '甘脆・旋律',
          desc: 'キャラメル殻の二重音＋ガラスマリンバ',
        },
        mahjong: {
          label: '麻雀メカニカル',
          tag: '打鍵・爽快',
          desc: '心地よいカスタム軸音＋澄んだ玉石タップ',
        },
        'crispy-asmr': {
          label: '極脆ビターチョコ',
          tag: 'リアル・強刺激',
          desc: '多層クラック音＋近接マイクのオークまな板',
        },
        bubble: {
          label: '弾けるバブル',
          tag: '軽快・ポップ',
          desc: '弾む泡の破裂音＋明るいリディアン撥弦',
        },
        musical: {
          label: '定番木琴',
          tag: '王道・ドライ',
          desc: '王道のドライなCメジャー木琴サウンド',
        },
        mute: {
          label: '無音で書き出し',
          tag: '音声なし',
          desc: '効果音なしで書き出し（後付けBGM向け）',
        },
      },
    },
    formatExport: {
      section01Title: '画角とカット精細度',
      aspectRatioLabel: 'アスペクト比',
      aspects: {
        '1:1': { title: '1:1 正方形', use: 'SNS / アイコン' },
        '9:16': { title: '9:16 縦画面', use: 'TikTok / Reels' },
      },
      gridPrecisionLabel: '最終ピクセル解像度',
      grids: {
        64: { tag: 'レトロ粗め', desc: 'ブロック感が際立ち、テンポよく仕上がる' },
        128: { tag: 'バランス推奨', desc: 'ドット感と鮮明さの黄金バランス（標準）' },
        256: { tag: '超精細', desc: '元画像の細部まで再現する緻密なカット' },
      },
      durationLabel: '動画の長さ',
      durationReadout: (sec, pace) => `${sec}秒 · ${pace}`,
      durationPace: jaDurationPace,
      quickDurations: {
        30: '30s テンポ',
        45: '45s 標準',
        60: '60s 没入',
      },
      section02Title: '書き出し品質・AA',
      hwAccelBadge: 'HW加速',
      compatBadge: '互換',
      resolutionLabel: '解像度',
      fpsLabel: 'フレームレート',
      motionBlurLabel: 'モーションブラー + SSAA',
      motionBlurHint: '高いほど滑らか',
      motionBlurOptions: {
        1: 'オフ · 高速',
        4: '4× 推奨',
        8: '8× シネマ',
      },
    },
    exportFooter: {
      toSpecs: '設定',
      toScene: 'シーン',
      exportButton: (totalFrames) => `MP4を書き出す（${totalFrames} フレーム）`,
      renderingPct: (pct) => `描画中 ${pct}%`,
      muxing: 'MP4を結合中...',
      preparing: '準備中...',
      hwAccel: 'HW加速',
      swEncode: 'SW処理',
      offscreenTag: ' · 裏処理',
      framesCounter: (current, total) => `${current}/${total} 枚`,
      initializing: '初期化中...',
      etaRemaining: (formattedEta) => ` · 残り ${formattedEta}`,
      cancelExport: '書き出しを中止',
      doneSummary: (elapsedSec, fpsRate) =>
        `完了（${elapsedSec}s${fpsRate ? ` · ${fpsRate} fps` : ''}）`,
      hwShort: 'HW',
      swShort: 'SW',
      doneAutoDownload: (encoderText) => `${encoderText}・ダウンロード開始済み。`,
      exportFailed: (errorMessage) => `書き出し失敗：${errorMessage ?? ''}`,
      encoderHardwareH264: 'HW H.264',
      encoderSoftwareH264: 'SW H.264',
      encoderWorkerMode: '裏処理',
      encoderMainThreadMode: 'メイン',
    },
    playback: {
      pause: '一時停止',
      play: '再生',
      restart: '最初から再生',
      unmute: '音声オン',
      mute: 'ミュート',
      progressAriaLabel: '再生位置',
      stageJumpTitle: 'カット段階へジャンプ',
      jumpPrefix: '移動',
      stageDone: (cols, rows) => `${cols}×${rows} 完了`,
    },
    cropModal: {
      title: '1:1 画像クロップ',
      subtitle: 'ドラッグで位置調整、ホイールやスライダーで拡大縮小',
      closeAriaLabel: '閉じる',
      previewAlt: 'クロッププレビュー',
      resetCenter: 'リセット',
      cancel: 'キャンセル',
      confirm: '適用する',
    },
  },
};
