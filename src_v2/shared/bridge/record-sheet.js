import { getHostWindow } from './host.js';
export function openRecordSheet(page, actor = '') {
  const host = getHostWindow(), candidates = [];
  host.dispatchEvent(new host.CustomEvent('wuwa:record-sheets',{detail:{candidates}}));
  candidates.sort((a,b)=>b.floor-a.floor);
  return candidates[0]?.open(page, actor) || false;
}
