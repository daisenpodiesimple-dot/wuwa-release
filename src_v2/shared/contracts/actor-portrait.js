import portraits from '../../packages/people/portraits.json';
import roverFaces from './rover-portraits.json';
import { playerIsRover, roverVariant } from './rover.js';

export function actorPortrait(name,state,savedVariant) {
  if (name === '玩家' && !playerIsRover(state)) return '';
  if (name === '玩家' || name === '漂泊者' || name === 'NPC漂泊者') return roverFaces[savedVariant ?? roverVariant(state)] || '';
  return Object.hasOwn(portraits,name) ? portraits[name] : '';
}
