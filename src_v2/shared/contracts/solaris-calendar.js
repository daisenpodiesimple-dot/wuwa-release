// The card's flying-message calendar uses twelve fixed months, including 28 days in February.
export const AWAKENING_YEAR = 624;
const lengths = [31,28,31,30,31,30,31,31,30,31,30,31];
export function absoluteTime(value) {
  return String(value ?? '').replace(/第(\d+)年/g, (_,n) => '新历'+(AWAKENING_YEAR+Number(n)-1)+'年');
}
export function solarDay(value) {
  const s=absoluteTime(value).trim();
  const m=/^新历\s*(\d{1,5})年\s*(\d{1,2})月\s*(\d{1,2})日(?:\s|$)/.exec(s);
  if(!m)return null;
  const [y,month,d]=m.slice(1).map(Number);
  if(y<1||month<1||month>12||d<1||d>lengths[month-1])return null;
  return y*365+lengths.slice(0,month-1).reduce((a,b)=>a+b,0)+d-1;
}
export function solarDate(day) {
  if(!Number.isSafeInteger(day)||day<365)return '';
  const year=Math.floor(day/365);let rest=day%365,month=0;
  while(rest>=lengths[month])rest-=lengths[month++];
  return '新历'+year+'年 '+(month+1)+'月'+(rest+1)+'日';
}
