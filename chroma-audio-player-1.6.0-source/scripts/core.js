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
              listLoop,
              eqEnabled,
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
        listLoop = false,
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
          appearance: "外观设置",
          noAudio: "还没有音频",
          emptyHint:
            "将音频文件拖到这里<br />或打开左上角的「播放列表」，点击「+」添加音频",
          dropLoad: "松开即可载入音频",
          fullscreen: "沉浸式全屏",
          waiting: "等待载入",
          localFile: "本地文件",
          seek: "播放进度",
          loop: "单曲循环",
          listLoop: "列表循环",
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
          addAudio: "添加音频",
          closePlaylist: "关闭播放列表",
          playlistEmpty: "点击上方的「+」添加音频，或点击文件夹图标导入整个文件夹",
          playlistEmptyFiles: "点击上方的「+」添加音频，可一次选择多个文件",
          playlistSaving: "保存中…",
          playlistRetry: "重试保存",
          appearanceTitle: "外观设置",
          close: "关闭",
          bgPhoto: "背景照片",
          bgDesc: "图片只在本地读取。系统会提取颜色作为界面强调色。",
          bgPick: "选择或拖入一张图片",
          bgVeil: "背景遮罩",
          restoreDefault: "恢复默认",
          accentColor: "界面强调色",
          accentDesc:
            "上传图片后可选择从图片中提取的色彩；没有背景时也可以直接从色阶选择。",
          manualHue: "手动色阶",
          chooseAccent: "选择界面强调色",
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
          addFolder: "添加文件夹",
          folderUnsupported: "当前浏览器不支持选择文件夹",
          lyricsAmbiguous: (n) => `${n} 首有多个同名歌词，未自动配对`,
          lyricsAmbiguousOne: "同名歌词有多份，请手动绑定",
          cantPlay: "无法播放：浏览器可能不支持此编码",
          badCodec: "当前浏览器不支持该音频格式或编码",
          readFail: "音频读取失败",
          loopOn: "已开启单曲循环",
          loopOff: "已关闭单曲循环",
          listLoopOn: "已开启列表循环",
          listLoopOff: "已关闭列表循环",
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
          appearance: "Appearance settings",
          noAudio: "No audio loaded",
          emptyHint:
            "Drop audio files here<br />or open Playlist at the top left and click + to add tracks",
          dropLoad: "Release to load audio",
          fullscreen: "Fullscreen",
          waiting: "Waiting to load",
          localFile: "Local file",
          seek: "Playback progress",
          loop: "Repeat track",
          listLoop: "Repeat playlist",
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
          addAudio: "Add audio",
          closePlaylist: "Close playlist",
          playlistEmpty: "Click + above to add tracks or the folder icon to import a folder.",
          playlistEmptyFiles: "Click + above to add one or more tracks.",
          playlistSaving: "Saving…",
          playlistRetry: "Retry save",
          appearanceTitle: "Appearance settings",
          close: "Close",
          bgPhoto: "Background image",
          bgDesc:
            "Images are processed locally only. Accent colors are extracted from the image.",
          bgPick: "Choose or drop an image",
          bgVeil: "Background overlay",
          restoreDefault: "Restore default",
          accentColor: "Accent color",
          accentDesc:
            "After uploading an image, choose from extracted colors; without a background, use the hue scale directly.",
          manualHue: "Hue selector",
          chooseAccent: "Choose accent color",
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
          addFolder: "Add folder",
          folderUnsupported: "This browser cannot pick a folder",
          lyricsAmbiguous: (n) =>
            `${n} ${n === 1 ? "track has" : "tracks have"} multiple same-name lyrics, not paired`,
          lyricsAmbiguousOne: "Multiple same-name lyrics, bind one manually",
          cantPlay: "Cannot play: this codec may not be supported",
          badCodec: "This browser does not support the audio format or codec",
          readFail: "Failed to read audio",
          loopOn: "Track repeat enabled",
          loopOff: "Track repeat disabled",
          listLoopOn: "Playlist repeat enabled",
          listLoopOff: "Playlist repeat disabled",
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
      let currentPalette = [];
      function updateSwatchTitles() {
        document
          .querySelectorAll(".swatch")
          .forEach((b) => (b.title = tr("useColor")));
      }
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
        if (currentTrack < 0) {
          setText("#trackName", "waiting");
          setText("#trackInfo", "localFile");
        }
        setAttr("#seek", "aria-label", "seek");
        setAttr("#loop", "title", "loop");
        setAttr("#loop", "aria-label", "loop");
        setAttr("#listLoop", "title", "listLoop");
        setAttr("#listLoop", "aria-label", "listLoop");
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
        // Scope section lookup to the appearance drawer. Global .section indexes
        // also include player sections and became invalid after adding Visualizer.
        const secs = document.querySelectorAll("#drawer > .section");
        if (secs[0]) {
          secs[0].querySelector("h3").textContent = tr("bgPhoto");
          secs[0].querySelector("p").textContent = tr("bgDesc");
        }
        setText("#bgPick", "bgPick");
        setText("label[for='darkness']", "bgVeil");
        setText("#resetBg", "restoreDefault");
        if (secs[2]) {
          secs[2].querySelector("h3").textContent = tr("accentColor");
          secs[2].querySelector("p").textContent = tr("accentDesc");
        }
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
        setText(".manual-color small", "manualHue");
        setAttr("#colorScale", "aria-label", "chooseAccent");
        setAttr("#cropImage", "alt", "cropAlt");
        setHTML(".crop-controls p", "cropHelp");
        setText("#cancelCrop", "cancel");
        setText("#applyCrop", "applyBg");
        renderPlaylist();
        updateSwatchTitles();
        if (!skipSave) saveState();
      }
