let youtube
function api(){
  if(!youtube)youtube=new Promise((resolve,reject)=>{
    window.onYouTubeIframeAPIReady=()=>resolve(window.YT)
    const js=document.createElement('script')
    js.src='https://www.youtube.com/iframe_api'
    js.onerror=reject
    document.head.append(js)
  })
  return youtube
}
export function player({$,id,send,now,hint,button,rtc,library,choose,trustedFilm}){
  let state,mediaKey,token,video,yt,objectURL,source,read,timeout,scrubbing=false
  const stage=$('stage'),cinema=$('cinema')
  const worker=navigator.serviceWorker
  worker?.register('./stream.js').catch(()=>{})
  worker?.addEventListener('message',async e=>{
    const port=e.ports[0]
    if(!port||!token||e.source!==worker.controller||e.data?.key!==token)return
    try{
      if(!e.data.length)return port.postMessage(source)
      const bytes=await read(e.data.offset,e.data.length)
      port.postMessage(bytes,[bytes])
    }catch{port.postMessage(null)}
  })
  function clear(){
    clearTimeout(timeout)
    $('recovery').hidden=true
    scrubbing=false
    rtc.stopStream()
    library.wait(null,null)
    state=mediaKey=token=read=source=null
    if(video){video.pause();video.removeAttribute('src');video.srcObject=null;video.load();video=null}
    if(objectURL){URL.revokeObjectURL(objectURL);objectURL=null}
    yt?.destroy();yt=null
    stage.replaceChildren()
    $('title').textContent=''
    $('toggle').disabled=$('seek').disabled=true
    $('time').textContent='0:00'
    $('seek').value=0
    hint('')
  }
  function retry(){
    if(!state)return
    mediaKey=null
    load(state)
  }
  function error(text){
    clearTimeout(timeout)
    hint(text)
    if(state?.media.kind==='file'&&state.media.owner!==id)$('recovery').hidden=false
    stage.replaceChildren(button('Retry playback',retry))
  }
  function position(){
    return Math.max(0,(state.pos+(state.playing?(now()-state.at)*state.rate:0))/1000)
  }
  function sendTime(playing,pos){
    if(!state)return
    send({t:'state',playing,pos:Math.round(pos*1000),at:now()})
  }
  function current(){return yt?.getCurrentTime?.()??video?.currentTime??0}
  function duration(){return yt?.getDuration?.()||video?.duration||0}
  function sync(force){
    if(!state||state.media.kind==='screen'||scrubbing)return
    const target=position()
    if(!yt&&!video)return
    if(video&&video.readyState<1)return
    const jump=Math.abs(current()-target)>(force ? 0.45 : 1.8)
    if(yt){
      if(jump)yt.seekTo(target,true)
      if(state.playing){
        if(![1,3].includes(yt.getPlayerState()))yt.playVideo()
      }else if(yt.getPlayerState()!==2)yt.pauseVideo()
    }else{
      if(jump&&Number.isFinite(video.duration))video.currentTime=Math.min(target,video.duration)
      if(state.playing&&video.paused&&!video.ended) video.play().catch(e=>{
        if(e.name==='NotAllowedError')hint('Press Play to allow playback on this device.')
      })
      if(!state.playing&&!video.paused)video.pause()
    }
  }
  function native(src,key){
    if(key!==token)return
    clearTimeout(timeout)
    hint('')
    timeout=setTimeout(()=>{if(token===key)hint('Still loading. Check your connection, or choose another movie.')},15000)
    const el=video=document.createElement('video')
    el.playsInline=true
    el.preload='auto'
    el.onloadedmetadata=()=>{if(token===key){clearTimeout(timeout);sync(true)}}
    el.onplaying=()=>{if(token===key){$('recovery').hidden=true;if(!el.srcObject)hint('')}}
    el.onended=()=>{if(token===key&&state.playing)sendTime(false,0)}
    el.onerror=()=>{if(token===key)error('Cannot read this video. Check access or try an H.264 MP4.')}
    stage.replaceChildren(el)
    if(typeof src==='string')el.src=src
    else {el.srcObject=src;el.autoplay=true;el.muted=true;hint('Screen picture only. Use Android for shared screen sound.')}
  }
  async function stream(info,reader,key){
    if(token!==key)return
    if(!worker)return error('Use a browser with service workers enabled.')
    if(!worker.controller)await Promise.race([new Promise(r=>worker.addEventListener('controllerchange',r,{once:true})),new Promise(r=>setTimeout(r,3000))])
    if(token!==key)return
    if(!worker.controller)return error('Reload this page to enable streaming.')
    source=info;read=reader
    native('./wpstream?key='+token,key)
  }
  async function load(next){
    const m=next.media
    const signature=JSON.stringify(m)
    if(mediaKey===signature){state=next;sync(true);return}
    clear()
    state=next
    mediaKey=signature
    const key=token=crypto.randomUUID()
    $('title').textContent=m.title||m.name||'Your room'
    $('toggle').disabled=['screen','app','none'].includes(m.kind)
    if(m.kind==='none'){stage.replaceChildren(button('Choose a movie',choose,'primary'));return}
    if(m.kind==='app')return error('Open this room on Android for app sync.')
    const wait=document.createElement('p')
    wait.textContent='Connecting to video…'
    stage.replaceChildren(wait)
    timeout=setTimeout(()=>{if(token===key)error('Connection timed out. Try another network or share a link.')},25000)
    if(m.kind==='youtube'){
      try{
        const YT=await api()
        if(token!==key)return
        const mount=document.createElement('div')
        stage.replaceChildren(mount)
        new YT.Player(mount,{videoId:m.videoId,playerVars:{playsinline:1,fs:0,controls:0,origin:location.origin},
          events:{
            onReady:e=>{if(token!==key)return e.target.destroy();clearTimeout(timeout);yt=e.target;sync(true)},
            onError:()=>{if(token===key)error('YouTube could not play this video here. Choose another movie.')},
            onAutoplayBlocked:()=>{if(token===key)hint('Press Play to allow playback on this device.')},
            onStateChange:e=>{if(key===token&&e.data===0&&state.playing)sendTime(false,0)}
          }})
      }catch{if(token===key)error('YouTube is unavailable.')}
    }else if(m.kind==='jellyfin'){
      const info=library.source(m)
      if(info)stream(info,null,key)
      else{
        clearTimeout(timeout)
        library.wait(m.library,retry)
        stage.replaceChildren(button('Connect Jellyfin',library.open))
        hint('Sign in to the same Jellyfin server to watch.')
      }
    }else if(m.kind==='url'){
      if(!/^https:\/\//i.test(m.url))return error('Choose an HTTPS video link.')
      const open=()=>native(m.url,key)
      if(next.mediaBy===id||trustedFilm(m.url))open()
      else{
        clearTimeout(timeout)
        stage.replaceChildren(button('Load from '+new URL(m.url).hostname,open))
      }
    }else if(m.kind==='file'&&m.owner===id){
      const f=rtc.local(m.fileId)
      if(!f)return error('Choose the file again to resume sharing.')
      native(objectURL=URL.createObjectURL(f),key)
    }else if(m.kind==='file'||m.kind==='screen'){
      if(m.kind==='file'){
        $('recovery').hidden=false
        $('ownCopy').onclick=()=>{
          const input=document.createElement('input')
          input.type='file';input.accept='video/*'
          input.onchange=()=>{
            const file=input.files[0]
            if(!file||key!==token)return
            if(file.size!==m.size){hint('File size differs. Choose the same copy as the host.');return}
            const currentState=state
            clear()
            state=currentState
            mediaKey=signature
            $('title').textContent=m.name+' · Local copy'
            $('toggle').disabled=false
            native(objectURL=URL.createObjectURL(file),token=crypto.randomUUID())
          }
          input.click()
        }
      }
      rtc.receive(m.owner,m.fileId||m.shareId,reader=>{
        const mime=/^video\/[a-z0-9.+-]+$/i.test(m.mime)?m.mime:'video/mp4'
        stream({mime,size:m.size},reader,key)
      },stream=>native(stream,key))
    }
  }
  $('toggle').onclick=()=>{
    if(!state||(!yt&&!video))return
    const paused=yt?yt.getPlayerState()!==1:video?.paused
    if(state.playing&&paused){sync(true);hint('');return}
    sendTime(!state.playing,current())
  }
  $('seek').oninput=()=>scrubbing=true
  $('seek').onchange=()=>{scrubbing=false;if(state)sendTime(state.playing,duration()*$('seek').value/1000)}
  $('seek').onpointercancel=()=>scrubbing=false
  function exit(){
    if(document.fullscreenElement)document.exitFullscreen()
    cinema.classList.remove('expanded')
    $('full').textContent='⛶'
  }
  $('full').onclick=async()=>{
    if(document.fullscreenElement||cinema.classList.contains('expanded'))return exit()
    try{await cinema.requestFullscreen()}catch{cinema.classList.add('expanded')}
    $('full').textContent='×'
  }
  document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)exit()})
  window.addEventListener('keydown',e=>{if(e.key==='Escape')exit()})
  setInterval(()=>{
    if(!state)return
    const d=duration(),t=Math.floor(current())
    $('time').textContent=Math.floor(t/60)+':'+String(t%60).padStart(2,'0')
    $('seek').disabled=!(d>0&&Number.isFinite(d))
    if(!scrubbing)$('seek').value=d>0?t*1000/d:0
    $('toggle').textContent=state.playing&&(yt?yt.getPlayerState()===1:video&&!video.paused)?'Ⅱ':'▶'
  },350)
  setInterval(()=>sync(false),3000)
  return {clear,load,exit,get state(){return state}}
}
