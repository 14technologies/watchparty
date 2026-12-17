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
  function skip(){
    localStorage.wpGuide='1'
    close()
  }
  function open(){
    if(session)return browse()
    const host=field('https://movies.example.org')
    host.autocomplete='off'
    host.inputMode='url'
    function step(n,title,...items){
      modal(title,node('small','STEP '+n+' OF 3 · JELLYFIN'),...items,button('Skip for now',skip))
    }
    function intro(){
      const guide=node('a','Open the Jellyfin setup guide ↗')
      guide.href='https://jellyfin.org/docs/general/quick-start/'
      guide.target='_blank';guide.rel='noopener'
      const details=node('details')
      details.append(node('summary','Set up my own server'),
        node('p','1. Install Jellyfin Server on the computer that has your movies. Complete its setup wizard and add a Movies library.'),
        node('p','2. Open Dashboard → Users → +. Give each viewer a separate account with access to that library. Keep the admin password private.'),
        node('p','3. Set up a trusted HTTPS address. Check it opens on your friends’ devices. Keep the server running while you watch.'),guide)
      step(1,'Bring your movies',
        node('p','Jellyfin is optional. You can also watch free films or join a party with a code.'),
        node('strong','Joining a friend’s library?'),
        node('p','Ask the owner for the HTTPS address and your own Jellyfin login with movie access. A room code alone won’t sign you in.'),
        details,button('I have an address',address,'primary'))
    }
    function address(){
      const form=node('form')
      const status=node('p','Paste the address you use to open Jellyfin. You can leave the WatchParty server settings alone.')
      const verify=node('button','Check server','primary')
      form.append(status,host,verify,button('Back',e=>{e.preventDefault();intro()}))
      step(2,'Find your library',form)
      form.onsubmit=async e=>{
        e.preventDefault()
        verify.disabled=true;verify.textContent='Checking…'
        try{
          const value=host.value.trim()
          const u=new URL(value.includes('://')?value:'https://'+value)
          if(u.protocol!=='https:'||u.username||u.password)throw Error()
          const base=u.origin+u.pathname.replace(/\/web(\/.*)?$/,'').replace(/\/+$/,'')
          const res=await fetch(base+'/System/Info/Public',{redirect:'error',credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)})
          const info=await res.json()
          if(!res.ok||!info.Id||!/jellyfin/i.test(info.ProductName))throw Error()
          if(resume&&resume.library!==info.Id){
            status.textContent='This movie is on another server. Ask the host for the address.'
            return
          }
          if(form.isConnected&&$('sheet').open)signIn(base,info)
        }catch{status.textContent='Couldn’t reach Jellyfin. Open the address in your browser. Check HTTPS, any server path and browser access (CORS).'}
        finally{verify.disabled=false;verify.textContent='Check server'}
      }
    }
    function signIn(base,info){
      const form=node('form')
      const user=field('Username'),pass=field('Password','password')
      user.autocomplete='username';pass.autocomplete='current-password';pass.required=false
      const status=node('p','Sign in only if you trust this address. Use your own Jellyfin login. Friends see the movie title and IDs.')
      const submit=node('button','Connect library','primary')
      form.append(node('strong',base),status,user,pass,submit,button('Back',e=>{e.preventDefault();address()}))
      step(3,'Sign in to '+info.ServerName,form)
      form.onsubmit=async e=>{
        e.preventDefault()
        submit.disabled=true
        try{
          const data=await fetchJson(base+'/Users/AuthenticateByName',authorization(),{Username:user.value,Pw:pass.value})
          if(!data.AccessToken||data.ServerId!==info.Id||!data.User?.Id)throw Error()
          if(!form.isConnected||!$('sheet').open)return
          session={base,auth:authorization(data.AccessToken),user:data.User.Id,library:data.ServerId}
          localStorage.wpGuide='1'
          pass.value=''
          browse()
        }catch{status.textContent='Sign-in failed. Check the account with your library owner or check browser access (CORS).'}
        finally{submit.disabled=false}
      }
    }
    intro()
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
    modal('Your library',node('strong','Connected to '+new URL(session.base).host),search,status,results,logout)
    if(resume&&resume.library===session.library)
      $('body').prepend(button('Resume room movie',()=>{close();resume.run()},'primary'))
    async function load(){
      const n=++request,s=session
      try{
        const params=new URLSearchParams({userId:s.user,recursive:true,includeItemTypes:'Movie',limit:80,sortBy:'SortName',searchTerm:search.value})
        const data=await fetchJson(s.base+'/Items?'+params,s.auth)
        if(request!==n)return
        results.replaceChildren()
        status.textContent=data.Items.length?'Select a movie, check it plays and use Invite. Each friend signs in to this server.':search.value?'No matches':'No movies yet. Ask the owner to check your library access.'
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
