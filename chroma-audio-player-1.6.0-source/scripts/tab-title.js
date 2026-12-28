      /* ------------------------------------------------------------
         tab-title.js — 浏览器标签 / 窗口标题跟随播放状态
         未播放或暂停：Chroma Audio
         播放中：歌名 - 歌手（没有歌手信息时只显示歌名）
         顺带把同一份信息写进 Media Session，
         Windows 的系统媒体浮窗（以及读它的壁纸工具）也能拿到。
         ------------------------------------------------------------ */
      (function () {
        const BASE = "Chroma Audio";
        const EMPTY = /^(等待载入|waiting)$/i;
        let mediaTitle = "";

        function info() {
          const nameEl = document.getElementById("trackName");
          const infoEl = document.getElementById("trackInfo");
          const title = (nameEl && nameEl.textContent ? nameEl.textContent : "").trim();
          if (!title || EMPTY.test(title)) return { title: "", artist: "" };
          let artist = (infoEl && infoEl.textContent ? infoEl.textContent : "")
            .split("·")[0]
            .trim();
          if (!artist || /^(本地文件|local file)$/i.test(artist)) artist = "";
          return { title, artist };
        }

        function playing(audio) {
          return !!audio && !audio.paused && !audio.ended;
        }

        function apply() {
          const audio = document.getElementById("audio");
          const { title, artist } = info();
          const going = playing(audio) && !!title;

          const next = going ? (artist ? `${title} - ${artist}` : title) : BASE;
          if (document.title !== next) document.title = next;

          if (!("mediaSession" in navigator)) return;
          try {
            navigator.mediaSession.playbackState = going ? "playing" : "paused";
            if (going && mediaTitle !== title + "\u0000" + artist) {
              mediaTitle = title + "\u0000" + artist;
              navigator.mediaSession.metadata = new MediaMetadata({
                title,
                artist,
                album: "",
              });
            }
          } catch (e) {
            /* MediaMetadata 不可用时静默忽略 */
          }
        }

        function bind() {
          const audio = document.getElementById("audio");
          if (audio) {
            for (const ev of ["play", "playing", "pause", "ended", "emptied", "loadedmetadata", "durationchange"]) {
              audio.addEventListener(ev, apply);
            }
          }
          // 切歌时标题块会被重写，用观察器兜住“播放中换歌”和“暂停时换歌”
          for (const id of ["trackName", "trackInfo"]) {
            const el = document.getElementById(id);
            if (!el || !window.MutationObserver) continue;
            new MutationObserver(apply).observe(el, {
              childList: true,
              characterData: true,
              subtree: true,
            });
          }
          // 兜底：极端情况下事件没触发也不会长期停在错误标题
          setInterval(apply, 1000);
          apply();
        }

        if (document.readyState === "loading") {
          document.addEventListener("DOMContentLoaded", bind);
        } else {
          bind();
        }
      })();
