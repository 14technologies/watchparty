export function jellyfin({$,modal,field,node,button,play,close,hint}){
  let session,request=0,resume
  const device=localStorage.wpDevice ||= crypto.randomUUID()
  function authorization(token){
    return 'MediaBrowser Client="WatchParty", Device="Browser", DeviceId="'+device+'", Version="1.1.0"'+(token?', Token="'+token+'"':'')
  }
  async function fetchJson(url,auth,body){
    const res=await fetch(url,{method:body?'POST':'GET',redirect:'error',credentials:'omit',cache:'no-store',
      headers:{Authorization:auth,'Content-Type':'application/json'},body:body&&JSON.stringify(body)})
    if(!res.ok)throw Error()
    return res.json()
  }
  function open(){
    if(session)return browse()
    const form=node('form')
    const host=field('HTTPS Jellyfin server','url'),user=field('Username'),pass=field('Password','password')
    user.autocomplete='username';pass.autocomplete='current-password';pass.required=false
    const status=node('p','Sign in to a server you trust. Each viewer needs their own access. Your login stays in this tab.')
    const submit=node('button','Connect','primary')
    form.append(status,host,user,pass,submit)
    modal('Jellyfin',form)
    form.onsubmit=async e=>{
      e.preventDefault()
      submit.disabled=true
      try{
        const u=new URL(host.value)
        if(u.protocol!=='https:'||u.username||u.password||u.hash||u.search)throw Error()
        const base=u.href.replace(/\/+$/,'')
        const data=await fetchJson(base+'/Users/AuthenticateByName',authorization(),{Username:user.value,Pw:pass.value})
        if(!data.AccessToken||!data.ServerId||!data.User?.Id)throw Error()
        session={base,auth:authorization(data.AccessToken),user:data.User.Id,library:data.ServerId}
        pass.value=''
        if(form.isConnected&&$('sheet').open)browse()
      }catch{status.textContent='Check your HTTPS address, login and the server’s browser access (CORS).'}
      finally{submit.disabled=false}
    }
  }
  function browse(){
    const results=node('div','','rail'),search=field('Find a movie','search')
    const status=node('p','Loading…')
    const logout=button('Disconnect',()=>{
      const old=session
      session=null;request++
      fetch(old.base+'/Sessions/Logout',{method:'POST',redirect:'error',headers:{Authorization:old.auth}}).catch(()=>{})
      open()
    })
    modal('Your library',search,status,results,logout)
    if(resume&&resume.library===session.library)
      $('body').prepend(button('Resume room movie',()=>{close();resume.run()},'primary'))
    async function load(){
      const n=++request,s=session
      try{
        const params=new URLSearchParams({userId:s.user,recursive:true,includeItemTypes:'Movie',limit:80,sortBy:'SortName',searchTerm:search.value})
        const data=await fetchJson(s.base+'/Items?'+params,s.auth)
        if(request!==n)return
        results.replaceChildren()
        status.textContent=data.Items.length?'Direct play · Select a movie to share its title and IDs.':'No matches'
        for(const item of data.Items){
          if(!/^[a-f0-9-]{32,36}$/i.test(item.Id))continue
          const media={kind:'jellyfin',library:s.library,videoId:item.Id,title:item.Name}
          const tile=button('',()=>play(media),'film')
          const img=new Image()
          img.alt='';img.src='./scene4.webp'
          tile.append(img,node('strong',item.Name),node('small','Jellyfin'))
          results.append(tile)
          fetch(s.base+'/Items/'+item.Id+'/Images/Primary?maxWidth=300',{headers:{Authorization:s.auth},redirect:'error'})
            .then(r=>{if(!r.ok)throw Error();return r.blob()}).then(blob=>{
              if(!img.isConnected)return
              const url=URL.createObjectURL(blob)
              img.onload=img.onerror=()=>URL.revokeObjectURL(url)
              img.src=url
            }).catch(()=>{})
        }
      }catch{status.textContent='Unable to load movies. Try signing in again.'}
    }
    let timer
    search.oninput=()=>{clearTimeout(timer);timer=setTimeout(load,350)}
    load()
  }
  return {open,wait(library,run){resume=run?{library,run}:null},
    source(m){
      if(!session||session.library!==m.library||!/^[a-f0-9-]{32,36}$/i.test(m.videoId))return null
      return {url:session.base+'/Videos/'+m.videoId+'/stream?static=true',auth:session.auth}
    }}
}
