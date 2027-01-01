// Single writer for the transport icon, accessibility label and availability.
// Source changes pause the main element even when playback should continue.
const playback = (() => {
  const button = $("#play");
  let selection = 0, showingPause = false, pending = false, request = 0;
  function refreshLabel() {
    setAttr("#play", "aria-label", showingPause ? "pause" : "play");
  }
  function display(playing) {
    if (showingPause === playing) return;
    showingPause = playing;
    setIcon(button, playing ? "i-pause" : "i-play");
    refreshLabel();
  }
  return {
    beginSelection(autoplay = false, bridging = false) {
      ++request;
      pending = autoplay;
      display(autoplay || bridging);
      return ++selection;
    },
    isCurrent(token) { return selection === token; },
    requestPlay() {
      pending = true;
      display(true);
      return ++request;
    },
    isRequested(token) { return request === token; },
    get pending() { return pending; },
    playing() { pending = false; display(true); },
    paused() {
      ++request;
      pending = false;
      display(false);
    },
    setAvailable(enabled) { button.disabled = !enabled; },
    refreshLabel,
    // A preload can be audible while the main element is paused during handoff.
    get mainPlaying() { return !audio.paused; },
    get active() { return pending || !audio.paused || gapless.playing; },
    get progress() {
      return Number.isFinite(audio.duration) && audio.duration > 0
        ? Math.max(0, Math.min(1, audio.currentTime / audio.duration)) : 0;
    }
  };
})();
