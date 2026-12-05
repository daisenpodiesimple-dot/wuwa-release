// Usage after building gestation: node src_v2/tools/export-gestation-folder.mjs loom.json monitor-template.json output.json
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {deflateSync} from 'node:zlib';
import {patchLoomImages} from './loom-1.2.0/patch.mjs';
const root=fileURLToPath(new URL('../../',import.meta.url));
const [loomPath,templatePath,out]=process.argv.slice(2);
if(!out)throw Error('请提供织机 1.2.0、原孕程脚本模板和输出文件路径');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
const loom=read(loomPath),monitor=read(templatePath);
if(loom.data?.version!=='1.2.0' || loom.id!=='eae8905b-049e-4241-af5f-b8cde7cfe984' || monitor.id!=='b052423c-130e-4cf4-9e44-7119d808edd0')throw Error('脚本来源或版本不匹配');
const dir=path.join(root,'dist_r2/v2-beta/scripts');
loom.content=patchLoomImages(loom.content);
const meta=read(path.join(dir,'manifest.json')).scripts.gestation;
monitor.content=fs.readFileSync(path.join(dir,meta.file),'utf8');
monitor.info='鸣潮生理与孕程监测 5.8.1';
const rule=read(path.join(root,'src_v2/packages/gestation/loom-rule.json'));
const raw=JSON.stringify(rule);
let checksum=2166136261;
for(let i=0;i<raw.length;i++)checksum=Math.imul(checksum^raw.charCodeAt(i),16777619);
const envelope=['SCL1','0.2.0','1.2.0',(checksum>>>0).toString(16).padStart(8,'0'),deflateSync(raw).toString('base64url')].join('|');
const adapter={type:'script',id:'e8d1f325-d90e-422d-8548-08a845bf593c',name:rule.name,enabled:true,info:'角色局部语境规则，由索绪尔的语境织机加载。',data:{__saussureRuleEnvelope__:envelope},button:{enabled:false,buttons:[]},export_with:{data:true,button:false},
  content:`(() => {
  const host=window.parent;
  const id='e8d1f325-d90e-422d-8548-08a845bf593c';
  const data={__saussureRuleEnvelope__: ${JSON.stringify(envelope)}};
  function sync(){
    const engine=host.SaussureLoom;
    if(!engine?.syncTavernHelperRuleScripts)return;
    engine.syncTavernHelperRuleScripts({type:'script',id,name:'鸣潮 · 生理监测演绎',enabled:true,scriptScope:'character',data});
  }
  function ready(event){if(event.source===host && event.data?.action==='HOST_READY')sync();}
  window.addEventListener('message',ready);
  window.addEventListener('pagehide',()=>window.removeEventListener('message',ready),{once:true});
  sync();
})();`};
const folder={type:'folder',id:'65d2e2e5-6028-42dd-a3f3-005be20844cb',name:'鸣潮 · 生理与孕程监测 5.8.1',enabled:true,icon:'fa-solid fa-wave-square',color:'#63b5b4',scripts:[loom,adapter,monitor]};
fs.writeFileSync(out,JSON.stringify(folder,null,2)+'\n',{flag:'wx'});
