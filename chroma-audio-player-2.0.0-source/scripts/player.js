async function selectTrack(index, autoplay = false, gapInternal = false, direction = "pick") {
  if (index < 0 || index >= tracks.length) return;
  if (!gapInternal) gapless.clear();
  const selection = playback.beginSelection(autoplay, gapInternal);
  audio.pause();
  if (playbackOrder === "shuffle") shuffleOrder.visit(tracks[index], gapInternal ? "next" : direction);
  currentTrack = index;
  saveState();
  const t = tracks[index], file = t.file;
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
  visualizer.select(playback.progress, performance.now());
  document.querySelector(".visual").classList.add("ready");
  visualHost.restart();
  renderPlaylist();
  // During a pending switch the button must still accept a pause.
  playback.setAvailable(!!t.maxHz || autoplay || gapInternal);
  if (!t.maxHz) {
    await t.analysisPromise;
    if (tracks[currentTrack] !== t || !playback.isCurrent(selection) || audio.error) return;
    playback.setAvailable(true);
  }
  lockedMaxHz = t.maxHz || 16000;
  if (autoplay && playback.pending) playCurrent();
}
async function playCurrent() {
  if (!audio.src) return;
  const request = playback.requestPlay();
  try {
    initAudioGraph();
    if (audioCtx?.state === "suspended") await audioCtx.resume();
    if (!playback.isRequested(request)) return;
    if (spatialPreset !== "off") await ensureSpatial();
    if (!playback.isRequested(request)) return;
    if (gaplessMainGain && !gapless.switching)
      gaplessMainGain.gain.setValueAtTime(1, audioCtx.currentTime);
    await audio.play();
  } catch (e) {
    if (!playback.isRequested(request)) return;
    playback.paused();
    toast(tr("cantPlay"));
  }
}

$("#play").onclick = () => {
  if (gapless.switching) gapless.pause();
  else if (playback.active) {
    playback.paused();
    audio.pause();
    if (!tracks[currentTrack]?.maxHz) playback.setAvailable(false);
  } else playCurrent();
};
$("#previous").onclick = () =>
  selectTrack(previousTrackIndex(), playback.active, false, "previous");
$("#next").onclick = () =>
  selectTrack(nextTrackIndex(), playback.active, false, "next");
audio.onplay = () => {
  if (audio.paused) return;
  visualizer.play();
  playback.playing();
  renderPlaylist();
  visualHost.start();
};
audio.onpause = () => {
  // A queued pause can arrive after play() on the next source. Natural
  // completion is resolved by onended, including the fallback without preload.
  if (!audio.paused || playback.pending || gapless.switching || audio.ended) return;
  playback.paused();
  renderPlaylist();
};
audio.onloadedmetadata = () =>
  ($("#duration").textContent = fmt(audio.duration));
audio.ondurationchange = () =>
  ($("#duration").textContent = fmt(audio.duration));
audio.ontimeupdate = () => {
  if (!seeking && isFinite(audio.duration)) {
    $("#seek").value = playback.progress * 1000;
    updateDarkRangeFill($("#seek"));
  }
  if (!seeking) $("#current").textContent = fmt(audio.currentTime);
  gapless.preload();
};
audio.onerror = () => {
  if (!audio.error) return;
  if (gapless.switching) gapless.clear();
  playback.paused();
  const code = audio.error.code;
  toast(code === 4 ? tr("badCodec") : tr("readFail"));
  playback.setAvailable(false);
};
audio.onended = () => {
  if (gapless.switching) return;
  if (audio.loop) return;
  const next = nextTrackIndex();
  if (next >= 0) selectTrack(next, true, false, "next");
  else {
    playback.paused();
    renderPlaylist();
    visualizer.end(performance.now());
  }
};
$("#volume").oninput = (e) => {
  outputVolume = +e.target.value;
  muted = false;
  if (outputGain)
    outputGain.gain.setTargetAtTime(
      outputVolume,
      audioCtx.currentTime,
      0.012,
    );
  setIcon($("#mute"), outputVolume ? "i-volume" : "i-mute");
  saveState();
};
audio.volume = 1;
$("#mute").onclick = () => {
  muted = !muted;
  if (outputGain)
    outputGain.gain.setTargetAtTime(
      muted ? 0 : outputVolume,
      audioCtx.currentTime,
      0.012,
    );
  setIcon($("#mute"), muted ? "i-mute" : "i-volume");
  saveState();
};
