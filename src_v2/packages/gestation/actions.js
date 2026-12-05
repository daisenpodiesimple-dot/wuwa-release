// Parse only the player's own submitted text. Unclear targets require player confirmation.
const performed=/内射|中出|射(?:进|入|在|到)(?:了)?[^。！？；\n]{0,22}?(?:体内|里面|身体里)/;
const hypothetical=/[?？]|如果|假如|假设|万一|要是|要不要|是否|能否|打算|将要|准备|想要|希望|计划|尝试|差点|差一点|险些|还没|尚未|即将|快要|想象|回忆|上次|昨天|梦见|解释|举例|比如|讨论|告诉|说过|听说|看见|看到|听到|目睹|说要|写下|得知|听闻|描述|旁观|提到|角色设定|玩家能否|不要|不想|拒绝|禁止|而非|避免|没(?:有)?(?:对|在|把|向|给|往|射|内射|中出)|(?:不|不会|别|未)(?:对|在|向|给|往|射|内射|中出)|想(?:对|在|把|向|给|往|射|内射|中出)|会(?:对|在|向|射|内射|中出)|体外|外射/;
export function parseActions(raw,names) {
  const safe=String(raw??'').replace(/<[^>]*>[\s\S]*?<\/[^>]*>|\x60{3}[\s\S]*?\x60{3}|“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/g,' ');
  const actions=[];
  for(const sentence of safe.split(/[。！；\n]+/)){
    const s=sentence.trim().replace(/(?:没有|没|未|不)戴套|无保护|没有防护/g,'无屏障');
    if(/(?:口内|嘴里|口中|后庭|肛内|肛门|射在套里|射在套中|射在外面)/.test(s))continue;
    if(!performed.test(s)||hypothetical.test(s)||/(?:没有|并未|并不|并非|没能|未曾|并没有|没选择|没打算|没打算过|避免|没有发生)/.test(s))continue;
    if(/^(?:她|他|对方|他们|她们).*(?:想|让|希望|要求|打算)|(?:能不能|可不可以|可以|应该|可能|想)[^，。]*(?:内射|中出|射进|射在)|(?:内射|中出)(?:了)?[吗嘛么吧？?]/.test(s))continue;
    if(/不(?:会|再|能|要)|不能|问道|询问|喊道|答应|同意|要对|要给|要在|要向|要(?:内射|中出)|消息|说道|说[，,:：]/.test(s))continue;
    if(!/^(?:[（(*【\s]*我|对|在|向|给|把|将|内射|中出|射[进在入到])/.test(s)&&!/(?:射[入进在到].{0,6}我体内|对我内射)/.test(s))continue;
    const targets=names.filter(n=>n!=='玩家'&&s.includes(n));
    const receiving=/(?:我(?:的)?(?:体内|身体里|里面)|对我(?:进行)?(?:内射|中出)|给我(?:内射|中出))/.test(s);
    const actor=receiving?'玩家':targets.length===1&&!/我[让叫]/.test(s)?targets[0]:'';
    const quantity=s.match(/(?:精液量|射入量|量为|量约)\s*[：:]?\s*(\d+(?:\.\d+)?)\s*(?:单位|ml|毫升)?/i) || s.match(/(\d+(?:\.\d+)?)\s*(?:ml|毫升|单位精液)/i);
    const units=quantity?Number(quantity[1]):null;
    actions.push({actor,...(Number.isFinite(units)&&units>=0?{units}:{}),amount:/大量|量很大|量大|量很多/.test(s)?'大量':/少量|量少|量很少/.test(s)?'少量':'常量',
      thick:/浓厚|浓稠|黏稠|粘稠/.test(s)&&!/(?:不|并不|不算)(?:浓厚|浓稠|黏稠|粘稠)/.test(s),
      strong:/强度高|高强度精子/.test(s),protected:/戴(?:着|了)?套|避孕套|屏障生效/.test(s)&&!/(?:破裂|破损|脱落|无屏障)/.test(s)});
  }
  return actions;
}

export function statedPhases(raw,names){
  const reports=[];
  for(const line of String(raw??'').split(/[。！；\n]/)){
    const match=/^\s*([^，。！？：:<>]{1,36}?)(?:目前|现在|当前|已|已经)?(?:正处于|处于|进入了|进入|转入)(经期|卵泡期|排卵期|黄体期)[了。]?\s*$/.exec(line);
    if(!match)continue;
    const name=match[1]==='我'?'玩家':match[1];
    if(names.includes(name))reports.push({name,phase:match[2]});
  }
  return reports;
}
