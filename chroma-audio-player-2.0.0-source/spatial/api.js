// Loaded as a classic script, including in Chroma Audio's single-file bundle.
const presets=Object.freeze(['bypass','field','spatial']);
const registrations=new WeakMap(),banks=new Map();
function modeOf(name){
 const mode=presets.indexOf(name);
 if(mode<0)throw new RangeError('Unknown Chroma Spatial preset: '+name);
 return mode;
}
function bankFor(from,to){
 const key=from+'/'+to;
 if(banks.has(key))return banks.get(key);
 if(from===to)return {phases:0,data:null};
 let x=from,y=to;
 while(y){const rem=x%y;x=y;y=rem}
 const phases=Math.min(2048,to/x);
 let data;
 if(from===44100&&to===48000){
  data=new Float32Array(Uint8Array.from(atob(weights),c=>c.charCodeAt(0)).buffer);
 }else{
  const cutoff=.952*Math.min(1,to/from);
  data=new Float32Array(phases*64);
  for(let k=0;k<phases;k++){
   let sum=0;
   for(let j=0;j<64;j++){
    const t=j-31-k/phases,p=Math.PI*t/32;
    const v=(t===0?cutoff:Math.sin(Math.PI*t*cutoff)/(Math.PI*t))*(.42+.5*Math.cos(p)+.08*Math.cos(2*p));
    data[k*64+j]=v;sum+=v;
   }
   for(let j=0;j<64;j++)data[k*64+j]/=sum;
  }
 }
 const bank={phases,data};banks.set(key,bank);return bank;
}
async function create(ctx,{preset='spatial'}={}){
 const mode=modeOf(preset);
 if(!ctx?.audioWorklet||ctx.state==='closed')throw new Error('An open Web Audio context with AudioWorklet is required');
 const sr=ctx.sampleRate;
 if(!Number.isInteger(sr)||sr<32000||sr>192000)throw new RangeError('Unsupported context rate: '+sr);
 if(!registrations.has(ctx)){
  const loading=ctx.audioWorklet.addModule(moduleURL).catch(e=>{registrations.delete(ctx);throw e});
  registrations.set(ctx,loading);
 }
 await registrations.get(ctx);
 const down=bankFor(sr,44100),up=bankFor(44100,sr);
 // Preserve the old total delay. Spend the former internal lookahead at output rate.
 const renderDelay=sr===44100?0:32+Math.ceil(32*sr/44100);
 const latencyFrames=sr===44100?219:32+Math.ceil(251*sr/44100);
 const node=new AudioWorkletNode(ctx,'chroma-spatial-insert-v1',{
  numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2],channelCount:2,channelCountMode:'explicit',
  processorOptions:{cfg,mode,down:down.data,up:up.data,downPhases:down.phases,upPhases:up.phases,
   latencyFrames,renderDelay,fade:1-Math.pow(.9975,48000/sr)}
 });
 let disposed=false,current=preset,gains=cfg.gains.slice();
 function setEQ(values){
  const rows=correctedEQ(cfg,values);
  send({mode:2,rows});current='spatial';gains=values.slice();
 }
 function send(m){
  if(disposed)throw new Error('Chroma Spatial instance disposed');
  node.port.postMessage(m);
 }
 return Object.freeze({
  node,latencyFrames,latencySeconds:latencyFrames/sr,
  get preset(){return current},
  get eq(){return gains.slice()},
  setEQ,resetEQ(){setEQ(cfg.gains)},
  setPreset(name){send({mode:modeOf(name)});current=name},
  reset(){send({reset:true})},
  dispose(){
   if(disposed)return;
   send({dispose:true});disposed=true;node.disconnect();node.port.close();
  }
 });
}
globalThis.ChromaSpatial=Object.freeze({create,presets,bands:Object.freeze(cfg.bands.slice()),version:'1.3.1'});
