// One bidirectional call per pair. File and screen offers have separate sessions.
export function calls({$,id,send,hint}) {
  const links=new Map(), devices={}, people=new Map(), kinds=['audio','video']
  let iceServers=[], shared, viewing, generation=0
  const emit=(to,data)=>send({t:'signal',to,data})
  const av=to=>emit(to,{type:'av',mic:!!devices.audio,cam:!!devices.video})
  const play=el=>el.play().catch(()=>{$('audio').hidden=false})
  $('audio').onclick=()=>{
    $('audio').hidden=true
    for(const el of $('cameras').children)play(el)
  }
  function tile(muted){
    const el=document.createElement('video')
    el.autoplay=true;el.playsInline=true;el.hidden=true;el.muted=muted
    el.srcObject=new MediaStream()
    $('cameras').append(el)
    return el
  }
  function close(key){
    const old=links.get(key)
    if(!old)return
    links.delete(key)
    if(old.tile){old.tile.pause();old.tile.srcObject=null;old.tile.remove()}
    old.pc.close()
  }
  function remove(peer){
    people.delete(peer)
    for(const [key,l] of links)if(l.peer===peer)close(key)
  }
  function reset(){
    generation++
    for(const key of links.keys())close(key)
    people.clear()
    for(const k of kinds){devices[k]?.stop();devices[k]=null}
    $('cameras').replaceChildren()
    $('audio').hidden=true
    buttons()
    viewing=null;shared=null
  }
  function buttons(){
    for(const [i,k] of kinds.entries()){
      const b=$(i?'cam':'mic')
      b.textContent=(i?'Camera':'Mic')+(devices[k]?' on':' off')
      b.setAttribute('aria-pressed',String(!!devices[k]))
    }
  }
  function tracks(l){
    return Promise.all(l.pc.getTransceivers().map(t=>{
      t.direction='sendrecv'
      return t.sender.replaceTrack(devices[t.receiver.track.kind]||null)
    }))
  }
  async function toggle(k){
    const g=generation
    const b=$(k==='video'?'cam':'mic')
    b.disabled=true
    try{
      if(devices[k]){
        devices[k].stop();devices[k]=null
        if(k==='video')$('preview')?.remove()
      }else{
        const stream=await navigator.mediaDevices.getUserMedia(k==='video'?
          {video:{width:{ideal:480},height:{ideal:360},frameRate:{ideal:15}}}:
          {audio:{echoCancellation:true,noiseSuppression:true}})
        const track=stream.getTracks()[0]
        if(g!==generation){track.stop();return}
        devices[k]=track
        track.onended=()=>{if(devices[k]===track)toggle(k)}
        if(k==='video'){
          const el=tile(true)
          el.id='preview';el.srcObject=stream;el.hidden=false;play(el)
        }
      }
      buttons()
      for(const peer of people.keys()){av(peer);reconcile(peer)}
      await Promise.all([...links.values()].filter(l=>l.session==='call').map(tracks))
    }catch{hint('Check browser and system permissions, then try again. Close other apps using your camera or mic.')}
    finally{b.disabled=false}
  }
  $('mic').onclick=()=>toggle('audio')
  $('cam').onclick=()=>toggle('video')
  function link(peer,session){
    const key=peer+'|'+session
    close(key)
    const pc=new RTCPeerConnection({iceServers})
    const l={key,pc,session,peer,incoming:[],outgoing:[],sent:false,created:Date.now()}
    links.set(key,l)
    if(session==='call'){
      l.tile=tile(false)
      l.tile.hidden=!people.get(peer)?.cam
    }
    pc.onicecandidate=({candidate:c})=>{
      if(!c||links.get(key)!==l)return
      const data={type:'cand',session,mid:c.sdpMid,idx:c.sdpMLineIndex,cand:c.candidate}
      if(l.sent)emit(peer,data)
      else l.outgoing.push(data)
    }
    pc.onconnectionstatechange=()=>{
      if(links.get(key)!==l)return
      if(pc.connectionState==='failed'){
        hint('Direct connection failed. Try another network or play a shared link.')
        close(key)
      }
    }
    pc.ontrack=({track})=>{
      if(links.get(key)!==l)return
      if(l.tile){
        if(!l.tile.srcObject)return
        l.tile.srcObject.addTrack(track)
        track.onunmute=()=>play(l.tile)
      }else if(viewing?.key===key&&track.kind==='video')viewing.screen(new MediaStream([track]))
    }
    pc.ondatachannel=({channel})=>{
      if(channel.label==='file'&&viewing?.key===key){
        const read=reader(channel)
        channel.onopen=()=>{if(viewing?.key===key)viewing.file(read)}
        if(channel.readyState==='open')channel.onopen()
      }
    }
    return l
  }
  async function publish(l,desc){
    await l.pc.setLocalDescription(desc)
    if(links.get(l.key)!==l)return
    emit(l.peer,{session:l.session,type:desc.type,sdp:desc.sdp})
    l.sent=true
    l.outgoing.forEach(c=>emit(l.peer,c))
  }
  function add(peer){
    if(peer.id===id)return
    remove(peer.id)
    people.set(peer.id,{})
    av(peer.id)
    reconcile(peer.id)
  }
  function reconcile(peer){
    const remote=people.get(peer)
    const key=peer+'|call'
    if(!remote||!(devices.audio||devices.video||remote.mic||remote.cam)){
      close(key)
      return
    }
    if(id<peer&&!links.has(key)){
      const l=link(peer,'call')
      for(const k of kinds)l.pc.addTransceiver(k,{direction:'sendrecv'})
      tracks(l).then(()=>l.pc.createOffer()).then(d=>publish(l,d)).catch(()=>closeIfCurrent(l))
    }
  }
  setInterval(()=>{
    for(const peer of people.keys()){
      const key=peer+'|call',l=links.get(key)
      if(l&&l.pc.connectionState!=='connected'&&Date.now()-l.created>22000)close(key)
      reconcile(peer)
    }
  },7000)
  function closeIfCurrent(l){if(links.get(l.key)===l)close(l.key)}
  async function signal(from,d){
    if(!people.has(from))return
    const key=from+'|'+d.session
    let l=links.get(key)
    try{
      if(d.type==='av'){
        people.set(from,{cam:!!d.cam,mic:!!d.mic})
        reconcile(from)
        const call=links.get(from+'|call')
        if(call?.tile)call.tile.hidden=!d.cam
      }else if(d.type==='want'&&shared&&shared.fileId===d.session&&shared.active){
        l=link(from,d.session)
        serve(l.pc.createDataChannel('file'),shared.file)
        await publish(l,await l.pc.createOffer())
      }else if(d.type==='bye'&&d.session!=='call')close(key)
      else if(d.type==='cand'&&l){
        const c={sdpMid:d.mid,sdpMLineIndex:d.idx,candidate:d.cand}
        if(l.pc.remoteDescription)await l.pc.addIceCandidate(c)
        else l.incoming.push(c)
      }else if(d.type==='offer'||d.type==='answer'){
        if(d.type==='offer'){
          if(d.session==='call'?from>=id:viewing?.key!==key)return
          l=link(from,d.session)
        }else if(!l)return
        await l.pc.setRemoteDescription({type:d.type,sdp:d.sdp})
        for(const c of l.incoming.splice(0))await l.pc.addIceCandidate(c)
        if(d.type==='offer'){
          if(d.session==='call')await tracks(l)
          await publish(l,await l.pc.createAnswer())
        }
      }
    }catch{if(l)closeIfCurrent(l);hint('Could not connect to a participant. Try rejoining.')}
  }
  function stopStream(){
    if(viewing)emit(viewing.peer,{session:viewing.session,type:'bye'})
    viewing=null
    if(shared?.active)shared=null
    for(const [key,l] of links)if(l.session!=='call')close(key)
  }
  function receive(peer,session,file,screen){
    viewing={peer,session,key:peer+'|'+session,file,screen}
    emit(peer,{type:'want',session})
  }
  return {reset,remove,signal,add,stopStream,receive,
    join(peers,ice){iceServers=ice;peers.forEach(add)},
    share(file,fileId){shared={file,fileId}},
    local(fid){if(shared?.fileId===fid){shared.active=true;return shared.file}}}
}

function serve(channel,file){
  channel.binaryType='arraybuffer'
  let inflight=0
  channel.onmessage=async({data})=>{
    if(!(data instanceof ArrayBuffer)||data.byteLength!==17||inflight>=40)return
    const req=new DataView(data)
    const offset=Number(req.getBigInt64(5)),size=req.getInt32(13)
    if(req.getUint8(0)!==1||offset<0||size<1||size>61440||offset+size>file.size)return
    inflight++
    try{
      const bytes=await file.slice(offset,offset+size).arrayBuffer()
      const packet=new DataView(new ArrayBuffer(5+bytes.byteLength))
      packet.setUint8(0,2);packet.setInt32(1,req.getInt32(1))
      new Uint8Array(packet.buffer,5).set(new Uint8Array(bytes))
      if(channel.readyState==='open'&&channel.bufferedAmount<8388608)channel.send(packet.buffer)
    }finally{inflight--}
  }
}
function reader(channel){
  let seq=0
  const requests=new Map()
  channel.binaryType='arraybuffer'
  channel.onmessage=({data})=>{
    if(!(data instanceof ArrayBuffer)||data.byteLength<5)return
    const view=new DataView(data)
    requests.get(view.getInt32(1))?.(view.getUint8(0)===2?data.slice(5):null)
  }
  return (offset,size)=>new Promise((resolve,reject)=>{
    const req=new DataView(new ArrayBuffer(17)),n=++seq
    req.setUint8(0,1);req.setInt32(1,n);req.setBigInt64(5,BigInt(offset));req.setInt32(13,size)
    const timer=setTimeout(()=>{requests.delete(n);reject(Error('Timeout'))},15000)
    requests.set(n,data=>{
      clearTimeout(timer);requests.delete(n)
      if(data?.byteLength===size)resolve(data)
      else reject(Error('Short read'))
    })
    channel.send(req.buffer)
  })
}
