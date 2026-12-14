function publicationArtifactLimit(path){
 if(typeof path!=='string')return 0;
 if(path==='resultados/selae-interfaz.json')return 4194304;
 if(path==='resultados/hipica-complementaria.json')return 1048576;
 if(path==='resultados/lnac/manifest.json')return 262144;
 if(/^resultados\/lnac\/(?:\d{10}|extra108_\d{4}-\d{2}-\d{2})\.json$/.test(path))return 1048576;
 if(/^resultados\/lnac\/extra(?:82|101|105|112|113|114)_\d{4}-\d{2}-\d{2}\.json$/.test(path))return 262144;
 return 0;
}
export {publicationArtifactLimit};
