      function isPlaybackActive() {
        return !audio.paused || !!(gapNext && !gapNext.paused);
      }
      $("#play").onclick = async () => {
        if (gapSwitching) pauseGapless();
        else if (audio.paused) playCurrent();
        else audio.pause();
      };
      $("#previous").onclick = () =>
        selectTrack(previousTrackIndex(), isPlaybackActive(), false, "previous");
      $("#next").onclick = () =>
        selectTrack(nextTrackIndex(), isPlaybackActive(), false, "next");
      audio.onplay = () => {
        if (!waveformStarted) {
          waveformFade = 0;
          waveformStarted = true;
          initialRevealDone = true;
        }
        setIcon($("#play"), "i-pause");
        setAttr("#play", "aria-label", "pause");
        renderPlaylist();
        startVisualization();
      };
      audio.onpause = () => {
        if (gapSwitching) return;
        setIcon($("#play"), "i-play");
        setAttr("#play", "aria-label", "play");
        renderPlaylist();
      };
      audio.onloadedmetadata = () =>
        ($("#duration").textContent = fmt(audio.duration));
      audio.ondurationchange = () =>
        ($("#duration").textContent = fmt(audio.duration));
      audio.ontimeupdate = () => {
        if (!seeking && isFinite(audio.duration)) {
          $("#seek").value = (audio.currentTime / audio.duration) * 1000;
          updateDarkRangeFill($("#seek"));
        }
        if (!seeking) $("#current").textContent = fmt(audio.currentTime);
        tryGapless();
      };
      audio.onerror = () => {
        const code = audio.error && audio.error.code;
        toast(code === 4 ? tr("badCodec") : tr("readFail"));
        $("#play").disabled = true;
      };
      audio.onended = () => {
        if (gapSwitching) return;
        if (audio.loop) return;
        const next = nextTrackIndex();
        if (next >= 0) selectTrack(next, true, false, "next");
        else {
          setIcon($("#play"), "i-play");
          if (visualMode === "ribbon") {
            ribbonEraseFrom = Math.max(visualProgress, 0.998);
            ribbonEraseStart = performance.now();
            ribbonEraseActive = true;
          }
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
      const spectrumCanvas = $("#spectrumCanvas"),
        spectrumCtx = spectrumCanvas.getContext("2d"),
        SPECTRUM_POINTS = 64,
        spectrumBeforeSmooth = new Float32Array(SPECTRUM_POINTS),
        spectrumAfterSmooth = new Float32Array(SPECTRUM_POINTS);
      let spectrumBeforeData = null,
        spectrumAfterData = null,
        spectrumBins = new Uint16Array(SPECTRUM_POINTS),
        spectrumMapDirty = true,
        spectrumVisible = false,
        spectrumSizeDirty = true,
        spectrumFrame = 0,
        spectrumW = 0,
        spectrumH = 0,
        spectrumRAF = 0;
      function stopSpectrumLoop() {
        cancelAnimationFrame(spectrumRAF);
        spectrumRAF = 0;
      }
      function startSpectrumLoop() {
        if (spectrumRAF || !spectrumVisible || document.hidden || document.fullscreenElement) return;
        const loop = (now) => {
          spectrumRAF = 0;
          if (!spectrumVisible || document.hidden || document.fullscreenElement) return;
          drawSpectrum(now);
          spectrumRAF = requestAnimationFrame(loop);
        };
        spectrumRAF = requestAnimationFrame(loop);
      }
      // The EQ card can still intersect the page behind the fullscreen player.
      document.addEventListener("fullscreenchange", () => {
        if (document.fullscreenElement) stopSpectrumLoop();
        else startSpectrumLoop();
      });
      new IntersectionObserver((entries) => {
        spectrumVisible = entries[0].isIntersecting;
        if (spectrumVisible) startSpectrumLoop();
        else stopSpectrumLoop();
      }, {
        rootMargin: "100px",
      }).observe($("#spectrumCard"));
      new ResizeObserver(() => (spectrumSizeDirty = true)).observe(
        spectrumCanvas,
      );
      function prepareSpectrum() {
        if (!audioCtx || !beforeAnalyser) return;
        if (spectrumSizeDirty) {
          let r = spectrumCanvas.getBoundingClientRect(),
            d = Math.min(devicePixelRatio || 1, 2),
            w = Math.max(1, Math.round(r.width * d)),
            h = Math.max(1, Math.round(r.height * d));
          if (spectrumCanvas.width !== w || spectrumCanvas.height !== h) {
            spectrumCanvas.width = w;
            spectrumCanvas.height = h;
          }
          spectrumCtx.setTransform(d, 0, 0, d, 0, 0);
          spectrumW = r.width;
          spectrumH = r.height;
          spectrumSizeDirty = false;
        }
        spectrumCtx.clearRect(0, 0, spectrumW, spectrumH);
        if (spectrumMapDirty) {
          let ny = audioCtx.sampleRate / 2,
            n = beforeAnalyser.frequencyBinCount;
          for (let i = 0; i < SPECTRUM_POINTS; i++) {
            let hz = 31 * Math.pow(16000 / 31, i / (SPECTRUM_POINTS - 1));
            spectrumBins[i] = Math.min(
              n - 1,
              Math.max(1, Math.round((hz / ny) * n)),
            );
          }
          spectrumMapDirty = false;
        }
      }
      function spectrumPath(vals, w, h) {
        let path = new Path2D(),
          pad = 8,
          innerH = h - 16,
          n = SPECTRUM_POINTS,
          px = (i) => (Math.max(0, Math.min(n - 1, i)) / (n - 1)) * w,
          py = (i) =>
            pad + (1 - vals[Math.max(0, Math.min(n - 1, i))]) * innerH;
        path.moveTo(0, py(0));
        for (let i = 0; i < n - 1; i++) {
          let x0 = px(i - 1),
            y0 = py(i - 1),
            x1 = px(i),
            y1 = py(i),
            x2 = px(i + 1),
            y2 = py(i + 1),
            x3 = px(i + 2),
            y3 = py(i + 2);
          path.bezierCurveTo(
            x1 + (x2 - x0) / 6,
            y1 + (y2 - y0) / 6,
            x2 - (x3 - x1) / 6,
            y2 - (y3 - y1) / 6,
            x2,
            y2,
          );
        }
        return path;
      }
      function spectrumArea(vals, w, h) {
        let p = spectrumPath(vals, w, h);
        p.lineTo(w, h - 8);
        p.lineTo(0, h - 8);
        p.closePath();
        return p;
      }
      function drawSpectrum(now) {
        if (!spectrumVisible || document.hidden || !beforeAnalyser || !analyser)
          return;
        if (++spectrumFrame % 2) return;
        prepareSpectrum();
        if (!spectrumBeforeData || !spectrumAfterData) return;
        beforeAnalyser.getFloatFrequencyData(spectrumBeforeData);
        analyser.getFloatFrequencyData(spectrumAfterData);
        let active = !audio.paused && !!audio.src;
        $("#spectrumEmpty").classList.toggle("hidden", active);
        let peak = -96;
        for (let i = 0; i < SPECTRUM_POINTS; i++) {
          let b = spectrumBins[i];
          peak = Math.max(peak, spectrumBeforeData[b], spectrumAfterData[b]);
        }
        let floor = Math.max(-96, peak - 62);
        for (let i = 0; i < SPECTRUM_POINTS; i++) {
          let b = spectrumBins[i],
            beforeDb = spectrumBeforeData[b],
            afterDb = spectrumAfterData[b];
          if (!isFinite(beforeDb)) beforeDb = -96;
          if (!isFinite(afterDb)) afterDb = -96;
          let base = (beforeDb - floor) / 62,
            delta = Math.max(-12, Math.min(12, afterDb - beforeDb)),
            bv = Math.max(0, Math.min(1, base)),
            av = Math.max(0, Math.min(1, base + delta / 24)),
            bs = spectrumBeforeSmooth[i],
            as = spectrumAfterSmooth[i];
          spectrumBeforeSmooth[i] += (bv - bs) * (bv > bs ? 0.34 : 0.12);
          spectrumAfterSmooth[i] += (av - as) * (av > as ? 0.38 : 0.13);
        }
        let c = spectrumCtx,
          w = spectrumW,
          h = spectrumH,
          accent = getComputedStyle(document.documentElement)
            .getPropertyValue("--ui-rgb")
            .trim();
        c.clearRect(0, 0, w, h);
        c.save();
        c.strokeStyle = "rgba(255,255,255,.055)";
        c.lineWidth = 1;
        for (let y = 0; y <= 4; y++) {
          let yy = 8 + ((h - 16) * y) / 4;
          c.beginPath();
          c.moveTo(0, yy);
          c.lineTo(w, yy);
          c.stroke();
        }
        let before = spectrumPath(spectrumBeforeSmooth, w, h),
          after = spectrumPath(spectrumAfterSmooth, w, h),
          area = spectrumArea(spectrumAfterSmooth, w, h);
        let g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, `rgba(${accent},.11)`);
        g.addColorStop(1, `rgba(${accent},0)`);
        c.fillStyle = g;
        c.fill(area);
        c.strokeStyle = "rgba(220,222,216,.25)";
        c.lineWidth = 1;
        c.shadowBlur = 0;
        c.stroke(before);
        c.globalCompositeOperation = "lighter";
        c.strokeStyle = `rgba(${accent},.16)`;
        c.lineWidth = 6;
        c.shadowColor = `rgb(${accent})`;
        c.shadowBlur = 14;
        c.stroke(after);
        c.strokeStyle = `rgba(${accent},.92)`;
        c.lineWidth = 1.65;
        c.shadowBlur = 4;
        c.stroke(after);
        c.restore();
      }
      function resize(force = false) {
        if (!force && !resizeDirty) return;
        resizeDirty = false;
        // Measure the untransformed viewport. The ribbon extends left for parallax.
        const space = $("#motionSpace"), moving = space.clientWidth > 0;
        const { width, height } = (moving ? space : canvas).getBoundingClientRect(),
          px = width * height,
          cap = document.fullscreenElement ? (px > 2600000 ? 1.1 : 1.35) : 2,
          d = Math.min(devicePixelRatio || 1, cap),
          pad = moving ? Math.max(0, canvas.clientWidth - space.clientWidth) : 0,
          cw = Math.round((width + pad) * d),
          ch = Math.round(height * d);
        viewW = width;
        viewH = height;
        ribbonPad = pad;
        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw;
          canvas.height = ch;
        }
        ctx.setTransform(d, 0, 0, d, pad * d, 0);
      }
      let resizeDirty = true,
        viewW = 0,
        viewH = 0,
        ribbonPad = 0,
        binCacheKey = "",
        binCache = null,
        sampleRaw = new Float32Array(256);
      function frequencyBins(n) {
        const nyquist = audioCtx.sampleRate / 2,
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
      // 按实际间隔换算平滑系数，保留浏览器原生刷新率。
      const blend = (factor, frames) => 1 - Math.pow(1 - factor, frames);
      const ringEcho = new Float32Array(256), ringTail = new Float32Array(256);
      const ringWake = new Float32Array(256);
      const ringX = new Float32Array(256), ringY = new Float32Array(256);
      let ringPoints = 0, bassAverage = 0, bassPrevious = 0;
      function resetVisualizerSamples() {
        particles.length = 0;
        smoothRing.fill(0);
        ringEcho.fill(0);
        ringTail.fill(0);
        ringWake.fill(0);
        ribbonFast.fill(0);
        ribbonSlow.fill(0);
        bassAverage = bassPrevious = 0;
        lastBeat = -Infinity;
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
      function spawnParticles(cx, cy, base, scale, now, dt) {
        // 取约 35–150 Hz 的起音，持续低音不会连续发射。
        const hzPerBin = audioCtx.sampleRate / analyser.fftSize;
        const first = Math.max(1, Math.round(35 / hzPerBin));
        const last = Math.max(first, Math.round(150 / hzPerBin));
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
          const j = Math.floor(Math.random() * ringPoints);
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

      const ribbonFast = new Float32Array(96), ribbonSlow = new Float32Array(96);
      let ribbonReveal = visualMode === "ribbon" ? 0 : 1,
        ribbonRevealActive = visualMode === "ribbon",
        ribbonRevealPlayed = visualMode === "ribbon",
        visualizationRunning = false, visualTransitioning = false;
      function stopVisualization() {
        visualizationRunning = false; cancelAnimationFrame(raf); raf = 0;
      }
      function startVisualization() {
        if (!audio.src || (!visualEnabled && !visualTransitioning) || document.hidden || visualizationRunning) return;
        visualizationRunning = true; resizeDirty = true; draw();
      }
      // C1 柱身流光。缓存带静态抖动的透明度蒙版，换色时只需重新着色。
      let ribbonTextures, ribbonWashMask;
      function ribbonWash(accent, up) {
        if (!ribbonWashMask) {
          const mask = document.createElement("canvas");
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
        const strip = document.createElement("canvas");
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
          const strip = document.createElement("canvas");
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
      function drawRibbon(w, h, accent, frames = 1) {
        if (!analyser || !data) return;
        analyser.getByteFrequencyData(data);
        const total = ribbonFast.length, count = 36, bins = frequencyBins(total),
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
        const cursor = audio.ended ? Infinity : (w * visualProgress - waveX) / cell;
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
        if (ribbonEraseActive && !audio.ended) ribbonEraseActive = false;
        if (ribbonEraseActive) {
          const t = Math.min(1, (performance.now() - ribbonEraseStart) / 900);
          const extent = w * ribbonEraseFrom + ribbonPad;
          progressWidth = extent * Math.pow(1 - t, 3);
          progressX = w * ribbonEraseFrom - progressWidth;
          if (t >= 1) { ribbonEraseActive = false; visualProgress = 0; }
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
      }
      function draw() {
        cancelAnimationFrame(raf);
        let previousFrame = null;
        const loop = (now) => {
          if (!visualizationRunning || (!visualEnabled && !visualTransitioning) || document.hidden) {
            visualizationRunning = false; raf = 0; return;
          }
          const dt = previousFrame === null ? 1000 / 60 : Math.max(0, Math.min(80, now - previousFrame));
          previousFrame = now;
          const frames = dt / (1000 / 60);
          resize();
          const w = viewW || canvas.clientWidth,
            h = viewH || canvas.clientHeight,
            cx = w * (window.__ringCx ? window.__ringCx() : 0.5),
            cy = h * 0.49,
            accent = getComputedStyle(document.documentElement)
              .getPropertyValue("--ui-rgb")
              .trim(),
            base = Math.min(w, h) * 0.205;
          if (document.fullscreenElement) fullscreenMotion.frame(dt, now, w, h);
          ctx.clearRect(-ribbonPad, 0, w + ribbonPad, h);
          visualFade += ((audio.src ? 1 : 0) - visualFade) * blend(.025, frames);
          ctx.save();
          ctx.globalAlpha = Math.min(1, visualFade);
          if (visualMode === "ribbon") drawRibbon(w, h, accent, frames);
          else if (analyser) {
            waveformFade += ((waveformStarted ? 1 : 0) - waveformFade) * blend(.035, frames);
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
            analyser.getByteFrequencyData(data);
            let n = document.fullscreenElement ? 160 : 192,
              bins = frequencyBins(n),
              raw = sampleRaw;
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
            spawnParticles(cx, cy, base, Math.min(w, h), now, dt);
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
          let targetProgress =
            visualMode === "ribbon" && audio.ended
              ? 0
              : isFinite(audio.duration) && audio.duration > 0
                ? Math.max(0, Math.min(1, audio.currentTime / audio.duration))
                : 0;
          trackTransition = Math.max(0, trackTransition - 0.018);
          visualProgress +=
            (targetProgress - visualProgress) *
            blend(targetProgress < visualProgress ? .18 : .075, frames);
          if (progressWipe < 1) {
            let t = Math.min(
              1,
              Math.max(
                0,
                ((now || performance.now()) - progressWipeStart) / 1050,
              ),
            );
            progressWipe = 1 - Math.pow(1 - t, 3);
          }
          let pr = base + Math.min(w, h) * 0.034,
            startA = -Math.PI / 2;
          if (visualMode !== "ribbon") {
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
          }
          if (visualMode !== "ribbon") paintParticles(accent, now);
          ctx.restore();
          raf = requestAnimationFrame(loop);
        };
        visualizationRunning = true;
        loop(performance.now());
      }
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          stopVisualization();
          stopSpectrumLoop();
        } else {
          if (visualEnabled) startVisualization();
          if (spectrumVisible) startSpectrumLoop();
        }
      });
      window.addEventListener("resize", () => {
        resizeDirty = true;
        resize(true);
      });
      new ResizeObserver(() => {
        resizeDirty = true;
      }).observe(canvas);
      resize(true);
