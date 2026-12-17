import {inflateSync} from 'node:zlib';
const N=512,C=(N-1)/2,PI=Math.PI,HALF=PI/2,TAU=2*PI;
export const colors=Object.freeze({background:'#f5f3ed',olive:'#495738'});
export const periodMs=10000;
export const minimumMs=3000,maximumMs=4000,fadeMs=280;
// Decode the approved 8-bit RGB PNG at build time, not on the phone.
function decode(bytes){
 if(!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('PNG signature');
 let chunks=[],header=false;
 for(let p=8;p+12<=bytes.length;){
  const n=bytes.readUInt32BE(p),type=bytes.toString('ascii',p+4,p+8);
  if(p+n+12>bytes.length)throw Error('PNG truncated');
  if(type==='IHDR'){
   if(n!==13||bytes.readUInt32BE(p+8)!==N||bytes.readUInt32BE(p+12)!==N||bytes[p+16]!==8||bytes[p+17]!==2||bytes[p+20]!==0)throw Error('Expected approved 512px RGB PNG');
   header=true;
  }
  if(type==='IDAT')chunks.push(bytes.subarray(p+8,p+8+n));
  p+=n+12;if(type==='IEND')break;
 }
 if(!header)throw Error('PNG header missing');
 const stride=N*3,raw=inflateSync(Buffer.concat(chunks),{maxOutputLength:N*(stride+1)}),pix=Buffer.alloc(N*stride);
 if(raw.length!==N*(stride+1))throw Error('PNG size');
 function paeth(a,b,c){const p=a+b-c,pa=Math.abs(p-a),pb=Math.abs(p-b),pc=Math.abs(p-c);return pa<=pb&&pa<=pc?a:pb<=pc?b:c;}
 for(let y=0;y<N;y++){
  const type=raw[y*(stride+1)];if(type>4)throw Error('PNG filter');
  for(let x=0;x<stride;x++){
   const i=y*stride+x,a=x>=3?pix[i-3]:0,b=y?pix[i-stride]:0,c=y&&x>=3?pix[i-stride-3]:0;
   pix[i]=(raw[y*(stride+1)+1+x]+(type===1?a:type===2?b:type===3?Math.floor((a+b)/2):type===4?paeth(a,b,c):0))&255;
  }
 }
 return (x,y)=>{const bg=pix[y*stride],r=pix[y*stride+x*3];return (r-bg)/(245-bg)>.5;};
}
function project(a){return .72*Math.sin(a)+.28*a/HALF;}
function unproject(u){
 let lo=-HALF,hi=HALF;
 for(let i=0;i<32;i++){const m=(lo+hi)/2;if(project(m)<u)lo=m;else hi=m;}
 return (lo+hi)/2;
}
export function geometry(png){
 const on=decode(png),runs=[];let left=null;
 for(let x=0;x<=N;x++){
  const lit=x<N&&on(x,210);
  if(lit&&left===null)left=x;
  if(!lit&&left!==null){if(x-left>=2)runs.push([left,x-1]);left=null;}
 }
 if(runs.length!==9)throw Error('Approved barcode pattern changed');
 const radius=Math.max(C-runs[0][0],runs.at(-1)[1]-C)+.5;
 const front=runs.map(([l,r],i)=>{
  let center=unproject(((l+r)/2-C)/radius);
  if(i===0)center=-1.38;
  if(i===runs.length-1)center=1.38;
  return {center,width:Math.min(.145,Math.max(.018,(r-l+1)/radius/(.72*Math.cos(center)+.28/HALF)))};
 });
 const bands=[...front,...front.map(b=>({center:b.center+PI,width:b.width}))];
 for(let i=0;i<bands.length;i++){
  const a=bands[i],b=bands[(i+1)%bands.length],distance=b.center-a.center+(i===bands.length-1?TAU:0);
  if(distance<(a.width+b.width)/2+.035)throw Error('Overlapping barcode slats');
 }
 // Trace the fixed cap and pedestal directly from the original silhouette.
 function trace(top,bottom){
  const l=[],r=[];
  for(let y=top;y<=bottom;y++){
   let a=N,b=-1;for(let x=0;x<N;x++)if(on(x,y)){a=Math.min(a,x);b=Math.max(b,x);}
   if(b>=a){l.push([a,y]);r.push([b+1,y]);}
  }
  if(!l.length)throw Error('Missing fixed logo geometry');
  return 'M'+l.concat(r.reverse()).map(p=>p.join(',')).join('L')+'Z';
 }
 return {bands,fixed:trace(0,107)+trace(366,511)};
}
function radiusAt(y){return 150.7*Math.sqrt(Math.max(0,1-((y-236)/156)**2));}
function visible(angle,width){
 const center=((angle+PI)%TAU+TAU)%TAU-PI;
 const l=Math.max(-HALF,center-width/2),r=Math.min(HALF,center+width/2);
 return r>l?[l,r]:null;
}
export function pathsAt(angle,bands){
 let d='';
 for(const b of bands){
  const v=visible(b.center+angle,b.width);if(!v)continue;
  for(const [top,bottom] of [[110,224],[239,362]]){
   const pts=[];
   for(let y=top;y<bottom;y+=4)pts.push([C+radiusAt(y)*project(v[0]),y]);
   pts.push([C+radiusAt(bottom)*project(v[0]),bottom]);
   for(let y=bottom;y>top;y-=4)pts.push([C+radiusAt(y)*project(v[1]),y]);
   pts.push([C+radiusAt(top)*project(v[1]),top]);
   d+='M'+pts.map(([x,y])=>x.toFixed(2)+','+y).join('L')+'Z';
  }
 }
 return d;
}
export function svgMark(g){
 return '<svg viewBox="0 0 512 512" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" fill="'+colors.olive+'"><path d="'+g.fixed+'"/><path id="nativeLaunchBars" d="'+pathsAt(0,g.bands)+'"/></svg>';
}
export function decorateStartup(html,png){
 const g=geometry(png);
 const css=`
/* Launch overlay only. The existing app interface must remain unchanged. */
#nativeLaunch{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;background:${colors.background};pointer-events:auto;opacity:1;transition:opacity ${fadeMs}ms ease-out;animation:nativeLaunchFailsafe 1ms ${maximumMs+fadeMs+120}ms forwards}
#nativeLaunch svg{width:37vw;max-width:170px;height:auto;display:block}
#nativeLaunch.finished{opacity:0;pointer-events:none}
#nativeLaunch.awaiting{animation-play-state:paused}
@keyframes nativeLaunchFailsafe{to{opacity:0;visibility:hidden;pointer-events:none}}
@media(prefers-reduced-motion:reduce){#nativeLaunch{transition:none}}
`;
 const runtime=`(()=>{'use strict';
const C=255.5,PI=Math.PI,HALF=PI/2,TAU=2*PI;
${project.toString()}
${radiusAt.toString()}
${visible.toString()}
${pathsAt.toString().replace(/^export /,'')}
const bands=${JSON.stringify(g.bands)},period=${periodMs},minimum=${minimumMs},maximum=${maximumMs},fade=${fadeMs};
const layer=document.getElementById('nativeLaunch'),bars=document.getElementById('nativeLaunchBars');
const motion=matchMedia('(prefers-reduced-motion: reduce)');
let start=null,raf=0,finished=false,closing=false,ready=false,started=false,minimumReached=false,minimumTimer=0,deadline=0,fadeTimer=0;
function remove(){
 if(finished)return;finished=true;cancelAnimationFrame(raf);clearTimeout(minimumTimer);clearTimeout(deadline);clearTimeout(fadeTimer);layer.remove();
}
function close(){
 if(finished||closing)return;closing=true;clearTimeout(minimumTimer);clearTimeout(deadline);
 if(motion.matches||document.hidden){remove();return;}
 layer.classList.add('finished');
 // The logo continues rotating while fading out.
 fadeTimer=setTimeout(remove,fade+20);
}
function maybeClose(){if(started&&ready&&(minimumReached||motion.matches))close();}
const draw=t=>{
 if(finished||document.hidden||motion.matches)return;
 if(start===null){
  start=t;
  minimumTimer=setTimeout(()=>{minimumReached=true;maybeClose();},minimum);
 }
 bars.setAttribute('d',pathsAt((t-start)*TAU/period,bands));
 raf=requestAnimationFrame(draw);
};
window.addEventListener('lotoscan-native-ready',()=>{ready=true;maybeClose();},{once:true});
window.addEventListener('pagehide',remove,{once:true});
document.addEventListener('visibilitychange',()=>{if(document.hidden){if(started)remove();}else begin();});
motion.addEventListener?.('change',()=>{
 if(motion.matches){cancelAnimationFrame(raf);bars.setAttribute('d',pathsAt(0,bands));maybeClose();}
 else if(started&&!closing&&!finished){start=null;minimumReached=false;clearTimeout(minimumTimer);raf=requestAnimationFrame(draw);}
});
function begin(){
 if(started||finished||document.hidden)return;
 started=true;layer.classList.remove('awaiting');
 if(!motion.matches)raf=requestAnimationFrame(draw);
 // No indefinite splash even if rendering or application initialization fails.
 deadline=setTimeout(close,motion.matches?900:maximum);
 maybeClose();
}
// Some WebViews load before they are visible. Do not spend the animation
// budget behind the system splash; start at the first visible frame.
if(document.hidden)layer.classList.add('awaiting');
else begin();
})();`;
 if(!html.includes('</head>')||!html.includes('<body>')||html.includes('id="nativeLaunch"'))throw Error('Native launch markers');
 return html.replace('</head>','<style>'+css+'</style></head>').replace('<body>','<body><div id="nativeLaunch" aria-hidden="true">'+svgMark(g)+'</div><script>'+runtime+'</script>');
}
export function signalReady(shell){
 const marker="setPreviewScreen('appHome');updateSourceNotice();void refreshHome();";
 if(shell.indexOf(marker)<0||shell.indexOf(marker)!==shell.lastIndexOf(marker))throw Error('Native ready marker changed');
 return shell.replace(marker,marker+"window.dispatchEvent(new Event('lotoscan-native-ready'));");
}
