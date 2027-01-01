const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const {pathToFileURL}=require("node:url");
const path=require("node:path");
const url=pathToFileURL(path.resolve(__dirname,"../index.html")).href;
function tone(name) {
  const n=44100*6,w=Buffer.alloc(44+n*2);
  w.write("RIFF");w.write("WAVEfmt ",8);w.write("data",36);
  for(const [i,v] of [[4,w.length-8],[16,16],[24,44100],[28,88200],[40,w.length-44]])w.writeUInt32LE(v,i);
  for(const [i,v] of [[20,1],[22,1],[32,2],[34,16]])w.writeUInt16LE(v,i);
  for(let i=0;i<n;i++)w.writeInt16LE(Math.round(2600*Math.sin(i*2*Math.PI*1000/44100)),44+i*2);
  return {name,mimeType:"audio/wav",buffer:w};
}
(async()=>{
 const b=await chromium.launch({channel:"msedge",args:["--mute-audio"]});
 try {
  const p=await b.newPage(); p.setDefaultTimeout(8000);
  const errors=[];p.on("pageerror",e=>{errors.push(e.message);console.error(e.message)});
  await p.goto(url);
  await p.waitForFunction(()=>!restoring);
  const mode=name=>p.click('[data-spatial="'+name+'"]');
  const peak=async()=>{
    await p.waitForTimeout(280);
    return p.evaluate(()=>{const a=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(a);return Math.max(...a)});
  };
  await p.evaluate(()=>{for(const [s,v] of [['#preamp',-8],['[data-eq="5"]',-4]]){$(s).value=v;$(s).oninput()}});
  assert.equal(await p.textContent('[data-spatial="field"]'),"环绕声场");
  for(const enabled of [true,false]){
    const label=await p.textContent("#eqToggle");
    for(const modeName of ["field","spatial","off"]){
      await mode(modeName);
      assert.equal(await p.textContent("#eqToggle"),label);
      assert.equal(await p.getAttribute("#eqToggle","aria-pressed"),String(enabled));
      assert.equal(await p.isDisabled("#eqToggle"),modeName!=="off");
      assert.equal(await p.evaluate(()=>$("#eqToggle").classList.contains("on")),enabled);
    }
    await p.click("#eqToggle");
  }
  await mode("field");
  assert(await p.isDisabled("#preamp"));
  await p.setInputFiles("#audioInput",[tone("one.wav"),tone("two.wav")]);
  await p.waitForFunction(()=>tracks.length===2);
  await p.evaluate(()=>selectTrack(0,true));
  await p.waitForFunction(()=>spatialFx && !audio.paused && audio.currentTime>.4);
  const a=await peak();
  await mode("spatial");const mid=await peak();
  const delta=20*Math.log10(mid/a);console.log({a,mid,delta});
  assert(a>.01 && Math.abs(delta-1.25)<.12);
  await mode("off");const plain=await peak();
  assert(Math.abs(20*Math.log10(plain/(2600/32768))+12)<.15);
  assert(await p.evaluate(()=>!spatialFx&&!$("#eqToggle").disabled&&preampDb===-8));
  await p.evaluate(()=>{for(const m of ["field","off","spatial"])document.querySelector('[data-spatial="'+m+'"]').click()});
  await p.waitForFunction(()=>spatialFx && spatialMix.gain.value===1 && manualMix.gain.value===0);
  await p.evaluate(()=>{for(let i=0;i<8;i++)for(const m of ["off","field","spatial"])document.querySelector('[data-spatial="'+m+'"]').click()});
  assert(Math.abs((await peak())-mid)<.002);
  await p.evaluate(()=>{audio.currentTime=5;});
  await p.waitForFunction(()=>currentTrack===1&&!gapless.switching&&!audio.paused&&audio.currentTime>.45);
  assert(Math.abs((await peak())-mid)<.002);
  await p.evaluate(()=>{audio.pause();writeState()});
  await p.reload();await p.waitForFunction(()=>!restoring);
  assert(await p.evaluate(()=>spatialPreset==="spatial"&&$("#preamp").disabled));
  await p.locator(".equalizer").screenshot({path:require("node:os").tmpdir()+"/ca-panel-zh.png"});
  await p.click("#langBtn");
  for(const width of [1100,390]){
    await p.setViewportSize({width,height:850});
    await p.locator(".equalizer").screenshot({path:require("node:os").tmpdir()+"/ca-panel-"+width+".png"});
    assert(await p.evaluate(()=>$(".spatial-switch").scrollWidth<=$(".spatial-switch").clientWidth+1));
  }
  await p.evaluate(async()=>{initAudioGraph();window.ChromaSpatial=undefined;await ensureSpatial()});
  assert(await p.evaluate(()=>spatialPreset==="off"&&!$("#preamp").disabled&&manualMix.gain.value===1));
  assert.deepEqual(errors,[]);console.log("PASS preset, EQ, handoff, restore, panel, fallback");
 } finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
