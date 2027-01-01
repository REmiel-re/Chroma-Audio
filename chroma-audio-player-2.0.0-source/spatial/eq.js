// Stereo cascade of normalized biquads, transposed direct form II.
class StereoEQ {
 constructor(rows,headroom=1){
  this.s=Float64Array.from(rows.flat());
  this.z=new Float64Array(rows.length*4);
  this.headroom=headroom;
 }
 channel(v,c){
  const {s,z}=this;
  for(let j=0,k=c*z.length/2;j<s.length;j+=6,k+=2){
   const y=v*s[j]+z[k];
   z[k]=v*s[j+1]-s[j+4]*y+z[k+1];
   z[k+1]=v*s[j+2]-s[j+5]*y;
   v=y;
  }
  return v*this.headroom;
 }
}
