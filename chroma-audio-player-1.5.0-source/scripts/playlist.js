      function isAudio(file) {
        return (
          file &&
          (file.type.startsWith("audio/") ||
            /\.(mp3|wav|flac|aac|m4a|ogg|oga|opus|webm|aiff?|caf)$/i.test(
              file.name,
            ))
        );
      }
      function addFiles(files, records) {
        const incoming = [...files];
        // 启动读库期间收到的导入要追加到恢复后的列表，不能覆盖旧列表。
        if (restoring) {
          pageReady.then(() => addFiles(incoming, records));
          return;
        }
        // 文件夹导入时，歌词只按「目录 + 基名」配对，不能进全局 sidecars，
        // 否则会串到别的目录或以后拖入的曲目上。
        if (window.Lyrics && !records) Lyrics.collectFiles(incoming);
        let valid = incoming.filter(isAudio);
        if (!valid.length) {
          if (window.Lyrics && Lyrics.acceptDropped(incoming)) return;
          toast(tr("noAudioFound"));
          return;
        }
        let firstNew = tracks.length;
        valid.forEach((file) => {
          const rec = records && records.get ? records.get(file) : null;
          tracks.push({
            file,
            maxHz: null,
            meta: null,
            analyzing: false,
            id: newTrackId(),
            origin: rec ? "folder" : "file",
            relPath: rec ? rec.relPath || "" : "",
            batchId: rec ? rec.batchId || "" : "",
            lrcFile: rec ? rec.lrcFile || null : null,
            lrcAmbiguous: rec ? !!rec.ambiguous : false,
            noLyrics: false,
          });
        });
        renderPlaylist();
        queueAnalysis(tracks.slice(firstNew));
        if (currentTrack < 0) selectTrack(firstNew);
        saveLibrary();
        toast(tr("added", valid.length));
      }
      // 文件夹导入：按「批次 + 相对目录 + 小写基名」把 .lrc 配到音频上。
      // 目录保持原样（Album 与 album 是两个目录），只有文件名忽略大小写。
      function stemOf(name) {
        return name.replace(/\.[^.]+$/, "").toLowerCase();
      }
      function importFolder(fileList) {
        const files = [...fileList];
        if (!files.length) return;
        const batchId = "b-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
        const audio = [];
        const index = new Map();
        for (const f of files) {
          const rel = f.webkitRelativePath || f.name;
          const cut = rel.lastIndexOf("/");
          const dir = cut >= 0 ? rel.slice(0, cut) : "";
          if (/\.lrc$/i.test(f.name)) {
            const key = dir + "\u0000" + stemOf(f.name);
            const list = index.get(key) || [];
            list.push(f);
            index.set(key, list);
          } else if (isAudio(f)) {
            audio.push({ file: f, dir });
          }
        }
        if (!audio.length) {
          toast(tr("noAudioFound"));
          return;
        }
        let ambiguous = 0;
        const records = new Map();
        for (const item of audio) {
          const key = item.dir + "\u0000" + stemOf(item.file.name);
          const list = index.get(key) || [];
          const rec = { relPath: item.file.webkitRelativePath || item.file.name, batchId };
          if (list.length === 1) rec.lrcFile = list[0];
          else if (list.length > 1) { rec.ambiguous = true; ambiguous++; }
          records.set(item.file, rec);
        }
        addFiles(audio.map((x) => x.file), records);
        if (ambiguous) toast(tr("lyricsAmbiguous", ambiguous));
      }
      let dragFrom = -1,
        dragTo = -1,
        dragSide = "after",
        playlistSorting = false,
        dragGhost = null,
        dragPointerId = null,
        dragStartX = 0,
        dragStartY = 0,
        dragOffsetX = 0,
        dragOffsetY = 0,
        dragActive = false,
        dragCandidate = null,
        dragAutoRAF = 0,
        dragLastY = 0,
        suppressPlaylistClick = false;
      function reorderTarget(from, to) {
        if (from < 0 || to < 0) return from;
        return to > from ? to - 1 : to;
      }
      function clearDragClasses() {
        document
          .querySelectorAll(".playlist-item")
          .forEach((x) =>
            x.classList.remove(
              "dragging",
              "shift-up",
              "shift-down",
              "drop-before",
              "drop-after",
            ),
          );
        $("#playlist")?.classList.remove("sorting");
      }
      function applyDragClasses() {
        let items = [...document.querySelectorAll(".playlist-item")];
        items.forEach((x) =>
          x.classList.remove(
            "dragging",
            "shift-up",
            "shift-down",
            "drop-before",
            "drop-after",
          ),
        );
        if (dragFrom < 0 || dragTo < 0) return;
        $("#playlist").classList.add("sorting");
        items[dragFrom]?.classList.add("dragging");
        let insert = dragTo;
        if (insert > dragFrom) {
          for (let i = dragFrom + 1; i < insert; i++)
            items[i]?.classList.add("shift-up");
          items[insert - 1]?.classList.add("drop-after");
        } else if (insert < dragFrom) {
          for (let i = insert; i < dragFrom; i++)
            items[i]?.classList.add("shift-down");
          items[insert]?.classList.add("drop-before");
        }
      }
      function dragHitTarget(y) {
        let items = [...document.querySelectorAll(".playlist-item")].filter(
          (x) => +x.dataset.i !== dragFrom,
        );
        if (!items.length) return dragFrom + 1;
        for (let el of items) {
          let i = +el.dataset.i,
            r = el.getBoundingClientRect();
          if (y < r.top + r.height / 2) return i;
          if (y < r.bottom) return i + 1;
        }
        return tracks.length;
      }
      function moveDragGhost(x, y) {
        if (!dragGhost) return;
        dragGhost.style.setProperty(
          "--ghost-x",
          Math.round(x - dragOffsetX) + "px",
        );
        dragGhost.style.setProperty(
          "--ghost-y",
          Math.round(y - dragOffsetY) + "px",
        );
      }
      function updateDrag(y) {
        dragLastY = y;
        let next = dragHitTarget(y);
        if (next === dragFrom) next = dragFrom + 1;
        dragTo = next;
        applyDragClasses();
        let r = playlistEl.getBoundingClientRect(),
          edge = 46,
          speed = 0;
        if (y < r.top + edge) speed = -(1 - (y - r.top) / edge) * 13;
        else if (y > r.bottom - edge) speed = (1 - (r.bottom - y) / edge) * 13;
        if (speed) {
          playlistEl.scrollTop += speed;
          syncPlaylistScrollbar();
          if (!dragAutoRAF)
            dragAutoRAF = requestAnimationFrame(function tick() {
              dragAutoRAF = 0;
              updateDrag(dragLastY);
            });
        }
      }
      function beginPointerDrag(el, e) {
        playlistSorting = true;
        dragActive = true;
        dragFrom = +el.dataset.i;
        dragTo = dragFrom + 1;
        dragPointerId = e.pointerId;
        let r = el.getBoundingClientRect();
        dragOffsetX = e.clientX - r.left;
        dragOffsetY = e.clientY - r.top;
        dragGhost = el.cloneNode(true);
        dragGhost.classList.add("playlist-drag-ghost");
        dragGhost.classList.remove(
          "on",
          "dragging",
          "shift-up",
          "shift-down",
          "drop-before",
          "drop-after",
        );
        dragGhost.style.setProperty("--ghost-w", r.width + "px");
        document.body.appendChild(dragGhost);
        moveDragGhost(e.clientX, e.clientY);
        try {
          el.setPointerCapture(e.pointerId);
        } catch (_) {}
        applyDragClasses();
        updateDrag(e.clientY);
      }
      function finishPointerDrag(commit = true) {
        suppressPlaylistClick = true;
        setTimeout(() => (suppressPlaylistClick = false), 0);
        if (commit && dragFrom >= 0) {
          let from = dragFrom,
            to = reorderTarget(dragFrom, dragTo);
          if (from >= 0 && to >= 0 && from !== to && tracks[from]) {
            let playing = tracks[currentTrack],
              moved = tracks.splice(from, 1)[0];
            tracks.splice(to, 0, moved);
            currentTrack = tracks.indexOf(playing);
            if (!gapSwitching) {
              clearGapless();
              prepareGapless();
            }
            saveLibrary();
            saveState();
          }
        }
        if (dragGhost) {
          dragGhost.remove();
          dragGhost = null;
        }
        if (dragAutoRAF) {
          cancelAnimationFrame(dragAutoRAF);
          dragAutoRAF = 0;
        }
        playlistSorting = false;
        dragActive = false;
        dragCandidate = null;
        dragPointerId = null;
        dragFrom = -1;
        dragTo = -1;
        clearDragClasses();
        renderPlaylist();
      }
      function metaLine(t) {
        let m = t.meta || {},
          a = [];
        if (m.artist) a.push(m.artist);
        if (m.album) a.push(m.album);
        if (m.track) a.push("#" + String(m.track).split("/")[0]);
        return a.length ? a.join(" · ") : tr("localFile");
      }
      function esc(value) {
        return String(value)
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;")
          .replace(/'/g, "&#39;");
      }
      function trackTitle(t) {
        return (
          (t.meta && t.meta.title && t.meta.title.trim()) ||
          t.file.name.replace(/\.[^.]+$/, "")
        );
      }
      // 只在悬停稳定后测量一个标题，不遍历整份播放列表。
      const reduceTitleMotion = matchMedia("(prefers-reduced-motion: reduce)");
      let titleTimer = 0, movingTitle = null, titleAnimation = null, titleHint = null;
      // 移到相邻行时，上一行独立回位，不被下一行的悬停计时打断。
      let titleReturn = null;
      function finishTitleReturn() {
        if (!titleReturn) return;
        const { span, animation } = titleReturn;
        titleReturn = null;
        animation.onfinish = null;
        animation.cancel();
        if (span.isConnected) span.replaceWith(span.textContent);
      }
      function resetTitle(smooth) {
        clearTimeout(titleTimer);
        titleHint?.removeAttribute("title");
        titleHint = null;
        const span = movingTitle;
        const transform = smooth && span?.isConnected && !reduceTitleMotion.matches
          ? getComputedStyle(span).transform : "none";
        titleAnimation?.cancel();
        titleAnimation = null;
        movingTitle = null;
        // 后台元数据可能已经替换了标题，不能把旧文件名写回去。
        if (!span?.isConnected) return;
        const distance = transform === "none" ? 0 : Math.abs(new DOMMatrix(transform).m41);
        if (distance < 1) {
          span.replaceWith(span.textContent);
          return;
        }
        const animation = span.animate([{ transform }, { transform: "translateX(0)" }], {
          duration: Math.min(460, 200 + distance * .85),
          easing: "cubic-bezier(.25,.65,.3,1)",
        });
        titleReturn = { span, animation };
        animation.onfinish = finishTitleReturn;
      }
      function stopTitleScroll() {
        finishTitleReturn();
        resetTitle(false);
      }
      function leaveTitle() { resetTitle(true); }
      function previewTitle(e) {
        if (e.pointerType === "touch" || e.buttons || dragActive) return;
        leaveTitle();
        const host = e.currentTarget;
        const title = host.id === "trackName" ? host : host.querySelector(".playlist-name");
        if (reduceTitleMotion.matches) {
          if (title.scrollWidth > title.clientWidth) {
            titleHint = title;
            title.title = title.textContent;
          }
          return;
        }
        titleTimer = setTimeout(() => {
          if (!host.isConnected || !host.matches(":hover") || dragActive || dragCandidate) return;
          finishTitleReturn();
          const distance = title.scrollWidth - title.clientWidth;
          if (distance <= 0) return;
          movingTitle = document.createElement("span");
          movingTitle.className = "scrolling-title";
          movingTitle.textContent = title.textContent;
          title.replaceChildren(movingTitle);
          // 匀速读到末尾，停留后原路返回。两端各停一秒。
          const travel = Math.max(700, distance / 36 * 1000);
          const end = `translateX(-${distance}px)`;
          const duration = travel + 1000;
          titleAnimation = movingTitle.animate([
            { transform: "translateX(0)" },
            { transform: "translateX(0)", offset: 500 / duration },
            { transform: end, offset: 1 - 500 / duration },
            { transform: end },
          ], { duration, iterationStart: 500 / duration, direction: "alternate", iterations: Infinity });
        }, 500);
      }
      $("#trackName").onpointerenter = previewTitle;
      $("#trackName").onpointerleave = leaveTitle;
      reduceTitleMotion.addEventListener("change", stopTitleScroll);
      window.addEventListener("resize", stopTitleScroll);
      function renderPlaylist() {
        stopTitleScroll();
        renderLibraryStatus();
        $("#previous").disabled =
          currentTrack < 0 || (currentTrack <= 0 && !listLoop);
        $("#next").disabled =
          currentTrack < 0 || (currentTrack >= tracks.length - 1 && !listLoop);
        if (!tracks.length) {
          $("#playlist").innerHTML =
            `<div class="playlist-empty">${tr(folderOK ? "playlistEmpty" : "playlistEmptyFiles")}</div>`;
          return;
        }
        $("#playlist").innerHTML = tracks
          .map(
            (t, i) =>
              `<button class="playlist-item${i === currentTrack ? " on" : ""}" data-i="${i}"><span class="track-index">${i === currentTrack && !audio.paused ? "▶" : String(i + 1).padStart(2, "0")}</span><span class="playlist-title"><span class="playlist-name">${esc(trackTitle(t))}</span><span class="playlist-meta">${esc(metaLine(t))}</span></span><span class="remove-track" data-remove="${i}" title="${tr("remove")}"><span aria-hidden="true">×</span></span></button>`,
          )
          .join("");
        requestAnimationFrame(syncPlaylistScrollbar);
        $("#playlist")
          .querySelectorAll(".playlist-item")
          .forEach((el) => {
            el.onpointerenter = previewTitle;
            el.onpointerleave = leaveTitle;
            el.onclick = (e) => {
              if (suppressPlaylistClick || dragActive || dragCandidate) {
                e.preventDefault();
                return;
              }
              let rem = e.target.closest("[data-remove]");
              if (rem) {
                e.stopPropagation();
                removeTrack(+rem.dataset.remove);
              } else selectTrack(+el.dataset.i, isPlaybackActive());
            };
            el.onpointerdown = (e) => {
              stopTitleScroll();
              if (e.button !== 0 || e.target.closest("[data-remove]")) return;
              dragCandidate = el;
              dragStartX = e.clientX;
              dragStartY = e.clientY;
              dragPointerId = e.pointerId;
            };
            el.onpointermove = (e) => {
              if (dragActive && e.pointerId === dragPointerId) {
                e.preventDefault();
                moveDragGhost(e.clientX, e.clientY);
                updateDrag(e.clientY);
                return;
              }
              if (!dragCandidate || e.pointerId !== dragPointerId) return;
              if (
                Math.hypot(e.clientX - dragStartX, e.clientY - dragStartY) > 6
              ) {
                e.preventDefault();
                beginPointerDrag(dragCandidate, e);
                moveDragGhost(e.clientX, e.clientY);
              }
            };
            el.onpointerup = (e) => {
              if (e.pointerId !== dragPointerId) return;
              if (dragActive) {
                e.preventDefault();
                finishPointerDrag(true);
              } else dragCandidate = null;
            };
            el.onpointercancel = (e) => {
              if (e.pointerId === dragPointerId) finishPointerDrag(false);
            };
          });
      }
      const playlistEl = $("#playlist"),
        playlistBar = $("#playlistScrollbar"),
        playlistThumb = $("#playlistScrollThumb");
      let playlistScrollTarget = 0,
        playlistScrollRAF = 0,
        scrollDrag = false,
        scrollStartY = 0,
        scrollStartTop = 0;
      function syncPlaylistScrollbar() {
        let max = playlistEl.scrollHeight - playlistEl.clientHeight;
        if (max <= 1) {
          playlistBar.classList.add("hidden");
          return;
        }
        playlistBar.classList.remove("hidden");
        let h = playlistBar.clientHeight,
          th = Math.max(
            28,
            (h * playlistEl.clientHeight) / playlistEl.scrollHeight,
          ),
          top = ((h - th) * playlistEl.scrollTop) / max;
        playlistThumb.style.height = th + "px";
        playlistThumb.style.transform = `translateY(${top}px)`;
      }
      function stopSmoothPlaylistScroll() {
        if (playlistScrollRAF) {
          cancelAnimationFrame(playlistScrollRAF);
          playlistScrollRAF = 0;
        }
        playlistScrollTarget = playlistEl.scrollTop;
      }
      function revealCurrentTrack() {
        if (!$("#playlistDrawer").classList.contains("on") || dragActive || scrollDrag) return;
        stopSmoothPlaylistScroll();
        const row = playlistEl.querySelector(".playlist-item.on");
        if (row) {
          const view = playlistEl.getBoundingClientRect(), item = row.getBoundingClientRect();
          if (item.top < view.top - .5 || item.bottom > view.bottom + .5) {
            playlistEl.scrollTop += (item.top + item.bottom - view.top - view.bottom) / 2;
            playlistScrollTarget = playlistEl.scrollTop;
          }
        }
        syncPlaylistScrollbar();
      }
      function smoothPlaylistScroll(delta) {
        if (scrollDrag) return;
        let max = Math.max(
          0,
          playlistEl.scrollHeight - playlistEl.clientHeight,
        );
        playlistScrollTarget = Math.max(
          0,
          Math.min(
            max,
            (playlistScrollRAF ? playlistScrollTarget : playlistEl.scrollTop) +
              delta,
          ),
        );
        if (playlistScrollRAF) return;
        const step = () => {
          if (scrollDrag) {
            playlistScrollRAF = 0;
            return;
          }
          const before = playlistEl.scrollTop, d = playlistScrollTarget - before;
          playlistEl.scrollTop = before + d * .22;
          // 浏览器可能将不足一个物理像素的步长取整为零。
          if (Math.abs(d) > .45 && playlistEl.scrollTop !== before) {
            syncPlaylistScrollbar();
            playlistScrollRAF = requestAnimationFrame(step);
          } else {
            playlistEl.scrollTop = playlistScrollTarget;
            syncPlaylistScrollbar();
            playlistScrollRAF = 0;
          }
        };
        playlistScrollRAF = requestAnimationFrame(step);
      }
      playlistEl.addEventListener(
        "scroll",
        () => {
          if (!playlistScrollRAF && !scrollDrag)
            playlistScrollTarget = playlistEl.scrollTop;
          syncPlaylistScrollbar();
        },
        { passive: true },
      );
      playlistEl.addEventListener(
        "wheel",
        (e) => {
          e.stopPropagation();
          e.preventDefault();
          smoothPlaylistScroll(e.deltaY);
        },
        { passive: false },
      );
      new ResizeObserver(syncPlaylistScrollbar).observe(playlistEl);
      playlistBar.addEventListener(
        "wheel",
        (e) => {
          e.stopPropagation();
          e.preventDefault();
          smoothPlaylistScroll(e.deltaY);
        },
        { passive: false },
      );
      playlistBar.onpointerdown = (e) => {
        if (e.pointerType === "touch") return;
        stopSmoothPlaylistScroll();
        scrollDrag = true;
        playlistBar.classList.add("active");
        playlistBar.setPointerCapture(e.pointerId);
        let tr = playlistThumb.getBoundingClientRect(),
          br = playlistBar.getBoundingClientRect();
        if (e.clientY < tr.top || e.clientY > tr.bottom) {
          let ratio = Math.max(
            0,
            Math.min(
              1,
              (e.clientY - br.top - tr.height / 2) / (br.height - tr.height),
            ),
          );
          playlistEl.scrollTop =
            ratio * (playlistEl.scrollHeight - playlistEl.clientHeight);
          syncPlaylistScrollbar();
        }
        scrollStartY = e.clientY;
        scrollStartTop = playlistEl.scrollTop;
        e.preventDefault();
      };
      playlistBar.onpointermove = (e) => {
        if (!scrollDrag) return;
        e.preventDefault();
        cx = e.clientX;
        cy = e.clientY;
        if (!cursorRAF) cursorRAF = requestAnimationFrame(moveCursor);
        let br = playlistBar.getBoundingClientRect(),
          th = playlistThumb.offsetHeight,
          range = Math.max(1, br.height - th),
          max = playlistEl.scrollHeight - playlistEl.clientHeight;
        playlistEl.scrollTop = Math.max(
          0,
          Math.min(
            max,
            scrollStartTop + ((e.clientY - scrollStartY) * max) / range,
          ),
        );
        playlistScrollTarget = playlistEl.scrollTop;
        syncPlaylistScrollbar();
      };
      function endPlaylistScroll(e) {
        if (!scrollDrag) return;
        scrollDrag = false;
        playlistScrollTarget = playlistEl.scrollTop;
        playlistBar.classList.remove("active");
        try {
          e && playlistBar.releasePointerCapture(e.pointerId);
        } catch (_) {}
      }
      playlistBar.onpointerup = endPlaylistScroll;
      playlistBar.onpointercancel = endPlaylistScroll;
      requestAnimationFrame(syncPlaylistScrollbar);
      function removeTrack(i) {
        if (!gapSwitching) clearGapless();
        let was = i === currentTrack,
          wasBefore = i < currentTrack;
        let gone = tracks[i];
        tracks.splice(i, 1);
        cancelAnalysis(gone);
        pendingResults.delete(gone);
        // 删曲目顺手清掉它的歌词存档；同一文件还有别的条目在用就保留
        if (window.Lyrics) Lyrics.dropTrack(gone);
        if (!tracks.length) {
          audio.pause();
          audio.removeAttribute("src");
          if (audioURL) URL.revokeObjectURL(audioURL);
          audioURL = null;
          currentTrack = -1;
          $("#trackName").textContent = tr("waiting");
          $("#trackInfo").textContent = tr("localFile");
          $("#play").disabled = true;
          $("#empty").classList.remove("hidden");
          document.querySelector(".visual").classList.remove("ready");
          visualFade = 0;
          visualProgress = 0;
          ribbonEraseActive = false;
          stopVisualization();
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          resetVisualizerSamples();
          // 列表空了就没有“当前曲目”，歌词也要跟着清掉
          if (window.Lyrics) Lyrics.onTrackChange(null);
        } else if (was) selectTrack(Math.min(i, tracks.length - 1));
        else if (wasBefore) currentTrack--;
        renderPlaylist();
        saveLibrary();
        saveState();
      }
      async function selectTrack(index, autoplay = false, gapInternal = false) {
        if (index < 0 || index >= tracks.length) return;
        if (!gapInternal) clearGapless();
        trackTransition = 1;
        analysisToken++;
        audio.pause();
        currentTrack = index;
        saveState();
        const t = tracks[index], file = t.file;
        const selectionToken = analysisToken;
        const stillSelected = () =>
          tracks[currentTrack] === t && analysisToken === selectionToken;
        if (window.Lyrics) Lyrics.onTrackChange(t);
        if (audioURL) URL.revokeObjectURL(audioURL);
        audioURL = URL.createObjectURL(file);
        audio.src = audioURL;
        audio.load();
        $("#trackName").textContent = trackTitle(t);
        $("#trackInfo").textContent = metaLine(t);
        $("#empty").classList.add("hidden");
        $("#seek").value = 0;
        updateDarkRangeFill($("#seek"));
        setIcon($("#play"), "i-play");
        resetVisualizerSamples();
        progressWipeFrom = Math.max(
          visualProgress,
          isFinite(audio.duration) && audio.duration > 0
            ? audio.currentTime / audio.duration
            : 0,
        );
        progressWipe = progressWipeFrom > 0.001 ? 0 : 1;
        progressWipeStart = progressWipe < 1 ? performance.now() : 0;
        ribbonEraseActive = false;
        ribbonEraseFrom = 0;
        visualProgress = 0;
        if (!initialRevealDone) {
          visualFade = 0;
          waveformFade = 0;
          waveformStarted = false;
        } else {
          visualFade = 1;
          waveformFade = 1;
          waveformStarted = true;
        }
        document.querySelector(".visual").classList.add("ready");
        draw();
        renderPlaylist();
        if (!t.maxHz) {
          $("#play").disabled = true;
          await t.analysisPromise;
          if (!stillSelected()) return;
        }
        lockedMaxHz = t.maxHz || 16000;
        $("#play").disabled = false;
        if (autoplay) playCurrent();
      }
      async function playCurrent() {
        if (!audio.src) return;
        initAudioGraph();
        if (audioCtx && audioCtx.state === "suspended") await audioCtx.resume();
        if (gaplessMainGain && !gapSwitching)
          gaplessMainGain.gain.setValueAtTime(1, audioCtx.currentTime);
        try {
          await audio.play();
        } catch (e) {
          toast(tr("cantPlay"));
        }
      }
      let gapNext = null,
        gapTrack = null,
        gapURL = null,
        gapSource = null,
        gapGain = null,
        gapPreGain = null,
        gapFilters = [],
        gapSwitching = false,
        gapHandoff = false,
        gapWatchRAF = 0;
      const GAP_PRELOAD = 4,
        GAP_LEAD = 0.012,
        CLICK_FADE = 0.004,
        HANDOFF_FADE = 0.08;
      function nextIndexForGap() {
        if (audio.loop) return -1;
        if (currentTrack < tracks.length - 1) return currentTrack + 1;
        if (listLoop && tracks.length) return 0;
        return -1;
      }
      function stopGapWatch() {
        cancelAnimationFrame(gapWatchRAF);
        gapWatchRAF = 0;
      }
      function clearGapless() {
        stopGapWatch();
        try {
          gapNext && gapNext.pause();
        } catch (_) {}
        try {
          gapSource && gapSource.disconnect();
        } catch (_) {}
        try {
          gapGain && gapGain.disconnect();
        } catch (_) {}
        try {
          gapPreGain && gapPreGain.disconnect();
        } catch (_) {}
        gapFilters.forEach((f) => {
          try {
            f.disconnect();
          } catch (_) {}
        });
        if (gapURL) URL.revokeObjectURL(gapURL);
        gapNext = null;
        gapTrack = null;
        gapURL = null;
        gapSource = null;
        gapGain = null;
        gapPreGain = null;
        gapFilters = [];
        gapSwitching = false;
        gapHandoff = false;
        if (gaplessMainGain && audioCtx) {
          let t = audioCtx.currentTime;
          gaplessMainGain.gain.cancelScheduledValues(t);
          gaplessMainGain.gain.setValueAtTime(1, t);
        }
      }
      function watchGapBoundary() {
        if (gapWatchRAF || gapSwitching || gapHandoff) return;
        const tick = () => {
          gapWatchRAF = 0;
          if (
            !gapNext ||
            audio.paused ||
            gapSwitching ||
            gapHandoff ||
            !isFinite(audio.duration)
          )
            return;
          let ni = nextIndexForGap();
          if (ni < 0 || gapTrack !== tracks[ni]) return;
          let rem = audio.duration - audio.currentTime;
          if (rem <= GAP_LEAD && gapNext.readyState >= 2) {
            startGapless();
            return;
          }
          gapWatchRAF = requestAnimationFrame(tick);
        };
        gapWatchRAF = requestAnimationFrame(tick);
      }
      function prepareGapless() {
        let ni = nextIndexForGap();
        if (ni < 0 || !tracks[ni] || !audioCtx || !outputGain) return;
        if (gapNext && gapTrack === tracks[ni]) {
          watchGapBoundary();
          return;
        }
        clearGapless();
        gapTrack = tracks[ni];
        gapNext = new Audio();
        gapNext.preload = "auto";
        gapNext.volume = 1;
        gapURL = URL.createObjectURL(tracks[ni].file);
        gapNext.src = gapURL;
        gapSource = audioCtx.createMediaElementSource(gapNext);
        let freqs = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000],
          node = gapSource;
        gapFilters = freqs.map((f, i) => {
          let q = audioCtx.createBiquadFilter();
          q.type =
            i === 0
              ? "lowshelf"
              : i === freqs.length - 1
                ? "highshelf"
                : "peaking";
          q.frequency.value = f;
          if (q.type === "peaking") q.Q.value = 1.15;
          q.gain.value = eqEnabled
            ? +document.querySelector(`[data-eq="${i}"]`).value
            : 0;
          node.connect(q);
          node = q;
          return q;
        });
        gapPreGain = audioCtx.createGain();
        gapPreGain.gain.value = Math.pow(10, preampDb / 20);
        gapGain = audioCtx.createGain();
        gapGain.gain.value = 0;
        node.connect(gapPreGain);
        gapPreGain.connect(gapGain);
        gapGain.connect(analyser);
        gapNext.addEventListener("canplay", watchGapBoundary, { once: true });
        gapNext.load();
        watchGapBoundary();
      }
      async function startGapless() {
        if (!gapNext || gapSwitching) return;
        gapSwitching = true;
        stopGapWatch();
        let t = audioCtx.currentTime;
        if (gapGain) {
          gapGain.gain.cancelScheduledValues(t);
          gapGain.gain.setValueAtTime(1, t);
        }
        try {
          await gapNext.play();
        } catch (_) {
          clearGapless();
          return;
        }
        t = audioCtx.currentTime;
        if (gaplessMainGain && !audio.ended) {
          gaplessMainGain.gain.cancelScheduledValues(t);
          gaplessMainGain.gain.setValueAtTime(1, t);
          gaplessMainGain.gain.linearRampToValueAtTime(0.001, t + CLICK_FADE);
        }
        setTimeout(handoffGapless, 120);
      }
      function handoffGapless() {
        if (!gapNext || !gapTrack || gapHandoff) return;
        let ni = tracks.indexOf(gapTrack);
        if (ni < 0) {
          clearGapless();
          return;
        }
        gapHandoff = true;
        const bridge = gapNext,
          bridgeGain = gapGain;
        audio.addEventListener(
          "canplay",
          async () => {
            if (!gapHandoff || !bridge) return;
            let pos = bridge.currentTime;
            try {
              if (isFinite(audio.duration))
                audio.currentTime = Math.min(
                  pos,
                  Math.max(0, audio.duration - 0.05),
                );
              else audio.currentTime = pos;
            } catch (_) {}
            let t = audioCtx.currentTime;
            if (gaplessMainGain) {
              gaplessMainGain.gain.cancelScheduledValues(t);
              gaplessMainGain.gain.setValueAtTime(0.001, t);
            }
            try {
              await audio.play();
            } catch (_) {}
            t = audioCtx.currentTime;
            if (gaplessMainGain)
              gaplessMainGain.gain.linearRampToValueAtTime(1, t + HANDOFF_FADE);
            if (bridgeGain) {
              bridgeGain.gain.cancelScheduledValues(t);
              bridgeGain.gain.setValueAtTime(1, t);
              bridgeGain.gain.linearRampToValueAtTime(0.001, t + HANDOFF_FADE);
            }
            setTimeout(clearGapless, HANDOFF_FADE * 1000 + 35);
          },
          { once: true },
        );
        selectTrack(ni, false, true);
      }
      function tryGapless() {
        if (
          gapSwitching ||
          gapHandoff ||
          audio.paused ||
          !isFinite(audio.duration)
        )
          return;
        let ni = nextIndexForGap();
        if (ni < 0) return;
        let rem = audio.duration - audio.currentTime;
        if (rem < GAP_PRELOAD) prepareGapless();
      }
      $("#langBtn").onclick = () => {
        lang = lang === "zh" ? "en" : "zh";
        applyLanguage();
      };
      $("#addTracks").onclick = () => $("#audioInput").click();
      $("#audioInput").onchange = (e) => {
        addFiles(e.target.files);
        e.target.value = "";
      };
      const folderInput = $("#folderInput");
      const folderBtn = $("#addFolder");
      // 不支持 webkitdirectory 的浏览器直接不显示入口，避免点了没反应
      const folderOK = !!folderInput && "webkitdirectory" in folderInput;
      if (folderBtn) {
        if (folderOK) {
          folderBtn.hidden = false;
          folderBtn.onclick = () => folderInput.click();
        } else {
          folderBtn.hidden = true;
          folderBtn.onclick = () => toast(tr("folderUnsupported"));
        }
      }
      if (folderInput && folderOK) {
        folderInput.onchange = (e) => {
          importFolder(e.target.files);
          e.target.value = "";
        };
      }
