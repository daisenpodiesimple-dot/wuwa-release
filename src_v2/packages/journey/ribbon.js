// Each layer is one original transparent texture. Whole-surface transforms keep
// the highlight continuous at every viewport width and device pixel ratio.
export function drawAtlasRibbon(root, host, doc, art) {
  const band=doc.createElement('div');
  band.className='liquid-band';
  for(const key of ['T_TaskTreeMainModel02','T_TaskTreeMainModel01']){
    const texture=doc.createElement('img');
    texture.alt='';texture.draggable=false;texture.src=art[key];band.append(texture);
  }
  root.querySelector('.layers').append(band);
  return ()=>band.remove();
}
