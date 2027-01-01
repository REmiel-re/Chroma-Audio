// Own the temporary audio element, bridge graph and handoff timing.
const gapless = (() => {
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
    playback.paused();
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
        } catch (_) {
          if (bridge !== gapNext) return;
          clearGapless();
          playback.paused();
          toast(tr("cantPlay"));
          return;
        }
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
  return {
    clear: clearGapless, prepare: prepareGapless, preload: tryGapless, pause: pauseGapless,
    nextIndex: nextIndexForGap, start: startGapless,
    get switching() { return gapSwitching; },
    get playing() { return !!gapNext && !gapNext.paused; },
    get ready() { return !!gapNext && gapNext.readyState >= 2; },
    get track() { return gapTrack; }
  };
})();
