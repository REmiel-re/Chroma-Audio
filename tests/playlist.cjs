// Development-only smoke test. Run with Node and Playwright, using an isolated browser.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { chromium } = require("playwright");

function silentWav(size = 88244) {
  const wav = Buffer.alloc(size);
  wav.write("RIFF");
  wav.writeUInt32LE(size - 8, 4);
  wav.write("WAVEfmt ", 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(44100, 24);
  wav.writeUInt32LE(88200, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36);
  wav.writeUInt32LE(size - 44, 40);
  return wav;
}

async function testAnalysis(browser, url) {
  const page = await browser.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const stats = window.stats = { reads: [], decodes: 0, active: 0, peak: 0 };
    const read = File.prototype.arrayBuffer;
    File.prototype.arrayBuffer = function () {
      if (this.name.endsWith(".wav")) stats.reads.push(this.name);
      return read.call(this);
    };
    const decode = OfflineAudioContext.prototype.decodeAudioData;
    OfflineAudioContext.prototype.decodeAudioData = async function (bytes) {
      stats.decodes++;
      stats.peak = Math.max(stats.peak, ++stats.active);
      try {
        if (window.hold) await window.hold;
        if (window.failOnce) {
          window.failOnce = false;
          throw new Error("Simulated decoder failure");
        }
        return await decode.call(this, bytes);
      } finally {
        stats.active--;
      }
    };
  });
  const idle = async () => {
    await page.waitForFunction(() => !restoring && !librarySaving && !libraryError &&
      !runningAnalyses && !analysisQueue.size && tracks.every((t) => !t.analyzing));
    // A following read waits for any previously queued cache writes.
    await page.evaluate(() => dbGet("playlist"));
    return page.evaluate(() => window.stats);
  };
  const refresh = async () => {
    await page.reload();
    return idle();
  };
  const song = (name) => {
    const tag = Buffer.alloc(16);
    tag.write("INAM");
    tag.writeUInt32LE(8, 4);
    tag.write("Title " + name, 8);
    const buffer = Buffer.concat([silentWav(), tag]);
    buffer.writeUInt32LE(buffer.length - 8, 4);
    return { name: name + ".wav", mimeType: "audio/wav", buffer };
  };
  await page.goto(url);
  await idle();
  await page.evaluate(() => { window.hold = new Promise((r) => { window.release = r; }); });
  await page.setInputFiles("#audioInput", ["A", "B", "C", "D", "E", "F"].map(song));
  await page.waitForFunction(() => window.stats.active === 2);
  await page.evaluate(() => { selectTrack(5); window.release(); });
  const cold = await idle();
  assert.equal(cold.peak, 2);
  assert.equal(cold.reads[2], "F.wav");
  assert.equal(cold.reads.length, 6);
  assert.equal(cold.decodes, 6);
  const view = () => page.evaluate(() => tracks.map((t) => [t.id, t.meta.title, t.maxHz]));
  const expected = await view();
  const warm = await refresh();
  assert.deepEqual(await view(), expected);
  assert.equal(await page.textContent("#trackName"), "Title F");
  assert.equal(await page.isDisabled("#play"), false);
  assert.deepEqual(warm.reads, []);
  assert.equal(warm.decodes, 0);
  console.log("PASS  analysis cold / warm", cold, warm);

  await page.evaluate(async () => {
    const key = "analysis:" + tracks[3].id;
    await dbSet(key, { ...await dbGet(key), version: -1 });
  });
  const stale = await refresh();
  assert.deepEqual(stale.reads, ["D.wav"]);
  assert.equal(stale.decodes, 1);
  assert.deepEqual(await view(), expected);
  await page.evaluate(() => { window.failOnce = true; });
  await page.setInputFiles("#audioInput", song("G"));
  const added = await idle();
  assert.deepEqual(added.reads, ["D.wav", "G.wav"]);
  assert.equal(await page.evaluate(() => tracks.at(-1).maxHz), 16000);
  assert.equal(await page.evaluate(async () => (await dbGet("analysis:" + tracks.at(-1).id)).maxHz), null);
  const retry = await refresh();
  assert.deepEqual(retry.reads, ["G.wav"]);
  assert.equal(retry.decodes, 1);
  assert.equal((await refresh()).decodes, 0);
  console.log("PASS  selective version invalidation, new tracks, fallback and retry");

  await page.evaluate(() => { window.hold = new Promise((r) => { window.release = r; }); });
  await page.setInputFiles("#audioInput", ["H", "I", "J"].map(song));
  await page.waitForFunction(() => window.stats.active === 2 && !librarySaving);
  const removed = await page.evaluate(() => {
    const ids = [tracks[7].id, tracks[9].id];
    removeTrack(9);
    removeTrack(7);
    window.release();
    return ids;
  });
  const finalStats = await idle();
  assert.equal(finalStats.decodes, 2);
  for (const id of removed) {
    assert.equal(await page.evaluate((id) => dbGet("analysis:" + id), id), undefined);
  }
  assert.equal((await refresh()).decodes, 0);
  assert.equal(await page.evaluate(() => tracks.at(-1).meta.title), "Title I");
  assert.deepEqual(errors, []);
  console.log("PASS  removal while decoding and queued");
  await page.close();
}

async function testPlaylistView(browser, url) {
  const page = await browser.newPage({ reducedMotion: "no-preference" });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.waitForFunction(() => !restoring);
  const longName = "漫长的夏日 · Summer Evening (Extended Mix) ".repeat(5).trim();
  await page.evaluate((name) => {
    for (let i = 0; i < 80; i++) {
      tracks.push({ id: String(i), file: new File([], (i === 50 ? name : "Song " + i) + ".wav") });
    }
    currentTrack = 50;
    renderPlaylist();
    $("#trackName").textContent = name;
  }, longName);
  await page.click("#playlistBtn");
  await page.waitForFunction(() => {
    const view = playlistEl.getBoundingClientRect();
    const row = playlistEl.querySelector(".on").getBoundingClientRect();
    return Math.abs(row.top + row.bottom - view.top - view.bottom) < 2;
  });
  const row = page.locator(".playlist-item.on");
  await row.hover();
  await page.waitForFunction(() => {
    const text = document.querySelector(".playlist-item.on .playlist-name .scrolling-title");
    return text && new DOMMatrix(getComputedStyle(text).transform).m41 < -15;
  });
  // 同步移出并检查回程中点，避免依赖测试机的帧率。
  await row.evaluate((el) => {
    const span = el.querySelector(".scrolling-title");
    const offset = () => new DOMMatrix(getComputedStyle(span).transform).m41;
    const before = offset();
    el.dispatchEvent(new PointerEvent("pointerleave"));
    const [back] = span.getAnimations();
    if (!back || Math.abs(offset() - before) > 1) throw Error("Title jumped on leave");
    back.currentTime = back.effect.getTiming().duration / 2;
    if (!(before < offset() && offset() < 0)) throw Error("No smooth title return");
  });
  await page.locator('[data-i="49"]').hover();
  await page.waitForTimeout(600);
  assert.equal(await page.locator(".scrolling-title").count(), 0);
  assert.equal(await row.locator(".playlist-name").textContent(), longName);
  const position = await page.evaluate(() => {
    playlistEl.scrollTop += 100;
    return playlistEl.scrollTop;
  });
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "playlistBtn");
  await page.click("#playlistBtn");
  await page.waitForSelector("#closePlaylist:focus");
  assert.equal(await page.evaluate(() => playlistEl.scrollTop), position);
  await page.evaluate(() => smoothPlaylistScroll(120));
  await page.waitForFunction(() => !playlistScrollRAF);
  assert.ok(Math.abs(await page.evaluate(() => playlistEl.scrollTop) - position - 120) < 1);
  await page.click("#closePlaylist");
  await page.locator("#trackName").hover();
  await page.waitForSelector("#trackName .scrolling-title");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.mouse.move(0, 0);
  await page.locator("#trackName").hover();
  await page.waitForFunction(() => $("#trackName").title === $("#trackName").textContent);
  assert.equal(await page.locator(".scrolling-title").count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
  console.log("PASS  playlist position, long and short titles, Escape and reduced motion");
}

async function testVisualizer(browser, url) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.waitForFunction(() => !restoring);
  const result = await page.evaluate(() => {
    visualHost.start();
    const idle = !visualHost.running;
    visualHost.stop();
    canvas.width = 1200;
    canvas.height = 400;
    const renderer = createVisualizer(ctx, "ribbon");
    const levels = new Uint8Array(2048);
    let level = 0;
    const frame = {w:1200, h:400, accent:"230,110,180", sampleRate:48000,
      data:levels, dt:16, now:0, progress:0};
    function paint(progress, frames = 1) {
      frame.progress = progress;
      levels.fill(level);
      // Let the original progress smoothing settle before sampling the line.
      frame.dt = 1000 / 60 * 600;
      frame.now += frame.dt;
      renderer.render(frame);
      frame.dt = 1000 / 60 * frames;
      frame.now += frame.dt;
      renderer.render(frame);
    }
    // 读中线的实色部分，排除边缘泛光。左右各一条直线，中间 36 段。
    function runs(progress) {
      paint(progress);
      const pixels = ctx.getImageData(0, 247, 1200, 1).data;
      let count = 0, on = false;
      for (let x = 0; x < 1200; x++) {
        const lit = pixels[x * 4 + 3] > 120;
        if (lit && !on) count++;
        on = lit;
      }
      return count;
    }
    const counts = [0, .1, .5, .9, 1].map(runs);
    const blank = () => !ctx.getImageData(0, 0, 1200, 400).data.some(Boolean);
    level = 220;
    paint(0);
    const visible = !blank();
    // 固定等高频柱，对比同一位置在流光到达前、到达时和离开后的亮度。
    const probe = (progress) => {
      paint(progress, 600);
      const alpha = y => ctx.getImageData(610, y, 1, 1).data[3];
      return [alpha(190), alpha(284), alpha(141), alpha(247)];
    };
    const before = probe(.25), lit = probe(610 / 1200), after = probe(.75);
    const flow = lit[0] - before[0] > 115 && lit[1] - before[1] > 15
      && lit[1] - before[1] < 35 && lit[2] === before[2]
      && after[0] === before[0] && after[1] === before[1] && after[3] > 120;
    level = 0;
    paint(0, 180);
    const silent = blank();
    renderer.end(frame.now);
    frame.ended = true;
    frame.progress = 0;
    frame.now += 1000;
    renderer.render(frame);
    const erased = blank() && renderer.progress === 0;
    renderer.setMode("ring");
    renderer.play();
    frame.ended = false;
    frame.now += 16;
    levels.fill(255);
    renderer.render(frame);
    const beat = renderer.particleCount > 0;
    frame.fullscreen = true;
    frame.now += 1300;
    renderer.render(frame);
    return { idle, counts, visible, flow, silent, erased, beat, expired: !renderer.particleCount };
  });
  assert.deepEqual(result, {
    idle: true, counts: [0, 1, 19, 38, 38], visible: true, flow: true, silent: true,
    erased: true, beat: true, expired: true,
  });
  assert.deepEqual(errors, []);
  await page.close();
  console.log("PASS  idle canvas, ribbon layout, C1 flow, silence, end wipe and beat particles");
}

async function testShuffleLyrics(browser, url) {
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  await page.goto(url);
  await page.waitForFunction(() => !restoring);
  const song = name => ({name, mimeType:"audio/wav", buffer:silentWav(352844)});
  await page.setInputFiles("#audioInput", [song("B.wav"), song("A.wav"),
    {name:"B.lrc", mimeType:"text/plain", buffer:Buffer.from("[00:00.00]first\n[00:01.00]middle\n[00:02.00]last")}]);
  await page.waitForFunction(() => Lyrics.entries.length === 3);
  await page.evaluate(() => selectTrack(1));
  await page.waitForFunction(() => !Lyrics.entries.length && audio.readyState >= 1);
  await page.evaluate(() => {
    playbackOrder = "shuffle";
    shuffleOrder.reset();
    audio.currentTime = 3;
  });
  await page.waitForFunction(() => !audio.seeking && audio.currentTime > 2);
  const initial = await page.evaluate(() => {
    selectTrack(nextTrackIndex(), false, false, "next");
    return [currentTrack, document.querySelector("#lyricsTrack .on")?.textContent,
      document.querySelector("#lyricsTrack").style.transform];
  });
  console.log("Cached lyrics on shuffle", initial);
  assert.deepEqual(initial, [0, "first", "translateY(0px)"]);
  await page.waitForFunction(() => audio.readyState >= 1);
  await page.evaluate(() => { audio.currentTime = 1.5; });
  await page.waitForFunction(() => document.querySelector("#lyricsTrack .on")?.textContent === "middle");
  await page.close();
}

async function testLyricsHandoff(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => !restoring);
  await page.evaluate(() => {
    // 暂缓第二首的歌词读取，逐帧记录圆心，覆盖首次读取和再次播放。
    const read = File.prototype.arrayBuffer;
    window.reads = 0;
    File.prototype.arrayBuffer = async function () {
      if (this.name === "B.lrc") {
        window.reads++;
        await new Promise(resolve => { window.finishRead = resolve; });
      }
      return read.call(this);
    };
    const center = window.__ringCx;
    window.positions = [];
    window.__ringCx = () => {
      const x = center();
      if (currentTrack === 1) window.positions.push(x);
      return x;
    };
  });
  const song = (name) => ({name: name + ".wav", mimeType: "audio/wav", buffer: silentWav(352844)});
  const lyric = (name) => ({name: name + ".lrc", mimeType: "text/plain", buffer: Buffer.from("[00:00.00]" + name)});
  await page.setInputFiles("#audioInput", [song("A"), lyric("A"), song("B"), lyric("B")]);
  await page.waitForFunction(() => Lyrics.entries[0]?.text === "A" && !$("#play").disabled &&
    document.documentElement.style.getPropertyValue("--ring-x") === "33.33%");
  await page.click("#play");
  await page.waitForFunction(() => window.finishRead && window.positions.length > 5);
  const during = await page.evaluate(() => {
    const text = $("#lyricsTrack").textContent;
    window.finishRead();
    return text;
  });
  assert.equal(during, "");
  await page.waitForFunction(() => Lyrics.entries[0]?.text === "B" && !gapless.switching && !audio.paused);
  await page.evaluate(() => selectTrack(0,true));
  await page.waitForFunction(() => currentTrack === 1 && Lyrics.entries[0]?.text === "B" && !gapless.switching);
  const result = await page.evaluate(() => ({reads:window.reads, max:Math.max(...window.positions)}));
  assert.equal(result.reads, 1);
  assert.ok(result.max < .334, "Ring moved toward center: " + result.max);
  const layout = await page.evaluate(async () => {
    audio.pause();
    // 文件夹读取失败、无时间轴及快速切歌都应结束等待，且不显示旧歌词。
    const folder = (id, lrcFile) => ({
      id, origin: "folder", file: new File([], id + ".wav"), lrcFile,
    });
    const left = () => {
      window.__ringCx();
      return document.querySelector(".visual").classList.contains("ring-left");
    };
    let release;
    const delayed = folder("slow", {arrayBuffer: () => new Promise(r => { release = r; })});
    Lyrics.onTrackChange(delayed);
    const held = left() && !Lyrics.entries.length;
    Lyrics.onTrackChange(folder("missing", null));
    const centered = !left();
    release(new TextEncoder().encode("[00:00.00]slow").buffer);
    await Promise.resolve();
    const ignored = !Lyrics.entries.length && !Lyrics.loadingTrackLyrics;
    Lyrics.onTrackChange(tracks[1]);
    left();
    Lyrics.onTrackChange(folder("invalid", new File(["no timestamps"], "invalid.lrc")));
      const deadline = performance.now() + 3000;
      while (Lyrics.loadingTrackLyrics) {
        if (performance.now() > deadline) throw new Error("Lyrics read did not settle");
        await new Promise(requestAnimationFrame);
      }
    const invalid = !left();
    Lyrics.onTrackChange(tracks[1]);
    left();
    Lyrics.onTrackChange(folder("failed", {arrayBuffer: () => Promise.reject(new Error("read failed"))}));
    await Promise.resolve();
    const failed = !left();
    Lyrics.onTrackChange(delayed);
    Lyrics.setEnabled(false);
    release(new TextEncoder().encode("[00:00.00]slow").buffer);
    await Promise.resolve();
    const hidden = !left() && Lyrics.entries[0]?.text === "slow";
    return { held, centered, ignored, invalid, failed, hidden };
  });
  assert.deepEqual(layout, { held:true, centered:true, ignored:true, invalid:true, failed:true, hidden:true });
  assert.deepEqual(errors, []);
  await page.close();
  console.log("PASS  ring position across first and cached lyric handoffs",result);
}

async function testFullscreenMotion(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 804 }, reducedMotion: "no-preference" });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => !restoring);
  const lines = Array.from({ length: 196 }, (_, i) =>
    `[00:0${Math.floor(i / 100)}.${String(i % 100).padStart(2, "0")}]Line ${i}`).join("\n");
  await page.setInputFiles("#audioInput", [
    { name: "motion.wav", mimeType: "audio/wav", buffer: silentWav(1764044) },
    { name: "motion.lrc", mimeType: "text/plain", buffer: Buffer.from(lines) },
  ]);
  await page.waitForFunction(() => !$("#play").disabled && Lyrics.entries.length);
  await page.click("#play");
  const enter = async () => {
    await page.click("#fullscreenBtn");
    await page.waitForFunction(() => document.fullscreenElement && visualEl.classList.contains("motion"));
    assert.ok(await page.evaluate(() => !spectrum.running));
    assert.ok(await page.evaluate(() => getComputedStyle($("#motionBackdrop")).willChange.includes("transform")));
  };
  const exit = async () => {
    await page.evaluate(() => document.exitFullscreen());
    await page.waitForFunction(() => !visualEl.classList.contains("motion") && !visualHost.pad);
    assert.ok(await page.evaluate(() => getComputedStyle($("#motionBackdrop")).willChange === "auto"));
    await page.evaluate(() => $("#spectrumCard").scrollIntoView());
    await page.waitForFunction(() => spectrum.running);
    assert.ok(await page.evaluate(() => [canvas, $("#lyricPlane"), $("#motionPlane"), $("#motionBackdrop")]
      .every(el => !el.style.transform)));
  };
  // Record the first frame, before any pointer or idle motion.
  await page.evaluate(() => {
    const frame = fullscreenMotion.frame;
    document.documentElement.style.setProperty("--visual-bg", "linear-gradient(#143, #024)");
    setPhotoBg(true);
    window.tilts = [];
    fullscreenMotion.frame = (...args) => {
      frame(...args);
      if (!canvas.style.transform) return;
      window.tilts.push(Number(canvas.style.transform.match(/rotateY\(([-.\d]+)deg/)[1]));
    };
  });
  await enter();
  await page.waitForFunction(() => window.tilts.some(v => v > 14));
  const tilts = await page.evaluate(() => window.tilts);
  assert.equal(tilts[0], 0);
  assert.ok(tilts.some(v => v > 3 && v < 12));
  assert.ok(await page.evaluate(() => $("#lyricPlane").style.transform.includes("rotateY(-")));
  // The silent ring has a transparent center and a soft glow just outside its stroke.
  await page.waitForFunction(() => visualizer.reveal >= .999);
  const glow = await page.evaluate(() => {
    const x = Math.round(canvas.width / 3), y = Math.round(canvas.height * .49);
    const radius = Math.round(Math.min(canvas.width, canvas.height) * .205);
    return [0, radius + 5, 2 * radius].map(dx => ctx.getImageData(x + dx, y, 1, 1).data[3]);
  });
  assert.equal(glow[0], 0);
  assert.ok(glow[1] > 0);
  assert.equal(glow[2], 0);
  await page.mouse.move(40, 30);
  await page.waitForFunction(() => window.tilts.at(-1) < 12);
  // Cross the dock without any intermediate pointer events on the canvas.
  const revealDock = async () => {
    await page.mouse.move(640, 800);
    await page.waitForSelector("#fsDock:visible");
    await page.waitForFunction(() => getComputedStyle($("#fsDock")).transform === "none");
  };
  await revealDock();
  await page.hover("#mute");
  await page.waitForFunction(() => window.tilts.at(-1) > 16);
  await page.hover("#loop");
  await page.waitForFunction(() => window.tilts.at(-1) < 14);
  await page.click("#loop");
  assert.ok(await page.evaluate(() => audio.loop && $("#loop").getAttribute("aria-pressed") === "true"));
  await page.click("#loop");
  // 6.4vh at 804px yields a fractional row height. Verify the last line still centers.
  await page.waitForFunction(() => {
    const track = $("#lyricsTrack"), row = $(".lyrics-row.on");
    if (row?.textContent !== "Line 195") return false;
    const translation = new DOMMatrix(getComputedStyle(track).transform).m42;
    return Math.abs(row.offsetTop + translation - track.children[1].offsetTop) <= 1;
  });
  await page.evaluate(() => visualHost.resize());
  assert.ok(await page.evaluate(() => visualHost.width === innerWidth && visualHost.height === innerHeight));
  await exit();
  await page.evaluate(() => $("#modeRibbon").click());
  await enter();
  await revealDock();
  const dockBox = await page.locator("#fsDock").boundingBox();
  const yawAbove = (value) => page.waitForFunction(limit =>
    parseFloat($("#motionPlane").style.transform.split("rotateY(")[1]) > limit, value);
  await page.hover("#loop");
  await page.waitForFunction(() => parseFloat($("#motionPlane").style.transform.split("rotateY(")[1]) < -4);
  await page.hover("#mute");
  await yawAbove(3);
  const slider = await page.locator("#volume").boundingBox();
  await page.mouse.move(slider.x + 10, slider.y + slider.height / 2);
  await page.mouse.down();
  await page.mouse.move(slider.x + slider.width - 10, slider.y + slider.height / 2);
  await yawAbove(4.3);
  await page.mouse.up();
  assert.ok(await page.evaluate(() => outputVolume > .9));
  assert.deepEqual(await page.locator("#fsDock").boundingBox(), dockBox);
  await page.click("#quickFx");
  await page.hover("#fxMenu [data-fx=off]");
  await page.waitForFunction(() => parseFloat($("#motionPlane").style.transform.split("rotateY(")[1]) < 2.5);
  await page.click("#quickFx");
  console.log("PASS  parallax over ring controls, ribbon controls, volume drag and effects menu");
  await page.mouse.move(1210, 690);
  await page.waitForFunction(() => visualHost.pad > 0 && $("#motionPlane").style.transform.includes("rotateY(7"));
  assert.ok(await page.evaluate(() => !canvas.style.transform && !$("#lyricPlane").style.transform));
  // A stationary pointer should yield to the camera, then take over again.
  await page.waitForFunction(() => !$("#motionPlane").style.transform.includes("rotateY(7"));
  await page.mouse.move(30, 120);
  await page.waitForFunction(() => $("#motionPlane").style.transform.includes("rotateY(-7"));
  await exit();
  await page.evaluate(() => {
    $("#idleMotionToggle").click();
    $("#parallaxToggle").click();
    $("#langBtn").click();
  });
  await page.reload();
  await page.waitForFunction(() => !restoring);
  assert.ok(await page.evaluate(() => !parallaxEnabled && !idleMotionEnabled &&
    $("#idleMotionToggle").disabled && $("#parallaxLabel").textContent === "Fullscreen parallax"));
  await page.click("#fullscreenBtn");
  await page.waitForFunction(() => document.fullscreenElement);
  assert.ok(await page.evaluate(() => !visualEl.classList.contains("motion") && !visualHost.pad));
  assert.deepEqual(errors, []);
  await page.close();
  console.log("PASS  fullscreen entry, ring & lyric planes, ribbon, idle motion, pointer takeover, exit and settings");
}

async function testMixedImport(browser, url) {
  const page = await browser.newPage();
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.goto(url);
  await page.waitForFunction(() => !restoring);
  const accept = (await page.getAttribute("#audioInput","accept")).split(",");
  assert(accept.includes(".lrc") && accept.includes(".txt"));
  const song = name => ({name:name+".wav", mimeType:"audio/wav", buffer:silentWav()});
  const lyrics = (name,line) => ({name,mimeType:"text/plain",buffer:Buffer.from("[00:00.00]"+line)});
  const add = files => page.setInputFiles("#audioInput", files);
  await add([song("Alpha"),lyrics("ALPHA.txt","fallback"),lyrics("alpha.LRC","first"),
    lyrics("beta.txt","second"),song("Beta"),song("Gamma"),lyrics("gamma.lrc","a"),
    lyrics("GAMMA.lrc","b"),song("Dup"),song("dup"),lyrics("dup.lrc","skip")]);
  await page.waitForFunction(()=>Lyrics.entries[0]?.text==="first" && !librarySaving);
  assert.deepEqual(await page.evaluate(()=>tracks.map(t=>t.lrcFile?.name||null)),
    ["alpha.LRC","beta.txt",null,null,null]);
  await add([song("Alpha")]);
  await page.waitForFunction(()=>tracks.length===6&&!librarySaving&&!libraryError);
  await page.reload();
  await page.waitForFunction(()=>!restoring&&tracks.length===6);
  assert(await page.evaluate(()=>!tracks[5].lrcFile));
  // A track which was never played must keep its sidecar across reload.
  await page.evaluate(()=>selectTrack(1));
  await page.waitForFunction(()=>Lyrics.entries[0]?.text==="second");
  await page.evaluate(()=>selectTrack(5));
  assert(await page.evaluate(()=>!Lyrics.entries.length));
  await add([lyrics("alpha.lrc","new")]);
  await page.waitForFunction(()=>Lyrics.entries[0]?.text==="new");
  await page.evaluate(()=>selectTrack(0));
  await page.waitForFunction(()=>Lyrics.entries[0]?.text==="first");
  await page.evaluate(bytes=>{
    const drop=new DataTransfer();
    drop.items.add(new File([new Uint8Array(bytes)],"Dropped.wav",{type:"audio/wav"}));
    drop.items.add(new File(["[00:00.00]dropped"],"dropped.txt"));
    document.querySelector("#player").dispatchEvent(new DragEvent("drop",{bubbles:true,dataTransfer:drop}));
  },Array.from(silentWav()));
  await page.waitForFunction(()=>tracks.length===7);
  await page.evaluate(()=>selectTrack(6));
  await page.waitForFunction(()=>Lyrics.entries[0]?.text==="dropped");
  await add([song("Notes"),{name:"Notes.txt",mimeType:"text/plain",buffer:Buffer.from("no timing")}]);
  await page.evaluate(()=>selectTrack(7));
  await page.waitForFunction(()=>!Lyrics.entries.length && $("#lyricsStatus").textContent.includes("时间轴"));
  assert.deepEqual(errors,[]);
  await page.close();
  console.log("PASS  song picker, drag/drop, same-name lyrics, collisions, TXT and unplayed reload");
}

async function run() {
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chroma-playlist-"));
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.addInitScript(() => {
      window.writes = [];
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function (value, key) {
        window.writes.push(key);
        const request = put.call(this, value, key);
        if (window.abortNext && key === "playlist") {
          window.abortNext = false;
          this.transaction.abort();
        }
        return request;
      };
    });
    const loaded = () => page.waitForFunction(() => !restoring && !librarySaving);
    const saved = () => page.waitForFunction(() => !librarySaving && !libraryError);
    const snapshot = () => page.evaluate(() => ({
      selected: tracks[currentTrack]?.id,
      list: tracks.map((t) => [t.id, t.relPath, t.file.name, t.lrcFile?.name, t.noLyrics]),
    }));
    async function reloadAndCheck() {
      await page.waitForFunction(() => tracks.every((t) => !t.analyzing));
      await page.evaluate(() => dbGet("playlist"));
      const before = await snapshot();
      await page.reload();
      await loaded();
      assert.deepEqual(await snapshot(), before);
      assert.deepEqual(await page.evaluate(() => window.writes), []);
    }
    for (const name of ["A", "B"]) {
      const album = path.join(dir, name);
      fs.mkdirSync(album);
      for (const song of ["Same", name]) {
        fs.writeFileSync(path.join(album, song + ".wav"), silentWav(4 * 1024 * 1024));
        fs.writeFileSync(path.join(album, song + ".lrc"), "[00:00.00]" + name + song);
      }
    }
    const target = process.argv[2] || path.join(__dirname, "..", "index.html");
    await page.goto(pathToFileURL(path.resolve(target)).href);
    await loaded();
    assert.match(await page.innerText("#empty"), /播放列表.*\+/);
    await page.click("#langBtn");
    assert.match(await page.innerText("#empty"), /Playlist.*\+/);
    await page.click("#langBtn");
    await page.setInputFiles("#folderInput", path.join(dir, "A"));
    await saved();
    await page.setInputFiles("#folderInput", path.join(dir, "B"));
    await page.waitForFunction(() => tracks.length === 4 && tracks.every((t) => !t.analyzing));
    await page.click("#playlistBtn");
    await page.locator(".playlist-item").nth(1).click();
    await page.locator(".remove-track").first().click();
    await saved();
    await page.evaluate(() => { window.writes = []; });
    const rows = page.locator(".playlist-item");
    const box = await rows.last().boundingBox();
    const first = await rows.first().boundingBox();
    const lastId = (await snapshot()).list.at(-1)[0];
    await page.mouse.move(box.x + 60, box.y + 20);
    await page.mouse.down();
    await page.mouse.move(first.x + 60, first.y + 4, { steps: 12 });
    await page.mouse.up();
    await saved();
    const after = await snapshot();
    assert.equal(after.list.length, 3);
    assert.equal(after.list[0][0], lastId);
    assert.deepEqual(await page.evaluate(() => window.writes), ["playlist"]);
    await reloadAndCheck();
    assert.equal(await page.evaluate(async () => {
      for (const t of tracks) {
        if ((await t.file.arrayBuffer()).byteLength !== 4 * 1024 * 1024) return false;
        if (!(await t.lrcFile.text()).includes(t.relPath[0] + trackTitle(t))) return false;
      }
      return true;
    }), true);
    console.log("PASS  folder import, removal, pointer drag, selected ID, LRC and read-only reload");

    await page.evaluate(() => Lyrics.removeForCurrent());
    await saved();
    await reloadAndCheck();
    assert.ok(await page.evaluate(() => tracks[currentTrack].noLyrics && !tracks[currentTrack].lrcFile));
    await page.evaluate(() => { window.abortNext = true; });
    await page.setInputFiles("#audioInput", path.join(dir, "A", "A.wav"));
    await page.waitForFunction(() => libraryError);
    assert.equal(await page.evaluate(async () => (await dbGet("playlist")).items.length), 3);
    await page.click("#playlistBtn");
    await page.click("#retryPlaylist");
    await saved();
    assert.equal((await snapshot()).list.length, 4);
    await reloadAndCheck();
    await page.evaluate(() => { while (tracks.length) removeTrack(0); });
    await saved();
    await reloadAndCheck();
    assert.equal(await page.evaluate(() => savedFiles.size), 0);
    assert.deepEqual(await page.evaluate(async () => {
      const db = await dbReady;
      const keys = db.transaction("assets").objectStore("assets").getAllKeys();
      return new Promise((resolve) => { keys.onsuccess = () => resolve(keys.result); });
    }), ["playlist"]);
    console.log("PASS  lyric removal, aborted transaction, retry, empty list, file cleanup");

    // Make the next edits before the first folder's write can complete.
    await page.setInputFiles("#folderInput", path.join(dir, "A"));
    await saved();
    await page.evaluate(() => {
      const [a, b] = tracks;
      addFiles([b.file, a.file]);
      removeTrack(1);
      removeTrack(0);
      if (!librarySaving) throw new Error("Expected an in-flight write");
    });
    await saved();
    assert.equal((await snapshot()).list.length, 2);
    await reloadAndCheck();
    await page.evaluate(() => { while (tracks.length) removeTrack(0); });
    await saved();
    console.log("PASS  overlapping edits and refresh");

    await page.evaluate(async (wav) => {
      const f = new File([new Uint8Array(wav)], "old.wav", { type: "audio/wav" });
      const lrc = new File(["[00:00.00]old"], "old.lrc");
      await dbSet("playlist", [f, { v: 2, id: "v2-id", origin: "folder", file: f, lrc, relPath: "old/old.wav" }]);
    }, [...silentWav(8864)]);
    await page.reload();
    await loaded();
    assert.deepEqual(await page.evaluate(() => tracks.map((t) => t.origin)), ["legacy", "folder"]);
    const migrated = (await snapshot()).list;
    assert.ok(migrated[0][0] && migrated[0][0] !== "v2-id");
    assert.equal(migrated[1][0], "v2-id");
    assert.equal(migrated[1][3], "old.lrc");
    await reloadAndCheck();
    assert.deepEqual(errors, []);
    console.log("PASS  v1/v2 migration, stable independent IDs and second reload");
    await testMixedImport(browser, page.url());
    await testAnalysis(browser, page.url());
    await testPlaylistView(browser, page.url());
    await testVisualizer(browser, page.url());
    await testShuffleLyrics(browser, page.url());
    await testLyricsHandoff(browser, page.url());
    await testFullscreenMotion(browser, page.url());
  } finally {
    await browser.close();
    if (path.dirname(dir) === path.resolve(os.tmpdir()) && path.basename(dir).startsWith("chroma-playlist-")) {
      fs.rmSync(dir, { recursive: true });
    }
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
