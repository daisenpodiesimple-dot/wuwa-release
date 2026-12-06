// The cards own input and layout. This decorative layer only follows the scroll position.
export function mountRegionSeals(rail, urlFor, host) {
  const layer = rail.ownerDocument.createElement('div');
  layer.className = 'atlas-seals';
  layer.setAttribute('aria-hidden', 'true');
  rail.prepend(layer);
  const entries = [...rail.querySelectorAll('.territory')].map(card => {
    const mark = rail.ownerDocument.createElement('span');
    mark.className = 'atlas-seal';
    mark.style.backgroundImage = urlFor('seal-' + card.dataset.key);
    layer.append(mark);
    return { plate: card.querySelector('.plate'), mark, center: 0, limit: 0 };
  });
  const motion = host.matchMedia('(prefers-reduced-motion: reduce)');
  let frame = 0;
  function move() {
    frame = 0;
    const camera = rail.scrollLeft;
    for (const e of entries) {
      const shift = motion.matches || !e.limit ? 0 : e.limit * Math.tanh((camera - e.center) * .46 / e.limit);
      e.mark.style.transform = 'translate3d(' + shift.toFixed(2) + 'px,0,0)';
    }
  }
  function schedule() { if (!frame) frame = host.requestAnimationFrame(move); }
  function measure() {
    const box = rail.getBoundingClientRect();
    if (!box.width) return;
    for (const e of entries) {
      const art = e.plate.getBoundingClientRect();
      const x = art.left - box.left + rail.scrollLeft;
      // Edge cards cannot reach viewport center. Anchor each seal at its reachable resting position.
      e.center = Math.max(0, Math.min(rail.scrollWidth - rail.clientWidth, x + art.width / 2 - rail.clientWidth / 2));
      e.limit = art.width * .19;
      e.mark.style.left = (x + art.width * .79) + 'px';
      e.mark.style.top = (art.top - box.top - art.height * .32) + 'px';
      e.mark.style.width = (art.width * .58) + 'px';
    }
    schedule();
  }
  const obs = new host.ResizeObserver(measure);
  obs.observe(rail);entries.forEach(e => obs.observe(e.plate));
  rail.addEventListener('scroll',schedule,{passive:true});
  motion.addEventListener('change',schedule);
  measure();
  return () => {
    host.cancelAnimationFrame(frame);obs.disconnect();
    rail.removeEventListener('scroll',schedule);motion.removeEventListener('change',schedule);
    layer.remove();
  };
}
