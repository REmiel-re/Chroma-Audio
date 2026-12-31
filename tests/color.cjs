const {chromium}=require("playwright"),assert=require("node:assert/strict");
(async()=>{
 const b=await chromium.launch({channel:"msedge",args:["--mute-audio"]});
 try {
  const p=await b.newPage({viewport:{width:1100,height:800},reducedMotion:"reduce"});
  const errors=[];p.on("pageerror",e=>{errors.push(e.message);console.log(e.message)});
  p.setDefaultTimeout(4500);
  await p.goto(require("url").pathToFileURL(require("path").resolve(__dirname,"../index.html")).href);
  await p.waitForFunction(()=>!restoring);
  assert(await p.evaluate(()=>$(".equalizer").nextElementSibling===$("#spectrumCard")));
  await p.click("#settingsBtn");await p.click("#accentToggle");
  const value=()=>p.textContent("#accentValue");
  const enter=async t=>{await p.fill("#accentHex",t);await p.press("#accentHex","Enter")};
  await enter("#0f0");assert.equal(await value(),"#00FF00");
  await enter("xyz");assert.equal(await value(),"#00FF00");
  await p.press("#hueControl","Home");assert.equal(await value(),"#FF0000");
  await p.locator("#colorPlane").click();
  assert.match(await value(),/^#(80|7F)(40|3F)(40|3F)$/);
  await p.evaluate(()=>{window.EyeDropper=class{async open(){return {sRGBHex:"#3155fc"}}}});
  if(await p.textContent("#sampleAccent span")==="吸管取色"){
    await p.click("#sampleAccent");assert.equal(await value(),"#3155FC");
  }
  await p.click("#swatches button:first-child");
  await enter("012345");await enter("E76545");
  await p.waitForTimeout(160);
  await p.locator("#accentPicker").screenshot({path:require("os").tmpdir()+"/ca-col.png"});
  await p.reload();await p.waitForFunction(()=>!restoring);
  assert.equal(await value(),"#E76545");
  assert(await p.locator("#recentColors button").count()>=4);
  await p.click("#langBtn");await p.click("#settingsBtn");await p.click("#accentToggle");
  await p.setViewportSize({width:320,height:650});
  assert(await p.evaluate(()=>$("#drawer").scrollWidth<=$("#drawer").clientWidth+1));
  await p.evaluate(()=>{const c=document.createElement("canvas");const ctx=c.getContext("2d");ctx.fillStyle="#886699";ctx.fillRect(0,0,c.width,c.height);extract(c)});
  await p.click("#swatches button:first-child");assert.equal(await value(),"#886699");
  assert.deepEqual(errors,[]);console.log("PASS picker, HSV, HEX, palette, order, history, narrow layout");
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
