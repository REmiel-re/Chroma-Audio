      const $ = (s) => document.querySelector(s),
        audio = $("#audio"),
        canvas = $("#canvas"),
        ctx = canvas.getContext("2d");
      function updateDarkRangeFill(input) {
        const min = input.min === "" ? 0 : Number(input.min),
          max = input.max === "" ? 100 : Number(input.max),
          value = Number(input.value),
          fraction = max > min ? (value - min) / (max - min) : 0;
        input.style.setProperty(
          "--range-fill",
          Math.max(0, Math.min(1, fraction)) * 100 + "%",
        );
      }
      ["#seek", "#volume", "#darkness"].forEach((selector) => {
        const input = $(selector);
        input.addEventListener("input", () => updateDarkRangeFill(input));
        updateDarkRangeFill(input);
      });
      const STORE_KEY = "chroma-audio-state-v1";
      let restoring = true,
        saveTimer;
      function readState() {
        try {
          return JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
        } catch (e) {
          return {};
        }
      }
      let savedState = readState(),
        eqEnabled = savedState.eqEnabled !== false,
        preampDb = Number.isFinite(savedState.preamp) ? savedState.preamp : -3,
        lang = savedState.lang === "en" ? "en" : "zh",
        visualEnabled = savedState.visualEnabled !== false,
        parallaxEnabled = savedState.parallaxEnabled ?? !matchMedia("(prefers-reduced-motion: reduce)").matches,
        idleMotionEnabled = savedState.idleMotionEnabled !== false,
        visualMode = savedState.visualMode === "ribbon" ? "ribbon" : "ring";
      function saveState() {
        if (restoring) return;
        clearTimeout(saveTimer);
        saveTimer = setTimeout(writeState, 80);
      }
      function writeState() {
        saveTimer = null;
        try {
          localStorage.setItem(
            STORE_KEY,
            JSON.stringify({
              volume: outputVolume,
              muted,
              eq: [...document.querySelectorAll(".eq-slider")].map(
                (x) => +x.value,
              ),
              darkness: +$("#darkness").value,
              accent: getComputedStyle(document.documentElement)
                .getPropertyValue("--accent-rgb")
                .trim(),
              currentTrack,
              currentTrackId: tracks[currentTrack]?.id || "",
              repeatTrack: audio.loop,
              playbackOrder,
              eqEnabled,
              spatialPreset,
              preamp: preampDb,
              lang,
              visualEnabled,
              parallaxEnabled,
              idleMotionEnabled,
              visualMode,
            }),
          );
        } catch (e) {}
      }
      window.addEventListener("pagehide", () => {
        if (saveTimer) {
          clearTimeout(saveTimer);
          writeState();
        }
      });
      let audioURL = null,
        bgURL = null,
        audioCtx = null,
        source = null,
        analyser = null,
        beforeAnalyser = null,
        outputGain = null,
        preGain = null,
        gaplessMainGain = null,
        eqFilters = [],
        data = null,
        raf = 0,
        seeking = false,
        toastTimer,
        muted = !!savedState.muted,
        outputVolume = Number.isFinite(savedState.volume)
          ? savedState.volume
          : 0.8,
        lockedMaxHz = 16000,
        particles = [],
        lastBeat = 0,
        analysisToken = 0,
        smoothRing = new Float32Array(256),
        tracks = [],
        currentTrack = -1,
        visualProgress = 0,
        trackTransition = 0,
        visualFade = 0,
        waveformFade = 0,
        waveformStarted = false,
        initialRevealDone = false,
        progressWipe = 1,
        progressWipeFrom = 0,
        progressWipeStart = 0,
        ribbonEraseActive = false,
        ribbonEraseFrom = 0,
        ribbonEraseStart = 0;
      let cropSource = null,
        cropPreviewURL = null,
        cropScale = 1,
        cropCover = 1,
        cropX = 0,
        cropY = 0,
        cropW = 0,
        cropH = 0,
        cropDrag = false,
        cropPX = 0,
        cropPY = 0,
        cropOX = 0,
        cropOY = 0;
      function toast(s) {
        let el = $("#toast");
        el.textContent = s;
        el.classList.add("on");
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => el.classList.remove("on"), 2600);
      }
      function relativeLuminance(rgb) {
        const [r,g,b] = rgb.map(n => n/255).map(x => x <= .04045 ? x/12.92 : ((x+.055)/1.055)**2.4);
        return .2126*r + .7152*g + .0722*b;
      }
      function setPhotoBg(on) {
        document.querySelector(".visual").classList.toggle("has-bg", on);
        document.body.classList.toggle("photo-bg", on);
      }
      function fmt(v) {
        if (!isFinite(v)) return "0:00";
        v = Math.max(0, Math.floor(v));
        return Math.floor(v / 60) + ":" + String(v % 60).padStart(2, "0");
      }
      function setIcon(el, id) {
        el.querySelector("use").setAttribute("href", "#" + id);
      }
      const I18N = {
        zh: {
          playlist: "播放列表",
          appearance: "设置",
          noAudio: "还没有音频",
          emptyHint:
            "将音频和同名歌词拖到这里<br />或打开左上角的「播放列表」，点击「+」添加文件",
          dropLoad: "松开即可载入音频",
          fullscreen: "沉浸式全屏",
          waiting: "等待载入",
          localFile: "本地文件",
          seek: "播放进度",
          loop: "单曲循环",
          sequential: "顺序播放",
          listLoop: "列表循环",
          shuffle: "列表随机",
          orderHint: (current, next) => current + "，点击切换到" + next,
          exitFullscreen: "退出全屏",
          previous: "上一首",
          play: "播放",
          pause: "暂停",
          next: "下一首",
          mute: "静音",
          volume: "音量",
          spectrum: "频谱对比",
          before: "调整前",
          after: "调整后",
          spectrumLabel: "调整前与调整后的实时频谱",
          spectrumEmpty: "载入并播放音频后显示频谱",
          spatialOff: "关闭", spatialField: "环绕声场", spatialMid: "中频增强",
          spatialIdle: "使用下方的均衡器和防失真余量",
          spatialActive: "使用预设 EQ，已旁通下方均衡器和防失真余量",
          spatialWait: "正在加载空间音效…",
          spatialFail: "空间音效不可用，已恢复原有均衡器设置",
          eqTitle: "10 段均衡器",
          eqRange: "−10 至 +10 dB",
          enabled: "已开启",
          disabled: "已关闭",
          reset: "归零",
          headroom: "防失真余量",
          formats: "可选格式",
          supportedFormats:
            "MP3 · WAV · FLAC · AAC/M4A · OGG/Opus · WebM 及更多",
          decodeHint: "实际解码能力取决于当前浏览器与系统",
          countUnit: "首",
          addAudio: "添加音频和同名歌词（LRC / TXT）",
          closePlaylist: "关闭播放列表",
          playlistEmpty: "点击「+」同时选择音频和同名歌词，或导入整个文件夹",
          playlistEmptyFiles: "点击「+」同时选择音频和同名歌词（LRC / TXT）",
          playlistSaving: "保存中…",
          playlistRetry: "重试保存",
          appearanceTitle: "设置", lookTab: "外观", lyricsTab: "歌词", currentSong: "当前歌曲",
          quickFx: "快捷音效",
          close: "关闭",
          bgPhoto: "背景照片",
          bgDesc: "图片只在本地读取。系统会提取颜色作为界面强调色。",
          bgPick: "选择或拖入一张图片",
          bgVeil: "背景遮罩",
          restoreDefault: "恢复默认",
          accentColor: "界面强调色",
          customColor: "自定义", recentColors: "最近使用", suggested: "推荐配色", extracted: "从背景提取",
          colorPlane: "饱和度和明度", saturation: "饱和度", brightness: "明度", hue: "色相",
          sample: "吸管取色", systemColor: "系统取色", copyColor: "复制色值",
          colorCopied: "已复制色值", copyManual: "请手动复制选中的色值",
          hexInvalid: "请输入 3 位或 6 位十六进制色值", sampleFailed: "无法取色，请使用色板或输入色值",
          cropAlt: "背景裁剪预览",
          cropHelp:
            "<b>拖拽</b>调整位置 · <b>滚轮或滑块</b>缩放<br />取景范围会按当前窗口比例输出，图片不会上传",
          cancel: "取消",
          applyBg: "应用背景",
          remove: "移除",
          unknownCodec: "未知编码",
          passthrough: "原文件直通",
          savePlaylistFail: "播放列表未保存，请检查浏览器存储空间后重试",
          noViz: "当前浏览器不支持音频可视化",
          analysisFallback: "频段分析不可用，已使用稳定默认范围",
          noAudioFound: "没有找到可识别的音频文件",
          added: (n) => `已添加 ${n} 首音频`,
          pairedFiles: (n) => '配对 ' + n + ' 份歌词',
          addFolder: "添加文件夹并匹配同名歌词",
          folderUnsupported: "当前浏览器不支持选择文件夹",
          lyricsAmbiguous: (n) => `${n} 首存在同名冲突，请手动绑定`,
          lyricsAmbiguousOne: "同名歌词有多份，请手动绑定",
          cantPlay: "无法播放：浏览器可能不支持此编码",
          badCodec: "当前浏览器不支持该音频格式或编码",
          readFail: "音频读取失败",
          loopOn: "已开启单曲循环",
          loopOff: "已关闭单曲循环",
          eqResetDone: "均衡器已归零",
          eqOn: "均衡器已开启",
          eqOff: "均衡器已关闭",
          fsFail: "当前浏览器无法进入全屏",
          pickImage: "请选择图片文件",
          imageFail: "图片读取失败",
          bgFail: "背景生成失败",
          bgSaveFail: "背景保存失败",
          bgDone: "背景已裁剪并应用",
          useColor: "使用此颜色",
          restored: "已恢复默认外观",
          restoreWarn: "页面信息恢复失败",
          langButton: "EN",
          switchLang: "Switch language",
          visualSettingTitle: "可视化",
          visualSettingDesc: "折叠后停止实时画布渲染，播放与切歌不受影响。",
          visualToggleLabel: "显示可视化区域",
          visualModeLabel: "可视化样式",
          parallaxLabel: "全屏视差",
          idleMotionLabel: "闲时运镜",
          idleMotionHint: "全屏播放时，鼠标静止 5 秒后自动运镜，移动鼠标即可接管。",
          ringMode: "环形",
          ribbonMode: "电平带",
        },
        en: {
          playlist: "Playlist",
          appearance: "Settings",
          noAudio: "No audio loaded",
          emptyHint:
            "Drop audio and matching lyrics here<br />or open Playlist at the top left and click + to add files",
          dropLoad: "Release to load audio",
          fullscreen: "Fullscreen",
          waiting: "Waiting to load",
          localFile: "Local file",
          seek: "Playback progress",
          loop: "Repeat track",
          sequential: "Play in order",
          listLoop: "Repeat playlist",
          shuffle: "Shuffle playlist",
          orderHint: (current, next) => current + ". Switch to " + next,
          exitFullscreen: "Exit fullscreen",
          previous: "Previous",
          play: "Play",
          pause: "Pause",
          next: "Next",
          mute: "Mute",
          volume: "Volume",
          spectrum: "Spectrum comparison",
          before: "Before",
          after: "After",
          spectrumLabel: "Real-time spectrum before and after adjustment",
          spectrumEmpty: "Load and play audio to show the spectrum",
          spatialOff: "Off", spatialField: "Soundstage", spatialMid: "Mid boost",
          spatialIdle: "Uses the EQ and headroom settings below",
          spatialActive: "Preset EQ active. Manual EQ and headroom are bypassed.",
          spatialWait: "Loading spatial audio…",
          spatialFail: "Spatial audio unavailable. Previous EQ settings restored.",
          eqTitle: "10-band equalizer",
          eqRange: "−10 to +10 dB",
          enabled: "On",
          disabled: "Off",
          reset: "Reset",
          headroom: "Headroom",
          formats: "Supported formats",
          supportedFormats:
            "MP3 · WAV · FLAC · AAC/M4A · OGG/Opus · WebM and more",
          decodeHint:
            "Actual decoding support depends on your browser and system",
          countUnit: "tracks",
          addAudio: "Add audio and matching lyrics (LRC / TXT)",
          closePlaylist: "Close playlist",
          playlistEmpty: "Use + for audio and matching lyrics, or import a folder.",
          playlistEmptyFiles: "Use + for audio and matching lyrics (LRC / TXT).",
          playlistSaving: "Saving…",
          playlistRetry: "Retry save",
          appearanceTitle: "Settings", lookTab: "Appearance", lyricsTab: "Lyrics", currentSong: "Current track",
          quickFx: "Quick effects",
          close: "Close",
          bgPhoto: "Background image",
          bgDesc:
            "Images are processed locally only. Accent colors are extracted from the image.",
          bgPick: "Choose or drop an image",
          bgVeil: "Background overlay",
          restoreDefault: "Restore default",
          accentColor: "Accent color",
          customColor: "Customize", recentColors: "Recent", suggested: "Suggested colors", extracted: "From photo",
          colorPlane: "Saturation and brightness", saturation: "Saturation", brightness: "Brightness", hue: "Hue",
          sample: "Eyedropper", systemColor: "System picker", copyColor: "Copy HEX",
          colorCopied: "Color copied", copyManual: "Copy the selected color manually",
          hexInvalid: "Enter a 3- or 6-digit HEX color", sampleFailed: "Unable to sample. Use the palette or enter HEX.",
          cropAlt: "Background crop preview",
          cropHelp:
            "<b>Drag</b> to position · <b>Wheel or slider</b> to zoom<br />The crop follows the current window aspect ratio, and the image is never uploaded",
          cancel: "Cancel",
          applyBg: "Apply background",
          remove: "Remove",
          unknownCodec: "Unknown codec",
          passthrough: "Unmodified source audio",
          savePlaylistFail:
            "Playlist not saved. Check browser storage and try again.",
          noViz: "This browser does not support audio visualization",
          analysisFallback:
            "Band analysis unavailable; stable defaults are used",
          noAudioFound: "No supported audio files found",
          added: (n) => `Added ${n} audio ${n === 1 ? "track" : "tracks"}`,
          pairedFiles: (n) => 'Lyrics paired: ' + n,
          addFolder: "Add folder with matching lyrics",
          folderUnsupported: "This browser cannot pick a folder",
          lyricsAmbiguous: (n) =>
            `${n} ${n === 1 ? "track has" : "tracks have"} ambiguous names, bind lyrics manually`,
          lyricsAmbiguousOne: "Multiple same-name lyrics, bind one manually",
          cantPlay: "Cannot play: this codec may not be supported",
          badCodec: "This browser does not support the audio format or codec",
          readFail: "Failed to read audio",
          loopOn: "Track repeat enabled",
          loopOff: "Track repeat disabled",
          eqResetDone: "Equalizer reset",
          eqOn: "Equalizer enabled",
          eqOff: "Equalizer disabled",
          fsFail: "This browser cannot enter fullscreen",
          pickImage: "Please choose an image file",
          imageFail: "Failed to read image",
          bgFail: "Failed to generate background",
          bgSaveFail: "Failed to save background",
          bgDone: "Background cropped and applied",
          useColor: "Use this color",
          restored: "Default appearance restored",
          restoreWarn: "Failed to restore app state",
          langButton: "CN",
          switchLang: "切换语言",
          visualSettingTitle: "Visualizer",
          visualSettingDesc: "Collapsing stops live canvas rendering without affecting playback or track changes.",
          visualToggleLabel: "Show visualizer",
          visualModeLabel: "Visualization style",
          parallaxLabel: "Fullscreen parallax",
          idleMotionLabel: "Idle camera motion",
          idleMotionHint: "During fullscreen playback, the camera drifts after 5 seconds of inactivity. Move the pointer to take control.",
          ringMode: "Ring",
          ribbonMode: "Level ribbon",
        },
      };
      const tr = (key, ...args) => {
        const value = (I18N[lang] && I18N[lang][key]) || I18N.zh[key] || key;
        return typeof value === "function" ? value(...args) : value;
      };
      function setText(sel, key) {
        const el = $(sel);
        if (el) el.textContent = tr(key);
      }
      function setHTML(sel, key) {
        const el = $(sel);
        if (el) el.innerHTML = tr(key);
      }
      function setAttr(sel, attr, key) {
        const el = $(sel);
        if (el) el.setAttribute(attr, tr(key));
      }
      const DEFAULT_PALETTE = [
        [231, 101, 69],
        [210, 175, 91],
        [101, 154, 128],
        [187, 105, 110],
      ];
      function applyLanguage(skipSave = false) {
        document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
        setText("#playlistBtn", "playlist");
        setText("#langBtn", "langButton");
        setAttr("#langBtn", "aria-label", "switchLang");
        setAttr("#langBtn", "title", "switchLang");
        setAttr("#settingsBtn", "title", "appearance");
        setAttr("#settingsBtn", "aria-label", "appearance");
        setText("#empty strong", "noAudio");
        setHTML("#empty span", "emptyHint");
        setText(".drop-note", "dropLoad");
        setAttr("#fullscreenBtn", "title", "fullscreen");
        setAttr("#fullscreenBtn", "aria-label", "fullscreen");
        renderSongInfo(tracks[currentTrack]);
        setAttr("#seek", "aria-label", "seek");
        setAttr("#loop", "title", "loop");
        setAttr("#loop", "aria-label", "loop");
        renderPlaybackModes();
        setAttr("#previous", "title", "previous");
        setAttr("#previous", "aria-label", "previous");
        setAttr(
          "#play",
          "aria-label",
          audio && !audio.paused ? "pause" : "play",
        );
        setAttr("#next", "title", "next");
        setAttr("#next", "aria-label", "next");
        setAttr("#mute", "title", "mute");
        setAttr("#mute", "aria-label", "mute");
        setAttr("#volume", "aria-label", "volume");
        setText(".spectrum-head h3", "spectrum");
        const lg = document.querySelectorAll(".spectrum-legend span");
        if (lg[0]) lg[0].lastChild.textContent = tr("before");
        if (lg[1]) lg[1].lastChild.textContent = tr("after");
        setAttr("#spectrumCanvas", "aria-label", "spectrumLabel");
        setText("#spectrumEmpty", "spectrumEmpty");
        setText(".eq-head h3", "eqTitle");
        setText(".eq-head span", "eqRange");
        setText("#eqReset", "reset");
        setText(".preamp-row b", "headroom");
        setAttr("#preamp", "aria-label", "headroom");
        updateEqToggle();
        const sup = document.querySelectorAll(".support span");
        if (sup[0])
          sup[0].innerHTML = `<b>${tr("formats")}</b> ${tr("supportedFormats")}`;
        if (sup[1]) sup[1].textContent = tr("decodeHint");
        setText(".playlist-head h3", "playlist");
        setAttr("#addTracks", "title", "addAudio");
        setAttr("#addTracks", "aria-label", "addAudio");
        setAttr("#addFolder", "title", "addFolder");
        setAttr("#addFolder", "aria-label", "addFolder");
        setAttr("#closePlaylist", "aria-label", "closePlaylist");
        setText(".drawer h2", "appearanceTitle");
        setAttr("#closeDrawer", "aria-label", "close");
        setAttr(".settings-tabs","aria-label","appearanceTitle");
        setText("#lookTab","lookTab");
        setText("#visualTab","visualSettingTitle");
        setText("#lyricsTab","lyricsTab");
        setText("#currentSongLabel","currentSong");
        setText("#lookPanel h3","bgPhoto");
        setText("#lookPanel p","bgDesc");
        setText("#bgPick","bgPick");
        setText("label[for='darkness']","bgVeil");
        setText("#resetBg","restoreDefault");
        setText("#lookPanel .section:last-child h3","accentColor");
        setText("#visualSettingTitle", "visualSettingTitle");
        setText("#visualSettingDesc", "visualSettingDesc");
        setText("#visualToggleLabel", "visualToggleLabel");
        setText("#parallaxLabel", "parallaxLabel");
        setText("#idleMotionLabel", "idleMotionLabel");
        setText("#idleMotionHint", "idleMotionHint");
        setAttr(".visual-mode-picker", "aria-label", "visualModeLabel");
        setText("#modeRing .visual-mode-label", "ringMode");
        setText("#modeRibbon .visual-mode-label", "ribbonMode");
        updateVisualControls();
        accentPicker.localize();
        setAttr("#cropImage", "alt", "cropAlt");
        setHTML(".crop-controls p", "cropHelp");
        setText("#cancelCrop", "cancel");
        setText("#applyCrop", "applyBg");
        renderPlaylist();
        if (!skipSave) saveState();
      }
