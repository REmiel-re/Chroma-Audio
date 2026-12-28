      let visualCollapseToken = 0, visualCollapseTimer = 0,
        visualCollapseEnd = null;
      function updateVisualControls() {
        const player = $("#player"), toggle = $("#visualToggle");
        if (!player || !toggle) return;
        player.classList.toggle("visual-collapsed", !visualEnabled);
        toggle.classList.toggle("on", visualEnabled);
        toggle.setAttribute("aria-checked", String(visualEnabled));
        $("#modeRing").classList.toggle("on", visualMode === "ring");
        $("#modeRibbon").classList.toggle("on", visualMode === "ribbon");
        $("#modeRing").setAttribute("aria-pressed", String(visualMode === "ring"));
        $("#modeRibbon").setAttribute("aria-pressed", String(visualMode === "ribbon"));
        $("#fullscreenBtn").disabled = !visualEnabled;
        for (const [button, on] of [
          [$("#parallaxToggle"), parallaxEnabled],
          [$("#idleMotionToggle"), idleMotionEnabled],
        ]) {
          button.classList.toggle("on", on);
          button.setAttribute("aria-checked", String(on));
        }
        $("#idleMotionToggle").disabled = !parallaxEnabled;
        $(".idle-motion-row").classList.toggle("disabled", !parallaxEnabled);
      }
      function setVisualizationEnabled(enabled) {
        const next = !!enabled;
        if (next === visualEnabled) return;
        const token = ++visualCollapseToken,
          visual = document.querySelector(".visual"),
          canvasEl = $("#canvas"),
          targetHeight = Math.max(240, Math.min(540, innerHeight * 0.5));
        clearTimeout(visualCollapseTimer);
        if (visualCollapseEnd) visual.removeEventListener("transitionend", visualCollapseEnd);
        visualTransitioning = true;
        visualEnabled = next;
        visual.classList.add("visual-toggle-animating");
        canvasEl.style.height = targetHeight + "px";
        if (next) {
          // Same sequence as the 1.3.0 abandoned prototype: establish 0 first,
          // remove collapsed state, then assign a numeric target on the next frame.
          visual.style.height = "0px";
          updateVisualControls();
          resizeDirty = true;
          startVisualization();
          requestAnimationFrame(() => {
            if (token === visualCollapseToken) visual.style.height = targetHeight + "px";
          });
        } else {
          visual.style.height = visual.getBoundingClientRect().height + "px";
          updateVisualControls();
          // visualTransitioning keeps the existing RAF alive until height reaches zero.
          requestAnimationFrame(() => {
            if (token === visualCollapseToken) visual.style.height = "0px";
          });
        }
        const finish = (event) => {
          if (event && (event.target !== visual || event.propertyName !== "height")) return;
          if (token !== visualCollapseToken) return;
          clearTimeout(visualCollapseTimer);
          visual.removeEventListener("transitionend", finish);
          visualCollapseEnd = null;
          visualTransitioning = false;
          visual.classList.remove("visual-toggle-animating");
          if (visualEnabled) {
            visual.style.removeProperty("height");
            canvasEl.style.removeProperty("height");
            resizeDirty = true;
            startVisualization();
          } else {
            visual.style.removeProperty("height");
            canvasEl.style.removeProperty("height");
            stopVisualization();
          }
        };
        visualCollapseEnd = finish;
        visual.addEventListener("transitionend", finish);
        visualCollapseTimer = setTimeout(() => finish(), 560);
        saveState();
      }
      $("#visualToggle").onclick = () => setVisualizationEnabled(!visualEnabled);
      $("#parallaxToggle").onclick = () => {
        parallaxEnabled = !parallaxEnabled;
        updateVisualControls();
        saveState();
      };
      $("#idleMotionToggle").onclick = () => {
        idleMotionEnabled = !idleMotionEnabled;
        updateVisualControls();
        saveState();
      };
      document.querySelectorAll("[data-visual-mode]").forEach((button) => {
        button.onclick = () => {
          const mode = button.dataset.visualMode;
          if (mode === visualMode) return;
          visualMode = mode; resetVisualizerSamples();
          if (mode === "ring") {
            waveformStarted = true; waveformFade = 1;
          } else if (!ribbonRevealPlayed) {
            ribbonRevealPlayed = true;
            ribbonReveal = 0; ribbonRevealActive = true;
          } else {
            ribbonReveal = 1; ribbonRevealActive = false;
          }
          updateVisualControls(); startVisualization(); saveState();
        };
      });
      updateVisualControls();

      // Fade the motion amplitude in and out so neither end jumps between the
      // static preview and an arbitrary point in the animation cycle.
      function initModePreviewMotion() {
        if (!window.matchMedia) return;
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)"),
          hoverDevice = window.matchMedia("(hover: hover) and (pointer: fine)"),
          drawer = $("#drawer"),
          previews = [];

        document.querySelectorAll(".visual-mode-option").forEach((button) => {
          const ring = button.querySelector(".preview-ring-pulse"),
            bars = [...button.querySelectorAll(".preview-bar")],
            offsets = bars.map((bar) =>
              parseFloat(bar.style.getPropertyValue("--bar-delay")) || 0,
            );
          let hovering = false, keyboardFocus = false,
            strength = 0, elapsed = 0, previous = 0, frame = 0;

          function wantsMotion() {
            return !reduced.matches && !document.hidden &&
              drawer.classList.contains("on") &&
              ((hoverDevice.matches && hovering) || keyboardFocus);
          }
          function reset() {
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
            previous = 0;
            strength = 0;
            if (ring) ring.style.removeProperty("transform");
            bars.forEach((bar) => bar.style.removeProperty("transform"));
          }
          function step(now) {
            frame = 0;
            const delta = previous ? Math.min(50, now - previous) : 0;
            previous = now;
            const target = wantsMotion() ? 1 : 0;
            strength = target
              ? Math.min(1, strength + delta / 300)
              : Math.max(0, strength - delta / 320);
            if (!target && strength === 0) {
              reset();
              return;
            }
            elapsed += delta;
            const amount = strength * strength * (3 - 2 * strength);
            if (ring) {
              const scale = 1 + amount * (0.01 + 0.03 * Math.sin(elapsed * 2 * Math.PI / 2200));
              ring.style.transform = `scale(${scale})`;
            }
            bars.forEach((bar, i) => {
              const phase = (elapsed / 1300 + offsets[i] / 1.3) * 2 * Math.PI;
              const scale = 1 + amount * (-0.135 + 0.185 * Math.sin(phase));
              bar.style.transform = `scaleY(${scale})`;
            });
            frame = requestAnimationFrame(step);
          }
          function wake() {
            if (!frame && wantsMotion()) {
              previous = 0;
              frame = requestAnimationFrame(step);
            }
          }
          button.addEventListener("pointerenter", (event) => {
            if (event.pointerType === "touch") return;
            hovering = true;
            wake();
          });
          button.addEventListener("pointermove", (event) => {
            if (event.pointerType === "touch" || hovering) return;
            hovering = true;
            wake();
          });
          button.addEventListener("pointerleave", () => { hovering = false; });
          button.addEventListener("focus", () => {
            keyboardFocus = button.matches(":focus-visible");
            wake();
          });
          button.addEventListener("blur", () => { keyboardFocus = false; });
          previews.push({
            reset,
            resume() {
              hovering = hoverDevice.matches && button.matches(":hover");
              keyboardFocus = button.matches(":focus-visible");
              wake();
            },
          });
        });
        const updateMotionPreference = () => {
          previews.forEach((preview) => reduced.matches ? preview.reset() : preview.resume());
        };
        if (reduced.addEventListener) reduced.addEventListener("change", updateMotionPreference);
        else if (reduced.addListener) reduced.addListener(updateMotionPreference);
        document.addEventListener("visibilitychange", () => {
          if (document.hidden) previews.forEach((preview) => preview.reset());
          else previews.forEach((preview) => preview.resume());
        });
      }
      initModePreviewMotion();

      function loadImage(file) {
        if (!file || !file.type.startsWith("image/")) {
          toast(tr("pickImage"));
          return;
        }
        const url = URL.createObjectURL(file),
          im = new Image();
        im.onload = () => {
          if (cropPreviewURL) URL.revokeObjectURL(cropPreviewURL);
          cropPreviewURL = url;
          cropSource = im;
          openCrop();
        };
        im.onerror = () => {
          URL.revokeObjectURL(url);
          toast(tr("imageFail"));
        };
        im.src = url;
      }
      const cropStage = $("#cropStage"),
        cropImg = $("#cropImage");
      function openCrop() {
        $("#cropModal").classList.add("on");
        cropImg.src = cropPreviewURL;
        requestAnimationFrame(() => {
          cropW = innerWidth;
          cropH = innerHeight;
          cropCover = Math.max(
            cropW / cropSource.naturalWidth,
            cropH / cropSource.naturalHeight,
          );
          cropScale = cropCover;
          cropX = (cropW - cropSource.naturalWidth * cropScale) / 2;
          cropY = (cropH - cropSource.naturalHeight * cropScale) / 2;
          $("#cropZoom").value = 0;
          updateCrop();
        });
      }
      function updateCrop() {
        cropImg.style.width = cropSource.naturalWidth + "px";
        cropImg.style.height = cropSource.naturalHeight + "px";
        cropImg.style.transform = `translate(${cropX}px,${cropY}px) scale(${cropScale})`;
      }
      function clampCrop() {
        let w = cropSource.naturalWidth * cropScale,
          h = cropSource.naturalHeight * cropScale;
        cropX =
          w <= cropW
            ? (cropW - w) / 2
            : Math.max(cropW - w, Math.min(0, cropX));
        cropY =
          h <= cropH
            ? (cropH - h) / 2
            : Math.max(cropH - h, Math.min(0, cropY));
      }
      function zoomCrop(ns, cx = cropW / 2, cy = cropH / 2) {
        let k = ns / cropScale;
        cropX = cx - (cx - cropX) * k;
        cropY = cy - (cy - cropY) * k;
        cropScale = ns;
        clampCrop();
        updateCrop();
      }
      cropStage.onpointerdown = (e) => {
        cropDrag = true;
        cropPX = e.clientX;
        cropPY = e.clientY;
        cropOX = cropX;
        cropOY = cropY;
        cropStage.classList.add("dragging");
        cropStage.setPointerCapture(e.pointerId);
      };
      cropStage.onpointermove = (e) => {
        if (!cropDrag) return;
        cropX = cropOX + e.clientX - cropPX;
        cropY = cropOY + e.clientY - cropPY;
        clampCrop();
        updateCrop();
      };
      cropStage.onpointerup = () => {
        cropDrag = false;
        cropStage.classList.remove("dragging");
      };
      cropStage.onwheel = (e) => {
        e.preventDefault();
        let r = cropStage.getBoundingClientRect(),
          ns = Math.max(
            cropCover,
            Math.min(
              cropCover * 10,
              cropScale * (e.deltaY < 0 ? 1.11 : 1 / 1.11),
            ),
          );
        zoomCrop(ns, e.clientX - r.left, e.clientY - r.top);
        $("#cropZoom").value = Math.round(
          Math.log10(cropScale / cropCover) * 100,
        );
      };
      $("#cropZoom").oninput = (e) =>
        zoomCrop(cropCover * Math.pow(10, e.target.value / 100));
      $("#cancelCrop").onclick = () => {
        $("#cropModal").classList.remove("on");
        requestAnimationFrame(() =>
          $("#bgPick").focus({ preventScroll: true }),
        );
      };
      $("#applyCrop").onclick = () => {
        let sx = -cropX / cropScale,
          sy = -cropY / cropScale,
          sw = cropW / cropScale,
          sh = cropH / cropScale,
          ratio = cropW / cropH,
          ow = Math.round(sw),
          oh = Math.round(sw / ratio),
          limit = Math.min(1, 8192 / Math.max(ow, oh));
        ow = Math.max(1, Math.round(ow * limit));
        oh = Math.max(1, Math.round(oh * limit));
        let c = document.createElement("canvas");
        c.width = ow;
        c.height = oh;
        c.getContext("2d").drawImage(cropSource, sx, sy, sw, sh, 0, 0, ow, oh);
        c.toBlob(
          (blob) => {
            if (!blob) {
              toast(tr("bgFail"));
              return;
            }
            if (bgURL) URL.revokeObjectURL(bgURL);
            bgURL = URL.createObjectURL(blob);
            dbSet("background", blob).catch(() => toast(tr("bgSaveFail")));
            $("#backdrop").style.backgroundImage = `url("${bgURL}")`;
            document.documentElement.style.setProperty(
              "--visual-bg",
              `url("${bgURL}")`,
            );
            setPhotoBg(true);
            let ac = getComputedStyle(document.documentElement)
              .getPropertyValue("--accent-rgb")
              .trim()
              .split(",")
              .map(Number);
            setAccent(ac);
            extract(c);
            $("#cropModal").classList.remove("on");
            requestAnimationFrame(() =>
              $("#darkness").focus({ preventScroll: true }),
            );
            toast(tr("bgDone"));
          },
          "image/jpeg",
          0.95,
        );
      };
      function extract(im) {
        const c = document.createElement("canvas"),
          x = c.getContext("2d"),
          s = 64;
        c.width = s;
        c.height = s;
        x.drawImage(im, 0, 0, s, s);
        const d = x.getImageData(0, 0, s, s).data,
          b = new Map();
        for (let i = 0; i < d.length; i += 16) {
          let r = d[i] >> 5,
            g = d[i + 1] >> 5,
            bl = d[i + 2] >> 5,
            k = (r << 6) | (g << 3) | bl,
            e = b.get(k) || [0, 0, 0, 0];
          e[0] += d[i];
          e[1] += d[i + 1];
          e[2] += d[i + 2];
          e[3]++;
          b.set(k, e);
        }
        let cs = [...b.values()]
          .sort((a, z) => z[3] - a[3])
          .map((e) => e.slice(0, 3).map((v) => Math.round(v / e[3])))
          .filter((c, i, a) =>
            a
              .slice(0, i)
              .every(
                (q) =>
                  (q[0] - c[0]) ** 2 + (q[1] - c[1]) ** 2 + (q[2] - c[2]) ** 2 >
                  2500,
              ),
          )
          .slice(0, 6);
        renderColors(cs, { selectFirst: false });
        dbSet("backgroundPalette", cs).catch(() => {});
      }
      function hueToRgb(h) {
        let s = 0.68,
          l = 0.58,
          a = s * Math.min(l, 1 - l),
          f = (n) => {
            let k = (n + h / 30) % 12;
            return Math.round(
              255 * (l - a * Math.max(-1, Math.min(k - 3, Math.min(9 - k, 1)))),
            );
          };
        return [f(0), f(8), f(4)];
      }
      function rgbHue(c) {
        let r = c[0] / 255,
          g = c[1] / 255,
          b = c[2] / 255,
          max = Math.max(r, g, b),
          min = Math.min(r, g, b),
          d = max - min,
          h = 0;
        if (d) {
          if (max === r) h = 60 * (((g - b) / d) % 6);
          else if (max === g) h = 60 * ((b - r) / d + 2);
          else h = 60 * ((r - g) / d + 4);
        }
        return (h + 360) % 360;
      }
      function setAccent(c) {
        const lin = (v) => {
            v /= 255;
            return v <= 0.03928
              ? v / 12.92
              : Math.pow((v + 0.055) / 1.055, 2.4);
          },
          lum = 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
        const darkIconLum = 0.2126 * lin(16) + 0.7152 * lin(17) + 0.0722 * lin(15);
        const darkIconContrast =
          (Math.max(lum, darkIconLum) + 0.05) /
          (Math.min(lum, darkIconLum) + 0.05);
        // Soft white keeps the icon legible without the glare of pure white.
        const lightIconLum = 0.2126 * lin(216) + 0.7152 * lin(219) + 0.0722 * lin(223);
        const lightIconContrast =
          (Math.max(lum, lightIconLum) + 0.05) /
          (Math.min(lum, lightIconLum) + 0.05);
        document.documentElement.style.setProperty(
          "--accent",
          `rgb(${c.join(",")})`,
        );
        document.documentElement.style.setProperty("--accent-rgb", c.join(","));
        document.documentElement.style.setProperty(
          "--play-icon-color",
          darkIconContrast >= lightIconContrast ? "#10110f" : "#d8dbdf",
        );
        document.documentElement.style.setProperty(
          "--hue-indicator-color",
          lum > 0.43 ? "#10110f" : "#fff",
        );
        document.documentElement.style.setProperty(
          "--accent-contrast",
          document.body.classList.contains("photo-bg")
            ? lum > 0.43
              ? "#10110f"
              : "#fff"
            : "#10110f",
        );
        document
          .querySelectorAll(".swatch")
          .forEach((x) =>
            x.classList.toggle("on", x.dataset.c === c.join(",")),
          );
        const cs = $("#colorScale");
        if (cs)
          cs.style.setProperty("--hue-pos", (rgbHue(c) / 360) * 100 + "%");
        saveState();
      }
      function renderColors(cs, options = {}) {
        currentPalette = cs || [];
        const selectFirst = options.selectFirst !== false;
        const activeColor = getComputedStyle(document.documentElement)
          .getPropertyValue("--accent-rgb")
          .split(",")
          .map((v) => v.trim())
          .join(",");
        $("#swatches").innerHTML = "";
        currentPalette.forEach((c, i) => {
          let b = document.createElement("button");
          b.className = "swatch";
          b.dataset.c = c.join(",");
          if (!selectFirst && b.dataset.c === activeColor) b.classList.add("on");
          b.style.background = `rgb(${c.join(",")})`;
          b.title = tr("useColor");
          b.onclick = () => setAccent(c);
          $("#swatches").append(b);
          if (selectFirst && i === 0) setAccent(c);
        });
      }
      setPhotoBg(false);
      renderColors(DEFAULT_PALETTE);
      {
        let draggingColor = false,
          scale = $("#colorScale"),
          pick = (e) => {
            let r = scale.getBoundingClientRect(),
              x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
            scale.style.setProperty("--hue-pos", x * 100 + "%");
            setAccent(hueToRgb(x * 360));
          };
        scale.onpointerdown = (e) => {
          draggingColor = true;
          scale.setPointerCapture(e.pointerId);
          pick(e);
        };
        scale.onpointermove = (e) => {
          if (draggingColor) pick(e);
        };
        scale.onpointerup = () => (draggingColor = false);
        scale.onpointercancel = () => (draggingColor = false);
      }
      $("#darkness").oninput = (e) => {
        document.documentElement.style.setProperty("--veil", e.target.value);
        saveState();
      };
      $("#resetBg").onclick = () => {
        if (bgURL) URL.revokeObjectURL(bgURL);
        bgURL = null;
        $("#backdrop").style.backgroundImage = "";
        document.documentElement.style.removeProperty("--visual-bg");
        setPhotoBg(false);
        $("#darkness").value = 0.58;
        updateDarkRangeFill($("#darkness"));
        document.documentElement.style.setProperty("--veil", ".58");
        renderColors(DEFAULT_PALETTE, { selectFirst: false });
        setAccent(DEFAULT_PALETTE[0]);
        dbDel("background").catch(() => {});
        dbDel("backgroundPalette").catch(() => {});
        saveState();
        toast(tr("restored"));
      };
      async function restorePage() {
        try {
          eqEnabled = savedState.eqEnabled !== false;
          updateEqToggle();
          if (Number.isFinite(savedState.preamp)) {
            preampDb = savedState.preamp;
            $("#preamp").value = preampDb;
            updatePreamp();
          }
          if (Number.isFinite(savedState.volume)) {
            outputVolume = savedState.volume;
            $("#volume").value = outputVolume;
            updateDarkRangeFill($("#volume"));
          }
          muted = !!savedState.muted;
          setIcon(
            $("#mute"),
            muted ? "i-mute" : outputVolume ? "i-volume" : "i-mute",
          );
          if (Array.isArray(savedState.eq))
            document.querySelectorAll(".eq-slider").forEach((sl, i) => {
              if (Number.isFinite(savedState.eq[i]))
                sl.value = savedState.eq[i];
              sl.dispatchEvent(new Event("input"));
            });
          if (Number.isFinite(savedState.darkness)) {
            $("#darkness").value = savedState.darkness;
            updateDarkRangeFill($("#darkness"));
            document.documentElement.style.setProperty(
              "--veil",
              savedState.darkness,
            );
          }
          if (savedState.accent) {
            let c = savedState.accent.split(",").map(Number);
            if (c.length === 3 && c.every(Number.isFinite)) setAccent(c);
          }
          listLoop = !!savedState.listLoop;
          $("#listLoop").classList.toggle("on", listLoop);
          let bg = await dbGet("background");
          if (bg) {
            bgURL = URL.createObjectURL(bg);
            $("#backdrop").style.backgroundImage = `url("${bgURL}")`;
            document.documentElement.style.setProperty(
              "--visual-bg",
              `url("${bgURL}")`,
            );
            setPhotoBg(true);
            let ac = getComputedStyle(document.documentElement)
              .getPropertyValue("--accent-rgb")
              .trim()
              .split(",")
              .map(Number);
            setAccent(ac);
            const palette = await dbGet("backgroundPalette");
            if (Array.isArray(palette)) {
              const validPalette = palette.filter(
                (c) => Array.isArray(c) && c.length === 3 &&
                  c.every((v) => Number.isFinite(v) && v >= 0 && v <= 255),
              );
              if (validPalette.length)
                renderColors(validPalette, { selectFirst: false });
            }
          }
        } catch (e) {
          console.warn(tr("restoreWarn"), e);
        }
        try {
          await restoreLibrary();
        } catch (e) {
          console.warn(tr("restoreWarn"), e);
          toast(tr("restoreWarn"));
        } finally {
          applyLanguage(true);
          restoring = false;
          saveState();
        }
      }
      // 直接打开源码模板时也要等歌词模块加载完成，再迁移旧列表。
      const pageReady = new Promise((resolve) => {
        document.addEventListener("DOMContentLoaded", resolve, { once: true });
      }).then(restorePage);
      window.addEventListener("pagehide", (event) => {
        if (event.persisted) return;
        if (audioURL) URL.revokeObjectURL(audioURL);
        if (bgURL) URL.revokeObjectURL(bgURL);
      });
