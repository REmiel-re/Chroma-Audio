function createBeatParticles(ctx, ringX, ringY, smoothRing) {
  const particles = [];
  let bassAverage = 0, bassPrevious = 0, lastBeat = -Infinity;
  function reset() {
    particles.length = 0;
    bassAverage = bassPrevious = 0;
    lastBeat = -Infinity;
  }
  function spawnParticles(cx, cy, base, scale, now, dt, pointCount, data, hzPerBin) {
    // 取约 35–150 Hz 的起音，持续低音不会连续发射。
    const first = Math.max(1, Math.round(35 / hzPerBin));
    const last = Math.min(data.length - 1, Math.max(first, Math.round(150 / hzPerBin)));
    if (first > last) return;
    let bass = 0;
    for (let i = first; i <= last; i++) bass += data[i];
    bass /= (last - first + 1) * 255;
    const delta = bass - bassAverage, rising = bass > bassPrevious;
    bassPrevious = bass;
    bassAverage += delta * (1 - Math.exp(-dt / 310));
    if (!rising || bass < .18 || delta < .085 || now - lastBeat < 235) return;
    lastBeat = now;
    const power = Math.min(1, delta * 3);
    const count = Math.min(32 - particles.length, 5 + Math.round(power * 8));
    for (let i = 0; i < count; i++) {
      const j = Math.floor(Math.random() * pointCount);
      particles.push({
        x: cx, y: cy, ux: ringX[j], uy: ringY[j],
        radius: base + smoothRing[j] * scale * .19,
        travel: scale * (.04 + Math.random() * .069) * (.7 + power * .3),
        drift: scale * (Math.random() - .5) * .05,
        born: now, life: 500 + Math.random() * 600, size: .7 + Math.random(),
      });
    }
  }
  function paintParticles(accent, now) {
    if (!particles.length) return;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.fillStyle = `rgb(${accent})`;
    const opacity = ctx.globalAlpha;
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i], t = (now - p.born) / p.life;
      if (t >= 1) { particles.splice(i, 1); continue; }
      const r = p.radius + p.travel * t * (2 - t), d = p.drift * t;
      ctx.globalAlpha = opacity * Math.min(1, 6 * t) * (1 - t * t);
      ctx.beginPath();
      ctx.arc(p.x + p.ux * r - p.uy * d, p.y + p.uy * r + p.ux * d,
        p.size * (1 - .55 * t), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  return {
    spawn: spawnParticles, paint: paintParticles, reset,
    clear() { particles.length = 0; },
    get count() { return particles.length; }
  };
}
