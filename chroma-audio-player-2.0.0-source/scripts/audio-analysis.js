      function audioInfo(file) {
        const mb = (file.size / 1048576).toFixed(file.size > 10485760 ? 0 : 1);
        return `${file.type || tr("unknownCodec")} · ${mb} MB · ${tr("passthrough")}`;
      }
      function initAudioGraph() {
        if (audioCtx) return;
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) {
          toast(tr("noViz"));
          return;
        }
        // Prefer a little scheduling headroom over instrument-style latency.
        // Keep the same context across visibility changes and track switches.
        audioCtx = new AC({ latencyHint: 0.04 });
        source = audioCtx.createMediaElementSource(audio);
        analyser = audioCtx.createAnalyser();
        beforeAnalyser = audioCtx.createAnalyser();
        outputGain = audioCtx.createGain();
        const silentTap = audioCtx.createGain();
        silentTap.gain.value = 0;
        for (const a of [analyser, beforeAnalyser]) {
          a.fftSize = 4096;
          a.smoothingTimeConstant = 0.72;
          a.minDecibels = -96;
          a.maxDecibels = -18;
        }
        // Share the input across both tracks during gapless handoff.
        gaplessMainGain = audioCtx.createGain();
        spatialInput = audioCtx.createGain();
        source.connect(gaplessMainGain).connect(spatialInput);
        spatialInput.connect(beforeAnalyser);
        beforeAnalyser.connect(silentTap);
        silentTap.connect(audioCtx.destination);
        let eqFreqs = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000],
          node = spatialInput;
        eqFilters = eqFreqs.map((f, i) => {
          let q = audioCtx.createBiquadFilter();
          q.type =
            i === 0
              ? "lowshelf"
              : i === eqFreqs.length - 1
                ? "highshelf"
                : "peaking";
          q.frequency.value = f;
          if (q.type === "peaking") q.Q.value = 1.15;
          q.gain.value = eqEnabled
            ? +document.querySelector(`[data-eq="${i}"]`).value
            : 0;
          node.connect(q);
          node = q;
          return q;
        });
        preGain = audioCtx.createGain();
        preGain.gain.value = Math.pow(10, preampDb / 20);
        manualMix = audioCtx.createGain();
        spatialMix = audioCtx.createGain();
        spatialMix.gain.value = 0;
        node.connect(preGain).connect(manualMix).connect(analyser);
        spatialMix.connect(analyser);
        analyser.connect(outputGain);
        outputGain.connect(audioCtx.destination);
        outputGain.gain.value = muted ? 0 : outputVolume;
        audio.volume = 1;
        data = new Uint8Array(analyser.frequencyBinCount);
        spectrumBeforeData = new Float32Array(beforeAnalyser.frequencyBinCount);
        spectrumAfterData = new Float32Array(analyser.frequencyBinCount);
        spectrumMapDirty = true;
      }
      function fftMagnitudes(input) {
        const n = input.length,
          re = new Float64Array(n),
          im = new Float64Array(n);
        for (let i = 0; i < n; i++)
          re[i] =
            input[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
        for (let i = 1, j = 0; i < n; i++) {
          let bit = n >> 1;
          for (; j & bit; bit >>= 1) j ^= bit;
          j ^= bit;
          if (i < j) {
            let t = re[i];
            re[i] = re[j];
            re[j] = t;
          }
        }
        for (let len = 2; len <= n; len <<= 1) {
          let ang = (-2 * Math.PI) / len,
            wr0 = Math.cos(ang),
            wi0 = Math.sin(ang);
          for (let i = 0; i < n; i += len) {
            let wr = 1,
              wi = 0;
            for (let j = 0; j < len / 2; j++) {
              let u = i + j,
                v = u + len / 2,
                tr = re[v] * wr - im[v] * wi,
                ti = re[v] * wi + im[v] * wr;
              re[v] = re[u] - tr;
              im[v] = im[u] - ti;
              re[u] += tr;
              im[u] += ti;
              let nw = wr * wr0 - wi * wi0;
              wi = wr * wi0 + wi * wr0;
              wr = nw;
            }
          }
        }
        let out = new Float64Array(n / 2);
        for (let i = 0; i < out.length; i++)
          out[i] = re[i] * re[i] + im[i] * im[i];
        return out;
      }
      function cleanMetaText(v) {
        return String(v || "")
          .replace(/\0/g, "")
          .trim();
      }
      function readTextFrame(view, off, size) {
        if (size <= 1) return "";
        let enc = view.getUint8(off),
          bytes = new Uint8Array(
            view.buffer,
            view.byteOffset + off + 1,
            size - 1,
          ),
          txt = "";
        try {
          if (enc === 1) {
            let le = bytes[0] === 255 && bytes[1] === 254,
              bom = bytes[0] === 254 && bytes[1] === 255;
            txt = new TextDecoder(
              le ? "utf-16le" : bom ? "utf-16be" : "utf-16le",
            ).decode(bytes.subarray(le || bom ? 2 : 0));
          } else if (enc === 2) txt = new TextDecoder("utf-16be").decode(bytes);
          else if (enc === 3) txt = new TextDecoder("utf-8").decode(bytes);
          else txt = new TextDecoder("latin1").decode(bytes);
        } catch (e) {
          txt = new TextDecoder().decode(bytes);
        }
        return cleanMetaText(txt);
      }
      function syncsafe(a, b, c, d) {
        return (
          (a & 127) * 2097152 + (b & 127) * 16384 + (c & 127) * 128 + (d & 127)
        );
      }
      function parseID3(buf) {
        let u = new Uint8Array(buf),
          v = new DataView(buf),
          m = {};
        if (
          buf.byteLength < 10 ||
          String.fromCharCode(...u.subarray(0, 3)) !== "ID3"
        )
          return m;
        let ver = u[3],
          size = syncsafe(u[6], u[7], u[8], u[9]),
          off = 10,
          end = Math.min(buf.byteLength, 10 + size),
          map =
            ver === 2
              ? { TT2: "title", TP1: "artist", TAL: "album", TRK: "track" }
              : { TIT2: "title", TPE1: "artist", TALB: "album", TRCK: "track" };
        while (off + (ver === 2 ? 6 : 10) <= end) {
          let hs = ver === 2 ? 6 : 10,
            id = String.fromCharCode(
              ...u.subarray(off, off + (ver === 2 ? 3 : 4)),
            ),
            sz =
              ver === 2
                ? (u[off + 3] << 16) | (u[off + 4] << 8) | u[off + 5]
                : ver === 4
                  ? syncsafe(u[off + 4], u[off + 5], u[off + 6], u[off + 7])
                  : v.getUint32(off + 4);
          if (!id.replace(/\0/g, "").trim() || sz <= 0 || off + hs + sz > end)
            break;
          if (map[id]) m[map[id]] = readTextFrame(v, off + hs, sz);
          off += hs + sz;
        }
        if (
          !Object.keys(m).length &&
          buf.byteLength >= 128 &&
          String.fromCharCode(
            ...u.subarray(buf.byteLength - 128, buf.byteLength - 125),
          ) === "TAG"
        ) {
          let dec = (a, b) =>
            cleanMetaText(new TextDecoder("latin1").decode(u.subarray(a, b)));
          let o = buf.byteLength - 128;
          m.title = dec(o + 3, o + 33);
          m.artist = dec(o + 33, o + 63);
          m.album = dec(o + 63, o + 93);
          if (u[o + 125] === 0 && u[o + 126]) m.track = String(u[o + 126]);
        }
        return m;
      }
      function atomName(buf, off) {
        return String.fromCharCode(...new Uint8Array(buf, off + 4, 4));
      }
      function parseMp4Meta(buf) {
        let v = new DataView(buf),
          m = {},
          map = {
            "©nam": "title",
            "©ART": "artist",
            aART: "artist",
            "©alb": "album",
            trkn: "track",
          };
        function walk(st, en) {
          for (let o = st; o + 8 <= en; ) {
            let sz = v.getUint32(o),
              name = atomName(buf, o);
            if (sz === 1 && o + 16 <= en) sz = Number(v.getBigUint64(o + 8));
            if (sz < 8 || o + sz > en) break;
            let ae = o + sz;
            if (["moov", "udta", "meta", "ilst"].includes(name))
              walk(o + (name === "meta" ? 12 : 8), ae);
            else if (map[name]) {
              for (let d = o + 8; d + 16 <= ae; ) {
                let ds = v.getUint32(d),
                  dn = atomName(buf, d);
                if (ds < 16 || d + ds > ae) break;
                if (dn === "data") {
                  if (name === "trkn") {
                    let no = v.getUint16(d + 18);
                    if (no) m.track = String(no);
                  } else
                    m[map[name]] = cleanMetaText(
                      new TextDecoder("utf-8").decode(
                        new Uint8Array(buf, d + 16, ds - 16),
                      ),
                    );
                  break;
                }
                d += ds;
              }
            }
            o = ae;
          }
        }
        walk(0, buf.byteLength);
        return m;
      }
      function parseVorbisComments(buf) {
        let u = new Uint8Array(buf),
          v = new DataView(buf),
          m = {},
          start = -1;
        for (let sig of [
          new TextEncoder().encode("OpusTags"),
          new Uint8Array([3, 118, 111, 114, 98, 105, 115]),
        ]) {
          outer: for (let i = 0; i + sig.length < u.length; i++) {
            for (let j = 0; j < sig.length; j++)
              if (u[i + j] !== sig[j]) continue outer;
            start = i + sig.length;
            break;
          }
          if (start >= 0) break;
        }
        if (start < 0 && String.fromCharCode(...u.subarray(0, 4)) === "fLaC") {
          let o = 4;
          while (o + 4 < u.length) {
            let type = u[o] & 127,
              len = (u[o + 1] << 16) | (u[o + 2] << 8) | u[o + 3];
            if (type === 4) {
              start = o + 4;
              break;
            }
            o += 4 + len;
          }
        }
        if (start < 0 || start + 4 > u.length) return m;
        try {
          let o = start,
            read = () => {
              let n = v.getUint32(o, true);
              o += 4;
              let x = new TextDecoder("utf-8").decode(u.subarray(o, o + n));
              o += n;
              return x;
            };
          read();
          let count = v.getUint32(o, true);
          o += 4;
          for (let i = 0; i < count && o + 4 <= u.length; i++) {
            let line = read(),
              k = line.indexOf("=");
            if (k < 1) continue;
            let key = line.slice(0, k).toUpperCase(),
              val = cleanMetaText(line.slice(k + 1)),
              map = {
                TITLE: "title",
                ARTIST: "artist",
                ALBUM: "album",
                TRACKNUMBER: "track",
              };
            if (map[key] && !m[map[key]]) m[map[key]] = val;
          }
        } catch (e) {}
        return m;
      }
      function parseWavInfo(buf) {
        let u = new Uint8Array(buf),
          v = new DataView(buf),
          m = {},
          map = { INAM: "title", IART: "artist", IPRD: "album", ITRK: "track" };
        if (String.fromCharCode(...u.subarray(0, 4)) !== "RIFF") return m;
        for (let o = 12; o + 8 <= u.length; ) {
          let id = String.fromCharCode(...u.subarray(o, o + 4)),
            n = v.getUint32(o + 4, true);
          if (map[id])
            m[map[id]] = cleanMetaText(
              new TextDecoder("latin1").decode(u.subarray(o + 8, o + 8 + n)),
            );
          o += 8 + n + (n & 1);
        }
        return m;
      }
      // 在 decodeAudioData 接管缓冲区之前读取标签，每首只读一次完整文件。
      function parseMeta(file, buf) {
        let m = parseID3(buf);
        const ext = file.name.split(".").pop().toLowerCase();
        if (!Object.keys(m).length && /^(m4a|mp4|aac)$/.test(ext))
          m = parseMp4Meta(buf);
        if (!Object.keys(m).length && /^(flac|ogg|oga|opus)$/.test(ext))
          m = parseVorbisComments(buf);
        if (!Object.keys(m).length && /^(wav|wave)$/.test(ext))
          m = parseWavInfo(buf);
        return m;
      }

      function measureMaxHz(buffer) {
        const n = 4096,
          ch = buffer.getChannelData(0),
          sum = new Float64Array(n / 2),
          windows = Math.min(
            28,
            Math.max(8, Math.floor(buffer.duration / 3)),
          );
        for (let w = 0; w < windows; w++) {
          let center = Math.floor(((w + 0.5) / windows) * ch.length),
            start = Math.max(0, Math.min(ch.length - n, center - n / 2)),
            frame = new Float64Array(n);
          for (let i = 0; i < n && start + i < ch.length; i++)
            frame[i] = ch[start + i];
          let mag = fftMagnitudes(frame);
          for (let i = 1; i < mag.length; i++) sum[i] += mag[i];
        }
        let total = 0;
        for (let i = 1; i < sum.length; i++) total += sum[i];
        let cumulative = 0,
          last = 1,
          cut = total * 0.997;
        for (let i = 1; i < sum.length; i++) {
          cumulative += sum[i];
          if (cumulative < cut) last = i;
        }
        let hz = (last * buffer.sampleRate) / n,
          maxHz = Math.max(4500, Math.min(20000, Math.ceil(hz / 500) * 500));
        return maxHz;
      }

      function updateTrackMeta(track) {
        const index = tracks.indexOf(track);
        if (index < 0) return;
        // 只改对应行，后台解析不重建整个列表，也不会打断拖动。
        const row = playlistEl.querySelector(`[data-i="${index}"]`);
        if (row) {
          row.querySelector(".playlist-name").textContent = trackTitle(track);
          row.querySelector(".playlist-meta").textContent = metaLine(track);
        }
        if (index === currentTrack) {
          renderSongInfo(track);
        }
      }

      async function analyzeTrack(track) {
        let maxHz = track.maxHz;
        try {
          const bytes = await track.file.arrayBuffer();
          if (!tracks.includes(track)) return;
          if (!track.meta) {
            try {
              track.meta = parseMeta(track.file, bytes);
            } catch (error) {
              // 解析异常时保留文件名，下次恢复单独重试标签解析。
              console.warn("Metadata unavailable", error);
            }
            if (track.meta) updateTrackMeta(track);
          }
          if (!maxHz) {
            // Analysis never needs a device. Opening and closing a live output
            // for each pending track competes with the player's audio stream.
            const decoder = new OfflineAudioContext(1, 1, 48000);
            const decoded = await decoder.decodeAudioData(bytes);
            if (!tracks.includes(track)) return;
            maxHz = measureMaxHz(decoded);
          }
        } catch (error) {
          if (tracks[currentTrack] === track && !maxHz) toast(tr("analysisFallback"));
        } finally {
          track.analyzing = false;
          if (tracks.includes(track)) {
            // 16000 仅作本次失败时的临时值，成功测得的 16000 则正常缓存。
            track.maxHz = maxHz || 16000;
            if (maxHz || track.meta) cacheAnalysis(track, maxHz);
          }
        }
      }

      // 按曲目对象排队，拖动排序不改变任务归属。所有导入批次共享两个名额。
      const ANALYSIS_LIMIT = 2;
      const analysisQueue = new Map();
      let runningAnalyses = 0;

      function queueAnalysis(list) {
        for (const track of list) {
          if (track.analyzing || (track.maxHz && track.meta)) continue;
          track.analyzing = true;
          track.analysisPromise = new Promise((resolve) => analysisQueue.set(track, resolve));
        }
        // 本轮导入或恢复先完成 selectTrack，再优先处理选中项。
        queueMicrotask(runAnalysisQueue);
      }

      function cancelAnalysis(track) {
        const resolve = analysisQueue.get(track);
        if (!resolve) return;
        analysisQueue.delete(track);
        track.analyzing = false;
        resolve();
      }

      document.addEventListener("visibilitychange", () => {
        if (!document.hidden) runAnalysisQueue();
      });
      function runAnalysisQueue() {
        const limit = document.hidden ? 1 : ANALYSIS_LIMIT;
        while (runningAnalyses < limit && analysisQueue.size) {
          const selected = tracks[currentTrack];
          const track = analysisQueue.has(selected) ? selected : analysisQueue.keys().next().value;
          const resolve = analysisQueue.get(track);
          analysisQueue.delete(track);
          runningAnalyses++;
          analyzeTrack(track).finally(() => {
            runningAnalyses--;
            resolve();
            runAnalysisQueue();
          });
        }
      }
