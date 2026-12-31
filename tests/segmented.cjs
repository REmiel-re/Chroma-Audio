const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");

(async () => {
  const browser = await chromium.launch({channel:"msedge",args:["--mute-audio"]});
  try {
    const page = await browser.newPage({viewport:{width:1100,height:800},reducedMotion:"no-preference"});
    const errors=[];
    page.on("pageerror", e=>errors.push(e.message));
    await page.goto(pathToFileURL(path.resolve(__dirname,"../index.html")).href);
    await page.waitForFunction(()=>!restoring);
    await page.locator(".spatial-switch").scrollIntoViewIfNeeded();
    const check = async () => {
      await page.waitForFunction(()=>{
        const a=$(".segment-marker").getBoundingClientRect();
        const b=$(".spatial-switch [aria-pressed=true]").getBoundingClientRect();
        return a.width>0 && Math.abs(a.left-b.left)<.6 && Math.abs(a.width-b.width)<.6;
      },null,{timeout:1500});
      assert(await page.evaluate(()=>$(".spatial-switch").scrollWidth<=$(".spatial-switch").clientWidth+1));
    };
    await check();
    // Freeze a frame mid-flight, then interrupt it before the next paint.
    const trace=await page.evaluate(()=>{
      const marker=$(".segment-marker");
      const left=()=>marker.getBoundingClientRect().left;
      const move=name=>document.querySelector('[data-spatial="'+name+'"]').click();
      const x=left(),y=$('[data-spatial="spatial"]').getBoundingClientRect().left;
      move("spatial");
      const a=marker.getAnimations().find(a=>a.effect.getTiming().duration===280);
      a.pause();a.currentTime=60;
      const mid=left();
      move("off");
      const reverse=left();
      return {x,y,mid,reverse};
    });
    console.log(trace);
    assert(trace.x<trace.mid && trace.mid<trace.y && Math.abs(trace.mid-trace.reverse)<.2);
    await check();
    await page.click('[data-spatial="field"]');
    await check();
    await page.click("#langBtn");
    await check();
    for (const width of [680,390,320,1100]) {
      await page.setViewportSize({width,height:810});
      await page.waitForTimeout(60);
      await check();
    }
    await page.emulateMedia({reducedMotion:"reduce"});
    assert(await page.evaluate(()=>{
      $('[data-spatial="off"]').click();
      const marker=$(".segment-marker");
      return !marker.getAnimations().length &&
        Math.abs(marker.getBoundingClientRect().left-$('[data-spatial="off"]').getBoundingClientRect().left)<.6 &&
        getComputedStyle($(".eq-head")).transitionDuration==="0s" &&
        getComputedStyle($('#spatialHint [aria-hidden="false"]')).opacity==="1";
    }));
    assert.deepEqual(errors,[]);
    console.log("PASS motion, interruption, localization, responsive sizing, reduced motion");
  } finally { await browser.close(); }
})().catch(e=>{ console.error(e);process.exitCode=1 });
