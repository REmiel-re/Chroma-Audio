const {chromium}=require("playwright");
const assert=require("node:assert/strict");
const os=require("node:os"),path=require("node:path");
const url=require("node:url").pathToFileURL(path.resolve(__dirname,"../demos/ribbon.html")).href;
function signal(name,channels=2) {
  const rate=48000,n=rate*6,b=Buffer.alloc(44+n*channels*2);
  b.write("RIFF");b.write("WAVEfmt ",8);b.write("data",36);
  for(const [i,v] of [[4,b.length-8],[16,16],[24,rate],[28,rate*channels*2],[40,b.length-44]])b.writeUInt32LE(v,i);
  for(const [i,v] of [[20,1],[22,channels],[32,2*channels],[34,16]])b.writeUInt16LE(v,i);
  for(let i=0;i<n;i++){
    const a=Math.round(1200*Math.sin(2*Math.PI*750*i/rate));
    const r=name==="left"?0:a;
    b.writeInt16LE(a,44+i*channels*2);
    if(channels===2)b.writeInt16LE(r,46+i*4);
  }
  return {name:name+".wav",mimeType:"audio/wav",buffer:b};
}
(async()=>{
  const b=await chromium.launch({channel:"msedge",args:["--mute-audio"]});
  try{
    const p=await b.newPage({viewport:{width:1280,height:780}});
    const errors=[];p.on("pageerror",e=>{console.log(e.message);errors.push(e.message)});
    p.setDefaultTimeout(6500);
    await p.goto(url);
    await p.waitForFunction(()=>typeof textures!=="undefined"&&textures);
    const shot=async name=>p.screenshot({path:path.join(os.tmpdir(),"ca-ribbon-"+name+".png")});
    await p.click("#play");
    await p.evaluate(()=>seek(.53));
    await p.waitForTimeout(150);
    await shot("new");
    assert.equal(await p.locator("[data-fx]").count(),1);
    const verifyFlow=async()=>p.evaluate(()=>{
      const midY=Math.round(h*.618);
      function sample(active){
        ctx.clearRect(0,0,w,h);
        draw(0,h,active,.53);
        const image=ctx.getImageData(0,0,w,h).data;
        const stripe=image.subarray(4*w*(midY-2),4*w*(midY+3));
        const pixel=(x,y)=>image[4*(Math.round(x)+w*Math.round(y))+3];
        const cell=w*.618/count;
        const bars=Array.from(fast,(v,i)=>{
          const x=w*.191+(i+.5)*cell;
          const len=v*h*.3;
          return [pixel(x,midY-4-len*.55),pixel(x,midY-4-len),pixel(x,midY-8-len)];
        });
        return {stripe,bars};
      }
      // Warm up readback so the browser does not switch rendering backends
      // between the two images under comparison.
      sample(false);sample(false);
      const base=sample(false), lit=sample(true);
      const diff=base.stripe.findIndex((v,i)=>lit.stripe[i]!==v);
      if(diff>=0)throw Error("Progress differs at byte "+diff+": "+base.stripe[diff]+" to "+lit.stripe[diff]);
      return {
        line:base.stripe.every((v,i)=>lit.stripe[i]===v),
        tips:base.bars.every((a,i)=>a[1]===lit.bars[i][1] && a[2]===lit.bars[i][2]),
        extra:lit.bars.filter((a,i)=>a[0]>base.bars[i][0]+5).length
      };
    });
    const result=await verifyFlow();
    console.log("C1 pixel comparison",result);
    assert.ok(result.line && result.tips && result.extra>0 && result.extra<10);
    await p.click('[data-fx="flow"]');
    assert.deepEqual(await verifyFlow(),{line:true,tips:true,extra:0});
    await p.click('[data-fx="flow"]');
    await p.click('[data-mode="both"]');
    await p.waitForTimeout(120);
    await shot("both");
    await p.click("#full");
    await p.waitForFunction(()=>document.fullscreenElement);
    await p.keyboard.press("1");
    assert.equal(await p.evaluate(()=>mode),"old");
    await p.evaluate(()=>document.exitFullscreen());
    await p.click('[data-mode="new"]');
    console.log("PASS progress, effects and split view");
    for(const [name,ch] of [["mono",1],["matched",2],["left",2]]){
      await p.setInputFiles("#file",signal(name,ch));
      await p.waitForFunction(()=>playing&&media.currentTime>.55);
      assert.ok(await p.evaluate(()=>Math.max(...target)>.25));
    }
    await p.click("#demo");
    assert.ok(await p.evaluate(()=>!fileURL&&media.paused));
    for(const width of [350,680,940]){
      await p.setViewportSize({width,height:760});
      await p.waitForTimeout(100);
      assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      if(width===350){
        const nav=await p.locator("nav").boundingBox();
        const brand=await p.locator(".brand").boundingBox();
        assert.ok(nav.y>brand.y+brand.height);
        await shot("phone");
      }
    }
    assert.deepEqual(errors,[]);
    console.log("PASS audio input, silent preview, responsive layouts");
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
