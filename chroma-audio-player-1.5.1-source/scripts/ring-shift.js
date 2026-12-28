      /* ------------------------------------------------------------
         ring-shift.js — 歌词开着的时候把环形可视化中心左移
         player.js 画环时通过 window.__ringCx() 取横向比例，
         CSS 里的氛围光用 --ring-x 跟着走。
         只在「歌词可见 + 有歌词 + 环形模式 + 足够宽」时移动，
         其余情况一律回到正中。
         临时试别的比例：在地址后面加 ?rx=0.42
         ------------------------------------------------------------ */
      (function () {
        const visual = document.querySelector(".visual");
        const layer = document.getElementById("lyricsLayer");
        const ringBtn = document.getElementById("modeRing");
        const forced = parseFloat((location.search.match(/rx=([0-9.]+)/) || [])[1]);
        let lastX = null;
        let lastRing = null;
        let hasLyrics = false;
        let cur = null; // 缓动中的横向比例
        let lastTs = 0;
        let shownX = "";

        // 每帧都会被 player.js 调一次：算出环心比例，顺手把
        // .ring-mode / .ring-left 同步过去（CSS 用它们挪歌词、改氛围光）。
        // 比例本身做一次约 150ms 的缓动，开关歌词时环是平移过去而不是瞬移。
        window.__ringCx = function () {
          const on = layer && !layer.classList.contains("off");
          // 自动匹配的 LRC 尚在读取时只沿用布局，上一首的歌词已清空。
          if (!window.Lyrics?.loadingTrackLyrics)
            hasLyrics = !!window.Lyrics?.entries.length;
          const ring = !!(ringBtn && ringBtn.classList.contains("on"));
          const wide = window.innerWidth > 900;

          const moved = on && hasLyrics && ring && wide;
          const target = moved ? (isFinite(forced) ? forced : 1 / 3) : 0.5;

          // 切换渲染模式（环形 ↔ 电平带）时直接落位，不播缓动：
          // 环是重新出现，不该把上一轮的平移再演一遍。
          const modeChanged = ring !== lastRing;
          if (modeChanged) {
            lastRing = ring;
            if (visual) visual.classList.toggle("ring-mode", ring);
          }

          const ts = typeof performance !== "undefined" ? performance.now() : Date.now();
          const snap = modeChanged || cur === null || lastX === null;
          if (snap) {
            cur = target;
            lastTs = ts;
          } else {
            const dt = Math.min(64, Math.max(1, ts - lastTs));
            lastTs = ts;
            const k = 1 - Math.exp(-dt / 130); // 时间常数 130ms
            cur += (target - cur) * k;
            if (Math.abs(target - cur) < 0.0008) cur = target;
          }

          if (target !== lastX) {
            lastX = target;
            // 粒子存的是绝对坐标，中心一挪就得重新撒
            if (typeof particles !== "undefined") particles.length = 0;
            if (visual) visual.classList.toggle("ring-left", target < 0.5);
          }

          const pct = (cur * 100).toFixed(2) + "%";
          if (pct !== shownX) {
            shownX = pct;
            document.documentElement.style.setProperty("--ring-x", pct);
          }
          return cur;
        };

        window.addEventListener("resize", () => { lastX = null; });
      })();
