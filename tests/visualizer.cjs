// Exercise just the renderers in a blank page, with no player, media element or audio graph.
const { chromium } = require("playwright");
const path = require("node:path");
const assert = require("node:assert/strict");

(async () => {
  const browser = await chromium.launch({channel:"msedge", args:["--mute-audio"]});
  try {
    const page = await browser.newPage();
    for (const name of ["visualizer-particles","visualizer-ring","visualizer-ribbon","visualizer"]) {
      await page.addScriptTag({path:path.resolve(__dirname, "../chroma-audio-player-2.0.0-source/scripts", name + ".js")});
    }
    const result = await page.evaluate(() => {
      const make = (mode, offscreen = false) => {
        const canvas = offscreen ? new OffscreenCanvas(640,360) : Object.assign(document.createElement("canvas"), {width:640, height:360});
        const ctx = canvas.getContext("2d", {willReadFrequently:true});
        const engine = createVisualizer(ctx, mode);
        engine.play();
        return {engine, pixels: () => ctx.getImageData(0,0,640,360).data};
      };
      const a = make("ring"), b = make("ribbon", true);
      const frame = {w:640, h:360, dt:16, now:0, data:new Uint8Array(2048).fill(196),
        accent:"155,205,255", sampleRate:44100, progress:.53};
      for (let n=0; n<48; n++) {
        frame.now += 16;
        a.engine.render(frame);
        b.engine.render({...frame, progress:.25});
      }
      const ring = a.pixels(), bars = b.pixels();
      const visible = ring.some(Boolean) && bars.some(Boolean) && ring.some((v,i)=>v!==bars[i]);
      const independent = a.engine.progress > .5 && b.engine.progress < .26;
      a.engine.clear();
      const cleared = !a.pixels().some(Boolean) && a.engine.particleCount === 0;
      const unchanged = b.pixels().every((v,i) => bars[i] === v);
      b.engine.select(0, frame.now);
      b.engine.setMode("ring");
      b.engine.render({...frame, now:frame.now+16, sampleRate:48000, data:new Uint8Array(1024).fill(200)});
      return {visible, independent, cleared, unchanged, resumed:b.pixels().some(Boolean)};
    });
    assert.deepEqual(result, {visible:true, independent:true, cleared:true, unchanged:true, resumed:true});
    console.log("PASS standalone ring and ribbon, isolated state, clear, reuse and source change");
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
