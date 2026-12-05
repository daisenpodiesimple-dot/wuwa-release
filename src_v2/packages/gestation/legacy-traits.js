// 5.8 saves store random tickets and source reports, but not resolved outcomes.
// Keep their modifiers for replay of checks that had already fallen due at upgrade.
const archived = new WeakMap();

export function rememberHistoricalTrait(person, report) {
  archived.delete(person);
  if (!Number.isInteger(report.level) || report.level <= 1) return;
  const old = Math.min(report.level, 5);
  if (report.trait === '难孕') archived.set(person, { divisor: old + 1, implantationPercent: 60 - 10 * old });
  if (report.trait === '易孕') archived.set(person, { divisor: 1, implantationPercent: 100 + 50 * old });
}

export function archivedModifiers(person, draw, day) {
  if (draw?.rules !== '5.8-history' || !Number.isInteger(day) || day > draw.through) return null;
  return archived.get(person);
}

export function sealHistoricalDraws(chat, day) {
  if (!Number.isInteger(day)) return false;
  let changed = false;
  function seal(draw) {
    if (!draw || draw.rules) return;
    draw.rules = '5.8-history';
    draw.through = day;
    changed = true;
  }
  for (const msg of chat) {
    for (const box of Object.values(msg.wuwa_gestation_v1 ?? {})) {
      for (const draw of box.rolls ?? []) seal(draw);
      for (const action of box.actions ?? []) seal(action.draw);
      seal(box.manual?.action?.draw);
    }
  }
  return changed;
}
