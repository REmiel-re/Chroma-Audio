// Four-phase, 20-tap windowed sinc. Only the detector is oversampled.
// Three intermediate samples follow the original sample at n - 10.
const peakTaps = (() => {
 const taps=new Float64Array(60);
 for(let phase=1;phase<=3;phase++){
  const start=(phase-1)*20;
  let sum=0;
  for(let i=0;i<20;i++){
   const t=Math.PI*(i-9-phase*.25);
   const win=.42+.5*Math.cos(t/10)+.08*Math.cos(t/5);
   sum+=taps[start+i]=win*Math.sin(t)/t;
  }
  for(let i=0;i<20;i++)taps[start+i]/=sum;
 }
 return taps;
})();

class OutputLimiter {
 constructor(rate,delay){
  this.trim=10**(-2/20);
  this.ceiling=10**(-.35/20);
  this.release=Math.round(rate*.032);
  this.size=delay-10+1;
  this.history=new Float64Array(64);
  this.samples=new Float64Array(2*this.size);
  this.caps=new Float64Array(this.size).fill(1);
  this.g=1;this.slope=0;this.remaining=0;this.pos=0;this.phase=0;
  this.l=0;this.r=0;
 }
 tick(l,r){
  const h=this.history,w=this.phase;
  h[w]=l*this.trim;h[w+32]=r*this.trim;
  this.phase=(w+1)&31;
  const mid=(w-10)&31;
  l=h[mid];r=h[mid+32];
  // All three interpolation phases read the same stereo history.
  let l1=0,r1=0,l2=0,r2=0,l3=0,r3=0;
  for(let j=0;j<20;j++){
   const i=(w-19+j)&31,x=h[i],y=h[i+32];
   const a=peakTaps[j],b=peakTaps[20+j],c=peakTaps[40+j];
   l1+=x*a;r1+=y*a;
   l2+=x*b;r2+=y*b;
   l3+=x*c;r3+=y*c;
  }
  const peak=Math.max(Math.abs(l),Math.abs(r),Math.abs(l1),Math.abs(r1),
                      Math.abs(l2),Math.abs(r2),Math.abs(l3),Math.abs(r3));
  this.advance(l,r,peak);
 }
 advance(l,r,peak){
  const n=this.size,p=this.pos,ring=this.samples,caps=this.caps;
  const cap=peak>this.ceiling?this.ceiling/peak:1;
  caps[p]=cap;ring[p]=l;ring[p+n]=r;
  const first=this.pos=(p+1)%n;
  // Each cap is a deadline for the common stereo gain. The next ramp
  // recovers to unity unless a future peak requires a lower slope.
  if(this.remaining===0){
   this.slope=(1-this.g)/this.release;
   this.remaining=this.release;
   for(let k=1,j=first;k<=n;k++,j=(j+1)%n){
    if(caps[j]>=1)continue;
    const candidate=(caps[j]-this.g)/k;
    if(candidate<this.slope){this.slope=candidate;this.remaining=k}
   }
  }else if(cap<1){
   const candidate=(cap-this.g)/n;
   if(candidate<this.slope){this.slope=candidate;this.remaining=n}
  }
  this.g=Math.max(0,Math.min(caps[first],this.g+this.slope));
  this.remaining--;
  if(this.remaining===0&&1-this.g<1e-12)this.g=1;
  this.l=ring[first]*this.g;this.r=ring[first+n]*this.g;
 }
}
