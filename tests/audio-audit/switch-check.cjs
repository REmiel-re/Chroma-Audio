// Drive both local bundles at exact block boundaries, independently of wall time.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const orig=fs.readFileSync(path.join(__dirname,'fixtures/spatial-1.3.0.js'),'utf8');
const now=fs.readFileSync(path.join(__dirname,'../../chroma-audio-player-2.0.0-source/scripts/chroma-spatial.js'),'utf8');

async function make(src,rate){
  let Processor;
  class Stub {
    port={postMessage(data){this.onmessage({data})},close(){}};
  }
  const ctx={sampleRate:rate,audioWorklet:{async addModule(url){
    const code=atob(url.split(',')[1]);
    Function('AudioWorkletProcessor','registerProcessor','sampleRate',code)(Stub,(_,ctor)=>Processor=ctor,rate);
  }}};
  const host={};
  Function('globalThis','AudioWorkletNode',src)(host,class{
    constructor(c,key,o){return new Processor(structuredClone(o))}
  });
  return host.ChromaSpatial.create(ctx,{preset:'field'});
}

function change(engine,block){
  if(block%34===2)engine.setPreset('spatial');
  if(block%34===5)engine.setPreset('field');
  if(block%71===0)engine.setPreset('bypass');
  if(block%131===0)engine.reset();
  if(block===77)engine.setEQ([0,4,0,3,0,0,-3,1,1,0]);
  if(block===81)engine.resetEQ();
}

(async()=>{
  for(const rate of [32000,44100,48000,88200,96000,176400,192000]){
    const a=await make(orig,rate),b=await make(now,rate);
    const stereo=()=>[[new Float32Array(128),new Float32Array(128)]];
    const x=stereo(),old=stereo(),out=stereo();
    for(let i=0;i*128<rate*2;i++){
      for(let ch=0;ch<2;ch++){
        for(let j=0;j<128;j++){
          const t=i*128+j;
          x[0][ch][j]=1.1*((.22+.61*(t%24000<3100))*Math.sin(t*Math.PI/24000*(80+ch*20))+.16*Math.cos(t*.16+ch));
        }
      }
      change(a,i);change(b,i);
      // Mimic fresh zero-filled worklet outputs during lookahead after a reset.
      for(const dest of [old,out])for(const ch of dest[0])ch.fill(0);
      a.node.process(x,old);b.node.process(x,out);
      for(let ch=0;ch<2;ch++)assert(Buffer.from(old[0][ch].buffer).equals(Buffer.from(out[0][ch].buffer)),
        'Different output at '+rate+' Hz, block '+i+', channel '+ch);
    }
    console.log('PASS switched, retuned and reset',rate);
  }
})().catch(e=>{console.error(e);process.exitCode=1});
