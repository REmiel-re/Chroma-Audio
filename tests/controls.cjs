const {chromium}=require("playwright"),assert=require("node:assert/strict"),path=require("node:path");
(async()=>{
 const b=await chromium.launch({channel:"msedge",args:["--mute-audio"]});
 try{
 const p=await b.newPage({viewport:{width:1100,height:820},reducedMotion:"reduce"});
 p.on("pageerror",e=>console.error(e.message));
 await p.goto(require("url").pathToFileURL(path.resolve(__dirname,"../index.html")).href);
 await p.waitForFunction(()=>!restoring);
 const snap=(sel,name)=>p.locator(sel).screenshot({path:path.join(require("os").tmpdir(),"p0-"+name+".png")});
 for(const [index,color] of [[0,[231,101,69]],[1,[0,0,0]],[2,[255,255,255]]]){
  await p.evaluate(([i,c])=>{
   setPhotoBg(i>0);
   document.documentElement.style.setProperty("--visual-bg","linear-gradient(white, #eee)");
   document.documentElement.style.setProperty("--veil","0");
   setAccent(c);
   $("#preamp").value=-6;updatePreamp();
  },[index,color]);
  assert.equal(await p.evaluate(()=>$("#preamp").style.getPropertyValue("--range-fill")),"50%");
  await snap(".preamp-row",index);
  if(index===1){await snap(".equalizer","dark");await snap(".player","photo")}
 }
 await p.evaluate(()=>{setAccent([231,101,69]);document.querySelector('[data-spatial="field"]').click()});
 await p.waitForTimeout(350);await snap(".preamp-row","off");
 await p.evaluate(()=>document.querySelector('[data-spatial="off"]').click());
 await p.click("#settingsBtn");await snap("#drawer","drawer");await p.click("#closeDrawer");
 for(const width of [320,390,680,710,1100]){
  await p.setViewportSize({width,height:820});
  for(const lang of ["zh","en"]){
   await p.evaluate(l=>{lang=l;applyLanguage()},lang);
   const bad=await p.evaluate(()=>[".eq-head",".equalizer",".controls",".spectrum-head",".drawer",".playlist-head","body"].filter(s=>$(s).scrollWidth>$(s).clientWidth+1));
   console.log(width,lang,bad);
   if(width===320&&lang==="en")await snap(".equalizer","small");
  }
 }
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
