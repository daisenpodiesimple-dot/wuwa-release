// In-card probabilities per independently confirmed risk event.
export const phaseChances = Object.freeze({
  经期: 2,
  卵泡期: 10,
  排卵期: 25,
  黄体期: 3,
});

const legacyPhases = Object.freeze({
  卵泡早期: '卵泡期',
  排卵前期: '卵泡期',
  排卵窗口: '排卵期',
});

export function normalizePhase(value) {
  if (typeof value !== 'string') return undefined;
  if (Object.hasOwn(phaseChances, value)) return value;
  return Object.hasOwn(legacyPhases, value) ? legacyPhases[value] : undefined;
}
