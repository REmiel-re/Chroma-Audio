const orderIcons = {
  sequential: "i-sequential",
  listLoop: "i-list-loop",
  shuffle: "i-shuffle",
};
const playbackOrders = Object.keys(orderIcons);
function restorePlaybackOrder(state) {
  if (playbackOrders.includes(state.playbackOrder)) return state.playbackOrder;
  // Older builds used either two switches or a single shuffle flag.
  if (state.shuffleEnabled) return "shuffle";
  if (state.listLoop ?? (state.shuffleEnabled === false)) return "listLoop";
  return "sequential";
}
let playbackOrder = restorePlaybackOrder(savedState);

function followingOrder() {
  return playbackOrders[(playbackOrders.indexOf(playbackOrder) + 1) % playbackOrders.length];
}

// Keep the visible queue intact. Track references survive manual reordering.
// Peeking (including gapless preloading) must never consume a draw.
const shuffleOrder = (() => {
  let current = null, reserved = null;
  const heard = new Set();
  let back = [], skipped = null;

  function reset() {
    current = tracks[currentTrack] || null;
    heard.clear();
    if (current) heard.add(current);
    back = [];
    skipped = null;
    reserved = null;
  }

  function next() {
    if (!reserved) {
      const restart = heard.size === tracks.length;
      // Back is an undo, not a forward queue. Even at a round boundary,
      // do not immediately return to the skipped song if a third exists.
      const choices = tracks.filter(t => restart
        ? t !== current && (tracks.length < 3 || t !== skipped)
        : !heard.has(t));
      reserved = choices[Math.floor(Math.random() * choices.length)] || current;
    }
    return reserved;
  }

  function visit(track, direction) {
    if (direction === "previous") {
      back.pop();
      skipped = current;
    } else {
      if (current && current !== track) back.push(current);
      if (back.length > 1000) back.shift();
      skipped = null;
      if (heard.size === tracks.length) heard.clear();
    }
    heard.add(track);
    reserved = null;
    current = track;
  }

  function removed(track) {
    heard.delete(track);
    if (current === track) current = null;
    if (reserved === track) reserved = null;
    if (skipped === track) skipped = null;
    back = back.filter(t => t !== track);
  }
  function added() {
    // A pending repeat must give way to new, unheard tracks.
    if (heard.has(reserved)) reserved = null;
  }
  return {reset, next, previous: () => back.at(-1), visit, removed, added};
})();

function previousTrackIndex() {
  if (currentTrack < 0) return -1;
  if (playbackOrder === "shuffle") return tracks.indexOf(shuffleOrder.previous());
  if (playbackOrder === "sequential") return currentTrack - 1;
  return (currentTrack + tracks.length - 1) % tracks.length;
}
function nextTrackIndex() {
  if (currentTrack < 0) return -1;
  if (playbackOrder === "shuffle") return tracks.indexOf(shuffleOrder.next());
  if (playbackOrder === "sequential" && currentTrack === tracks.length - 1) return -1;
  return (currentTrack + 1) % tracks.length;
}

// Order controls explicit navigation. Repeat-one only overrides natural endings.
function renderPlaybackModes() {
  const repeat = $("#loop"), order = $("#playOrder");
  repeat.classList.toggle("on", audio.loop);
  repeat.setAttribute("aria-pressed", String(audio.loop));
  order.dataset.mode = playbackOrder;
  order.classList.toggle("on", playbackOrder !== "sequential");
  setIcon(order, orderIcons[playbackOrder]);
  order.title = tr("orderHint", tr(playbackOrder), tr(followingOrder()));
  order.setAttribute("aria-label", order.title);
}

function refreshPlaybackMode() {
  renderPlaybackModes();
  // Discard a pending preload, but never interrupt an audible handoff.
  if (!gapless.switching) {
    gapless.clear();
    gapless.preload();
  }
  saveState();
}

audio.loop = !!savedState.repeatTrack;
shuffleOrder.reset();
renderPlaybackModes();
$("#loop").onclick = () => {
  audio.loop = !audio.loop;
  refreshPlaybackMode();
  toast(tr(audio.loop ? "loopOn" : "loopOff"));
};
$("#playOrder").onclick = () => {
  playbackOrder = followingOrder();
  shuffleOrder.reset();
  renderPlaylist();
  refreshPlaybackMode();
  toast(tr(playbackOrder));
};
