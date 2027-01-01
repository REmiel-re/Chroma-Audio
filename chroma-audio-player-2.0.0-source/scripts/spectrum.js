const spectrum = (() => {
  const spectrumCanvas = $("#spectrumCanvas"),
    spectrumCtx = spectrumCanvas.getContext("2d"),
    SPECTRUM_POINTS = 64,
    spectrumBeforeSmooth = new Float32Array(SPECTRUM_POINTS),
    spectrumAfterSmooth = new Float32Array(SPECTRUM_POINTS);
  let spectrumBeforeData = null,
    spectrumAfterData = null,
    spectrumBins = new Uint16Array(SPECTRUM_POINTS),
    spectrumMapDirty = true,
    spectrumVisible = false,
    spectrumSizeDirty = true,
    spectrumFrame = 0,
    spectrumW = 0,
    spectrumH = 0,
    spectrumRAF = 0;
  function stopSpectrumLoop() {
    cancelAnimationFrame(spectrumRAF);
    spectrumRAF = 0;
  }
  function startSpectrumLoop() {
    if (spectrumRAF || !spectrumVisible || document.hidden || document.fullscreenElement) return;
    const loop = (now) => {
      spectrumRAF = 0;
      if (!spectrumVisible || document.hidden || document.fullscreenElement) return;
      drawSpectrum(now);
      spectrumRAF = requestAnimationFrame(loop);
    };
    spectrumRAF = requestAnimationFrame(loop);
  }
  // The EQ card can still intersect the page behind the fullscreen player.
  document.addEventListener("fullscreenchange", () => {
    if (document.fullscreenElement) stopSpectrumLoop();
    else startSpectrumLoop();
  });
  new IntersectionObserver((entries) => {
    spectrumVisible = entries[0].isIntersecting;
    if (spectrumVisible) startSpectrumLoop();
    else stopSpectrumLoop();
  }, {
    rootMargin: "100px",
  }).observe($("#spectrumCard"));
  new ResizeObserver(() => (spectrumSizeDirty = true)).observe(
    spectrumCanvas,
  );
  function prepareSpectrum() {
    if (!audioCtx || !beforeAnalyser) return;
    if (spectrumSizeDirty) {
      let r = spectrumCanvas.getBoundingClientRect(),
        d = Math.min(devicePixelRatio || 1, 2),
        w = Math.max(1, Math.round(r.width * d)),
        h = Math.max(1, Math.round(r.height * d));
      if (spectrumCanvas.width !== w || spectrumCanvas.height !== h) {
        spectrumCanvas.width = w;
        spectrumCanvas.height = h;
      }
      spectrumCtx.setTransform(d, 0, 0, d, 0, 0);
      spectrumW = r.width;
      spectrumH = r.height;
      spectrumSizeDirty = false;
    }
    spectrumCtx.clearRect(0, 0, spectrumW, spectrumH);
    if (spectrumMapDirty) {
      let ny = audioCtx.sampleRate / 2,
        n = beforeAnalyser.frequencyBinCount;
      for (let i = 0; i < SPECTRUM_POINTS; i++) {
        let hz = 31 * Math.pow(16000 / 31, i / (SPECTRUM_POINTS - 1));
        spectrumBins[i] = Math.min(
          n - 1,
          Math.max(1, Math.round((hz / ny) * n)),
        );
      }
      spectrumMapDirty = false;
    }
  }
  function spectrumPath(vals, w, h) {
    let path = new Path2D(),
      pad = 8,
      innerH = h - 16,
      n = SPECTRUM_POINTS,
      px = (i) => (Math.max(0, Math.min(n - 1, i)) / (n - 1)) * w,
      py = (i) =>
        pad + (1 - vals[Math.max(0, Math.min(n - 1, i))]) * innerH;
    path.moveTo(0, py(0));
    for (let i = 0; i < n - 1; i++) {
      let x0 = px(i - 1),
        y0 = py(i - 1),
        x1 = px(i),
        y1 = py(i),
        x2 = px(i + 1),
        y2 = py(i + 1),
        x3 = px(i + 2),
        y3 = py(i + 2);
      path.bezierCurveTo(
        x1 + (x2 - x0) / 6,
        y1 + (y2 - y0) / 6,
        x2 - (x3 - x1) / 6,
        y2 - (y3 - y1) / 6,
        x2,
        y2,
      );
    }
    return path;
  }
  function spectrumArea(vals, w, h) {
    let p = spectrumPath(vals, w, h);
    p.lineTo(w, h - 8);
    p.lineTo(0, h - 8);
    p.closePath();
    return p;
  }
  function drawSpectrum(now) {
    if (!spectrumVisible || document.hidden || !beforeAnalyser || !analyser)
      return;
    if (++spectrumFrame % 2) return;
    if (spectrumBeforeData?.length !== beforeAnalyser.frequencyBinCount ||
        spectrumAfterData?.length !== analyser.frequencyBinCount) attach();
    prepareSpectrum();
    if (!spectrumBeforeData || !spectrumAfterData) return;
    beforeAnalyser.getFloatFrequencyData(spectrumBeforeData);
    analyser.getFloatFrequencyData(spectrumAfterData);
    let active = playback.mainPlaying && !!audio.src;
    $("#spectrumEmpty").classList.toggle("hidden", active);
    let peak = -96;
    for (let i = 0; i < SPECTRUM_POINTS; i++) {
      let b = spectrumBins[i];
      peak = Math.max(peak, spectrumBeforeData[b], spectrumAfterData[b]);
    }
    let floor = Math.max(-96, peak - 62);
    for (let i = 0; i < SPECTRUM_POINTS; i++) {
      let b = spectrumBins[i],
        beforeDb = spectrumBeforeData[b],
        afterDb = spectrumAfterData[b];
      if (!isFinite(beforeDb)) beforeDb = -96;
      if (!isFinite(afterDb)) afterDb = -96;
      let base = (beforeDb - floor) / 62,
        delta = Math.max(-12, Math.min(12, afterDb - beforeDb)),
        bv = Math.max(0, Math.min(1, base)),
        av = Math.max(0, Math.min(1, base + delta / 24)),
        bs = spectrumBeforeSmooth[i],
        as = spectrumAfterSmooth[i];
      spectrumBeforeSmooth[i] += (bv - bs) * (bv > bs ? 0.34 : 0.12);
      spectrumAfterSmooth[i] += (av - as) * (av > as ? 0.38 : 0.13);
    }
    let c = spectrumCtx,
      w = spectrumW,
      h = spectrumH,
      accent = getComputedStyle(document.documentElement)
        .getPropertyValue("--ui-rgb")
        .trim();
    c.clearRect(0, 0, w, h);
    c.save();
    c.strokeStyle = "rgba(255,255,255,.055)";
    c.lineWidth = 1;
    for (let y = 0; y <= 4; y++) {
      let yy = 8 + ((h - 16) * y) / 4;
      c.beginPath();
      c.moveTo(0, yy);
      c.lineTo(w, yy);
      c.stroke();
    }
    let before = spectrumPath(spectrumBeforeSmooth, w, h),
      after = spectrumPath(spectrumAfterSmooth, w, h),
      area = spectrumArea(spectrumAfterSmooth, w, h);
    let g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, `rgba(${accent},.11)`);
    g.addColorStop(1, `rgba(${accent},0)`);
    c.fillStyle = g;
    c.fill(area);
    c.strokeStyle = "rgba(220,222,216,.25)";
    c.lineWidth = 1;
    c.shadowBlur = 0;
    c.stroke(before);
    c.globalCompositeOperation = "lighter";
    c.strokeStyle = `rgba(${accent},.16)`;
    c.lineWidth = 6;
    c.shadowColor = `rgb(${accent})`;
    c.shadowBlur = 14;
    c.stroke(after);
    c.strokeStyle = `rgba(${accent},.92)`;
    c.lineWidth = 1.65;
    c.shadowBlur = 4;
    c.stroke(after);
    c.restore();
  }

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopSpectrumLoop();
    else if (spectrumVisible) startSpectrumLoop();
  });

  function attach() {
    spectrumBeforeData = new Float32Array(beforeAnalyser.frequencyBinCount);
    spectrumAfterData = new Float32Array(analyser.frequencyBinCount);
    spectrumMapDirty = true;
  }
  return { get running() { return spectrumRAF !== 0; } };
})();
