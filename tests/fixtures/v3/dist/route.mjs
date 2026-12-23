// Visual route, in metres. d and x stay in the deterministic race-core coordinate
// system. Centreline, curb, package, signal, ghost and camera share this transform.
const bends=[
 [-30,0,-.045],[10,0,-.06],[62,.39,-.10],[97,.39,-.03],[159,-.31,.025],
 [197,-.32,-.05],[246,.16,-.095],[286,.31,-.02],[335,-.08,.015],
 [385,-.17,.0],[430,-.17,.0],[484,.34,-.065],[516,.34,-.105],
 [583,-.38,-.055],[626,-.38,.035],[693,.28,.009],[738,.28,-.057],
 [799,-.29,-.094],[831,-.29,-.035],[903,.19,.015],[938,.19,0],[1140,.19,0]
];
const first=-24,last=1140;
function profile(d){
 const b=bends.findIndex(k=>k[0]>=d), [a,h,g]=bends[b-1],[end,j,r]=bends[b];
 const f=(d-a)/(end-a),t=f*f*(3-2*f);
 return [h+(j-h)*t,g+(r-g)*t];
}
// Integrate unit tangents once. Curves are world geometry, never a camera-space
// screen warp. Keep yaw continuous through a fixed bank of 1 m samples.
const path=[];
let px=0,py=0,pz=0;
for(let d=first;d<=last;d++){
 const [yaw,grade]=profile(d);
 path.push({x:px,y:py,z:pz,yaw,grade});
 if(d<last){
  const [a,g]=profile(d+.5),n=1/Math.hypot(1,g);
  px+=Math.sin(a)*n;py+=g*n;pz-=Math.cos(a)*n;
 }
}
export function frame(d,lateral=0,height=0,out={}){
 const i=Math.max(first,Math.min(last-1,Math.floor(d)));
 const a=path[i-first],b=path[i-first+1],f=d-i;
 const yaw=a.yaw+(b.yaw-a.yaw)*f;
 out.x=a.x+(b.x-a.x)*f+lateral*Math.cos(yaw);
 out.y=a.y+(b.y-a.y)*f+height;
 out.z=a.z+(b.z-a.z)*f+lateral*Math.sin(yaw);
 out.yaw=yaw;
 out.grade=a.grade+(b.grade-a.grade)*f;
 return out;
}
export function zone(d){
 if(d<184)return 0; // U-Bahn, shop fronts
 if(d<302)return 1; // canal approach
 if(d<454)return 2; // Spree bridge
 if(d<660)return 3; // violet service vaults
 if(d<832)return 4; // glass works
 return 5;          // Fernsehturm delivery
}
export function bridge(d){return d>=302&&d<454}
export function canopy(d){return d>=504&&d<596}

