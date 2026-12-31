const { chromium }=require("playwright");
const assert=require("node:assert/strict");
const path=require("node:path"),os=require("node:os");
const url=require("node:url").pathToFileURL(path.resolve(__dirname,"../index.html")).href;
(async()=>{
 const b=await chromium.launch({channel:"msedge",args:["--mute-audio"]});
 try{
  const p=await b.newPage({viewport:{width:1200,height:760}});
  p.setDefaultTimeout(6000);
  const errors=[];
  p.on("pageerror",e=>{console.log(e.message);errors.push(e.message)});
  await p.goto(url);
  await p.waitForFunction(()=>!restoring);
  const shot=async(name,selector)=>{
   await p.waitForTimeout(350);
   const options={path:path.join(os.tmpdir(),"ca-p1-"+name+".png")};
   if(selector) await p.locator(selector).screenshot(options);
   else await p.screenshot(options);
  };
  const w=Buffer.alloc(44+88200*24);
  w.write("RIFF");w.write("WAVEfmt ",8);w.write("data",36);
  for(const [i,n] of [[4,w.length-8],[16,16],[24,44100],[28,88200],[40,w.length-44]])w.writeUInt32LE(n,i);
  for(const [i,n] of [[20,1],[22,1],[32,2],[34,16]])w.writeUInt16LE(n,i);
  await p.setInputFiles("#audioInput",[{name:"Night.wav",mimeType:"audio/wav",buffer:w},
    {name:"Night.lrc",mimeType:"text/plain",buffer:Buffer.from("[00:00.00]Test line")}]);
  await p.waitForFunction(()=>audio.duration===24&&!$("#seek").disabled&&!$("#play").disabled);
  await p.evaluate(()=>{tracks[0].meta={artist:"Studio",title:"夜航 · Night Flight",album:"Night",track:"1/8"}; renderSongInfo(tracks[0])});
  assert.equal(await p.textContent("#trackInfo strong"),"Studio");
  const r=await p.locator("#seek").boundingBox();
  const move=f=>p.mouse.move(r.x+7+(r.width-14)*f,r.y+r.height/2);
  await move(.5);
  assert.equal(await p.textContent("#seekTip"),"0:12");
  assert.equal(await p.evaluate(()=>audio.currentTime),0);
  await p.mouse.down();await move(.75);
  assert.equal(await p.evaluate(()=>audio.currentTime),0);
  await shot("seek","#player");
  await p.mouse.up();
  await p.waitForFunction(()=>Math.abs(audio.currentTime-18)<.1&&!seeking);
  console.log("PASS hover and release");
  const enter = async () => {
    assert(await p.isHidden("#quickFx"));
    await p.click("#fullscreenBtn");
    await p.waitForFunction(()=>document.fullscreenElement && $("#fsDock #play"));
    const {width,height}=p.viewportSize();
    await p.mouse.move(width/2,height-2);
    await p.waitForSelector("#quickFx:visible");
  };
  const leave = async () => {
    await p.evaluate(()=>document.exitFullscreen());
    await p.waitForFunction(()=>!document.fullscreenElement && $("#player > .controls"));
    assert(await p.isHidden("#quickFx"));
  };
  await enter();
  await p.click("#quickFx");
  await shot("menu");
  await p.click('[data-fx="field"]');
  assert.equal(await p.getAttribute('[data-spatial="field"]',"aria-pressed"),"true");
  await p.click("#quickFx");await p.keyboard.press("ArrowDown");await p.keyboard.press("Enter");
  assert.equal(await p.evaluate(()=>spatialPreset),"spatial");
  await p.click("#quickFx");await p.keyboard.press("Escape");assert(await p.isHidden("#fxMenu"));
  assert.equal(await p.locator("#fxMenu button").count(),3);
  await leave();
  await p.click('[data-spatial="off"]');
  assert.equal(await p.getAttribute('[data-fx="off"]',"aria-checked"),"true");
  console.log("PASS menu synchronization");
  await p.click("#settingsBtn");await shot("look","#drawer");
  await p.click("#accentToggle");
  await p.waitForFunction(()=>!$("#accentEditor").hidden && !$("#accentEditor").classList.contains("revealing"));
  const top=await p.evaluate(()=>$("#drawer").scrollTop);
  await p.evaluate(()=>$("#visualTab").addEventListener("pointerdown",()=>window.beforeTab=$("#drawer").scrollTop,{once:true}));
  await p.click("#visualTab");await shot("visual","#drawer");
  await p.keyboard.press("ArrowRight");await shot("lyrics","#drawer");
  assert(await p.isVisible("#lyricsToggle"));
  assert.equal(await p.textContent("#lyricsSong"),"夜航 · Night Flight");
  await p.click("#lookTab");
  console.log("offsets",top,await p.evaluate(()=>[window.beforeTab,$("#drawer").scrollTop]));
  assert(await p.evaluate(t=>Math.abs($("#drawer").scrollTop-t)<2,top));
  await p.click("#closeDrawer");await p.click("#langBtn");
  for(const width of [320,390,680,700,1100]){
    await p.setViewportSize({width,height:650});
    await enter();
    await p.click("#quickFx");
    const box=await p.locator("#fxMenu").boundingBox();
    assert(box.x>=0&&box.x+box.width<=width&&box.y>=0&&box.y+box.height<=650);
    if(width===320)await shot("mobile");
    await leave();
    assert(await p.isHidden("#fxMenu"));
    await p.click("#settingsBtn");
    await p.click("#visualTab");
    if(width===320)await shot("mini","#drawer");
    const overflow=await p.evaluate(()=>[".controls","#drawer",".settings-tabs","body"].filter(s=>$(s).scrollWidth>$(s).clientWidth+1));
    assert.deepEqual(overflow,[]);
    await p.click("#closeDrawer");await p.waitForTimeout(320);
  }
  assert.deepEqual(errors,[]);
  console.log("PASS tabs, offsets, layouts");
 }finally{await b.close()}
})().catch(e=>{ console.error(e);process.exitCode=1 });
