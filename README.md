# Chroma Audio

A single-file, local-first audio player with real-time spectrum visualization and a built-in equalizer. Runs entirely in your browser — no server, no upload, no tracking.

一个单文件、本地优先的音频播放器，带实时频谱可视化与内置均衡器。完全在浏览器中运行——无服务器、不上传、无追踪。

---

## ✨ Features / 功能特性

- **Local playback only** — files never leave your device / **纯本地播放**——文件不会离开你的设备
- **Drag & drop** to load audio, or open via file picker / **拖拽载入**音频，或通过文件选择器打开
- **Playlist** support / **播放列表**支持
- **Real-time spectrum visualization** / **实时频谱可视化**
- **Before/after spectrum comparison** / **频谱对比**，直观显示均衡器效果
- **10-band equalizer** / **十段均衡器**
- **Anti-clipping headroom control** / **防失真余量**控制
- **Gapless playback** / **歌曲无缝衔接**
- **Custom background image with color extraction** / **自定义背景图片与主色调提取**
- **Wide format support**: MP3 · WAV · FLAC · AAC/M4A · OGG/Opus · WebM and more / **广泛格式支持**：MP3 · WAV · FLAC · AAC/M4A · OGG/Opus · WebM 及更多
- Dark, minimal UI / 深色极简界面

---

## 🌱 Origin Story / 项目缘起

The idea came from two directions. On the visual side, many people use Adobe tools to create audio visualizations for videos. The results look stunning, but the process is tedious. On the playback side, everyday music players and platforms cover the basic needs of playing music, yet their built-in visualizers never match the quality of what Adobe tools can produce. The first drove the spectrum visualization; the second drove the equalizer, the playlist and the rest of the player features.

The project itself started as a tiny HTML test for extracting the dominant color from a photo. That little experiment survived and grew into the appearance settings you see today — a personal preference that became part of the player.

项目缘起自两个方向。可视化方面，许多人使用 Adobe 软件为视频制作音频可视化效果，成品惊艳，但制作过程繁琐。播放方面，日常的音乐播放器和音乐平台能满足基本的播放需求，但内置可视化观感始终不及 Adobe 软件的作品。前者催生了频谱可视化，后者催生了均衡器、播放列表等播放器功能。

而项目的本源，最初只是一个测试从照片中提取主色调的小 HTML。这份小小的实验保留了下来，演变成今天的外观设置——一个个人喜好，最终成为播放器的一部分。

---

## 🎛️ Feature Details / 功能详解

### Playlist / 播放列表

Load multiple audio files at once via the file picker or by dragging them onto the window. Tracks are managed in a list and play in order automatically. Files are read locally and never uploaded.

通过文件选择器一次选择多个音频文件，或直接拖入窗口。曲目在列表中统一管理，自动按顺序播放。文件仅在本地读取，绝不经过网络。

### Spectrum Visualization / 频谱可视化

A real-time spectrum is rendered on a Canvas. The audio data is sampled in 192 frequency bands and the drawing adapts to the current window size. The visualization also works in fullscreen mode, where the band count adjusts automatically.

频谱实时绘制在 Canvas 画布上。音频数据按 192 个频段采样，画面随窗口尺寸自适应。支持全屏模式，全屏时频段数自动调整以获得最佳观感。

### Spectrum Comparison / 频谱对比

The spectrum view superimposes two curves at the same time: one shows the frequency response before EQ adjustment, the other shows the live response after adjustment. This makes it easy to see exactly which frequency ranges are being boosted or cut.

频谱视图同时叠加两条曲线：一条显示均衡器调整前的频率响应，另一条显示调整后的实时响应。通过对比可以直观看到哪些频段被提升、哪些被衰减。

### Custom Background / 画布背景自定义

You can set a photo as the player background. The image is read locally only. A cropping tool lets you drag to reposition and use the scroll wheel or a slider to zoom, with the crop frame following the current window aspect ratio. A background veil slider from 0.2 to 0.9 darkens the image so the interface stays readable.

可以为播放器设置照片背景。图片仅在本地读取。裁剪工具支持拖拽调整位置，滚轮或滑块控制缩放，取景范围跟随当前窗口比例。背景遮罩可在 0.2 至 0.9 之间调节，压暗图片以保证界面清晰可读。

### Accent Color Extraction / 主色调提取

When a background image is uploaded, the system extracts colors from it and shows them as a swatch palette. Click any swatch to apply it as the interface accent color, which drives the buttons, progress bar and EQ sliders across the whole UI. Without a background image, you can still pick a color manually from the color scale.

上传背景图片后，系统会从图片中提取颜色生成色板。点击任意色板即可将其设为界面强调色，按钮、进度条、均衡器滑块等全界面联动换色。即使没有背景图片，也可以从手动色阶中直接选择颜色。

### 10-Band Equalizer / 十段均衡器

Ten bands cover 31 Hz up to 16 kHz, each adjustable within ±12 dB. The first and last bands use shelving filters — low-shelf and high-shelf — which lift or cut the entire low and high regions. The eight bands in between use peaking filters for precise boosting or cutting of individual frequencies. This matches the structure of professional hardware equalizers.

十个频段覆盖 31 Hz 至 16 kHz，每段可在 ±12 dB 范围内调节。首尾两段采用架式滤波器，低频架式和高频架式整体抬升或压低低音区与高音区。中间八段采用峰值滤波器，对单个频点进行精确提升或衰减。这一结构与专业硬件均衡器一致。

### Anti-Clipping Headroom / 防失真减益

A pre-gain control, adjustable from −12 dB to 0 dB with a default of −3 dB, lowers the overall level before the equalizer. When the EQ boosts certain bands, the summed signal can exceed 0 dB and clip. This headroom reserves dynamic space in advance so the boosted signal stays clean without distortion.

前置增益可在 −12 dB 至 0 dB 之间调节，默认 −3 dB，在均衡器之前降低整体电平。当均衡器拉高某些频段时，叠加后的信号可能超过 0 dB 产生削波失真。该余量提前预留动态空间，使提升后的信号保持干净不失真。

### Gapless Playback / 歌曲无缝衔接

Before the current track ends, the next track is preloaded in the background with a second audio engine and a dedicated gain node controls the handoff. The transition between tracks is seamless, so consecutive songs in the playlist play continuously like a single album.

当前曲目结束前，第二套音频引擎在后台预加载下一曲，由独立的增益节点控制交接。曲目之间的切换无停顿，播放列表中相邻歌曲可以像整张专辑一样连续播放。

---

## 🎨 Design Notes / 设计说明

The mouse cursor is hidden across the entire interface to keep the viewing experience immersive. This design choice was inspired by websites the author has encountered.

整个界面隐藏鼠标光标，以保持沉浸式的观看体验。这一设计来源于作者浏览过的一些网站。

The overall atmosphere is deliberately calm and restrained — every visual effect stays subtle and nothing is flashy. This is not only a matter of taste, but also of resource load: measured on an RTX 4060 Laptop, the player keeps GPU usage around 20% to 30% during playback.

整体氛围刻意保持冷静克制，所有视觉效果都尽量含蓄，不追求花哨。这既是个人喜好，也考虑到了前端资源负载：在 RTX 4060 Laptop 上实测，播放时 GPU 占用保持在 20% 至 30% 左右。

In fullscreen mode, the current version exits only via the Esc key, which follows the standard behavior of the browser Fullscreen API.

全屏模式下，当前版本只能按 Esc 键退出，这是浏览器全屏 API 的标准行为。

---

## 🚀 Usage / 使用方法

Open the HTML file in any modern browser such as Chrome, Edge, Firefox or Safari. Drag audio files onto the window or click the open button, then enjoy. Everything runs locally and the player works offline.

用任意现代浏览器打开 HTML 文件即可，如 Chrome、Edge、Firefox、Safari。将音频文件拖入窗口或点击打开按钮即可播放。一切均在本地运行，离线也可使用。

## 🤖 Development Note / 开发说明

This project is an AI-assisted creation. The author provided the product ideas, feature requirements and design direction; the front-end implementation was written with the assistance of AI. The author is not a front-end developer — the code may not be elegant, but the ideas are the core value.

本项目为 AI 辅助创作。作者提供产品想法、功能需求与设计方向，前端实现由 AI 辅助编写。作者并非前端开发者——代码或许不够优雅，但想法才是核心价值。

## 🛠️ Tech Stack / 技术栈

- Pure HTML + CSS + JavaScript, single file, zero dependencies / 纯 HTML + CSS + JavaScript，单文件，零依赖
- Web Audio API for decoding, analysis and equalization / Web Audio API 负责解码、分析与均衡
- Canvas 2D for spectrum visualization / Canvas 2D 绘制频谱可视化
- Media Session API, optional / Media Session API，可选

## 📜 Project History / 版本历程

Built through iterative development with AI, from early betas to the current release series. The newest version always lives in `index.html`; older versions are archived in the `archive/` directory. Version milestones are marked with git tags.

通过与 AI 的迭代开发构建，从早期 Beta 到当前 Release 系列。最新版本始终位于 `index.html`，旧版本归档在 `archive/` 目录。版本里程碑以 Git Tag 标记。

Starting from version 1.2.8, the code is formatted with proper line breaks; earlier versions were written in a compressed single-line style.

自 1.2.8 起代码改为规范化换行排版，此前版本为压缩的单行格式。

---

## 💬 Feedback & Contributions / 反馈与参与

Found a bug or have a feature idea? Open an issue on GitHub. Issues are the official feedback channel for this project.

发现 bug 或有功能想法？请在 GitHub 上提交 Issue，这是本项目的官方反馈渠道。

- Report bugs / 报告 Bug：https://github.com/REmiel-re/Chroma-Audio/issues/new
- Fork and experiment / Fork 自由改造：https://github.com/REmiel-re/Chroma-Audio/fork
- See what others have built / 看看别人的改造成果：https://github.com/REmiel-re/Chroma-Audio/forks
- Discuss ideas / 讨论想法：https://github.com/REmiel-re/Chroma-Audio/discussions

The author is not a front-end developer — this project is an AI-assisted creation built from personal ideas. All feedback and creative spins are welcome.

作者并非前端开发者——本项目是基于个人想法的 AI 辅助创作。欢迎一切反馈与创意改造。

## 📄 License / 许可

[MIT](LICENSE) © 2026 [REmiel-re](https://github.com/REmiel-re)
