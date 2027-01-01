// Shared base EQ and spatial filter at 44.1 kHz. Only the correction
// changes. Keep it warm in field mode so reversing a fade needs no reset.
class InsertPath {
 constructor(cfg,mode){
  this.base=new StereoEQ(cfg.sos);
  this.extra=new StereoEQ(cfg.custom.slice(cfg.sos.length),cfg.headroom);
  this.field=new StereoField(cfg);
  this.target=this.phase=mode===2?2205:0;
  this.next=this.pending=null;
 }
 select(mode){
  if(mode)this.target=mode===2?2205:0;
 }
 retune(rows){
  if(this.next){this.pending=rows;return}
  this.next=new StereoEQ(rows);
  this.fade=0;
 }
 tick(t,l,r){
  const x=this.base.channel(l,0),y=this.base.channel(r,1);
  let a=this.extra.channel(x,0),b=this.extra.channel(y,1);
  if(this.next){
   const u=++this.fade/2205,f=u*u*(3-2*u);
   a+=(this.next.channel(x,0)-a)*f;
   b+=(this.next.channel(y,1)-b)*f;
   if(this.fade===2205){
    this.extra=this.next;this.next=null;
    if(this.pending){this.retune(this.pending);this.pending=null}
   }
  }
  // Reversible 50 ms S-curve at the internal 44.1 kHz rate.
  if(this.phase!==this.target)this.phase+=this.target?1:-1;
  const u=this.phase/2205,f=u*u*(3-2*u);
  this.field.tick(t,this.phase===2205?a:x+(a-x)*f,this.phase===2205?b:y+(b-y)*f);
 }
}
