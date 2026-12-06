export function wireDrag(rail,root,reduced){
 let start,prevX,prevT,v=0,moved=false,raf=0,suppress=false;
 const stop=()=>{cancelAnimationFrame(raf);raf=0};
 const track=()=>{const max=rail.scrollWidth-rail.clientWidth;root.querySelector('.scene').style.setProperty('--parallax',(max?(-14+28*rail.scrollLeft/max):0)+'px');root.querySelector('.bar').style.setProperty('--at',(max?100*rail.scrollLeft/max:0)+'%')};
 rail.addEventListener('scroll',track,{passive:true});track();
 rail.onpointerdown=e=>{if(e.button!==0)return;stop();suppress=false;start={x:e.clientX,y:e.clientY,left:rail.scrollLeft,id:e.pointerId};prevX=e.clientX;prevT=performance.now();moved=false;v=0};
 rail.onpointermove=e=>{if(!start||start.id!==e.pointerId)return;const dx=e.clientX-start.x;
  if(!moved){if(Math.abs(e.clientY-start.y)>Math.abs(dx)+6){start=null;return}if(Math.abs(dx)<6)return;rail.setPointerCapture(e.pointerId);rail.classList.add('held');moved=true}
  const wanted=start.left-dx;rail.scrollLeft=wanted;
  if(!reduced()){const excess=wanted-rail.scrollLeft;rail.style.transform=Math.abs(excess)>1?'translateX('+(-Math.sign(excess)*Math.min(19,Math.sqrt(Math.abs(excess))*1.7))+'px)':''}
  const now=performance.now();v=Math.max(-2.5,Math.min(2.5,(prevX-e.clientX)/Math.max(8,now-prevT)));prevX=e.clientX;prevT=now;e.preventDefault()};
 function release(e){if(!start||start.id!==e.pointerId)return;start=null;if(rail.hasPointerCapture(e.pointerId))rail.releasePointerCapture(e.pointerId);rail.classList.remove('held');if(rail.style.transform){const last=rail.style.transform;rail.style.transform='';if(!reduced())rail.animate([{transform:last},{transform:'translateX(0)'}],{duration:230,easing:'cubic-bezier(.2,.8,.25,1)'})}if(!moved)return;
  suppress=true;if(e.type==='pointercancel'||reduced()||performance.now()-prevT>120)return;let last=performance.now();function drift(t){const dt=Math.min(32,t-last);last=t;const old=rail.scrollLeft;rail.scrollLeft+=v*dt;v*=Math.exp(-dt/165);if(Math.abs(v)>.035&&rail.scrollLeft!==old)raf=requestAnimationFrame(drift)}raf=requestAnimationFrame(drift)}
 rail.onpointerup=rail.onpointercancel=release;rail.onpointerleave=()=>{if(!moved)start=null};
 rail.addEventListener('click',e=>{if(suppress&&e.detail!==0){suppress=false;e.stopImmediatePropagation();e.preventDefault()}},true);
 rail.addEventListener('wheel',e=>{const delta=Math.abs(e.deltaY)>Math.abs(e.deltaX)?e.deltaY:e.deltaX;if(!delta)return;const before=rail.scrollLeft;stop();rail.scrollLeft+=delta*(e.deltaMode===1?16:1);if(before!==rail.scrollLeft)e.preventDefault()},{passive:false});
 return stop;
}
