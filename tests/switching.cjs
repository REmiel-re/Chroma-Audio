const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path");
const url = require("node:url").pathToFileURL(path.resolve(__dirname,"../index.html")).href;
const wav = Buffer.alloc(44 + 88200 * 7);
wav.write("RIFF"); wav.write("WAVEfmt ",8); wav.write("data",36);
for (const [i,n] of [[4,wav.length-8],[16,16],[24,44100],[28,88200],[40,wav.length-44]]) wav.writeUInt32LE(n,i);
for (const [i,n] of [[20,1],[22,1],[32,2],[34,16]]) wav.writeUInt16LE(n,i);

(async () => {
  const browser = await chromium.launch({channel:"msedge",args:["--mute-audio"]});
  try {
    const p = await browser.newPage({viewport:{width:1200,height:760}});
    const errors = [];
    p.on("pageerror", e => {errors.push(e.message); console.error(e.message);});
    p.setDefaultTimeout(7000);
    await p.goto(url);
    await p.waitForFunction(() => !restoring);
    await p.setInputFiles("#audioInput", Array.from({length:6},(_,i) =>
      ({name:"Night Flight " + (i+1) + ".wav",mimeType:"audio/wav",buffer:wav})));
    await p.waitForFunction(() => tracks.length === 6 && tracks.every(t=>t.maxHz));
    const icon = () => p.getAttribute("#play use","href");
    await p.click("#play");
    await p.waitForFunction(() => audio.currentTime > .12);
    await p.evaluate(() => {
      window.trace = [];
      window.watch = true;
      const sample = event => {
        if (!window.watch) return;
        const seek = $("#seek");
        trace.push({event, icon:$("#play use").getAttribute("href"),
          disabled:$("#play").disabled, opacity:getComputedStyle(seek).opacity,
          progress:visualizer.progress, track:currentTrack});
      };
      for (const e of ["emptied","play","pause","loadstart","loadedmetadata","ended"])
        audio.addEventListener(e, () => sample(e));
      new MutationObserver(() => sample("icon")).observe($("#play use"), {attributes:true});
      function tick() { sample("frame"); if (window.watch) requestAnimationFrame(tick); }
      tick();
      window.holdAnalysis = i => {
        const t = tracks[i], hz = t.maxHz;
        t.maxHz = 0;
        t.analysisPromise = new Promise(resolve => {
          window.release = () => { t.maxHz = hz; resolve(); };
        });
      };
      holdAnalysis(1);
      $("#next").click();
      sample("switch");
    });
    await p.waitForFunction(() => trace.filter(s=>s.track===1 && s.event==="frame").length >= 4);
    // A second switch before analysis finishes must preserve autoplay.
    await p.evaluate(() => { $("#next").click(); window.release(); });
    await p.waitForFunction(() => currentTrack===2 && !audio.paused && audio.currentTime>.1);
    await p.evaluate(() => { $("#modeRibbon").click(); audio.currentTime=6; });
    await p.waitForFunction(() => gapless.ready && visualizer.progress>.65);
    await p.evaluate(async () => {
      // Reproduce ended during bridge playback regardless of the monitor refresh rate.
      await gapless.start();
      audio.currentTime = audio.duration;
    });
    await p.waitForFunction(() => currentTrack===3 && !gapless.switching && !audio.paused);
    const samples = await p.evaluate(() => { window.watch=false; return trace; });
    assert.ok(samples.some(s=>s.event==="emptied"));
    assert.ok(samples.some(s=>s.event==="ended" && s.track===2));
    assert.deepEqual(samples.filter(s=>s.icon!=="#i-pause" || s.disabled || s.opacity!=="1"),[]);
    const old = samples.filter(s=>s.track===2 && s.event==="frame").map(s=>s.progress);
    assert.ok(old.some(v=>v>.65) && old.every((v,i)=>!i || v>=old[i-1]-.0001), JSON.stringify(old));
    console.log("PASS continuous pause icon, seek opacity and forward ribbon", samples.length);
    await p.evaluate(() => { holdAnalysis(4); $("#next").click(); $("#play").click(); window.release(); });
    await p.waitForFunction(() => currentTrack===4 && !$("#play").disabled && !playback.active);
    assert.equal(await icon(),"#i-play");
    await p.click("#previous");
    assert.equal(await icon(),"#i-play");
    await p.evaluate(async () => {
      audio.play = async () => {throw new Error("test rejection")};
      await playCurrent();
      delete audio.play;
    });
    assert.equal(await icon(),"#i-play");
    assert.ok(await p.evaluate(() => !playback.active));
    assert.deepEqual(errors,[]);
    console.log("PASS pause while loading, paused navigation and playback failure");
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
