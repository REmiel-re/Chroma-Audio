const visualizer = createVisualizer(ctx, visualMode);
const visualHost = (() => {
  // Web host. Keep DOM/layout, browser scheduling and AnalyserNode outside the renderers.
  let data = null;
  let raf = 0, visualizationRunning = false, visualTransitioning = false;
  let resizeDirty = true, viewW = 0, viewH = 0, ribbonPad = 0;
  function resize(force = false) {
    if (!force && !resizeDirty) return;
    resizeDirty = false;
    // Measure the untransformed viewport. The ribbon extends left for parallax.
    const space = $("#motionSpace"), moving = space.clientWidth > 0;
    const { width, height } = (moving ? space : canvas).getBoundingClientRect(),
      px = width * height,
      cap = document.fullscreenElement ? (px > 2600000 ? 1.1 : 1.35) : 2,
      d = Math.min(devicePixelRatio || 1, cap),
      pad = moving ? Math.max(0, canvas.clientWidth - space.clientWidth) : 0,
      cw = Math.round((width + pad) * d),
      ch = Math.round(height * d);
    viewW = width;
    viewH = height;
    ribbonPad = pad;
    if (canvas.width !== cw || canvas.height !== ch) {
      canvas.width = cw;
      canvas.height = ch;
    }
    ctx.setTransform(d, 0, 0, d, pad * d, 0);
  }
  function stopVisualization() {
    visualizationRunning = false; cancelAnimationFrame(raf); raf = 0;
  }
  function startVisualization() {
    if (!audio.src || (!visualEnabled && !visualTransitioning) || document.hidden || visualizationRunning) return;
    resizeDirty = true;
    restartVisualization();
  }
  function restartVisualization() {
    cancelAnimationFrame(raf);
    let previousFrame = null;
    const loop = (now) => {
      if (!visualizationRunning || (!visualEnabled && !visualTransitioning) || document.hidden) {
        visualizationRunning = false; raf = 0; return;
      }
      const dt = previousFrame === null ? 1000 / 60 : Math.max(0, Math.min(80, now - previousFrame));
      previousFrame = now;
      resize();
      const w = viewW || canvas.clientWidth, h = viewH || canvas.clientHeight;
      const center = window.__ringCx ? window.__ringCx() : .5;
      const accent = getComputedStyle(document.documentElement).getPropertyValue("--ui-rgb").trim();
      const fullscreen = !!document.fullscreenElement;
      if (fullscreen) fullscreenMotion.frame(dt, now, w, h);
      if (analyser) {
        if (data?.length !== analyser.frequencyBinCount) data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
      }
      visualizer.render({
        w, h, dt, now, center, accent, fullscreen, pad: ribbonPad,
        data: analyser ? data : null, sampleRate: audioCtx?.sampleRate, maxHz: lockedMaxHz,
        // While the bridge plays, the old element can be ended for several frames.
        // Keep its timeline until selectTrack hands the canvas to the new source.
        progress: playback.progress, ended: audio.ended && !gapless.switching, loaded: !!audio.src
      });
      raf = requestAnimationFrame(loop);
    };
    visualizationRunning = true;
    loop(performance.now());
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopVisualization();
    else if (visualEnabled) startVisualization();
  });
  window.addEventListener("resize", () => {
    resizeDirty = true;
    resize(true);
  });
  new ResizeObserver(() => {
    resizeDirty = true;
  }).observe(canvas);
  resize(true);
  return {
    start: startVisualization, stop: stopVisualization, restart: restartVisualization,
    invalidate() { resizeDirty = true; },
    resize() { resize(true); },
    setTransitioning(value) { visualTransitioning = value; },
    get running() { return visualizationRunning; },
    get width() { return viewW; },
    get height() { return viewH; },
    get pad() { return ribbonPad; }
  };
})();
