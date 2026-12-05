import {companionAnchors} from '../../shared/contracts/branch-routes.js';
export function routeStep(request, bookmark, catalog, optional) {
  const {storyMap:map, majorVerIdx:v, partIdx:p, isPostScript:epilogue}=request;
  const key=(i,j)=>map[i]?.version+'/'+(j+1);
  const pos=(i,j,ps=false,extra={})=>({majorVerIdx:i,partIdx:j,isPostScript:ps,hitFinalEnd:false,...extra});
  if(!map[v]?.parts?.[p])return null;
  const branch=(i,j)=>{
    const name=map[i]?.parts[j];if(!name)return null;
    const id=key(i,j);return optional[id]?map[i].version+'/'+name.replace(/\s*[（(][上中下][）)]$/,''):
      (catalog[id]?.branch||(name.includes('伴星-')?name.split('伴星-')[0]:null));
  };
  if(branch(v,p)){
    if(branch(v,p+1)===branch(v,p))return pos(v,p+1);
    const id=bookmark?.id||optional[key(v,p)]||catalog[key(v,p)]?.anchor||companionAnchors[key(v,p)];
    if(id){const [version,part]=id.split('/'),i=map.findIndex(q=>q.version===version),j=Number(part)-1;
      if(i>=0&&map[i].parts[j]&&!branch(i,j))return pos(i,j,!!bookmark?.ps,{returned:bookmark});}
    // An unknown/custom branch has no deterministic return point.
    return pos(v,p,epilogue,{hitFinalEnd:true,missingAnchor:true});
  }
  for(let i=v;i<map.length;i++){
    for(let j=i===v?p+1:0;j<map[i].parts.length;j++){
      if(branch(i,j)||optional[key(i,j)])continue;
      if(i>v&&!epilogue&&!branch(v,p))return pos(v,p,true);
      return pos(i,j);
    }
  }
  return pos(v,p,true,{hitFinalEnd:!!epilogue});
}
