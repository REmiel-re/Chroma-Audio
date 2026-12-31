const {chromium}=require("playwright"), assert=require("node:assert/strict");
const url=require("node:url").pathToFileURL(require("path").resolve(__dirname,"../index.html")).href;
(async()=>{
 const b=await chromium.launch({channel:"msedge",args:["--mute-audio"]});
 try{
  const p=await b.newPage({reducedMotion:"no-preference"});
  p.setDefaultTimeout(4000);
  const errors=[];p.on("pageerror",e=>errors.push(e.message));
  await p.goto(url);await p.waitForFunction(()=>!restoring);
  await p.click("#settingsBtn");await p.waitForTimeout(400);
  for(const [width,height] of [[1280,720],[390,540],[1280,1280]]){
   await p.setViewportSize({width,height});
   const result=await p.evaluate(async()=>{
    const d=$("#drawer"),t=$("#accentToggle"),e=$("#accentEditor");
    const frame=()=>new Promise(requestAnimationFrame);
    d.scrollTop=d.scrollHeight;await frame();
    const start=d.scrollTop;
    const sample=()=>[e.offsetHeight,d.scrollTop,t.getBoundingClientRect().top];
    async function run(){
     const a=[sample()];t.click();a.push(sample());
     const begin=performance.now();
     while(performance.now()-begin<480){await frame();a.push(sample())}
     const end=a.at(-1),first=a[0];
     return {initialJump:Math.abs(a[1][0]-first[0]),middle:a.filter(([h])=>h>1&&h<Math.max(first[0],end[0])-1).length,end};
    }
    const open=await run(),close=await run();
    return {start,open,close};
   });
   console.log(height,result);
   if(process.argv.includes('--before'))break;
   for(const r of [result.open,result.close])assert(r.initialJump<2&&r.middle>=3);
   assert(result.open.end[2]>=0&&result.close.end[0]===0&&Math.abs(result.start-result.close.end[1])<2);
  }
  if(process.argv.includes('--before'))return;
  await p.setViewportSize({width:1024,height:680});
  await p.evaluate(()=>{$("#drawer").scrollTop=9999;$("#accentToggle").click()});
  await p.waitForTimeout(100);
  assert(await p.evaluate(()=>{
    const t=$("#accentToggle"),e=$("#accentEditor"),h=e.offsetHeight;
    t.click();const same=e.offsetHeight===h;t.click();return same&&e.offsetHeight===h;
  }));
  await p.waitForTimeout(420);
  assert(await p.evaluate(()=>!$("#accentEditor").hidden&&$("#accentToggle").ariaExpanded==="true"));
  await p.emulateMedia({reducedMotion:"reduce"});
  assert(await p.evaluate(()=>{ $("#accentToggle").click();return $("#accentEditor").hidden }));
  assert.deepEqual(errors,[]);
  console.log("PASS reversible drawer and reduced motion");
 } finally {await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
