// B is a ten-band correction to the immutable A cascade, in dB.
function correctedEQ(base,gains){
 if(!Array.isArray(gains)||gains.length!==10||!Array.from(gains).every(v=>Number.isFinite(v)&&Math.abs(v)<=6))
  throw new RangeError('Expected ten gains in [-6,6] dB');
 const rows=base.sos.slice();
 for(let i=0;i<10;i++){
  const db=gains[i];if(!db)continue;
  const w=2*Math.PI*base.bands[i]/44100,a=10**(db/40),alpha=Math.sin(w)/(2*1.15);
  const c=-2*Math.cos(w),d=1+alpha/a;
  rows.push([(1+alpha*a)/d,c/d,(1-alpha*a)/d,1,c/d,(1-alpha/a)/d]);
 }
 return rows;
}
