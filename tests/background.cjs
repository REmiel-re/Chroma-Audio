// Edge's normal tab visibility is needed here. Keep the test in an isolated
// profile with a private browser pipe and muted output.
const assert=require("node:assert/strict");
const fs=require("node:fs"), os=require("node:os"), path=require("node:path");
const {spawn}=require("node:child_process");
const url=require("node:url").pathToFileURL(path.resolve(__dirname,"../index.html")).href;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const edge=process.env.EDGE_PATH || "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";

(async()=>{
  const profile=fs.mkdtempSync(path.join(os.tmpdir(),"ca-background-"));
  const browser=spawn(edge,["--headless=new","--no-first-run","--no-default-browser-check",
    "--mute-audio","--user-data-dir="+profile,"--remote-debugging-pipe","about:blank"],
    {windowsHide:true,stdio:["ignore","ignore","ignore","pipe","pipe"]});
  let id=0, buffer="";
  const pending=new Map();
  browser.stdio[4].setEncoding("utf8").on("data",text=>{
    const parts=(buffer+text).split("\0");
    buffer=parts.pop();
    for(const part of parts){
      const msg=JSON.parse(part);
      pending.get(msg.id)?.(msg);
    }
  });
  function send(method,params={},sessionId){
    const key=++id;
    return new Promise((resolve,reject)=>{
      const t=setTimeout(()=>{pending.delete(key);reject(new Error(method+" timeout"));},12000);
      pending.set(key,msg=>{
        clearTimeout(t);pending.delete(key);
        if(msg.error)reject(new Error(msg.error.message));else resolve(msg.result);
      });
      browser.stdio[3].write(JSON.stringify({id:key,method,params,sessionId})+"\0");
    });
  }
  const closed=new Promise(r=>browser.once("close",r));
  try{
    const {targetId}=await send("Target.createTarget",{url});
    const {sessionId}=await send("Target.attachToTarget",{targetId,flatten:true});
    const evaluate=async fn=>{
      const r=await send("Runtime.evaluate",{expression:"("+fn+")()",returnByValue:true,
        awaitPromise:true,userGesture:true},sessionId);
      if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    async function until(fn){
      for(let i=0;i<100;i++){if(await evaluate(fn))return;await delay(100);}
      throw new Error("Timeout waiting for "+fn);
    }
    await until(()=>typeof restoring!=="undefined"&&!restoring);
    await evaluate(()=>{
      window.events=[];
      for(const type of ["waiting","stalled","pause","error","seeking","playing"]) {
        audio.addEventListener(type,()=>events.push([type,+audio.currentTime.toFixed(3)]));
      }
      document.addEventListener("visibilitychange",()=>events.push([document.visibilityState,+audio.currentTime.toFixed(3)]));
      $("#modeRibbon").click();
      chooseSpatialPreset("field");
      const w = new ArrayBuffer(44+48000*4*90), v = new DataView(w);
      for(const [i,s] of [[0,"RIFF"],[8,"WAVEfmt "],[36,"data"]])
        for(let j=0;j<s.length;j++)v.setUint8(i+j,s.charCodeAt(j));
      for(const [i,n] of [[4,w.byteLength-8],[16,16],[24,48000],[28,192000],[40,w.byteLength-44]])v.setUint32(i,n,true);
      for(const [i,n] of [[20,1],[22,2],[32,4],[34,16]])v.setUint16(i,n,true);
      for(let i=44;i<w.byteLength;i+=4){
        const x=Math.round(600*Math.sin(i*.009));
        v.setInt16(i,x,true);v.setInt16(i+2,x,true);
      }
      const probe=new File([w],"probe.wav",{type:"audio/wav"});
      window.queueBatch=()=>addFiles(Array.from({length:5},(_,i)=>
        new File([probe],"decode-"+i+".wav",{type:"audio/wav"})));
      addFiles([probe]);
    });
    await until(()=>!$("#play").disabled);
    await evaluate(()=>$("#play").click());
    await until(()=>spatialFx && audio.currentTime>.8);
    await evaluate(()=>{audioCtx.onstatechange=()=>events.push([audioCtx.state,audio.currentTime]);});
    const read=()=>evaluate(()=>({
      hidden:document.hidden, frames:visualizationRunning, state:audioCtx.state, preset:spatialPreset,
      time:audio.currentTime,clock:audioCtx.currentTime,wall:performance.now()/1000,
      latency:audioCtx.baseLatency, output:audioCtx.outputLatency, drops:audioCtx.playbackStats?.underrunEvents,
      duration:audioCtx.playbackStats?.underrunDuration, analyzed:tracks.filter(t=>t.maxHz).length, events
    }));
    const start=await read();
    console.log("start",JSON.stringify(start));
    const other=await send("Target.createTarget",{url:"about:blank",newWindow:false,background:false});
    await send("Target.activateTarget",other);
    await until(()=>document.hidden);
    await delay(500);
    const first=await read();
    console.log("background",JSON.stringify(first));
    if(process.argv.includes("--batch")) await evaluate(()=>queueBatch());
    await delay(process.argv.includes("--long") ? 62000 : 20000);
    const last=await read();
    console.log("background end",JSON.stringify(last));
    await send("Target.activateTarget",{targetId});
    await until(()=>!document.hidden && visualizationRunning);
    const end=await read();
    console.log("resumed",JSON.stringify(end));
    assert.equal(first.frames,false);
    assert.equal(last.hidden,true);
    if(process.argv.includes("--batch")) assert.equal(last.analyzed,6);
    assert.equal(last.state,"running");
    assert.equal(last.preset,"field");
    assert.ok(Math.abs(last.time-first.time-(last.wall-first.wall))<.2);
    assert.deepEqual(end.events.filter(([s,t])=>t>start.time&&["waiting","stalled","pause","error","suspended"].includes(s)),[]);
  } finally {
    await send("Browser.close").catch(()=>browser.kill());
    await closed;
    if(path.dirname(profile)===path.resolve(os.tmpdir()) && path.basename(profile).startsWith("ca-background-"))
      fs.rmSync(profile,{recursive:true,force:true,maxRetries:3});
  }
})().catch(e=>{console.error(e);process.exitCode=1});
