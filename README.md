# Chroma Audio

---

## English

A browser music player with real-time spectrum visualization, a 10-band equalizer, gapless playback and synced lyrics.

### ✨ Features

- **Drag & drop** to load audio, or open via file picker
- **Playlist** with folder import, drag-to-reorder and automatic saving
- **Cached track information** and frequency analysis for faster reopening
- **Synced lyrics** from local `.lrc` files, with auto pairing and manual binding
- **Real-time spectrum visualization**, ring and level-ribbon modes
- **Fullscreen parallax** with optional idle camera motion
- **Before/after spectrum comparison**, showing the effect of the equalizer
- **10-band equalizer**
- **Anti-clipping headroom control**
- **Gapless playback**
- **Custom background image with color extraction**
- **Wide format support**: MP3 · WAV · FLAC · AAC/M4A · OGG/Opus · WebM and more
- Dark, minimal UI

### 🌱 Origin Story

The idea came from two directions. On the visual side, many people use Adobe tools to create audio visualizations for videos. The results look stunning, but the process is tedious. On the playback side, everyday music players and platforms cover the basic needs of playing music, yet their built-in visualizers never match the quality of what Adobe tools can produce. The first drove the spectrum visualization; the second drove the equalizer, the playlist and the rest of the player features.

The project itself started as a tiny HTML test for extracting the dominant color from a photo. That little experiment survived and grew into the appearance settings you see today — a personal preference that became part of the player.

### 🎛️ Feature Details

#### Playback and Chroma Spatial

Use the second mode button to cycle through sequential play, list repeat and shuffle. Shuffle keeps the playlist in order. Previous follows playback history and Next draws again. Repeat one is independent.

Choose a spatial preset below the player to bypass manual EQ and headroom. Switching off restores both settings. In fullscreen, move to the bottom edge or press Tab to reveal the track title, artist and controls. In ribbon mode, the bars light up as the progress line passes them.

#### Playlist

Open Playlist and click + to add tracks, or use the folder icon to import music from a folder and its subfolders. Drag a track to change its position. The browser remembers the edited list and the selected track. If you see “Saving…”, wait for it to finish before closing the page. Edit the playlist in one tab at a time.

When you open the playlist, it scrolls to the selected track only if the row is partly or fully out of view. Hover over a truncated title in the playlist or player to read it. Move the pointer away to let the title slide back.

The player saves track tags and frequency ranges in IndexedDB. It analyzes up to two tracks at a time and gives the selected track priority. On later visits it reuses saved results. Clearing site data also removes the playlist and cache.

#### Lyrics

For an album, use folder import. Keep `Song.flac` and `Song.lrc` in the same folder. The player saves each unique match even before you play the track. If several files match, choose one manually in settings.

You can also select matching LRC or timed TXT files together with audio, drag them into the player or bind a file manually. Keep the original files, since manually bound lyrics use a limited cache and older entries may be removed. The player detects UTF-8 and GB18030, highlights the current line between the previous and next lines, and reports timing differences. In ring mode the lyrics appear to the right of the visualizer.

#### Spectrum Visualization

Ring mode draws three trailing outlines and three progressively fainter inner contours. Bass hits trigger short bursts of particles. The ring uses 192 frequency bands in the normal view and 160 in fullscreen.

Level ribbon mode displays 36 bars with softer reflections. The progress line shows only the played portion. It runs continuously on either side of the bars and splits into one segment per bar in the middle. The bars and their highlights fade away in silence.

#### Fullscreen motion

Open Appearance and find the visualizer settings. **Fullscreen parallax** lets you tilt the scene by moving the pointer. On wide screens the ring and lyrics move independently. The level ribbon and lyrics move together. With **Idle camera motion** enabled, the view drifts along a smooth, randomized path after five seconds of inactivity during playback. Move the pointer to take control again.

Both settings are saved. Parallax starts off if your system requests reduced motion. Press Esc to return to the normal player.

#### Spectrum Comparison

The spectrum view superimposes two curves at the same time: one shows the frequency response before EQ adjustment, the other shows the live response after adjustment. This makes it easy to see exactly which frequency ranges are being boosted or cut.

#### Custom Background

You can set a photo as the player background. A cropping tool lets you drag to reposition and use the scroll wheel or a slider to zoom, with the crop frame following the current window aspect ratio. A background veil slider from 0.2 to 0.9 darkens the image so the interface stays readable.

#### Accent Color Extraction

When a background image is uploaded, the system extracts colors from it and shows them as a swatch palette. Click any swatch to apply it as the interface accent color, which drives the buttons, progress bar and EQ sliders across the whole UI. Without a background image, you can still pick a color manually using the color field, hue slider or HEX input.

#### 10-Band Equalizer

Ten bands cover 31 Hz up to 16 kHz, each adjustable within ±10 dB. The first and last bands use shelving filters — low-shelf and high-shelf — which lift or cut the entire low and high regions. The eight bands in between use peaking filters for precise boosting or cutting of individual frequencies. This matches the structure of professional hardware equalizers.

#### Anti-Clipping Headroom

A pre-gain control, adjustable from −12 dB to 0 dB with a default of −3 dB, lowers the overall level before the equalizer. When the EQ boosts certain bands, the summed signal can exceed 0 dB and clip. This headroom reserves dynamic space in advance so the boosted signal stays clean without distortion.

#### Gapless Playback

Before the current track ends, the next track is preloaded in the background with a second audio engine and a dedicated gain node controls the handoff. The transition between tracks is seamless, so consecutive songs in the playlist play continuously like a single album.

### 🎨 Design Notes

The mouse cursor is hidden across the entire interface to keep the viewing experience immersive. This design choice was inspired by websites the author has encountered.

In fullscreen, the browser can reuse the photo and its shading as a single layer. The hidden EQ graph stops drawing while audio processing continues. The visualizer follows the browser’s refresh rate. GPU usage varies with screen resolution, refresh rate and browser.

### 🚀 Usage

Open [index.html](index.html) in a modern browser. Drag audio files onto the window or open Playlist at the top left to add tracks or a folder.

### 🧩 Source Code

The single-file release is built from the [2.0.0 source tree](chroma-audio-player-2.0.0-source/).

- `page.template.html` — page structure and SVG icons
- `styles/` — base, player, appearance, equalizer, playlist, spectrum, responsive, lyrics CSS
- `scripts/` — playback, library, audio analysis, spatial processing, lyrics and interface modules
- `build.mjs` — combines the source files into the single-file distributable

After editing, rebuild with:

```sh
cd chroma-audio-player-2.0.0-source
node build.mjs
```

The build updates both `chroma-audio-player-release-2.0.0.bundled.html` and the root `index.html`. See the [source guide](chroma-audio-player-2.0.0-source/README.md) for browser tests.

### 🤖 Development Note

This project is an AI-assisted creation. The author provided the product ideas, feature requirements and design direction; the front-end implementation was written with the assistance of AI. The author is not a front-end developer — the code may not be elegant, but the ideas are the core value.

### 🛠️ Tech Stack

- Pure HTML + CSS + JavaScript, single file, zero dependencies
- Web Audio API for decoding, analysis and equalization
- Canvas 2D for spectrum visualization
- Media Session API, optional

### 📜 Project History

Built through iterative development with AI, from early betas to the current release series. The newest version always lives in `index.html`; older versions are archived in the `archive/` directory. Version milestones are marked with git tags.

**2.0.0 · Chroma Spatial and playback controls** adds two spatial presets, independent shuffle and repeat, fullscreen controls, C1 ribbon lighting and a redesigned accent picker. It fixes lyric positioning on track changes and pausing during gapless transitions.

**[1.6.0 · Fullscreen Motion](archive/chroma-audio-player-release-1.6.0.html)** adds pointer parallax, idle camera motion and a gradual fullscreen entrance. It reduces background rendering, removes the broad halo around the ring and keeps long lyric tracks aligned.

**[1.5.1 · Visualizer & Playlist](archive/chroma-audio-player-release-1.5.1.html)** adds trailing ring contours and beat particles, refines the level ribbon and reduces redundant drawing. Opening the playlist reveals the selected track. Hover over a truncated title to read it in full.

**[1.5.0 · Library & Appearance](archive/chroma-audio-player-release-1.5.0.html)** adds folder import with same-directory LRC pairing, saves playlist edits and reuses track tags and spectrum analysis. Preview the visualizer modes in settings and choose which photo color to apply.

**[1.4.0](archive/chroma-audio-player-release-1.4.0.html)** introduced synchronized lyrics, automatic encoding detection, duration checks and a three-line overlay alongside the ring.

Starting from version 1.2.8, the code is formatted with proper line breaks; earlier versions were written in a compressed single-line style.

### 💬 Feedback & Contributions

Found a bug or have a feature idea? Open an issue on GitHub — it's the official feedback channel. You're also welcome to fork the project and build your own spin on it. All feedback and creative spins are welcome.

The author is not a front-end developer — this project is an AI-assisted creation built from personal ideas.

---

## 中文

一款浏览器音乐播放器，带实时频谱可视化、十段均衡器、无缝播放与同步歌词。

### ✨ 功能特性

- **拖拽载入**音频，或通过文件选择器打开
- **播放列表**支持文件夹导入、拖动排序和自动保存
- **曲目信息与频谱分析缓存**，再次打开时复用已有结果
- **同步歌词**，支持本地 `.lrc` 自动配对与手动绑定
- **实时频谱可视化**，环形与电平带两种模式
- **全屏视差**，支持鼠标跟随和可选的闲时运镜
- **频谱对比**，直观显示均衡器效果
- **十段均衡器**
- **防失真余量**控制
- **歌曲无缝衔接**
- **自定义背景图片与主色调提取**
- **广泛格式支持**：MP3 · WAV · FLAC · AAC/M4A · OGG/Opus · WebM 及更多
- 深色极简界面

### 🌱 项目缘起

项目缘起自两个方向。可视化方面，许多人使用 Adobe 软件为视频制作音频可视化效果，成品惊艳，但制作过程繁琐。播放方面，日常的音乐播放器和音乐平台能满足基本的播放需求，但内置可视化观感始终不及 Adobe 软件的作品。前者催生了频谱可视化，后者催生了均衡器、播放列表等播放器功能。

而项目的本源，最初只是一个测试从照片中提取主色调的小 HTML。这份小小的实验保留了下来，演变成今天的外观设置——一个个人喜好，最终成为播放器的一部分。

### 🎛️ 功能详解

#### 播放列表

打开左上角的「播放列表」，点击「+」添加音频，或点击文件夹图标导入整个文件夹及其子目录。拖动曲目即可调整顺序，浏览器会记住编辑后的列表和当前选中的曲目。看到「保存中…」时，请等保存完成再关闭页面。建议一次只在一个标签页编辑歌单。

打开播放列表时，如果当前曲目没有完整显示，列表会自动滚动到该曲目。将鼠标悬停在曲目行或播放器中被截断的歌名上，歌名会滚动显示，移开后平滑返回。

播放器会将歌曲标签和频谱分析结果保存在浏览器的 IndexedDB 中。首次导入时最多同时分析两首，优先处理当前选中的歌曲。再次打开时会复用已有结果。清除站点数据也会清除歌单和缓存。

#### 播放与 Chroma Spatial

第二个模式按钮依次切换顺序播放、列表循环和列表随机。随机播放保留歌单原序，上一首沿播放历史回退，下一首重新随机抽取。单曲循环可独立开启。

在播放器下方选择「环绕声场」或「中频增强」后，手动 EQ 和防失真余量暂时失效，关闭空间音效即可恢复原设置。全屏时将鼠标移至底部或按 Tab，即可查看歌名、艺术家和播放控件。电平带模式下，进度线经过时会点亮附近的频柱。

#### 歌词

批量导入专辑时，建议使用文件夹图标。把 `歌曲名.flac` 和 `歌曲名.lrc` 放在同一目录，播放器会自动配对。即使歌曲还没播放过，重新打开后也能读取配好的歌词。遇到多份同名歌词时，可在设置中手动选择。

也可以用「+」同时选择音频和同名 LRC 或带时间轴的 TXT，一起拖入窗口，或在设置里手动绑定。手动绑定的歌词使用容量有限的缓存，较早的记录可能被清理，请保留原文件。播放器会自动识别 UTF-8 和 GB18030 编码，同时显示上一句、当前句和下一句，高亮当前句，并在歌词和音频时长明显不符时提示偏差。环形模式下，歌词位于圆环右侧。

#### 频谱可视化

环形模式的外圈有三道延迟轮廓，三道内圈向圆心逐渐变淡。低频鼓点会触发短暂的粒子效果。常规窗口使用 192 个频段，全屏时使用 160 个。

电平带由 36 根光柱和下方的倒影组成。进度线只显示已播放部分，在光柱两侧保持连续，在中间按光柱分段。静音时，光柱和顶端高光会逐渐消失。

#### 全屏运镜

在「外观设置 → 可视化」中开启**全屏视差**，进入全屏后移动鼠标即可调整视角。宽屏下，圆环和歌词各自倾斜。电平带和歌词始终在同一平面上移动。开启**闲时运镜**后，播放时鼠标静止 5 秒，画面就会沿随机曲线缓慢移动。再次移动鼠标即可接管。

播放器会记住两个开关的选择。首次使用时，如果系统启用了减少动态效果，全屏视差默认关闭。按 Esc 返回普通播放界面。

#### 频谱对比

频谱视图同时叠加两条曲线：一条显示均衡器调整前的频率响应，另一条显示调整后的实时响应。通过对比可以直观看到哪些频段被提升、哪些被衰减。

#### 画布背景自定义

可以为播放器设置照片背景。裁剪工具支持拖拽调整位置，滚轮或滑块控制缩放，取景范围跟随当前窗口比例。背景遮罩可在 0.2 至 0.9 之间调节，压暗图片以保证界面清晰可读。

#### 主色调提取

上传背景图片后，系统会从图片中提取颜色生成色板。点击任意色板即可将其设为界面强调色，按钮、进度条、均衡器滑块等全界面联动换色。即使没有背景图片，也可以通过二维色板、色相滑条或 HEX 输入选择颜色。

#### 十段均衡器

十个频段覆盖 31 Hz 至 16 kHz，每段可在 ±10 dB 范围内调节。首尾两段采用架式滤波器，低频架式和高频架式整体抬升或压低低音区与高音区。中间八段采用峰值滤波器，对单个频点进行精确提升或衰减。这一结构与专业硬件均衡器一致。

#### 防失真减益

前置增益可在 −12 dB 至 0 dB 之间调节，默认 −3 dB，在均衡器之前降低整体电平。当均衡器拉高某些频段时，叠加后的信号可能超过 0 dB 产生削波失真。该余量提前预留动态空间，使提升后的信号保持干净不失真。

#### 歌曲无缝衔接

当前曲目结束前，第二套音频引擎在后台预加载下一曲，由独立的增益节点控制交接。曲目之间的切换无停顿，播放列表中相邻歌曲可以像整张专辑一样连续播放。

### 🎨 设计说明

整个界面隐藏鼠标光标，以保持沉浸式的观看体验。这一设计来源于作者浏览过的一些网站。

全屏运镜时，浏览器可以复用照片与遮罩组成的背景层。后台的均衡器频谱图暂停绘制，音频处理照常运行。可视化刷新率跟随浏览器，实际 GPU 占用会随分辨率、刷新率和浏览器而变化。

### 🚀 使用方法

用现代浏览器打开 [index.html](index.html)，将音频文件拖入窗口，或打开左上角的「播放列表」添加歌曲或文件夹。

### 🧩 源码（模块化）

单文件发行版由 [2.0.0 模块化源码](chroma-audio-player-2.0.0-source/) 构建。

- `page.template.html` — 页面结构与 SVG 图标
- `styles/` — 基础、播放器、外观、均衡器、播放列表、频谱、响应式、歌词样式
- `scripts/` — 共享状态、曲库存储、音频分析、播放列表、播放器、交互、外观、歌词、抽屉滚动条、标签页标题、环心偏移、全屏运镜、随机播放和空间音效脚本
- `build.mjs` — 将源码打包为单文件发布版

修改源码后重新构建：

```sh
cd chroma-audio-player-2.0.0-source
node build.mjs
```

构建会同时生成 `chroma-audio-player-release-2.0.0.bundled.html` 和项目根目录的 `index.html`。浏览器测试步骤见[源码说明](chroma-audio-player-2.0.0-source/README.md)。

### 🤖 开发说明

本项目为 AI 辅助创作。作者提供产品想法、功能需求与设计方向，前端实现由 AI 辅助编写。作者并非前端开发者——代码或许不够优雅，但想法才是核心价值。

### 🛠️ 技术栈

- 纯 HTML + CSS + JavaScript，单文件，零依赖
- Web Audio API 负责解码、分析与均衡
- Canvas 2D 绘制频谱可视化
- Media Session API，可选

### 📜 版本历程

通过与 AI 的迭代开发构建，从早期 Beta 到当前 Release 系列。最新版本始终位于 `index.html`，旧版本归档在 `archive/` 目录。版本里程碑以 Git Tag 标记。

**2.0.0 · 空间音效与播放控制** 加入两款 Chroma Spatial 预设、独立随机与单曲循环、全屏控制栏和 C1 电平带流光，重新设计强调色选择器。修复切歌时歌词回滚和无缝衔接时暂停失效的问题。

**[1.6.0 · 全屏运镜](archive/chroma-audio-player-release-1.6.0.html)** 加入鼠标视差、闲时随机运镜和全屏展开过渡。优化背景绘制，移除圆环的大范围光晕，并修复长歌词在全屏下逐行偏移的问题。

**[1.5.1 · 可视化与播放列表](archive/chroma-audio-player-release-1.5.1.html)** 为圆环加入延迟轮廓和鼓点粒子，优化电平带渐变与分段进度线，减少重复绘制。打开播放列表时自动定位当前曲目，悬停可滚动查看完整歌名。

**[1.5.0 · 曲库与外观](archive/chroma-audio-player-release-1.5.0.html)** 支持导入文件夹并配对同目录下的同名 LRC，保存歌单编辑结果，复用歌曲标签和频谱分析结果。设置中可以预览可视化效果，也可以自行选择照片提取色。

**[1.4.0](archive/chroma-audio-player-release-1.4.0.html)** 加入同步歌词、编码识别和时长校验，支持三行滚动显示。环形模式下圆环左移，为歌词留出空间。

自 1.2.8 起代码改为规范化换行排版，此前版本为压缩的单行格式。

### 💬 反馈与参与

发现 bug 或有功能想法？请在 GitHub 上提交 Issue，这是本项目的官方反馈渠道。也欢迎 Fork 项目自由改造，做出你自己的版本。欢迎一切反馈与创意改造。

作者并非前端开发者——本项目是基于个人想法的 AI 辅助创作。

---

## 📄 License / 许可

[MIT](LICENSE) © 2026 [REmiel-re](https://github.com/REmiel-re)
