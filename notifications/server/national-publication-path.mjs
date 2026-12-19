function nationalArtifactPath(entry,date,drawId=null){
 const prefix='./resultados/lnac/';
 if(entry?.date!==date||typeof entry.file!=='string'||!entry.file.startsWith(prefix)||!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('invalid national manifest entry');
 const name=entry.file.slice(prefix.length);
 if(/^\d{10}\.json$/.test(name)){
  if(drawId!==null&&name!==drawId+'.json')throw Error('national filename identity mismatch');
 }else if(!new RegExp('^extra(?:82|101|105|108|112|113|114)_'+date+'\\.json$').test(name))throw Error('unsupported national filename');
 return 'resultados/lnac/'+name;
}
function nationalArtifactIdentity(row,path,date,drawId){
 if(typeof drawId!=='string'||!/^\d{10}$/.test(drawId)||row?.drawIdSorteo!==drawId||typeof row.fechaSorteo!=='string'||row.fechaSorteo.slice(0,10)!==date||![88,102,82,101,105,108,112,113,114].includes(row.modelDraw)||!row.primerPremio||typeof row.primerPremio!=='object'||Array.isArray(row.primerPremio))return false;
 const name=path.split('/').at(-1);
 return name===drawId+'.json'||name==='extra'+row.modelDraw+'_'+date+'.json';
}
export {nationalArtifactPath,nationalArtifactIdentity};
