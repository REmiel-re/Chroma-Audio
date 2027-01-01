      const cursorEl = $("#neonCursor");
      let cursorIdleTimer,
        cx = -80,
        cy = -80,
        cursorRAF = 0;
      function moveCursor() {
        cursorRAF = 0;
        cursorEl.style.setProperty("--cx", cx + "px");
        cursorEl.style.setProperty("--cy", cy + "px");
      }
      document.addEventListener(
        "pointermove",
        (e) => {
          if (e.pointerType === "touch") return;
          cx = e.clientX;
          cy = e.clientY;
          if (!cursorRAF) cursorRAF = requestAnimationFrame(moveCursor);
          cursorEl.classList.add("visible");
          clearTimeout(cursorIdleTimer);
          if (document.fullscreenElement)
            cursorIdleTimer = setTimeout(
              () => cursorEl.classList.remove("visible"),
              2500,
            );
        },
        { passive: true },
      );
      document.addEventListener("pointerleave", () =>
        cursorEl.classList.remove("visible"),
      );
      document.addEventListener("pointerdown", (e) => {
        if (e.pointerType !== "touch") cursorEl.classList.add("active");
      });
      document.addEventListener("pointerup", () =>
        cursorEl.classList.remove("active"),
      );
      window.addEventListener("blur", () => {
        cursorEl.classList.remove("visible");
        visualizer.clearParticles();
        visualHost.invalidate();
      });
      document.addEventListener("visibilitychange", () => {
        visualizer.clearParticles();
        visualHost.invalidate();
        if (!document.hidden) visualHost.resize();
      });
      const pageBar = $("#pageScrollbar"),
        pageThumb = $("#pageScrollThumb");
      let pageBarTimer,
        pageScrollDrag = false,
        pageBarHover = false,
        pageStartY = 0,
        pageStartTop = 0;
      function syncPageScrollbar(show = false) {
        let root = document.documentElement,
          max = root.scrollHeight - innerHeight;
        if (max <= 1) {
          pageBar.classList.add("hidden");
          return;
        }
        pageBar.classList.remove("hidden");
        let h = pageBar.clientHeight,
          th = Math.max(32, (h * innerHeight) / root.scrollHeight),
          top = ((h - th) * scrollY) / max;
        pageThumb.style.height = th + "px";
        pageThumb.style.transform = `translateY(${top}px)`;
        if (show) {
          pageBar.classList.add("visible");
          clearTimeout(pageBarTimer);
          pageBarTimer = setTimeout(() => {
            if (!pageScrollDrag && !pageBarHover)
              pageBar.classList.remove("visible");
          }, 700);
        }
      }
      addEventListener("scroll", () => syncPageScrollbar(true), {
        passive: true,
      });
      addEventListener("resize", () => syncPageScrollbar(), { passive: true });
      new ResizeObserver(() => syncPageScrollbar()).observe(document.body);
      pageBar.onpointerenter = () => {
        pageBarHover = true;
        clearTimeout(pageBarTimer);
        pageBar.classList.add("visible");
      };
      pageBar.onpointerleave = () => {
        pageBarHover = false;
        if (!pageScrollDrag) {
          clearTimeout(pageBarTimer);
          pageBarTimer = setTimeout(
            () => pageBar.classList.remove("visible"),
            700,
          );
        }
      };
      pageBar.onpointerdown = (e) => {
        if (e.pointerType === "touch") return;
        pageScrollDrag = true;
        pageBar.classList.add("active");
        pageBar.setPointerCapture(e.pointerId);
        let tr = pageThumb.getBoundingClientRect(),
          br = pageBar.getBoundingClientRect();
        if (e.clientY < tr.top || e.clientY > tr.bottom) {
          let ratio = Math.max(
            0,
            Math.min(
              1,
              (e.clientY - br.top - tr.height / 2) / (br.height - tr.height),
            ),
          );
          scrollTo(
            0,
            ratio * (document.documentElement.scrollHeight - innerHeight),
          );
          syncPageScrollbar();
        }
        pageStartY = e.clientY;
        pageStartTop = scrollY;
        e.preventDefault();
      };
      pageBar.onpointermove = (e) => {
        if (!pageScrollDrag) return;
        cx = e.clientX;
        cy = e.clientY;
        if (!cursorRAF) cursorRAF = requestAnimationFrame(moveCursor);
        let br = pageBar.getBoundingClientRect(),
          th = pageThumb.offsetHeight,
          range = Math.max(1, br.height - th),
          max = document.documentElement.scrollHeight - innerHeight;
        scrollTo(0, pageStartTop + ((e.clientY - pageStartY) * max) / range);
      };
      function endPageScroll() {
        pageScrollDrag = false;
        pageBar.classList.remove("active");
        syncPageScrollbar(true);
      }
      pageBar.onpointerup = endPageScroll;
      pageBar.onpointercancel = endPageScroll;
      requestAnimationFrame(() => syncPageScrollbar());
      const visualEl = document.querySelector(".visual");
      $("#fullscreenBtn").onclick = async () => {
        try {
          if (!document.fullscreenElement) await visualEl.requestFullscreen();
          else await document.exitFullscreen();
        } catch (e) {
          toast(tr("fsFail"));
        }
      };
      document.addEventListener("fullscreenchange", () => {
        setIcon(
          $("#fullscreenBtn"),
          document.fullscreenElement ? "i-fullscreen-exit" : "i-fullscreen",
        );
        (document.fullscreenElement || document.body).appendChild(cursorEl);
        clearTimeout(cursorIdleTimer);
        if (document.fullscreenElement)
          cursorIdleTimer = setTimeout(
            () => cursorEl.classList.remove("visible"),
            2500,
          );
        visualHost.resize();
      });
      let dragDepth = 0;
      function internalPlaylistDrag(e) {
        return playlistSorting || e.target.closest?.("#playlistDrawer");
      }
      document.addEventListener("dragenter", (e) => {
        if (internalPlaylistDrag(e)) return;
        e.preventDefault();
        dragDepth++;
        $("#player").classList.add("drop-active");
      });
      document.addEventListener("dragover", (e) => {
        if (internalPlaylistDrag(e)) return;
        e.preventDefault();
      });
      document.addEventListener("dragleave", (e) => {
        if (internalPlaylistDrag(e)) return;
        if (--dragDepth <= 0) {
          dragDepth = 0;
          $("#player").classList.remove("drop-active");
        }
      });
      document.addEventListener("drop", (e) => {
        if (internalPlaylistDrag(e)) {
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        dragDepth = 0;
        $("#player").classList.remove("drop-active");
        const fs = [...e.dataTransfer.files],
          f = fs[0];
        if (!fs.length) return;
        if (fs.length === 1 && f && f.type.startsWith("image/")) loadImage(f);
        else addFiles(fs);
      });
      let lockY = 0,
        openPanel = null;
      function lockPage() {
        if (document.body.classList.contains("page-locked")) return;
        lockY = scrollY;
        document.body.classList.add("page-locked");
        document.body.style.top = -lockY + "px";
      }
      function unlockPage() {
        if (!document.body.classList.contains("page-locked")) return;
        document.body.classList.remove("page-locked");
        document.body.style.top = "";
        scrollTo(0, lockY);
      }
      function setPanel(id, on) {
        let d = $(id);
        const playlist = id === "#playlistDrawer";
        const trigger = playlist ? "#playlistBtn" : "#settingsBtn";
        const focus = playlist ? "#closePlaylist" : "#closeDrawer";
        if (on) {
          if (openPanel && openPanel !== id) setPanel(openPanel, false);
          openPanel = id;
          lockPage();
          d.inert = false;
          d.setAttribute("aria-hidden", "false");
          d.classList.add("on");
          $("#mask").classList.add("on");
          requestAnimationFrame(() => {
            if (openPanel === id) $(focus).focus({ preventScroll: true });
          });
        } else {
          if (playlist) {
            stopTitleScroll();
            stopSmoothPlaylistScroll();
          }
          if (d.contains(document.activeElement))
            $(trigger).focus({ preventScroll: true });
          d.classList.remove("on");
          d.inert = true;
          d.setAttribute("aria-hidden", "true");
          if (openPanel === id) openPanel = null;
          if (!openPanel) {
            $("#mask").classList.remove("on");
            unlockPage();
          }
        }
      }
      function drawer(on) {
        setPanel("#drawer", on);
      }
      function playlistDrawer(on) {
        setPanel("#playlistDrawer", on);
        if (on) pageReady.then(() => requestAnimationFrame(revealCurrentTrack));
      }
      $("#settingsBtn").onclick = () => drawer(true);
      $("#closeDrawer").onclick = () => drawer(false);
      $("#playlistBtn").onclick = () => playlistDrawer(true);
      $("#closePlaylist").onclick = () => playlistDrawer(false);
      $("#mask").onclick = () => {
        if (openPanel) setPanel(openPanel, false);
      };
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && openPanel) {
          setPanel(openPanel, false);
          return;
        }
        if (
          e.code === "Space" &&
          !/INPUT|SELECT|BUTTON/.test(document.activeElement.tagName)
        ) {
          e.preventDefault();
          $("#play").click();
        }
      });
      $("#drawer").addEventListener("wheel", (e) => e.stopPropagation(), {
        passive: true,
      });
      $("#bgPick").onclick = () => $("#imageInput").click();
      $("#imageInput").onchange = (e) => {
        loadImage(e.target.files[0]);
        e.target.value = "";
      };
