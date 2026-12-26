# SliceCraft · Slice Art into Pixels

[简体中文](./README.md) | English | [日本語](./README.ja.md)

Turn any photo into a satisfying 3D ASMR pixel-art slicing animation — real-time 3D rendering, procedural audio synthesis, and MP4 export run **100% locally in your browser**. Your images never leave your device.

**Live Demo**: [https://slicecraft.pages.dev](https://slicecraft.pages.dev)

## Demo Video

https://github.com/user-attachments/assets/f9a8fd10-cb47-49b3-8d59-0414f30c102c

> Turn on sound for the full ASMR slicing audio and finale chime.

## Features

### 1. Real-Time 3D Slicing Engine & Interactive Preview
- Powered by Three.js and custom GLSL shaders with progressive unzipping cut seams, beveled edges, and staged pixelation.
- Interactive playback bar with play/pause, restart, timeline scrubbing, preview mute toggle (without affecting exported audio), and **one-click stage milestone jumps**.

### 2. Source Image Import & 1:1 Cropping
- Supports `PNG` / `JPG` / `WebP` / `GIF` uploads, plus **direct drag-and-drop onto the preview stage**.
- Built-in interactive **1:1 crop modal** (drag to reposition, scroll or slide to zoom, reset center) and one-click reset to the default portrait.

### 3. 8 PBR Block Materials
Each material includes macro detail textures and tailored optical shading:
- **Dark Chocolate**: Tempered cocoa satin sheen & crisp beveled crumbs
- **Crystal Jelly**: Glossy highlights, internal color caustics & 3D suspended bubbles
- **Frosted Sugar**: Faceted crystal cleavage planes & frosty fractured edges
- **Glazed Ceramic**: Thick glassy double glaze over crackled celadon porcelain
- **Polymer Clay**: Handcrafted micro-texture, soft knife-pressed shoulders & velvety matte
- **Kinetic Sand**: Compacted quartz grains & crumbly dry ASMR edges
- **Metallic Candy**: Brushed CNC aluminum sheen & anisotropic metallic highlights
- **Hetian Jade**: Silky oil-polished surface, deep jade inclusions & creamy translucency

### 4. 4 Craft Tabletops + Custom Upload
- Includes **Warm Oak Board**, **Walnut Bench**, **Carrara Marble**, and **Matte Slate**.
- Upload your own tabletop photo as a custom background, and replace or remove it anytime.

### 5. Customizable Knife Choreography & Dual-Hand Motion
- **3 Hand & Knife Styles**: Real Hand + Chef Knife, Black Glove Chef + Knife, or Japanese Knife Only (minimal unobstructed view).
- **6 Slicing Motion Styles**: Draw Slice (default), Chef Rock Chop, Dessert Press Cut, Chef Rapid Tap, Angled Score Glide, and Forward Push Slice.
- **3 Humanize Levels**: Vivid / Subtle / Off for organic wrist bend and grip micro-motion.
- **Turn & Left-Hand Assist**: Choose between **Rotate Board 90°** and **Wrist Turn 90°**, with an optional **Left Claw Guide** that stabilizes large cuts and retreats safely from the blade.

### 6. 12 Procedural ASMR Sound Packs + Mute Export
Synthesized in real time with the Web Audio API, featuring **inline audition** (including the cinematic finale):
- Bouncy Jelly (default), Zen Bamboo, Rock Sugar, Jade Chime, Kinetic Sand, Celadon Rain
- Candy Music Box, Crystal Candy, Thocky Keys, Dark Choco Snap, Bubble Pop, Classic Marimba
- **Mute Export**: Silent output for adding your own BGM in post-production

### 7. Flexible Aspect Ratio, Grid Precision & Duration
- **2 Aspect Ratios**: `1:1` Square (IG / Feed / Avatar) and `9:16` Vertical (TikTok / Reels / Shorts).
- **3 Final Pixel Grids**: `64×64` (Retro Bold), `128×128` (Balanced default), and `256×256` (Ultra Fine).
- **7 Duration Options**: `30s`–`60s` in 5-second steps (with `30s` / `45s` / `60s` quick presets).

### 8. 100% Local High-Speed MP4 Export
- Accelerated by `OffscreenCanvas` Web Worker rendering + WebCodecs (`VideoEncoder` / `AudioEncoder`) with hardware acceleration preferred + `mp4-muxer`.
- Configurable `720p` / `1080p` resolution, `30` / `60 fps`, and **Motion Blur + SSAA** (`Off` / `4×` / `8×`).
- Live progress, real-time throughput FPS, ETA estimation, Screen Wake Lock, and instant cancellation; automatically falls back to `MediaRecorder` compatibility mode (silent) when WebCodecs is unavailable.

### 9. Trilingual UI
- Built-in **Simplified Chinese (简体中文)**, **English**, and **Japanese (日本語)** interface with instant switching.

## Browser Support & Privacy

- **Recommended**: Desktop Google Chrome or Microsoft Edge (full WebGL2 + WebCodecs hardware-accelerated H.264/AAC MP4 export).
- **Compatibility Fallback**: Other modern browsers support full real-time preview and fall back to silent `MediaRecorder` export when WebCodecs is not available.
- **Privacy**: All image cropping, 3D rendering, ASMR audio synthesis, and video encoding happen strictly inside your browser. Nothing is uploaded to any server.

## Tech Stack

- **Frontend**: React 19 + TypeScript + Vite 6 + Tailwind CSS v4
- **3D Rendering**: Three.js + custom GLSL shaders
- **Audio Engine**: Web Audio API (real-time procedural ASMR synthesis + offline audio rendering)
- **Video Export**: `OffscreenCanvas` Worker + WebCodecs + `mp4-muxer` (with `MediaRecorder` fallback)

## Development

```bash
pnpm install
pnpm dev
```

Type-check and build for production:

```bash
pnpm typecheck
pnpm build
pnpm preview
```

## License

[MIT](./LICENSE)
