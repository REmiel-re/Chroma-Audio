      function isPlaybackActive() {
        return !audio.paused || !!(gapNext && !gapNext.paused);
      }
      $("#play").onclick = async () => {
        if (audio.paused) playCurrent();
        else audio.pause();
      };
      $("#previous").onclick = () =>
        selectTrack(
          currentTrack > 0 ? currentTrack - 1 : tracks.length - 1,
          isPlaybackActive(),
        );
      $("#next").onclick = () =>
        selectTrack(
          currentTrack < tracks.length - 1 ? currentTrack + 1 : 0,
          isPlaybackActive(),
        );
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
        $("#current").textContent = fmt(audio.currentTime);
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
        if (currentTrack < tracks.length - 1)
          selectTrack(currentTrack + 1, true);
        else if (listLoop && tracks.length) selectTrack(0, true);
        else {
          setIcon($("#play"), "i-play");
          if (visualMode === "ribbon") {
            ribbonEraseFrom = Math.max(visualProgress, 0.998);
            ribbonEraseStart = performance.now();
            ribbonEraseActive = true;
          }
        }
      };
      $("#seek").onpointerdown = () => (seeking = true);
      $("#seek").oninput = (e) => {
        if (isFinite(audio.duration))
          $("#current").textContent = fmt(
            (e.target.value / 1000) * audio.duration,
          );
      };
      $("#seek").onchange = (e) => {
        if (isFinite(audio.duration))
          audio.currentTime = (e.target.value / 1000) * audio.duration;
        seeking = false;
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
      $("#loop").onclick = (e) => {
        audio.loop = !audio.loop;
        e.currentTarget.classList.toggle("on", audio.loop);
        toast(audio.loop ? tr("loopOn") : tr("loopOff"));
      };
      $("#listLoop").onclick = (e) => {
        listLoop = !listLoop;
        e.currentTarget.classList.toggle("on", listLoop);
        renderPlaylist();
        saveState();
        toast(listLoop ? tr("listLoopOn") : tr("listLoopOff"));
      };
      function updatePreamp() {
        preampDb = +$("#preamp").value;
        $("#preampValue").textContent = preampDb.toFixed(1) + " dB";
        if (preGain && audioCtx)
          preGain.gain.setTargetAtTime(
            Math.pow(10, preampDb / 20),
            audioCtx.currentTime,
            0.02,
          );
        if (gapPreGain && audioCtx)
          gapPreGain.gain.setTargetAtTime(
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
          if (gapFilters[i] && audioCtx)
            gapFilters[i].gain.setTargetAtTime(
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
        if (spectrumRAF || !spectrumVisible || document.hidden) return;
        const loop = (now) => {
          spectrumRAF = 0;
          if (!spectrumVisible || document.hidden) return;
          drawSpectrum(now);
          spectrumRAF = requestAnimationFrame(loop);
        };
        spectrumRAF = requestAnimationFrame(loop);
      }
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
            .getPropertyValue("--accent-rgb")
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
        const r = canvas.getBoundingClientRect(),
          px = r.width * r.height,
          cap = document.fullscreenElement ? (px > 2600000 ? 1.1 : 1.35) : 2,
          d = Math.min(devicePixelRatio || 1, cap),
          cw = Math.round(r.width * d),
          ch = Math.round(r.height * d);
        viewW = r.width;
        viewH = r.height;
        if (canvas.width !== cw || canvas.height !== ch) {
          canvas.width = cw;
          canvas.height = ch;
          ctx.setTransform(d, 0, 0, d, 0, 0);
        }
      }
      let resizeDirty = true,
        viewW = 0,
        viewH = 0,
        binCacheKey = "",
        binCache = null,
        sampleRaw = new Float32Array(256),
        sampleValues = new Float32Array(256);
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
      function spawnParticles(cx, cy, base, accent, energy, now) {
        if (energy < 0.34 || now - lastBeat < 120) return;
        lastBeat = now;
        let count = Math.min(3, Math.max(1, Math.floor(energy * 3)));
        for (let i = 0; i < count; i++) {
          let a = Math.random() * Math.PI * 2,
            r = base * (0.92 + Math.random() * 0.12),
            speed = 0.14 + energy * 0.72 * Math.random();
          particles.push({
            x: cx + Math.cos(a) * r,
            y: cy + Math.sin(a) * r,
            vx: Math.cos(a) * speed,
            vy: Math.sin(a) * speed,
            life: 1,
            size: 2.4 + Math.random() * 3.2,
            color: accent,
            twinkle: Math.random() * 6.28,
          });
        }
        if (particles.length > 48) particles.splice(0, particles.length - 48);
      }
      function paintParticles(accent) {
        ctx.save();
        ctx.globalCompositeOperation = "lighter";
        ctx.shadowBlur = 0;
        for (let i = particles.length - 1; i >= 0; i--) {
          let p = particles[i];
          p.x += p.vx;
          p.y += p.vy;
          p.vx *= 0.994;
          p.vy *= 0.994;
          p.life -= 0.014;
          p.twinkle += 0.08;
          if (p.life <= 0) {
            particles.splice(i, 1);
            continue;
          }
          let alpha = p.life * (0.42 + 0.28 * Math.sin(p.twinkle)),
            size = Math.max(1, p.size * p.life);
          ctx.fillStyle = `rgba(${accent},${Math.max(0.05, alpha)})`;
          ctx.fillRect(p.x - size / 2, p.y - size / 2, size, size);
        }
        ctx.restore();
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
        if ((!visualEnabled && !visualTransitioning) || document.hidden || visualizationRunning) return;
        visualizationRunning = true; resizeDirty = true; draw();
      }
      function drawRibbon(w, h, accent) {
        if (!analyser || !data) return;
        analyser.getByteFrequencyData(data);
        const total=ribbonFast.length,count=36,stride=total/count,bins=frequencyBins(total),
          mid=h*.618,max=h*.3,waveW=w*.618,waveX=(w-waveW)*.5,cell=waveW/count,
          gap=Math.max(1.5,cell*.3),barW=Math.max(1,cell-gap);
        for(let i=0;i<total;i++){let sum=0,b=bins[i];for(let q=-2;q<=2;q++)sum+=data[Math.max(0,Math.min(data.length-1,b+q))];const v=Math.pow(sum/5/255,1.08);ribbonFast[i]+=(v-ribbonFast[i])*(v>ribbonFast[i]?.38:.13);ribbonSlow[i]+=(v-ribbonSlow[i])*(v>ribbonSlow[i]?.16:.055)}
        if(ribbonRevealActive){ribbonReveal=Math.min(1,ribbonReveal+(ribbonReveal<.72?.052:.105));if(ribbonReveal>=1)ribbonRevealActive=false}
        const top=ctx.createLinearGradient(0,mid-max,0,mid-4),mirror=ctx.createLinearGradient(0,mid+4,0,mid+max*.64);
        top.addColorStop(0,`rgba(${accent},.012)`);top.addColorStop(.58,`rgba(${accent},.16)`);top.addColorStop(.84,`rgba(${accent},.34)`);top.addColorStop(1,`rgba(${accent},.9)`);
        mirror.addColorStop(0,`rgba(${accent},.648)`);mirror.addColorStop(.55,`rgba(${accent},.24)`);mirror.addColorStop(1,`rgba(${accent},.025)`);
        const caps=new Path2D(),mirrorCaps=new Path2D();ctx.save();ctx.globalCompositeOperation="lighter";
        for(let i=0;i<count;i++){const edge=Math.min(i+1,count-i)/(count*.5);if(edge>ribbonReveal)continue;const source=Math.min(total-1,Math.floor(i*stride)),x=waveX+i*cell+gap*.5,topH=3+ribbonFast[source]*max,bottomH=2+ribbonSlow[source]*max*.62,topY=mid-4-topH,bottomY=mid+4+bottomH;ctx.fillStyle=top;ctx.fillRect(x,topY,barW,topH);ctx.fillStyle=mirror;ctx.fillRect(x,mid+4,barW,bottomH);caps.moveTo(x,topY+.5);caps.lineTo(x+barW,topY+.5);mirrorCaps.moveTo(x,bottomY-.5);mirrorCaps.lineTo(x+barW,bottomY-.5)}
        ctx.lineWidth=1;ctx.strokeStyle=`rgba(${accent},1)`;ctx.shadowColor=`rgb(${accent})`;ctx.shadowBlur=8.4;ctx.stroke(caps);ctx.globalAlpha=.456;ctx.shadowBlur=4.8;ctx.stroke(mirrorCaps);ctx.globalAlpha=1;ctx.shadowBlur=0;ctx.fillStyle="rgba(255,255,255,.11)";ctx.fillRect(0,mid-1,w,2);let progressX=0,progressWidth=w*visualProgress;if(ribbonEraseActive){const t=Math.min(1,(performance.now()-ribbonEraseStart)/900),eased=1-Math.pow(1-t,3),erased=ribbonEraseFrom*eased;progressX=w*erased;progressWidth=w*Math.max(0,ribbonEraseFrom-erased);if(t>=1){ribbonEraseActive=false;visualProgress=0}}if(progressWidth>.02){ctx.shadowBlur=10;ctx.fillStyle=`rgba(${accent},.828)`;ctx.fillRect(progressX,mid-1.5,progressWidth,3)}ctx.restore();
      }
      function draw() {
        cancelAnimationFrame(raf);
        const loop = (now) => {
          if (!visualizationRunning || (!visualEnabled && !visualTransitioning) || document.hidden) {
            visualizationRunning = false; raf = 0; return;
          }
          resize();
          const w = viewW || canvas.clientWidth,
            h = viewH || canvas.clientHeight,
            cx = w * (window.__ringCx ? window.__ringCx() : 0.5),
            cy = h * 0.49,
            accent = getComputedStyle(document.documentElement)
              .getPropertyValue("--accent-rgb")
              .trim(),
            base = Math.min(w, h) * 0.205;
          ctx.clearRect(0, 0, w, h);
          visualFade += ((audio.src ? 1 : 0) - visualFade) * 0.025;
          ctx.save();
          ctx.globalAlpha = Math.min(1, visualFade);
          if (document.querySelector(".visual").classList.contains("has-bg")) {
            let haze = ctx.createRadialGradient(
              cx,
              cy,
              base * 0.25,
              cx,
              cy,
              base * 2.4,
            );
            haze.addColorStop(0, `rgba(${accent},${0.075 * centerGlow})`);
            haze.addColorStop(0.45, `rgba(${accent},${0.028 * centerGlow})`);
            haze.addColorStop(1, "rgba(0,0,0,0)");
            ctx.fillStyle = haze;
            ctx.fillRect(0, 0, w, h);
          }
          let energy = 0;
          if (visualMode === "ribbon") drawRibbon(w, h, accent);
          else if (analyser) {
            waveformFade += ((waveformStarted ? 1 : 0) - waveformFade) * 0.035;
            ctx.save();
            let reveal = Math.max(0, Math.min(1, waveformFade)),
              revealEnd = -Math.PI / 2 + Math.PI * 2 * reveal;
            ctx.beginPath();
            ctx.moveTo(cx, cy);
            ctx.arc(cx, cy, Math.hypot(w, h), -Math.PI / 2, revealEnd);
            ctx.closePath();
            ctx.clip();
            analyser.getByteFrequencyData(data);
            let n = document.fullscreenElement ? 160 : 192,
              bins = frequencyBins(n),
              raw = sampleRaw,
              values = sampleValues;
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
              smoothRing[i] +=
                (v - smoothRing[i]) * (v > smoothRing[i] ? 0.24 : 0.1);
              values[i] = smoothRing[i];
              if (i < n * 0.28) energy += values[i] / (n * 0.28);
            }
            let glowTarget = Math.min(1, Math.max(0.12, energy * 1.7));
            centerGlow +=
              (glowTarget - centerGlow) *
              (glowTarget > centerGlow ? 0.2 : 0.065);
            spawnParticles(cx, cy, base, accent, energy, now || 0);
            ctx.save();
            ctx.translate(cx, cy);
            ctx.globalCompositeOperation = "lighter";
            const ringPath = new Path2D();
            for (let i = 0; i <= n; i++) {
              let j = i % n,
                a = (i / n) * Math.PI * 2 - Math.PI / 2,
                v = values[j],
                r = base + v * Math.min(w, h) * 0.19,
                x = Math.cos(a) * r,
                y = Math.sin(a) * r;
              i ? ringPath.lineTo(x, y) : ringPath.moveTo(x, y);
            }
            ringPath.closePath();
            const glowLayers = [
              { blur: 58, width: 8, alpha: 0.04 },
              { blur: 38, width: 6, alpha: 0.07 },
              { blur: 22, width: 3.8, alpha: 0.13 },
              { blur: 10, width: 2, alpha: 0.27 },
            ];
            ctx.shadowColor = `rgb(${accent})`;
            for (const g of glowLayers) {
              ctx.strokeStyle = `rgba(${accent},${g.alpha})`;
              ctx.lineWidth = g.width;
              ctx.shadowBlur = g.blur;
              ctx.stroke(ringPath);
            }
            ctx.strokeStyle = `rgba(${accent},.82)`;
            ctx.lineWidth = 1.45;
            ctx.shadowBlur = 5;
            ctx.stroke(ringPath);
            ctx.beginPath();
            for (let i = 0; i <= n; i++) {
              let j = i % n,
                a = (i / n) * Math.PI * 2 - Math.PI / 2,
                v = values[j],
                r = base - v * Math.min(w, h) * 0.045,
                x = Math.cos(a) * r,
                y = Math.sin(a) * r;
              i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
            }
            ctx.closePath();
            ctx.strokeStyle = "rgba(255,255,255,.18)";
            ctx.lineWidth = 0.85;
            ctx.shadowBlur = 3;
            ctx.stroke();
            ctx.shadowBlur = 0;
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
            (targetProgress < visualProgress ? 0.18 : 0.075);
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
          ctx.shadowBlur = 32;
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
          if (visualMode !== "ribbon") paintParticles(accent);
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
