function createRingRenderer(ctx, blend) {
  const ringEcho = new Float32Array(256), ringTail = new Float32Array(256);
  const ringWake = new Float32Array(256);
  const ringX = new Float32Array(256), ringY = new Float32Array(256);
  let ringPoints = 0;
  const smoothRing = new Float32Array(256), sampleRaw = new Float32Array(256);
  const beats = createBeatParticles(ctx, ringX, ringY, smoothRing);
  function reset() {
    for (const series of [smoothRing, ringEcho, ringTail, ringWake]) series.fill(0);
    beats.reset();
  }
  function prepareRing(n) {
    if (ringPoints === n) return;
    // 全屏改变点数时，重采样旧轮廓，避免频率错位。
    if (ringPoints) {
      for (const samples of [smoothRing, ringEcho, ringTail, ringWake]) {
        const old = samples.slice(0, ringPoints);
        for (let i = 0; i < n; i++) {
          const at = i * ringPoints / n, j = Math.floor(at);
          samples[i] = old[j] + (old[(j + 1) % ringPoints] - old[j]) * (at - j);
        }
      }
    }
    ringPoints = n;
    for (let i = 0; i < n; i++) {
      const angle = i * 2 * Math.PI / n;
      ringX[i] = Math.sin(angle);
      ringY[i] = -Math.cos(angle);
    }
  }
  function strokeRing(accent, base, scale, n) {
    // 外圈延迟越短越亮，不额外加模糊。内圈的两道残影共用径向渐变。
    const main = new Path2D(), near = new Path2D(), inner = new Path2D();
    const innerEcho = new Path2D(), innerWake = new Path2D();
    const tail = new Path2D(), wake = new Path2D();
    let echoEnergy = 0;
    for (let i = 0; i < n; i++) {
      const x = ringX[i], y = ringY[i];
      const r = base + smoothRing[i] * scale * .19;
      const echo = base + ringEcho[i] * scale * .175;
      const inside = base - ringEcho[i] * scale * .045;
      // 复用慢一拍的频谱，让内圈向圆心收缩，避免与原内圈交叉。
      const deep = Math.min(inside * .94, base * .87 - ringTail[i] * scale * .055);
      const deepest = Math.min(deep * .92, base * .73 - ringWake[i] * scale * .06);
      const tailRadius = base + ringTail[i] * scale * .16;
      const wakeRadius = base + ringWake[i] * scale * .145;
      echoEnergy += Math.max(ringTail[i], ringWake[i]);
      tail.lineTo(x * tailRadius, y * tailRadius);
      wake.lineTo(x * wakeRadius, y * wakeRadius);
      innerWake.lineTo(x * deepest, y * deepest);
      innerEcho.lineTo(x * deep, y * deep);
      main.lineTo(x * r, y * r);
      near.lineTo(x * echo, y * echo);
      inner.lineTo(x * inside, y * inside);
    }
    main.closePath();
    inner.closePath();
    near.closePath();
    tail.closePath();
    wake.closePath();
    const band = new Path2D(main);
    band.addPath(wake);
    ctx.fillStyle = `rgba(${accent},.025)`;
    ctx.fill(band, "evenodd");
    ctx.lineWidth = .9;
    ctx.strokeStyle = `rgba(${accent},.28)`;
    ctx.stroke(wake);
    ctx.strokeStyle = `rgba(${accent},.38)`;
    ctx.stroke(tail);
    ctx.strokeStyle = `rgba(${accent},.50)`;
    ctx.stroke(near);
    ctx.strokeStyle = "rgba(255,255,255,.18)";
    ctx.stroke(inner);
    const visibility = Math.min(1, echoEnergy / n * 10);
    if (visibility > .01) {
      innerEcho.closePath();
      innerWake.closePath();
      innerEcho.addPath(innerWake);
      const fade = ctx.createRadialGradient(0, 0, base * .38, 0, 0, base * .87);
      fade.addColorStop(0, "rgba(255,255,255,0)");
      fade.addColorStop(1, `rgba(255,255,255,${.105 * visibility})`);
      ctx.strokeStyle = fade;
      ctx.stroke(innerEcho);
    }
    ctx.shadowColor = `rgb(${accent})`;
    ctx.strokeStyle = `rgba(${accent},.21)`;
    ctx.lineWidth = 4;
    ctx.shadowBlur = 18;
    ctx.stroke(main);
    ctx.strokeStyle = `rgba(${accent},.94)`;
    ctx.lineWidth = 1.5;
    ctx.shadowBlur = 5;
    ctx.stroke(main);
    ctx.shadowBlur = 0;
  }

  function draw({w, h, data, accent, now, dt}, cx, cy, base, frames, waveformFade, bins, hzPerBin) {
    ctx.save();
    let reveal = Math.max(0, Math.min(1, waveformFade)),
      revealEnd = -Math.PI / 2 + Math.PI * 2 * reveal;
    if (reveal < .999) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, Math.hypot(w, h), -Math.PI / 2, revealEnd);
      ctx.closePath();
      ctx.clip();
    }

    const n = bins.length, raw = sampleRaw;
    prepareRing(n);
    const attack = blend(.24, frames), release = blend(.1, frames),
      lag = 1 - Math.exp(-dt / 145), tail = 1 - Math.exp(-dt / 220),
      wake = 1 - Math.exp(-dt / 260);
    for (let i = 0; i < n; i++) {
      let b = bins[i],
        v = 0;
      for (let q = -3; q <= 3; q++)
        v += data[Math.max(0, Math.min(data.length - 1, b + q))] / 7;
      raw[i] = Math.pow(v / 255, 1.25);
    }
    for (let i = 0; i < n; i++) {
      let v = 0,
        ws = 0;
      for (let q = -4; q <= 4; q++) {
        let weight = 5 - Math.abs(q),
          j = (i + q + n) % n;
        v += raw[j] * weight;
        ws += weight;
      }
      v /= ws;
      smoothRing[i] += (v - smoothRing[i]) * (v > smoothRing[i] ? attack : release);
      ringEcho[i] += (smoothRing[i] - ringEcho[i]) * lag;
      ringTail[i] += (ringEcho[i] - ringTail[i]) * tail;
      ringWake[i] += (ringTail[i] - ringWake[i]) * wake;
    }
    beats.spawn(cx, cy, base, Math.min(w, h), now, dt, n, data, hzPerBin);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalCompositeOperation = "lighter";
    strokeRing(accent, base, Math.min(w, h), n);
    let ring = ctx.createRadialGradient(
      0,
      0,
      base * 0.72,
      0,
      0,
      base * 1.02,
    );
    ring.addColorStop(0, "rgba(0,0,0,0)");
    ring.addColorStop(0.86, `rgba(${accent},.025)`);
    ring.addColorStop(1, `rgba(${accent},.12)`);
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(0, 0, base, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = `rgba(${accent},.32)`;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, base, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    ctx.restore();
  }
  function progress({accent, now}, cx, cy, pr, visualProgress, progressWipe, progressWipeFrom) {
    const startA = -Math.PI / 2;
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = `rgba(${accent},.656)`;
    ctx.lineWidth = 3.2;
    ctx.shadowColor = `rgb(${accent})`;
    ctx.shadowBlur = 12;
    if (progressWipe < 1 && progressWipeFrom > 0.001) {
      let wipeAngle = startA + Math.PI * 2 * progressWipe,
        oldEnd = startA + Math.PI * 2 * progressWipeFrom;
      if (wipeAngle < oldEnd - 0.002) {
        ctx.save();
        ctx.lineCap = "butt";
        ctx.beginPath();
        ctx.arc(cx, cy, pr, wipeAngle, oldEnd);
        ctx.stroke();
        ctx.restore();
      }
    }
    if (visualProgress > 0.0015) {
      ctx.save();
      ctx.lineCap = "butt";
      ctx.beginPath();
      ctx.arc(cx, cy, pr, startA, startA + Math.PI * 2 * visualProgress);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
    beats.paint(accent, now);
  }
  return { draw, progress, reset, clearParticles: beats.clear, get particleCount() { return beats.count; } };
}
