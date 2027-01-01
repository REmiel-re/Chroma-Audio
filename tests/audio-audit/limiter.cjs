// No audio device. Run the shipped worklet in 128-frame blocks.
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const source=fs.readFileSync(path.resolve(__dirname,'../../chroma-audio-player-2.0.0-source/scripts/chroma-spatial.js'),'utf8');
async function test(rate,bundle=source) {
  let Processor;
  const host=vm.createContext({
    sampleRate:rate,atob,
    AudioWorkletProcessor:class{port={}},
    registerProcessor(name,C){Processor=C},
    AudioWorkletNode:class{constructor(ctx,name,opts){return new Processor(opts)}}
  });
  vm.runInContext(bundle,host);
  const ctx={sampleRate:rate,audioWorklet:{async addModule(url){
    vm.runInContext(atob(url.split(',')[1]),host);
  }}};
  const {node,latencyFrames:delay}=await host.ChromaSpatial.create(ctx,{preset:'field'});
  assert.equal(delay,rate===44100?219:32+Math.ceil(251*rate/44100));
  function render(l,r) {
    const a=new Float32Array(l.length),b=new Float32Array(l.length);
    for(let i=0;i<l.length;i+=128){
      assert(node.process([[l.subarray(i,i+128),r.subarray(i,i+128)]],
        [[a.subarray(i,i+128),b.subarray(i,i+128)]]));
    }
    return [a,b];
  }
  const l=new Float32Array(128*Math.ceil(rate/128)),r=l.slice();
  l[0]=r[0]=.1;
  const [impulse,other]=render(l,r);
  assert.deepEqual(impulse,other);
  // The preset's phase can put the maximum one frame after the nominal delay at 192 kHz.
  const peakIndex=impulse.indexOf(Math.max(...impulse.slice(0,delay+100)));
  assert.equal(peakIndex,delay+(rate===192000?1:0));
  if(bundle!==source)return impulse;
  if(process.argv[2]){
    const old=await test(rate,fs.readFileSync(process.argv[2],'utf8'));
    assert(old.every((s,i)=>Math.abs(s*10**(-2/20)-impulse[i])<1e-7));
  }
  node.reset();
  let seed=13;
  function noise(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed/2147483648)-1;}
  for(let i=0;i<.8*rate;i++){
    const t=i/rate;
    l[i]=t<.2?Math.sign(Math.sin(2*Math.PI*97*t)):t<.5?noise():Math.sin(2*Math.PI*4000*t);
    r[i]=t<.2?-l[i]:t<.5?noise():l[i];
  }
  const wet=render(l,r);
  const peak=wet.reduce((p,ch)=>ch.reduce((v,s)=>Math.max(v,Math.abs(s)),p),0);
  assert(peak>.8 && peak<=10**(-.35/20)+1e-6);
  assert.equal(node.limiter.g,1);
  // Verify every in-between phase independently of the detector.
  for(const c of wet)process.stdout.write(Buffer.from(c.buffer));
  node.reset();
  assert.deepEqual(render(l,r),wet);
  node.port.onmessage({data:{mode:0,reset:true}});
  const dry=render(l,r);
  for(const [i,c] of [l,r].entries()) assert(dry[i].subarray(delay).every((s,j)=>s===c[j]));
}
(async()=>{for(const fs of [32000,44100,48000,96000,192000]) await test(fs)})()
 .catch(e=>{console.error(e);process.exitCode=1});
