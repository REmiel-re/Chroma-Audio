// Real-time insert for a host-owned graph. All positions use integer frame clocks.
// The output timeline trails the input by exactly latencyFrames, including bypass.
class SpatialInsert extends AudioWorkletProcessor {
 constructor({processorOptions:o}){
  super();
  this.o=o;this.mode=o.mode;this.closed=false;
  this.reset();
  this.port.onmessage=({data})=>{
   if(data.mode!==undefined){this.mode=data.mode;this.path.select(data.mode)}
   if(data.rows){
    this.o.cfg.custom=data.rows;
    this.path.retune(data.rows.slice(this.o.cfg.sos.length));
   }
   if(data.reset)this.reset();
   if(data.dispose){this.closed=true;this.port.close()}
  };
 }
 reset(){
  this.path=new InsertPath(this.o.cfg,this.mode);
  this.limiter=new OutputLimiter(sampleRate,this.o.latencyFrames-this.o.renderDelay);
  this.input=new Float32Array(4096);
  this.wet=new Float32Array(1024);
  this.n=0;this.t=0;
  this.filteredL=0;this.filteredR=0;
  this.mix=+(this.mode!==0);
 }
 // Both channels use the same phase and ring index. Keep independent sums
 // in tap order and reuse the result slots instead of allocating sample pairs.
 filterStereo(data,base,mask,coeff,phase){
  const first=base-31,stride=mask+1;
  let l=0,r=0;
  for(let j=0;j<64;j++){
   const i=(first+j)&mask,c=coeff[phase+j];
   l+=data[i]*c;
   r+=data[i+stride]*c;
  }
  this.filteredL=l;this.filteredR=r;
 }
 process([channels],[[left,right]]){
  if(this.closed)return false;
  const l=channels[0],r=channels[1]||l;
  const {input,wet,path,o,limiter}=this,rate=sampleRate;
  const native=rate===44100;
  for(let i=0;i<left.length;i++,this.n++){
   const n=this.n,out=n-o.latencyFrames;
   input[n&2047]=l?l[i]:0;input[2048+(n&2047)]=r?r[i]:0;
   // Feed the DSP only after all samples needed for interpolation have arrived.
   while(true){
    const tick=this.t*rate,base=Math.floor(tick/44100);
    if(base+(native?0:32)>n)break;
    if(native)path.tick(this.t,input[base&2047],input[2048+(base&2047)]);
    else{
     const phase=Math.floor((tick%44100)*o.downPhases/44100)*64;
     this.filterStereo(input,base,2047,o.down,phase);
     path.tick(this.t,this.filteredL,this.filteredR);
    }
    const at=this.t&511;
    wet[at]=path.field.l;wet[512+at]=path.field.r;
    this.t++;
   }
   // Interpolate first. The limiter needs to see peaks on the host timeline.
   const render=n-o.renderDelay;
   if(render<0)continue;
   const tick=render*44100,base=Math.floor(tick/rate);
   if(native)limiter.tick(wet[base&511],wet[512+(base&511)]);
   else{
    const phase=Math.floor((tick%rate)*o.upPhases/rate)*64;
    this.filterStereo(wet,base,511,o.up,phase);
    limiter.tick(this.filteredL,this.filteredR);
   }
   if(out<0)continue;
   const target=+(this.mode!==0);
   this.mix+=(target-this.mix)*o.fade;
   if(Math.abs(this.mix-target)<1e-9)this.mix=target;
   const dry=1-this.mix;
   left[i]=dry*input[out&2047]+this.mix*limiter.l;
   right[i]=dry*input[2048+(out&2047)]+this.mix*limiter.r;
  }
  return true;
 }
}
registerProcessor('chroma-spatial-insert-v1',SpatialInsert);
