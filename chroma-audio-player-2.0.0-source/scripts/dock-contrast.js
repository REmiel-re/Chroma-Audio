// Sample only the user's photograph. Reading the animated canvas would make
// the controls pulse on beats and force GPU readbacks during playback.
function createDockContrast(dock) {
  const backdrop = $("#motionBackdrop");
  let source, photo, pending, timer, controls = [];

  function prepare() {
    if (source === bgURL) return pending;
    source = bgURL;
    photo = pending = null;
    if (!source) {
      controls.forEach(el => delete el.dataset.ink);
      return;
    }
    // Hold the last good ink while replacing a photo. A late decode must
    // never open a previous fullscreen session or override a newer photo.
    const image = new Image();
    image.src = source;
    const ready = image.decode().then(() => {
      if (pending !== ready) return;
      const thumb = document.createElement("canvas");
      const scale = Math.min(1, 256 / Math.max(image.width, image.height));
      thumb.width = Math.max(1, Math.round(image.width * scale));
      thumb.height = Math.max(1, Math.round(image.height * scale));
      const ctx = thumb.getContext("2d");
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(image, 0, 0, thumb.width, thumb.height);
      photo = ctx.getImageData(0, 0, thumb.width, thumb.height);
    }).catch(() => {
      // Unreadable backgrounds use the normal light ink on the black canvas.
      if (pending === ready) controls.forEach(el => delete el.dataset.ink);
    }).finally(() => {
      if (pending !== ready) return;
      pending = null;
      if (!dock.inert) update();
    });
    pending = ready;
    return ready;
  }

  // Map the icon to the moving, center-cropped cover image. Average a small
  // patch instead of letting one bright pixel change the whole icon.
  function sample(x, y, rect, veil, focus, tint) {
    const { width, height, data } = photo;
    const scale = Math.max(rect.width / width, rect.height / height);
    const u = width / 2 + (x - rect.width / 2) / scale;
    const v = height / 2 + (y - rect.height / 2) / scale;
    const rgb = [0,0,0];
    const step = 5 / scale;
    for (let j = -2; j <= 2; j++) {
      const row = Math.max(0, Math.min(height-1, Math.floor(v + j*step)));
      for (let i = -2; i <= 2; i++) {
        const col = Math.max(0, Math.min(width-1, Math.floor(u + i*step)));
        const offset = 4 * (row * width + col);
        for (let k = 0; k < 3; k++) rgb[k] += data[offset+k] / 25;
      }
    }
    // Mirror the fullscreen radial gradient and darkness veil in player.css.
    const radius = Math.hypot(Math.max(focus,rect.width-focus), rect.height/2);
    const d = Math.min(1, Math.hypot(x-focus,y-rect.height/2) / radius);
    const center = Math.max(0, 1-d/.48);
    const shade = .18*(1-center) + .22*Math.max(0,(d-.48)/.52);
    const glow = .1*center;
    return relativeLuminance(rgb.map((c,k) =>
      (c*(1-shade-glow) + (k===1 ? 8 : 7)*shade + tint[k]*glow) * (1-veil)));
  }

  function update(initial = false) {
    if (!initial && (document.hidden || dock.inert)) return;
    if (prepare() || !photo) return;
    const layer = visualEl.classList.contains("motion") ? backdrop : visualEl;
    const rect = layer.getBoundingClientRect();
    const css = getComputedStyle(document.documentElement);
    const veil = Number(css.getPropertyValue("--veil"));
    const focus = rect.width * (parseFloat(css.getPropertyValue("--ring-x")) || 50) / 100;
    const tint = css.getPropertyValue("--accent-rgb").split(",").map(Number);
    // Measure where the controls will rest, not the translated start of the slide.
    const lift = dock.getBoundingClientRect().bottom - innerHeight;
    const inks = controls.map(el => {
      if (!rect.width || !rect.height) return "light";
      const box = el.getBoundingClientRect();
      const value = sample(box.x + box.width/2 - rect.x, box.y + box.height/2 - rect.y - lift,
        rect, veil, focus, tint);
      // Hysteresis prevents flicker as the background drifts past a boundary.
      const threshold = initial ? .18 : el.dataset.ink === "dark" ? .155 : .205;
      return value > threshold ? "dark" : "light";
    });
    controls.forEach((el,i) => {
      if (el.dataset.ink !== inks[i]) el.dataset.ink = inks[i];
    });
  }
  function start() {
    controls = [...dock.querySelectorAll("button, #volume, #dockSong")];
    update(true);
    // Resolve the final colors while the dock is still hidden and transitions
    // are disabled. Only the container should fade in on first paint.
    void getComputedStyle(controls[0]).color;
    if (bgURL) timer = setInterval(update, 200);
  }
  function stop() {
    clearInterval(timer);
  }
  function reset() {
    controls.forEach(el => delete el.dataset.ink);
    controls = [];
    source = photo = pending = null;
  }
  return {prepare, start, stop, reset};
}
