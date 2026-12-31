      // The two branches share one input and one post-effect spectrum tap.
      let spatialPreset = ["field", "spatial"].includes(savedState.spatialPreset)
        ? savedState.spatialPreset : "off";
      let spatialInput, manualMix, spatialMix, spatialFx, spatialLoading, spatialRelease;

      // One marker follows variable-width labels, including during a reversal.
      function segmentedControl(group) {
        const marker = group.querySelector(".segment-marker");
        const buttons = [...group.querySelectorAll("button")];
        const reduced = matchMedia("(prefers-reduced-motion: reduce)");
        let selected, motion;
        function place(animate) {
          if (!selected || !group.clientWidth) return;
          const box = selected.getBoundingClientRect();
          const left = box.left - group.getBoundingClientRect().left - group.clientLeft;
          const width = box.width;
          const style = getComputedStyle(marker);
          const x = parseFloat(style.left), w = parseFloat(style.width);
          motion?.cancel();
          marker.style.left = left + "px";
          marker.style.width = width + "px";
          if (!animate || reduced.matches || !marker.animate || !w) return;
          const stretch = Math.min(9, Math.abs(left - x) * .09);
          motion = marker.animate([
            { left: x + "px", width: w + "px" },
            { left: (x + left - stretch) / 2 + "px", width: ((w + width) / 2 + stretch) + "px" },
            { left: left + "px", width: width + "px" },
          ], { duration: 280, easing: "cubic-bezier(.22,.78,.24,1)" });
        }
        const resize = new ResizeObserver(() => place(false));
        for (const button of buttons) resize.observe(button);
        reduced.addEventListener("change", () => place(false));
        return button => {
          if (selected === button) return;
          const animate = !!selected;
          selected = button;
          place(animate);
        };
      }
      const selectSpatialButton = segmentedControl($(".spatial-switch"));
      requestAnimationFrame(() => requestAnimationFrame(() => {
        $(".equalizer").classList.add("motion-ready");
      }));
      let spatialWaitTimer;
      function showSpatialHint(key) {
        for (const span of $("#spatialHint").children) {
          const text = tr(span.dataset.hint);
          if (span.textContent !== text) span.textContent = text;
          const hidden = String(span.dataset.hint !== key);
          if (span.getAttribute("aria-hidden") !== hidden) span.setAttribute("aria-hidden", hidden);
        }
      }
      function renderSpatial() {
        const active = spatialPreset !== "off";
        const labels = { off: "spatialOff", field: "spatialField", spatial: "spatialMid" };
        document.querySelectorAll("[data-spatial]").forEach(button => {
          const name = button.dataset.spatial;
          const text = tr(labels[name]);
          if (button.textContent !== text) button.textContent = text;
          button.setAttribute("aria-pressed", name === spatialPreset);
        });
        selectSpatialButton($(".spatial-switch [aria-pressed=true]"));
        const quick = $("#quickFx");
        quick.classList.toggle("on", active);
        quick.title = tr("quickFx") + " · " + tr(labels[spatialPreset]);
        quick.setAttribute("aria-label",quick.title);
        for (const item of document.querySelectorAll("#fxMenu [data-fx]")) {
          item.textContent = tr(labels[item.dataset.fx]);
          item.setAttribute("aria-checked",item.dataset.fx===spatialPreset);
        }
        clearTimeout(spatialWaitTimer);
        showSpatialHint(active ? "spatialActive" : "spatialIdle");
        // Avoid flashing a loading message on a fast local worklet startup.
        if (active && spatialLoading)
          spatialWaitTimer = setTimeout(() => showSpatialHint("spatialWait"), 250);
        $(".equalizer").classList.toggle("spatial-active", active);
        document.querySelectorAll("#eqToggle, #eqReset, #preamp, .eq-slider")
          .forEach(el => el.disabled = active);
      }
      function mixSpatial(on, instant = false) {
        const t = audioCtx.currentTime;
        for (const [node, target] of [[manualMix, +!on], [spatialMix, +on]]) {
          const param = node.gain;
          param.cancelScheduledValues(t);
          param.setValueAtTime(instant ? target : param.value, t);
          if (!instant) param.linearRampToValueAtTime(target, t + .032);
        }
      }
      function releaseSpatial() {
        spatialRelease = null;
        if (!spatialFx) return;
        spatialInput.disconnect(spatialFx.node);
        spatialFx.dispose();
        spatialFx = null;
      }
      function spatialFailure(error) {
        console.warn("Chroma Spatial", error);
        mixSpatial(false, true);
        releaseSpatial();
        if (spatialPreset === "off") return;
        spatialPreset = "off";
        renderSpatial();
        saveState();
        toast(tr("spatialFail"));
      }
      function ensureSpatial() {
        const restoringManualFade = !!spatialRelease;
        clearTimeout(spatialRelease);
        spatialRelease = null;
        if (spatialFx) {
          if (spatialFx.preset !== spatialPreset) spatialFx.setPreset(spatialPreset);
          if (restoringManualFade) mixSpatial(true, !isPlaybackActive());
          return;
        }
        if (spatialLoading) return spatialLoading;
        spatialLoading = Promise.resolve().then(() =>
          ChromaSpatial.create(audioCtx, { preset: spatialPreset === "off" ? "field" : spatialPreset })
        ).then(fx => {
          if (spatialPreset === "off") return fx.dispose();
          fx.setPreset(spatialPreset);
          spatialInput.connect(fx.node);
          spatialFx = fx;
          fx.node.onprocessorerror = e => {
            if (fx === spatialFx) spatialFailure(e);
          };
          fx.node.connect(spatialMix);
          mixSpatial(true, !isPlaybackActive());
        }).catch(spatialFailure).finally(() => {
          spatialLoading = null;
          renderSpatial();
        });
        renderSpatial();
        return spatialLoading;
      }
      function resetSpatial() {
        if (!gapSwitching && !gapHandoff) spatialFx?.reset();
      }
      audio.addEventListener("seeking", resetSpatial);
      function chooseSpatialPreset(name) {
        if (spatialPreset === name) return;
        spatialPreset = name;
        renderSpatial();
        saveState();
        if (!manualMix) return;
        if (spatialPreset !== "off") ensureSpatial();
        else if (spatialFx) {
          mixSpatial(false);
          spatialRelease = setTimeout(releaseSpatial, 100);
        }
      }
      document.querySelectorAll("[data-spatial]").forEach(button => {
        button.onclick = () => chooseSpatialPreset(button.dataset.spatial);
      });
