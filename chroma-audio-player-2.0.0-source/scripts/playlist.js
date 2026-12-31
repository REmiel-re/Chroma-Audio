      function isAudio(file) {
        return (
          file &&
          (file.type.startsWith("audio/") ||
            /\.(mp3|wav|flac|aac|m4a|ogg|oga|opus|webm|aiff?|caf)$/i.test(
              file.name,
            ))
        );
      }
      // Directory names are exact. Only the filename stem is case insensitive.
      function stemOf(name) {
        return name.replace(/\.[^.]+$/, "").normalize("NFC").toLowerCase();
      }
      function addFiles(files, folder = false) {
        const incoming = [...files];
        if (!incoming.length) return;
        if (restoring) {
          pageReady.then(() => addFiles(incoming, folder));
          return;
        }
        const valid = [], counts = new Map(), lyrics = new Map();
        for (const file of incoming) {
          const rel = folder ? file.webkitRelativePath || file.name : file.name;
          const key = rel.slice(0, rel.lastIndexOf("/") + 1) + "\0" + stemOf(file.name);
          if (Lyrics.isLyricsFile(file)) {
            const list = lyrics.get(key) || [];
            list.push(file);
            lyrics.set(key, list);
          } else if (isAudio(file)) {
            valid.push({ file, key, rel });
            counts.set(key, (counts.get(key) || 0) + 1);
          }
        }
        if (!valid.length) {
          if (!folder && Lyrics.acceptDropped(incoming)) return;
          toast(tr("noAudioFound"));
          return;
        }
        const batchId = folder ? newTrackId() : "";
        const firstNew = tracks.length;
        let paired = 0, ambiguous = 0;
        for (const {file, key, rel} of valid) {
          const pending = folder ? [] : Lyrics.takePending(file.name);
          const candidates = lyrics.get(key) || pending;
          const preferred = candidates.filter(f => /\.lrc$/i.test(f.name));
          const list = preferred.length ? preferred : candidates;
          const conflict = list.length > 0 && (list.length > 1 || counts.get(key) > 1);
          const lrcFile = conflict ? null : list[0] || null;
          if (conflict) ambiguous++;
          if (lrcFile) paired++;
          tracks.push({
            file, maxHz: null, meta: null, analyzing: false, id: newTrackId(),
            origin: folder ? "folder" : "file", relPath: folder ? rel : "",
            batchId, lrcFile, noLyrics: false,
          });
        }
        shuffleOrder.added();
        renderPlaylist();
        queueAnalysis(tracks.slice(firstNew));
        if (currentTrack < 0) selectTrack(firstNew);
        saveLibrary();
        const messages = [tr("added", valid.length)];
        if (paired) messages.push(tr("pairedFiles", paired));
        if (ambiguous) messages.push(tr("lyricsAmbiguous", ambiguous));
        toast(messages.join(" · "));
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
      function renderSongInfo(t) {
        const title=t ? trackTitle(t) : tr("waiting");
        const info=t ? metaLine(t) : tr("localFile");
        const artist=t?.meta?.artist;
        $("#trackName").textContent = $("#lyricsSong").textContent = title;
        // The fullscreen caption intentionally omits album and track number.
        const dockSong = $("#dockSong");
        const credit = artist?.trim() || "";
        $("#dockTitle").textContent = t ? title : "";
        $("#dockArtist").textContent = credit;
        dockSong.hidden = !t;
        dockSong.title = t ? [title,credit].filter(Boolean).join(" · ") : "";
        const line=$("#trackInfo");
        line.title = info;
        if (artist) {
          const strong=document.createElement("strong");
          strong.textContent=artist;
          line.replaceChildren(strong,info.slice(String(artist).length));
        } else line.textContent=info;
        $("#lyricsArtist").textContent=t ? info : "";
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
        $("#previous").disabled = previousTrackIndex() < 0;
        $("#next").disabled = nextTrackIndex() < 0;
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
        shuffleOrder.removed(gone);
        cancelAnalysis(gone);
        pendingResults.delete(gone);
        // 删曲目顺手清掉它的歌词存档；同一文件还有别的条目在用就保留
        if (window.Lyrics) Lyrics.dropTrack(gone);
        if (!tracks.length) {
          if (gapSwitching) clearGapless();
          audio.pause();
          audio.removeAttribute("src");
          if (audioURL) URL.revokeObjectURL(audioURL);
          audioURL = null;
          currentTrack = -1;
          renderSongInfo(null);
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
      async function selectTrack(index, autoplay = false, gapInternal = false, direction = "pick") {
        if (index < 0 || index >= tracks.length) return;
        if (!gapInternal) clearGapless();
        trackTransition = 1;
        analysisToken++;
        audio.pause();
        if (playbackOrder === "shuffle") shuffleOrder.visit(tracks[index], gapInternal ? "next" : direction);
        currentTrack = index;
        saveState();
        const t = tracks[index], file = t.file;
        const selectionToken = analysisToken;
        const stillSelected = () =>
          tracks[currentTrack] === t && analysisToken === selectionToken;
        if (audioURL) URL.revokeObjectURL(audioURL);
        audioURL = URL.createObjectURL(file);
        resetSpatial();
        audio.src = audioURL;
        audio.load();
        // 缓存歌词会同步读取 currentTime，等新音源重置播放位置后再定位。
        if (window.Lyrics) Lyrics.onTrackChange(t);
        renderSongInfo(t);
        $("#empty").classList.add("hidden");
        $("#seek").value = 0;
        updateDarkRangeFill($("#seek"));
        setIcon($("#play"), gapInternal ? "i-pause" : "i-play");
        setAttr("#play", "aria-label", gapInternal ? "pause" : "play");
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
        const requestedSource = audio.src;
        initAudioGraph();
        if (audioCtx && audioCtx.state === "suspended") await audioCtx.resume();
        if (audioCtx && spatialPreset !== "off") await ensureSpatial();
        if (audio.src !== requestedSource) return;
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
        gapSwitching = false,
        gapHandoff = false,
        gapWatchRAF = 0;
      const GAP_PRELOAD = 4,
        GAP_LEAD = 0.012,
        CLICK_FADE = 0.004,
        HANDOFF_FADE = 0.08;
      function nextIndexForGap() {
        return audio.loop ? -1 : nextTrackIndex();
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
        if (gapURL) URL.revokeObjectURL(gapURL);
        gapNext = null;
        gapTrack = null;
        gapURL = null;
        gapSource = null;
        gapGain = null;
        gapSwitching = false;
        gapHandoff = false;
        if (gaplessMainGain && audioCtx) {
          let t = audioCtx.currentTime;
          gaplessMainGain.gain.cancelScheduledValues(t);
          gaplessMainGain.gain.setValueAtTime(1, t);
        }
      }
      // 过渡期可能只有预载音源在播放。先取消交接，再停在已听到的新曲位置。
      function pauseGapless() {
        const next = tracks.indexOf(gapTrack);
        const transferred = gapHandoff;
        const position = gapNext?.currentTime || 0;
        clearGapless();
        audio.pause();
        if (!transferred && next >= 0) selectTrack(next, false, false, "next");
        if (next >= 0 && position > 0) audio.currentTime = position;
        setIcon($("#play"), "i-play");
        setAttr("#play", "aria-label", "play");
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
        gapGain = audioCtx.createGain();
        gapGain.gain.value = 0;
        gapSource.connect(gapGain).connect(spatialInput);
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
        const bridge = gapNext;
        try {
          await bridge.play();
        } catch (_) {
          if (bridge === gapNext) clearGapless();
          return;
        }
        if (bridge !== gapNext) return;
        t = audioCtx.currentTime;
        if (gaplessMainGain && !audio.ended) {
          gaplessMainGain.gain.cancelScheduledValues(t);
          gaplessMainGain.gain.setValueAtTime(1, t);
          gaplessMainGain.gain.linearRampToValueAtTime(0.001, t + CLICK_FADE);
        }
        setTimeout(() => { if (bridge === gapNext) handoffGapless(); }, 120);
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
            if (!gapHandoff || bridge !== gapNext) return;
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
            if (bridge !== gapNext) return;
            t = audioCtx.currentTime;
            if (gaplessMainGain)
              gaplessMainGain.gain.linearRampToValueAtTime(1, t + HANDOFF_FADE);
            if (bridgeGain) {
              bridgeGain.gain.cancelScheduledValues(t);
              bridgeGain.gain.setValueAtTime(1, t);
              bridgeGain.gain.linearRampToValueAtTime(0.001, t + HANDOFF_FADE);
            }
            setTimeout(() => { if (bridge === gapNext) clearGapless(); }, HANDOFF_FADE * 1000 + 35);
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
          addFiles(e.target.files, true);
          e.target.value = "";
        };
      }
