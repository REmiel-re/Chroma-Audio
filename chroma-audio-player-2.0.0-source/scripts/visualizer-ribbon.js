function createRibbonRenderer(ctx, blend, initialMode) {
  const ribbonFast = new Float32Array(96), ribbonSlow = new Float32Array(96);
  const newSurface = () => ctx.canvas.ownerDocument
    ? ctx.canvas.ownerDocument.createElement("canvas")
    : new OffscreenCanvas(1, 1);
  let ribbonReveal = initialMode === "ribbon" ? 0 : 1;
  let ribbonRevealActive = !ribbonReveal, ribbonRevealPlayed = ribbonRevealActive;
  let ribbonEraseActive = false, ribbonEraseFrom = 0, ribbonEraseStart = 0;
  function enter() {
    ribbonReveal = ribbonRevealPlayed ? 1 : 0;
    ribbonRevealActive = !ribbonRevealPlayed;
    ribbonRevealPlayed = true;
  }
  function end(progress, now) {
    ribbonEraseFrom = Math.max(progress, .998);
    ribbonEraseStart = now;
    ribbonEraseActive = true;
  }
  // C1 柱身流光。缓存带静态抖动的透明度蒙版，换色时只需重新着色。
  let ribbonTextures, ribbonWashMask;
  function ribbonWash(accent, up) {
    if (!ribbonWashMask) {
      const mask = newSurface();
      mask.width = 32;
      mask.height = 512;
      const brush = mask.getContext("2d");
      const image = brush.createImageData(mask.width, mask.height);
      for (let y = 0; y < mask.height; y++) {
        const t = (y + .5) / mask.height;
        const phase = Math.max(0, Math.min(1, (t - .025) / .89));
        const alpha = 255 * .55 * Math.sin(Math.PI * phase) ** 2;
        for (let x = 0; x < mask.width; x++) {
          const noise = (52.9829189 * ((.06711056 * x + .00583715 * y) % 1)) % 1;
          image.data[4 * (y * mask.width + x) + 3] = Math.floor(alpha + noise);
        }
      }
      brush.putImageData(image, 0, 0);
      ribbonWashMask = mask;
    }
    const strip = newSurface();
    strip.width = ribbonWashMask.width;
    strip.height = ribbonWashMask.height;
    const brush = strip.getContext("2d");
    if (up) brush.setTransform(1, 0, 0, -1, 0, strip.height);
    brush.drawImage(ribbonWashMask, 0, 0);
    brush.globalCompositeOperation = "source-in";
    brush.fillStyle = 'rgb(' + accent + ')';
    brush.fillRect(0, 0, strip.width, strip.height);
    return strip;
  }
  function getRibbonTextures(accent) {
    if (ribbonTextures?.accent === accent) return ribbonTextures;
    function texture(up, stops) {
      const strip = newSurface();
      strip.width = 1;
      strip.height = 512;
      const brush = strip.getContext("2d");
      const gradient = brush.createLinearGradient(0, up ? strip.height : 0,
        0, up ? 0 : strip.height);
      for (const [at, alpha] of stops)
        gradient.addColorStop(at, `rgba(${accent},${alpha})`);
      brush.fillStyle = gradient;
      brush.fillRect(0, 0, strip.width, strip.height);
      return strip;
    }
    ribbonTextures = {
      accent,
      wash: ribbonWash(accent, true),
      reflection: ribbonWash(accent, false),
      main: texture(true, [[0,.65],[.15,.52],[.35,.36],[.6,.22],[.85,.12],[.95,.16],[1,.32]]),
      mirror: texture(false, [[0,.42],[.15,.33],[.35,.22],[.6,.12],[.85,.055],[1,.035]]),
    };
    return ribbonTextures;
  }
  function draw({w, h, data, accent, ended, now, pad: ribbonPad = 0}, frames, visualProgress, bins) {
    let erased = false;
    const total = ribbonFast.length, count = 36,
      mid = h * .618, max = h * .3, waveW = w * .618,
      waveX = (w - waveW) * .5, cell = waveW / count,
      gap = Math.max(1.5, cell * .3), barW = Math.max(1, cell - gap);
    const attack = blend(.38, frames), release = blend(.13, frames),
      slowAttack = blend(.16, frames), slowRelease = blend(.055, frames);
    for (let i = 0; i < total; i++) {
      let sum = 0;
      for (let q = -2; q <= 2; q++)
        sum += data[Math.max(0, Math.min(data.length - 1, bins[i] + q))];
      const v = Math.pow(sum / 5 / 255, 1.08);
      ribbonFast[i] += (v - ribbonFast[i]) * (v > ribbonFast[i] ? attack : release);
      ribbonSlow[i] += (v - ribbonSlow[i]) * (v > ribbonSlow[i] ? slowAttack : slowRelease);
      if (!v && ribbonFast[i] * max < .15) ribbonFast[i] = 0;
      if (!v && ribbonSlow[i] * max * .62 < .15) ribbonSlow[i] = 0;
    }
    if (ribbonRevealActive) {
      ribbonReveal = Math.min(1, ribbonReveal + (ribbonReveal < .72 ? .052 : .105) * frames);
      if (ribbonReveal >= 1) ribbonRevealActive = false;
    }
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.shadowColor = `rgb(${accent})`;
    const opacity = ctx.globalAlpha;
    const textures = getRibbonTextures(accent);
    // 与分段进度线共用平滑后的位置。播放结束擦除时不让流光倒扫。
    const cursor = ended ? Infinity : (w * visualProgress - waveX) / cell;
    function drawSide(samples, direction, extent, texture, brightness, blur) {
      const up = direction < 0, wash = up ? textures.wash : textures.reflection;
      const light = ctx.createLinearGradient(0, mid, 0, mid + direction * 10);
      light.addColorStop(0, `rgba(${accent},0)`);
      light.addColorStop(1, `rgba(${accent},${brightness})`);
      let caps;
      for (let i = 0; i < count; i++) {
        if (Math.min(i + 1, count - i) / (count * .5) > ribbonReveal) continue;
        const height = samples[Math.floor(i * total / count)] * extent;
        if (height < .15) continue;
        const x = waveX + i * cell + gap * .5;
        // 间距和高光随柱体一起收回中线。
        const y = mid + direction * Math.min(4, height * .8);
        const tip = y + direction * (height - Math.min(.5, height / 2));
        ctx.globalAlpha = opacity * Math.min(1, height / 5);
        const top = up ? y - height : y;
        ctx.drawImage(texture, x, top, barW, height);
        const delta = i + .5 - cursor;
        const focus = Math.exp(-.5 * (delta / (delta < 0 ? 1.65 : 1.12)) ** 2);
        if (height > 5 && focus > .003) {
          const gain = up ? Math.min(1, (height - 5) / 18)
            : .20 * Math.min(1, (height - 5) / 12);
          ctx.globalAlpha = opacity * focus * gain;
          ctx.drawImage(wash, x, top, barW, height);
        }
        caps ??= new Path2D();
        caps.moveTo(x, tip);
        caps.lineTo(x + barW, tip);
      }
      ctx.globalAlpha = opacity;
      if (!caps) return;
      ctx.lineWidth = 1;
      ctx.strokeStyle = light;
      ctx.shadowBlur = blur;
      ctx.stroke(caps);
      ctx.shadowBlur = 0;
    }
    drawSide(ribbonFast, -1, max, textures.main, 1, 8.4);
    drawSide(ribbonSlow, 1, max * .62, textures.mirror, .456, 4.8);
    let progressX = 0, progressWidth = w * visualProgress;
    if (ribbonEraseActive && !ended) ribbonEraseActive = false;
    if (ribbonEraseActive) {
      const t = Math.min(1, (now - ribbonEraseStart) / 900);
      const extent = w * ribbonEraseFrom + ribbonPad;
      progressWidth = extent * Math.pow(1 - t, 3);
      progressX = w * ribbonEraseFrom - progressWidth;
      if (t >= 1) { ribbonEraseActive = false; erased = true; }
    } else if (progressWidth > .02) {
      progressX -= ribbonPad;
      progressWidth += ribbonPad;
    }
    if (progressWidth > .02) {
      // 仅光柱下方分段。两端直线和中间各段共用同一播放、擦除区间。
      const segments = new Path2D();
      const end = progressX + progressWidth;
      function addPiece(x, slot, width) {
        const from = Math.max(0, (progressX - x) / slot);
        const to = Math.min(1, (end - x) / slot);
        if (to > from)
          segments.rect(x + (slot - width) / 2 + from * width, mid - 1.5, (to - from) * width, 3);
      }
      addPiece(-ribbonPad, waveX + ribbonPad, waveX + ribbonPad);
      for (let i = 0; i < count && waveX + i * cell < end; i++)
        addPiece(waveX + i * cell, cell, barW);
      addPiece(waveX + waveW, waveX, waveX);
      ctx.shadowBlur = 10;
      ctx.fillStyle = `rgba(${accent},.828)`;
      ctx.fill(segments);
    }
    ctx.restore();
    return erased;
  }
  return {
    draw, enter, end, binCount: ribbonFast.length,
    cancelErase() { ribbonEraseActive = false; },
    reset() { ribbonFast.fill(0); ribbonSlow.fill(0); }
  };
}
