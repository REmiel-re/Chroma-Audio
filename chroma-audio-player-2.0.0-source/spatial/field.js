// 44.1 kHz differential field. Preserve the order of direct and reflected terms.
class StereoField {
 constructor(cfg){
  this.cfg=cfg;
  this.p=Float64Array.from(cfg.p);
  this.q=Float64Array.from(cfg.q);
  // Duplicate the ring so both 128-sample windows are contiguous across wrap.
  this.h=new Float64Array(2048);
  this.l=0;this.r=0;
 }
 tick(t,l,r){
  const {h,cfg,p,q}=this;
  // Write backwards to read taps in the original accumulation order.
  const write=(-t)&1023,a=(308-t)&1023,b=(485-t)&1023;
  h[write]=h[write+1024]=l-r;
  let u=0,v=0;
  for(let j=0;j<128;j++){
   const s=h[a+j],d=h[b+j];
   u+=s*p[j]+d*q[j];v+=s*q[j]+d*p[j];
  }
  this.l=cfg.gain*(cfg.dry*l+cfg.wet*u);
  this.r=cfg.gain*(cfg.dry*r+cfg.wet*v);
 }
}
