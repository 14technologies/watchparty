// Only intercept video loads under this site's scope. The owning page holds
// credentials and peer data channels. Nothing is cached in the worker.
self.oninstall=()=>self.skipWaiting()
self.onactivate=e=>e.waitUntil(self.clients.claim())
self.onfetch=e=>{
  const url=new URL(e.request.url)
  if(e.request.destination!=='video'||url.origin+url.pathname!==self.registration.scope+'wpstream')return
  e.respondWith(stream(e,url.searchParams.get('key')).catch(()=>new Response(null,{status:502})))
}
async function stream(event,key){
  const page=await self.clients.get(event.clientId)
  if(!page)throw Error()
  function ask(offset,length){
    return new Promise((resolve,reject)=>{
      const port=new MessageChannel()
      const timer=setTimeout(()=>{port.port1.close();reject(Error())},22000)
      port.port1.onmessage=e=>{
        clearTimeout(timer);port.port1.close()
        if(e.data)resolve(e.data)
        else reject(Error())
      }
      page.postMessage({key,offset,length},[port.port2])
    })
  }
  const source=await ask()
  const range=event.request.headers.get('range')
  if(source.url){
    const headers={Authorization:source.auth}
    if(range)headers.Range=range
    return fetch(source.url,{headers,redirect:'error',credentials:'omit',cache:'no-store',signal:event.request.signal})
  }
  const size=source.size
  const m=/^bytes=(\d+)-(\d*)$/i.exec(range)
  let at=m?Number(m[1]):0
  const end=Math.min(size-1,m?.[2]?Number(m[2]):size-1)
  if(at>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})
  const headers={'Content-Length':String(end-at+1),'Content-Type':source.mime,'Cache-Control':'no-store','Accept-Ranges':'bytes'}
  if(m)headers['Content-Range']='bytes '+at+'-'+end+'/'+size
  const body=new ReadableStream({
    async pull(controller){
      const jobs=[]
      for(let i=0;i<8&&at<=end;i++){
        const length=Math.min(61440,end-at+1)
        jobs.push(ask(at,length))
        at+=length
      }
      for(const data of await Promise.all(jobs))controller.enqueue(new Uint8Array(data))
      if(at>end)controller.close()
    }
  })
  return new Response(body,{headers,status:m?206:200})
}
