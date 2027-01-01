// Frame input: FFT levels in linear frequency bins (Uint8Array), sample rate in Hz,
// progress in [0,1], CSS pixel dimensions, monotonic milliseconds and RGB triplet.
// The host owns scheduling, canvas sizing and the audio source.
function createVisualizer(ctx, initialMode = "ring") {
  const blend = (factor, frames) => 1 - Math.pow(1 - factor, frames);
  const ring = createRingRenderer(ctx, blend);
  const ribbon = createRibbonRenderer(ctx, blend, initialMode);
  let mode = initialMode, visualProgress = 0, visualFade = 0;
  let waveformFade = 0, waveformStarted = false, initialRevealDone = false;
  let progressWipe = 1, progressWipeFrom = 0, progressWipeStart = 0;
  let binCacheKey = "", binCache = null;
  function frequencyBins(n, data, sampleRate, lockedMaxHz) {
    const nyquist = sampleRate / 2,
      key = n + "|" + lockedMaxHz + "|" + nyquist + "|" + data.length;
    if (key === binCacheKey) return binCache;
    binCacheKey = key;
    binCache = new Uint16Array(n);
    const maxHz = Math.min(lockedMaxHz, nyquist);
    for (let i = 0; i < n; i++) {
      const hz = 28 * Math.pow(maxHz / 28, i / n);
      binCache[i] = Math.min(
        data.length - 1,
        Math.max(1, Math.round((hz / nyquist) * data.length)),
      );
    }
    return binCache;
  }

  function resetSamples() {
    ring.reset();
    ribbon.reset();
  }
  function setMode(next) {
    if (mode === next) return;
    mode = next;
    resetSamples();
    if (mode === "ring") {
      waveformStarted = true;
      waveformFade = 1;
    } else ribbon.enter();
  }
  function select(progress, now) {
    resetSamples();
    progressWipeFrom = Math.max(visualProgress, progress);
    progressWipe = progressWipeFrom > .001 ? 0 : 1;
    progressWipeStart = progressWipe < 1 ? now : 0;
    ribbon.cancelErase();
    visualProgress = 0;
    visualFade = waveformFade = initialRevealDone ? 1 : 0;
    waveformStarted = initialRevealDone;
  }
  function play() {
    if (!waveformStarted) {
      waveformFade = 0;
      waveformStarted = initialRevealDone = true;
    }
  }
  function clear() {
    visualFade = visualProgress = 0;
    ribbon.cancelErase();
    resetSamples();
    ctx.save();
    ctx.resetTransform();
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.restore();
  }
  function render(frame) {
    const {w, h, now, dt, data, sampleRate, maxHz = 16000, pad = 0,
      center = .5, ended = false, progress = 0, loaded = true} = frame;
    const frames = dt / (1000 / 60);
    const cx = w * center, cy = h * .49, base = Math.min(w, h) * .205;
    ctx.clearRect(-pad, 0, w + pad, h);
    visualFade += ((loaded ? 1 : 0) - visualFade) * blend(.025, frames);
    ctx.save();
    ctx.globalAlpha = Math.min(1, visualFade);
    if (data?.length) {
      if (mode === "ribbon") {
        const bins = frequencyBins(ribbon.binCount, data, sampleRate, maxHz);
        if (ribbon.draw(frame, frames, visualProgress, bins)) visualProgress = 0;
      } else {
        waveformFade += ((waveformStarted ? 1 : 0) - waveformFade) * blend(.035, frames);
        const bins = frequencyBins(frame.fullscreen ? 160 : 192, data, sampleRate, maxHz);
        ring.draw(frame, cx, cy, base, frames, waveformFade, bins, sampleRate / (2 * data.length));
      }
    }
    // Preserve the original order: ribbon reads the previous position, ring the updated one.
    const target = mode === "ribbon" && ended ? 0 : progress;
    visualProgress += (target - visualProgress) * blend(target < visualProgress ? .18 : .075, frames);
    if (progressWipe < 1) {
      const t = Math.min(1, Math.max(0, (now - progressWipeStart) / 1050));
      progressWipe = 1 - Math.pow(1 - t, 3);
    }
    if (mode === "ring")
      ring.progress(frame, cx, cy, base + Math.min(w, h) * .034, visualProgress, progressWipe, progressWipeFrom);
    ctx.restore();
  }
  return {
    render, select, play, setMode, clear, clearParticles: ring.clearParticles,
    end(now) { if (mode === "ribbon") ribbon.end(visualProgress, now); },
    get progress() { return visualProgress; },
    get reveal() { return waveformFade; },
    get particleCount() { return ring.particleCount; }
  };
}
