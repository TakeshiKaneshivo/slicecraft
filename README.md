# SliceCraft

一刀切出像素画 — Turn any photo into a satisfying 3D ASMR slicing pixel-art animation, rendered and exported 100% locally in your browser.

**Live Demo**: [https://slicecraft.pages.dev](https://slicecraft.pages.dev)

## Features

- **Real-time 3D Slicing Engine**: Built with Three.js custom shaders, dual-hand & chef-knife animation, 90° board turn, and progressive pixelation.
- **8 PBR Block Materials**: Chocolate, Jelly, Sugar Frost, Ceramic, Clay, Kinetic Sand, Metallic Candy, and Jade Stone — each with macro detail maps and optical shading.
- **4 Craft Tabletops + Custom Upload**: Oak, Walnut, Carrara Marble, Slate Atelier, or your own background image.
- **6 Procedural ASMR Sound Packs**: Synthesized Web Audio slicing & ambience with inline audition.
- **100% Local MP4 Export**: Accelerated via `OffscreenCanvas` Worker + WebCodecs (`VideoEncoder` / `AudioEncoder`) and `mp4-muxer` — your images never leave your device.
- **Multi-language UI**: Chinese (中文), English, and Japanese (日本語).

## Browser Support

- **Recommended**: Desktop Chrome or Microsoft Edge (full WebGL2 + WebCodecs hardware-accelerated MP4 export).
- **Privacy**: All image processing, audio synthesis, and video encoding happen strictly inside your browser.

## Development

```bash
pnpm install
pnpm dev
```

Build for production:

```bash
pnpm build
pnpm preview
```

## License

[MIT](./LICENSE)
