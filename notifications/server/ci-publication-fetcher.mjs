// CI-only bounded retry adapter. Never forward a credential to raw or Pages.
const apiOrigin='https://api.github.com';
const apiPath='/repos/luisrequenaguerra/lotoscan/actions/runs';
function createCiPublicationFetcher({fetcher,token,wait,now=()=>Date.now(),report=()=>{}}){
 return async function read(url,init){
  const u=new URL(url),api=u.origin===apiOrigin&&u.pathname===apiPath;
  const source=api?'github-api':u.origin==='https://raw.githubusercontent.com'?'github-raw':u.origin==='https://luisrequenaguerra.github.io'?'github-pages':null;
  if(!source||u.username||u.password||init.method!=='GET'||init.redirect!=='manual')throw Error('invalid CI request scope');
  const headers={...init.headers};if(api&&token)headers.Authorization='Bearer '+token;
  for(let attempt=0;attempt<3;attempt++){
   let response;
   try{response=await fetcher(url,{...init,headers,signal:AbortSignal.timeout(8000)})}
   catch{
    if(attempt===2)throw Error('publication network failed: '+source);
    report(source+' network retry '+(attempt+1));await wait(1000*2**attempt);continue;
   }
   const status=response.status;
   const h=name=>response.headers?.get(name);
   const rateLimited=status===403&&api&&(h('x-ratelimit-remaining')==='0'||h('retry-after')!=null);
   const retryable=rateLimited||[408,429,500,502,503,504].includes(status);
   if(!retryable||attempt===2||response.redirected)return response;
   let delay=1000*2**attempt;
   const after=h('retry-after');
   if(after!=null){const ms=/^\d+$/.test(after)?Number(after)*1000:Date.parse(after)-now();if(!Number.isFinite(ms))return response;delay=Math.max(delay,ms)}
   else if(rateLimited||status===429){
    const reset=h('x-ratelimit-reset');if(!reset||!/^\d+$/.test(reset))return response;
    delay=Math.max(delay,Number(reset)*1000-now()+1000);
   }
   // Do not retry early when the provider requires a longer wait.
   if(!Number.isFinite(delay)||delay>15000)return response;
   try{await response.body?.cancel()}catch{}
   report(source+' HTTP '+status+' retry '+(attempt+1));await wait(delay);
  }
 };
}
export {createCiPublicationFetcher};
