const {chromium} = require("playwright");
const assert = require("node:assert/strict");
const path = require("node:path"), os = require("node:os");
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
    // Pause after the preloaded source starts, before the main source takes over.
    await p.click("#play");
    await p.waitForFunction(() => !audio.paused && audio.readyState >= 2);
    await p.evaluate(() => gapless.prepare());
    await p.waitForFunction(() => gapless.ready);
    await p.evaluate(async () => {
      await gapless.start();
      if (!gapless.switching || !gapless.playing) throw Error("No active bridge");
      $("#play").click();
    });
    await p.waitForTimeout(400);
    assert.deepEqual(await p.evaluate(() => [currentTrack, playback.active, gapless.switching]), [1,false,false]);
    await p.click("#play");
    await p.waitForFunction(() => currentTrack === 1 && !audio.paused && audio.currentTime > .1);
    await p.click("#play");
    await p.evaluate(() => selectTrack(0));
    console.log("PASS pause and resume during gapless transition");
    const current = () => p.evaluate(() => currentTrack);
    const order = () => p.evaluate(() => tracks.map(t=>t.id));
    const before = await order();
    const modes = () => p.evaluate(() => [audio.loop, $("#loop").getAttribute("aria-pressed"),
      $("#playOrder").dataset.mode, $("#playOrder use").getAttribute("href")]);
    assert.equal(await p.locator(".control-left button").count(),2);
    assert.deepEqual(await modes(),[false,"false","sequential","#i-sequential"]);
    assert.equal(await p.getAttribute("#playOrder","title"),"顺序播放，点击切换到列表循环");
    assert.deepEqual(await p.evaluate(()=>[
      {shuffleEnabled:true}, {shuffleEnabled:false}, {shuffleEnabled:false,listLoop:false},
      {playbackOrder:"sequential"}, {playbackOrder:"listLoop"}, {playbackOrder:"unknown"}
    ].map(restorePlaybackOrder)),["shuffle","listLoop","sequential","sequential","listLoop","sequential"]);
    assert.ok(await p.isDisabled("#previous"));
    await p.click("#next");
    assert.equal(await current(),1);
    await p.evaluate(()=>selectTrack(tracks.length-1));
    assert.ok(await p.isDisabled("#next"));
    assert.equal(await p.evaluate(()=>gapless.nextIndex()),-1);
    await p.click("#play");
    await p.waitForFunction(()=>!audio.paused && audio.duration===7);
    await p.evaluate(()=>audio.currentTime=6.55);
    await p.waitForFunction(()=>audio.ended && audio.paused && !gapless.track);
    await p.waitForFunction(()=>$("#play use").getAttribute("href")==="#i-play");
    assert.equal(await current(),5);
    await p.evaluate(()=>selectTrack(0));
    await p.click("#playOrder");
    assert.deepEqual(await modes(),[false,"false","listLoop","#i-list-loop"]);
    console.log("PASS sequential navigation, stop at end and saved-mode migration");
    await p.click("#previous");
    assert.equal(await current(),5);
    await p.click("#next");
    assert.equal(await current(),0);
    await p.click("#loop");
    await p.click("#playOrder");
    assert.deepEqual(await modes(),[true,"true","shuffle","#i-shuffle"]);
    assert.ok(await p.isDisabled("#previous"));
    const manual = await p.evaluate(() => nextTrackIndex());
    await p.click("#next");
    assert.equal(await current(), manual);
    await p.click("#previous");
    assert.equal(await current(),0);
    const rerolled = await p.evaluate(()=>nextTrackIndex());
    assert.ok(rerolled!==manual && rerolled!==0);
    await p.click("#next");
    assert.equal(await current(),rerolled);
    await p.click("#previous");
    assert.equal(await current(),0);
    await p.click("#playOrder");
    assert.deepEqual(await modes(),[true,"true","sequential","#i-sequential"]);
    assert.equal(await p.evaluate(()=>nextTrackIndex()),1);
    assert.equal(await p.evaluate(()=>gapless.nextIndex()),-1);
    await p.click("#playOrder");
    assert.deepEqual(await modes(),[true,"true","listLoop","#i-list-loop"]);
    await p.click("#playOrder");
    await p.click("#loop");
    assert.deepEqual(await modes(),[false,"false","shuffle","#i-shuffle"]);
    const seen = [await current()];
    for (let i=1; i<6; i++) {
      const planned = await p.evaluate(() => gapless.nextIndex());
      await p.click("#next");
      assert.equal(await current(), planned);
      seen.push(planned);
    }
    assert.equal(new Set(seen).size,6);
    assert.deepEqual(await order(), before);
    await p.click("#playlistBtn");
    await p.waitForSelector("#closePlaylist:focus");
    assert.equal(await p.getAttribute(".playlist-item.on","data-i"),String(seen[5]));
    await p.click("#closePlaylist");
    assert.ok(await p.isEnabled("#next"));
    await p.click("#previous");
    assert.equal(await current(),seen[4]);
    const newRound = await p.evaluate(()=>gapless.nextIndex());
    assert.ok(!seen.slice(-2).includes(newRound));
    await p.click("#next");
    assert.equal(await current(),newRound);
    await p.click("#next");
    assert.notEqual(await current(),newRound);
    await p.click("#loop");
    assert.deepEqual(await modes(),[true,"true","shuffle","#i-shuffle"]);
    assert.equal(await p.evaluate(() => gapless.nextIndex()),-1);
    const repeated = await current();
    const reserved = await p.evaluate(() => nextTrackIndex());
    await p.click("#play");
    await p.waitForFunction(() => !audio.paused && audio.duration===7);
    await p.evaluate(() => audio.currentTime=6.5);
    await p.waitForFunction(() => !audio.paused && audio.currentTime<2 && !gapless.track);
    assert.equal(await current(),repeated);
    await p.click("#play");
    await p.click("#loop");
    assert.equal(await p.evaluate(() => gapless.nextIndex()),reserved);
    await p.evaluate(() => removeTrack(nextTrackIndex()));
    assert.equal((await order()).length,5);
    assert.ok(await p.evaluate(() => tracks[nextTrackIndex()] && nextTrackIndex()!==currentTrack));
    console.log("PASS shuffle order, round, history, repeat, removal",seen);
    const target = await p.evaluate(() => nextTrackIndex());
    await p.click("#play");
    await p.waitForFunction(() => !audio.paused && audio.duration === 7);
    await p.evaluate(() => audio.currentTime = 5.6);
    await p.waitForFunction(() => gapless.track && !gapless.switching);
    assert.equal(await p.evaluate(() => tracks.indexOf(gapless.track)),target);
    await p.waitForFunction(i => currentTrack===i && !gapless.switching && !audio.paused,target);
    await p.click("#play");
    const ended = await p.evaluate(() => {const n=gapless.nextIndex();audio.onended();return n;});
    await p.waitForFunction(i => currentTrack===i && !audio.paused,ended);
    await p.click("#play");
    await p.click("#loop");
    await p.waitForTimeout(450);
    await p.reload();
    await p.waitForFunction(() => !restoring && !$("#play").disabled && !$("#seek").disabled);
    assert.deepEqual(await modes(),[true,"true","shuffle","#i-shuffle"]);
    await p.click("#loop");
    console.log("PASS gapless, ended fallback and saved mode");
    await p.click("#playOrder");
    assert.deepEqual(await modes(),[false,"false","sequential","#i-sequential"]);
    await p.click("#playOrder");
    assert.ok(await p.evaluate(() => nextTrackIndex()===(currentTrack+1)%tracks.length));
    await p.click("#playOrder");

    assert.ok(await p.isHidden("#quickFx"));
    assert.equal(await p.locator("#fxDetails").count(),0);
    await p.evaluate(() => {
      window.originalPlay = $("#play");
      const track = tracks[currentTrack];
      track.meta = {title:"夜航 · Night Flight", artist:"Studio 26", album:"Hidden album", track:"4"};
      renderSongInfo(track);
      // Use the same blob, cover crop, veil and motion layer as a real import.
      window.testPhoto = async (left,right) => {
        const c = document.createElement("canvas");
        c.width=1600; c.height=900;
        const g=c.getContext("2d");
        g.fillStyle=left; g.fillRect(0,0,800,900);
        g.fillStyle=right; g.fillRect(800,0,800,900);
        const blob=await new Promise(resolve => c.toBlob(resolve));
        if (bgURL) URL.revokeObjectURL(bgURL);
        bgURL=URL.createObjectURL(blob);
        const css=document.documentElement.style;
        css.setProperty("--visual-bg","url("+bgURL+")");
        css.setProperty("--veil",".2");
        setPhotoBg(true);
      };
      // Hold the thumbnail decode until after the initial edge gesture.
      const decode = Image.prototype.decode;
      const gate = new Promise(resolve => window.allowPhoto = resolve);
      Image.prototype.decode = function () {
        Image.prototype.decode = decode;
        return Promise.all([gate, decode.call(this)]);
      };
      return testPhoto("#fff","#fff");
    });
    assert.ok(await p.isHidden("#dockSong"));
    await p.click("#fullscreenBtn");
    await p.waitForFunction(() => document.fullscreenElement && $("#fsDock #play"));
    assert.ok(!await p.isVisible("#fsDock"));
    await p.mouse.move(600,743);
    assert.ok(await p.evaluate(() => $("#fsDock").inert));
    await p.mouse.move(600,744);
    await p.waitForTimeout(150);
    assert.ok(await p.isHidden("#fsDock"));
    await p.evaluate(() => {
      window.inkFrames = [];
      function check() {
        const opacity = Number(getComputedStyle($("#fsDock")).opacity);
        if (opacity > 0) inkFrames.push(["#loop","#play .icon","#dockTitle","#fullscreenBtn"].map(
          s => getComputedStyle($(s))[s==="#play .icon"?"fill":"color"]));
        if (opacity < 1) requestAnimationFrame(check);
      }
      requestAnimationFrame(check);
      allowPhoto();
    });
    await p.waitForSelector("#fsDock:visible");
    await p.waitForFunction(()=>inkFrames.length && getComputedStyle($("#fsDock")).opacity==="1");
    const colors=await p.evaluate(()=>[...new Set(inkFrames.flat())]);
    assert.deepEqual(colors,["rgb(8, 9, 11)"]);
    console.log("PASS bright photo from first visible frame",colors);
    await p.evaluate(() => testPhoto("#000","#000"));
    assert.equal(await p.locator(".visual :is(.seek,.meta,#seek)").count(),0);
    assert.ok(await p.evaluate(() => {
      const style=getComputedStyle($("#fsDock"));
      return style.backgroundImage==="none" && style.backgroundColor==="rgba(0, 0, 0, 0)" &&
        style.boxShadow==="none" && style.backdropFilter==="none";
    }));
    const reveal = async () => {
      const {width,height}=p.viewportSize();
      await p.mouse.move(width/2,height-3);
      await p.waitForSelector("#fsDock:visible");
      await p.waitForTimeout(320);
    };
    await reveal();
    const shot = async name => p.locator("#fsDock").screenshot({
      path:path.join(os.tmpdir(),"ca-pro-"+name+".png"),
      style:"#neonCursor { visibility: hidden !important; }",
    });
    await p.waitForFunction(() => $("#loop").dataset.ink==="light");
    assert.ok(await p.evaluate(() => [...document.querySelectorAll("#fsDock button")].every(el=>{
      const css=getComputedStyle(el);
      return css.backgroundColor==="rgba(0, 0, 0, 0)" && css.boxShadow==="none" &&
        css.backdropFilter==="none" && css.borderTopWidth==="0px" &&
        getComputedStyle(el,"::before").opacity==="0";
    })));
    assert.ok(await p.evaluate(() => getComputedStyle($("#play"),"::before").transform==="none"));
    assert.ok(await p.isVisible("#dockSong"));
    assert.equal(await p.textContent("#dockTitle"),"夜航 · Night Flight");
    assert.equal(await p.textContent("#dockArtist"),"Studio 26");
    assert.equal(await p.getAttribute("#dockSong","title"),"夜航 · Night Flight · Studio 26");
    await shot("wide");
    await p.evaluate(() => {
      window.hoverSamples = [];
      $("#play").addEventListener("pointerenter", () => {
        const start = performance.now();
        const tick = () => {
          if (+getComputedStyle($("#play"),"::before").opacity > .02)
            hoverSamples.push(Math.round(performance.now()-start));
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
    });
    await p.hover("#play");
    await p.waitForFunction(() => +getComputedStyle($("#play"),"::before").opacity>.3);
    await shot("hover");
    await p.mouse.move(600,755);
    await p.waitForFunction(() => +getComputedStyle($("#play"),"::before").opacity===0);
    await p.hover("#play");
    await p.waitForFunction(() => hoverSamples.length===2);
    console.log("Hover opacity onset (first/repeat in ms)", await p.evaluate(()=>hoverSamples));
    await p.mouse.move(600,755);
    await p.evaluate(() => testPhoto("#fff","#fff"));
    await p.waitForFunction(() => $("#loop").dataset.ink==="dark" && $("#fullscreenBtn").dataset.ink==="dark");
    await p.waitForTimeout(250);
    await shot("bright");
    await p.evaluate(() => testPhoto("#fff","#08090b"));
    await p.waitForFunction(() => $("#loop").dataset.ink==="dark" && $("#mute").dataset.ink==="light");
    await p.waitForTimeout(250);
    assert.notEqual(...await p.evaluate(() => [getComputedStyle($("#loop")).color,getComputedStyle($("#mute")).color]));
    await shot("split");
    await p.evaluate(() => document.documentElement.style.setProperty("--veil",".78"));
    await p.waitForFunction(() => $("#loop").dataset.ink==="light");
    console.log("PASS bare icons, hover, per-button photo contrast and veil");
    await p.click("#quickFx");
    await p.waitForSelector("#fxMenu:visible");
    await p.waitForTimeout(2600);
    assert.ok(await p.isVisible("#fsDock"));
    await p.click('[data-fx="field"]');
    await p.click("#volume",{position:{x:20,y:10}});
    assert.ok(await p.evaluate(() => outputVolume<.45 && outputVolume>0));
    const box = await p.locator("#volume").boundingBox();
    await p.mouse.move(box.x+box.width*.5,box.y+box.height*.5);
    await p.mouse.down();
    await p.waitForTimeout(2700);
    assert.ok(await p.isVisible("#fsDock"));
    await p.mouse.up();
    assert.ok(await p.evaluate(() => Math.abs(outputVolume-.5)<.03));
    await p.mouse.move(400,160);
    await p.waitForSelector("#fsDock",{state:"hidden"});
    await p.evaluate(() => document.documentElement.style.setProperty("--veil",".2"));
    await p.keyboard.press("Tab");
    await p.waitForSelector("#fsDock:visible");
    assert.equal(await p.evaluate(()=>getComputedStyle($("#loop")).color),"rgb(8, 9, 11)");
    assert.equal(await p.evaluate(()=>document.activeElement.id),"play");
    await p.click("#next");
    assert.ok(await p.isHidden("#dockArtist"));
    assert.equal(await p.textContent("#dockTitle"),await p.evaluate(()=>trackTitle(tracks[currentTrack])));
    await p.click("#playOrder");
    assert.deepEqual(await modes(),[false,"false","sequential","#i-sequential"]);
    await p.click("#fullscreenBtn");
    await p.waitForFunction(() => !document.fullscreenElement && $("#player > .controls"));
    assert.ok(await p.evaluate(() => originalPlay === $("#play") && document.body === $("#fxMenu").parentNode));
    assert.deepEqual(await modes(),[false,"false","sequential","#i-sequential"]);
    assert.ok(await p.isVisible("#seek"));
    assert.equal(await p.getAttribute("#play","data-ink"),null);
    assert.ok(await p.isHidden("#quickFx"));
    console.log("PASS transparent dock, edge trigger, menu, volume, keyboard, exit");
    await p.setViewportSize({width:350,height:720});
    await p.click("#fullscreenBtn");
    await p.waitForFunction(() => document.fullscreenElement && $("#fsDock #play"));
    await reveal();
    await p.evaluate(()=> {
      const track=tracks[currentTrack];
      track.meta={title:"很长的歌名 · Night Flight ".repeat(8),artist:"Studio 26",album:"Hidden"};
      renderSongInfo(track);
    });
    await shot("narrow");
    const caption=await p.locator("#dockSong").boundingBox();
    assert.ok(caption.y+caption.height <= (await p.locator("#play").boundingBox()).y);
    assert.ok(await p.evaluate(()=>$("#dockTitle").scrollWidth>$("#dockTitle").clientWidth));
    assert.ok(await p.evaluate(() => $("#fsDock").scrollWidth <= $("#fsDock").clientWidth));
    await p.click("#quickFx");
    await p.click('[data-fx="off"]');
    assert.ok(await p.evaluate(() => document.fullscreenElement===visualEl && spatialPreset==="off"));
    await p.click("#fullscreenBtn");
    await p.waitForFunction(() => !document.fullscreenElement && !$("#fsDock #play"));
    assert.ok(await p.isVisible("#playOrder"));
    await p.evaluate(() => {
      while(tracks.length>2) removeTrack(tracks.length-1);
      selectTrack(0);
      if(playbackOrder==="sequential") $("#playOrder").click();
      if(playbackOrder==="listLoop") $("#playOrder").click();
    });
    await p.click("#next");
    await p.click("#previous");
    assert.equal(await current(),0);
    await p.click("#next");
    assert.equal(await current(),1);
    await p.evaluate(()=>removeTrack(0));
    assert.equal(await p.evaluate(()=>nextTrackIndex()),0);
    assert.ok(await p.isDisabled("#previous"));
    console.log("PASS shuffle fallback with two tracks and one track");
    assert.deepEqual(errors, []);
    console.log("PASS narrow layout, inline effect switching and repeat entry");
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
