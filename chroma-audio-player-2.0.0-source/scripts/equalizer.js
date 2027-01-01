function updatePreamp() {
  preampDb = +$("#preamp").value;
  updateDarkRangeFill($("#preamp"));
  $("#preampValue").textContent = preampDb.toFixed(1) + " dB";
  if (preGain && audioCtx)
    preGain.gain.setTargetAtTime(
      Math.pow(10, preampDb / 20),
      audioCtx.currentTime,
      0.02,
    );
  saveState();
}
$("#preamp").value = preampDb;
$("#preamp").oninput = updatePreamp;
updatePreamp();
document.querySelectorAll(".eq-slider").forEach((sl) => {
  const update = () => {
    let v = +sl.value,
      i = +sl.dataset.eq;
    sl.style.setProperty("--eq-fill", ((v + 10) / 20) * 100 + "%");
    $("#eqv" + i).textContent =
      (v > 0 ? "+" : "") + v.toFixed(v % 1 ? 1 : 0);
    if (eqFilters[i] && audioCtx)
      eqFilters[i].gain.setTargetAtTime(
        eqEnabled ? v : 0,
        audioCtx.currentTime,
        0.015,
      );
    saveState();
  };
  sl.oninput = update;
  update();
});
$("#eqReset").onclick = () => {
  document.querySelectorAll(".eq-slider").forEach((sl) => {
    sl.value = 0;
    sl.dispatchEvent(new Event("input"));
  });
  toast(tr("eqResetDone"));
};
function updateEqToggle() {
  let b = $("#eqToggle");
  renderSpatial();
  b.classList.toggle("on", eqEnabled);
  b.textContent = eqEnabled ? tr("enabled") : tr("disabled");
  b.setAttribute("aria-pressed", eqEnabled);
  document
    .querySelector(".equalizer")
    .classList.toggle("off", !eqEnabled);
  document.querySelectorAll(".eq-slider").forEach((sl, i) => {
    if (eqFilters[i] && audioCtx)
      eqFilters[i].gain.setTargetAtTime(
        eqEnabled ? +sl.value : 0,
        audioCtx.currentTime,
        0.025,
      );
  });
  saveState();
}
$("#eqToggle").onclick = () => {
  eqEnabled = !eqEnabled;
  updateEqToggle();
  toast(eqEnabled ? tr("eqOn") : tr("eqOff"));
};
updateEqToggle();
