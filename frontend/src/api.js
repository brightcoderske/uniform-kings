export const API=(import.meta.env.VITE_API_URL||'http://localhost:3001/api').replace(/\/$/,'');
export const asset=p=>!p?'':p.startsWith('http')?p:API.replace(/\/api$/,'')+p;
// The API host stops the app when idle and answers 503 for a few seconds while it
// restarts, so waits are long enough to ride out a cold start (about 10 s in total).
const RETRY_DELAYS=[500,1000,2000,3000,4000];
export async function request(path,options={}){
  const safeToRepeat=!options.method||options.method==='GET';
  let lastError;
  for(let attempt=0;;attempt++){
    let retry;
    try{
      const res=await fetch(API+path,{credentials:'include',headers:{...(options.body instanceof FormData?{}:{'Content-Type':'application/json'}),...options.headers},...options});
      const json=await res.json().catch(()=>({}));
      if(res.ok)return json.data;
      lastError=Object.assign(new Error(json.error||'Request failed'),{status:res.status});
      // The startup 503 is sent before the app sees the request, so even an order POST can be resent.
      retry=res.status===503||(safeToRepeat&&res.status>=500);
    }catch(error){
      lastError=error;
      // A network failure may happen after a POST was processed, so only repeat reads.
      retry=safeToRepeat;
    }
    if(!retry||attempt>=RETRY_DELAYS.length)throw lastError;
    await new Promise(resolve=>setTimeout(resolve,RETRY_DELAYS[attempt]));
  }
}
