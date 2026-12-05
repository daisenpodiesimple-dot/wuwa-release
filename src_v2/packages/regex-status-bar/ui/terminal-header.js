import images from '../data/terminal-scenery.json';
export function renderTerminalHeader(sd){
 const plot=sd?.剧情||{},world=sd?.世界||{},where=world.所在地点||'';
 const version=String(plot.剧情显示||'').match(/v(\d+\.\d+)/i);
 const v=version?Number(version[1]):0;
 let area=v>=3.5?'meng':v>=3?'lahai':v>=2?'rina':'jin';
 if(/梦州|玄方/.test(where))area='meng';else if(/拉海洛|罗伊冰原|星炬/.test(where))area='lahai';else if(/黎那汐塔|拉古那|七丘/.test(where))area='rina';else if(/今州|乘霄山|黑海岸/.test(where))area='jin';
 const shell=document.querySelector('.tide-card');
 if(shell&&shell.dataset.area!==area){
  shell.dataset.area=area;shell.style.setProperty('--terminal-art','url("'+images['cover-'+area]+'")');shell.style.setProperty('--terminal-seal','url("'+images['seal-'+area]+'")');
 }
 const roster=Object.entries(sd?.角色||{}).filter(([,c])=>c?.是否在场===true||String(c?.是否在场)==='true');
 const current=String(plot.主线进度?.当前事件||'');
 const node=document.getElementById('terminal-current');
 if(node)node.textContent=current&&!/^(?:等待AI|请依据|【.*初始阶段)/.test(current)?current:plot.剧情显示||'尚未记录';
 const cast=document.getElementById('terminal-party');if(cast)cast.textContent=roster.length?roster.map(([n])=>n).join(' · '):'暂无在场记录';
}
