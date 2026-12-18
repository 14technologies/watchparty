import {calls} from './calls.js'
import {player} from './player.js'
import {jellyfin} from './library.js'

const $ = id => document.getElementById(id)
const host = 'watchparty.14technologies.com.pk'
const saved = localStorage
const id = saved.wpId ||= 'p' + crypto.randomUUID().replaceAll('-','').slice(0,20)
const friends = new Map(JSON.parse(saved.wpFriends || '[]'))
const blocked = new Set(JSON.parse(saved.wpBlocked || '[]'))
let room, socket, pending, peers = [], ready = false, offset = 0, notice
const code = () => Array.from(crypto.getRandomValues(new Uint8Array(7)), n => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n%32]).join('')
const valid = c => /^[A-HJ-NP-Z2-9]{4,10}$/.test(c)
const now = () => Date.now() + offset
function node(tag, text='', cls='') {
  const el = document.createElement(tag)
  el.textContent = text
  el.className = cls
  return el
}
function button(label, action, cls) {
  const b = node('button',label,cls)
  b.onclick = action
  return b
}
function field(label,type='text') {
  const el=node('input')
  el.type=type
  el.placeholder=label
  el.setAttribute('aria-label',label)
  el.required=true
  return el
}
function toast(text) {
  clearTimeout(notice)
  $('toast').hidden=false
  $('toast').textContent=text
  notice=setTimeout(()=>$('toast').hidden=true,3400)
}
const hint = text => $('hint').textContent=text
const close = () => $('sheet').close()
$('close').onclick=close
function modal(heading,...items) {
  $('heading').textContent=heading
  $('body').replaceChildren(...items)
  if (!$('sheet').open) $('sheet').showModal()
  $('sheet').scrollTop=0
}
function remember() {
  saved.wpFriends=JSON.stringify([...friends])
  saved.wpBlocked=JSON.stringify([...blocked])
  showPeople()
}
function profile(done) {
  const name=field('Nickname')
  name.value=saved.wpName||''
  name.maxLength=40
  const form=node('form')
  const rules=node('a','Privacy and community rules')
  rules.href='./privacy.html'
  rules.target='_blank'
  rules.rel='noopener'
  form.append(name,node('p','Anyone with the code can join. Direct calls can reveal your IP. Share only permitted content. No abuse, exploitation or illegal material.'),rules,node('button',saved.wpName?'Save':'Agree and continue','primary'))
  form.onsubmit=e=>{
    e.preventDefault()
    if(!name.value.trim())return
    saved.wpName=name.value.trim()
    if(ready) send({t:'rename',name:saved.wpName})
    close()
    done?.()
  }
  modal('Your profile',form)
  if(blocked.size) $('body').append(button('Unblock everyone',()=>{blocked.clear();remember();close();toast('Rejoin to reconnect calls')}))
  name.focus()
}
$('account').onclick=()=>profile()
function invite(friend='') {
  const url='https://'+host+'/r/'+room
  const text=(friend?'Hi '+friend+'! ':'')+'Join my WatchParty · '+room
  if(navigator.share) navigator.share({text,url}).catch(()=>{})
  else navigator.clipboard.writeText(text+' '+url).then(()=>toast('Invitation copied')).catch(()=>prompt('Copy invitation',url))
}
$('invite').onclick=()=>invite()
$('friends').onclick=()=>{
  modal('Friends',node('p',friends.size?'Saved on this device. Send an invite using your usual chat app.':'Select someone in a room to save them here.'))
  for(const [key,name] of friends) {
    const line=node('div','','line')
    line.append(node('strong',name),button('Invite',()=>{
      close()
      if(!room) enter(code())
      if(room) invite(name)
    }),button('Remove',()=>{friends.delete(key);remember();line.remove()}))
    $('body').append(line)
  }
}
function person(peer,message='') {
  if(peer.id===id) return profile()
  const report=node('a','Report by email')
  report.href='mailto:support@14technologies.com?subject=WatchParty%20report&body='+encodeURIComponent([room,peer.id,peer.name,message].join('\n'))
  modal(peer.name,button(friends.has(peer.id)?'Remove friend':'Add friend',()=>{
    if(friends.has(peer.id)) friends.delete(peer.id)
    else friends.set(peer.id,peer.name)
    remember();close()
  },'primary'),button('Block on this device',()=>{
    blocked.add(peer.id);friends.delete(peer.id)
    rtc.remove(peer.id)
    for(const row of [...$('chat').children]) if(row.dataset.sender===peer.id)row.remove()
    if(video.state?.mediaBy===peer.id)receive(video.state)
    remember();close()
  }),report)
}
function showPeople() {
  $('people').replaceChildren(...peers.filter(p=>!blocked.has(p.id)).map(p=>
    button(p.id===id?'You':p.name+(friends.has(p.id)?' ✓':' +'),()=>person(p))))
}
function chat(m) {
  if(blocked.has(m.from))return
  const log=$('chat')
  const row=m.sys?node('small',m.text):button('',()=>person({id:m.from,name:m.name},m.text))
  if(!m.sys) row.append(node('strong',m.from===id?'You':m.name),m.text||m.emoji)
  row.dataset.sender=m.from
  log.append(row)
  while(log.children.length>100) log.firstChild.remove()
  log.scrollTop=log.scrollHeight
}
$('composer').onsubmit=e=>{
  e.preventDefault()
  const text=$('draft').value.trim()
  if(!text)return
  if(send({t:'chat',text})) $('draft').value=''
  else toast('Your draft is saved. Send again when reconnected.')
}
function send(m) {
  if(!ready || socket?.readyState!==WebSocket.OPEN) return false
  socket.send(JSON.stringify(m))
  return true
}
const rtc=calls({$,id,send,hint})
const library=jellyfin({$,id,modal,field,node,button,play,close,hint})
let catalog=[]
const trustedFilm=url=>catalog.some(movie=>movie.url===url)
const video=player({$,id,send,now,hint,button,rtc,library,choose,trustedFilm})
function play(media) {
  close()
  if(!room) return enter(code(),media)
  if(!send({t:'state',media,pos:0,playing:true,at:now(),rate:1}))toast('Wait for the room to reconnect')
}
function connect() {
  $('status').textContent='Connecting…'
  const ws=socket=new WebSocket('wss://'+host+'/ws/'+room)
  ws.onopen=()=>ws.send(JSON.stringify({t:'join',id,name:saved.wpName}))
  ws.onmessage=e=>{
    if(socket!==ws)return
    const m=JSON.parse(e.data)
    if(m.t==='welcome'){
      ready=true
      $('status').textContent='Connected'
      offset=m.s-Date.now()
      send({t:'ping',c:Date.now()})
      peers=m.peers
      showPeople()
      $('chat').replaceChildren()
      m.chat.forEach(chat)
      rtc.join(peers.filter(p=>!blocked.has(p.id)),m.ice)
      if(pending){play(pending);pending=null}
      else receive(m.state)
    }
    if(m.t==='pong')offset=m.s-(Date.now()+m.c)/2
    if(m.t==='state')receive(m.state)
    if(m.t==='chat')chat(m.msg)
    if(m.t==='react')chat(m)
    if(m.t==='peer-joined'){
      peers=peers.filter(p=>p.id!==m.peer.id).concat(m.peer)
      if(!blocked.has(m.peer.id))rtc.add(m.peer)
      showPeople()
    }
    if(m.t==='peers'){peers=m.peers;showPeople()}
    if(m.t==='peer-left'){peers=peers.filter(p=>p.id!==m.id);rtc.remove(m.id);showPeople()}
    if(m.t==='signal'&&!blocked.has(m.from)&&peers.some(p=>p.id===m.from)) rtc.signal(m.from,m.data)
    if(m.t==='error'&&m.code!=='no-such-peer')toast(m.code)
  }
  ws.onclose=e=>{
    if(socket!==ws)return
    ready=false
    video.clear()
    rtc.reset()
    if(e.code>=4000 && e.code<=4003){leave();toast(e.reason||'Room unavailable');return}
    $('status').textContent='Reconnecting…'
    setTimeout(()=>{if(socket===ws)connect()},2500)
  }
}
function receive(state) {
  if(blocked.has(state.mediaBy)||blocked.has(state.media.owner)){
    video.clear()
    $('stage').replaceChildren(node('p','Movie hidden. Choose another film to continue.'))
  }
  else video.load(state)
}
setInterval(()=>send({t:'ping',c:Date.now()}),30000)
function enter(c,media) {
  if(!valid(c))return
  if(room)return
  if(!saved.wpName)return profile(()=>enter(c,media))
  close()
  room=saved.wpRoom=c
  pending=media
  $('home').hidden=true
  $('room').hidden=false
  $('code').textContent=c
  history.pushState({room:c},'','?room='+c)
  scrollTo(0,0)
  connect()
}
function leave() {
  const old=socket
  socket=null;ready=false;room=null;pending=null
  old?.close()
  video.exit()
  video.clear()
  rtc.reset()
  peers=[]
  $('draft').value=''
  $('hint').textContent=''
  $('chat').replaceChildren()
  $('room').hidden=true
  $('home').hidden=false
  close()
  history.replaceState(null,'','./')
  recent()
}
$('leave').onclick=leave
window.onpopstate=()=>{
  if(room&&($('sheet').open||document.fullscreenElement||$('cinema').classList.contains('expanded'))){
    if($('sheet').open)close()
    else video.exit()
    history.pushState({room},'','?room='+room)
    return
  }
  if(room)leave()
  else if(history.state?.room)join(history.state.room)
}
window.addEventListener('pagehide',()=>{if(room)leave()})
$('start').onclick=()=>enter(code())
function join(initial='') {
  const input=field('Room code or invite link')
  input.value=initial
  const form=node('form')
  form.append(input,node('button','Join room','primary'))
  form.onsubmit=e=>{
    e.preventDefault()
    const c=input.value.trim().toUpperCase().split(/\/R\/|[?&]ROOM=/).pop().split(/[?#&]/)[0]
    if(valid(c))enter(c)
    else input.setCustomValidity('Check the room code and try again.')
    input.reportValidity()
  }
  input.oninput=()=>input.setCustomValidity('')
  modal('Join a party',form)
  if(initial){
    const open=node('a','Open in Android app')
    open.href='watchparty://join/'+initial+'?s='+encodeURIComponent('wss://'+host)
    $('body').append(open)
  }
}
$('join').onclick=()=>join()
function recent(){
  if(!valid(saved.wpRoom))return
  $('recent').hidden=false
  $('recent').textContent='Rejoin '+saved.wpRoom
  $('recent').onclick=()=>join(saved.wpRoom)
}
recent()
const initial=new URLSearchParams(location.search).get('room')?.toUpperCase()
if(valid(initial))join(initial)

let category='All',page=0,loadedAt=0,loading=false,activeShelf,activeSearch
const genres=['All','New arrivals','Hindi','Urdu','Classics','Comedy','Drama','Western','Mystery','Adventure','Horror']
function filters(){
  $('genres').replaceChildren()
  for(const label of genres){
    if(label==='New arrivals'&&!catalog.some(m=>m.newArrival))continue
    const chip=button(label,()=>{
      category=label
      page=0
      for(const option of $('genres').children)option.setAttribute('aria-pressed',String(option===chip))
      films($('films'),$('search').value)
    })
    chip.setAttribute('aria-pressed',String(category===label))
    $('genres').append(chip)
  }
}
function films(container,query='',limit=12){
  const main=container===$('films')
  const term=query.trim().toLowerCase()
  const results=catalog.filter(m=>{
    if(main&&category!=='All'){
      if(category==='New arrivals'?!m.newArrival:category==='Classics'?!m.archiveId:!m.genre.includes(category))return false
    }
    return [m.title,m.genre,m.credit].join(' ').toLowerCase().includes(term)
  })
  container.replaceChildren()
  let start=0
  if(main){
    $('count').textContent='Free movies · '+results.length.toLocaleString()
    const pages=$('pages'),last=Math.max(0,Math.ceil(results.length/24)-1)
    page=Math.min(page,last)
    start=page*24
    limit=24
    pages.hidden=last===0
    function go(n){
      page=n
      films(container,query)
      $('count').scrollIntoView({block:'start'})
    }
    const prev=button('Previous',()=>go(page-1))
    const next=button('Next',()=>go(page+1))
    prev.disabled=page===0
    next.disabled=page>=last
    pages.replaceChildren(prev,node('span',(page+1)+' / '+(last+1)),next)
  }
  for(const {title,videoId,url,genre,credit,art,archiveId} of results.slice(start,start+limit)){
    const media=videoId?{kind:'youtube',videoId,title}:{kind:'url',url,title}
    const tile=button('',()=>play(media),'film')
    const cover=new Image()
    cover.alt=''
    cover.loading='lazy'
    cover.referrerPolicy='no-referrer'
    cover.onerror=()=>{cover.onerror=null;cover.src='./scene0.webp'}
    if(archiveId){
      cover.className='archive'
      cover.src='https://archive.org/services/img/'+encodeURIComponent(archiveId)
    }else cover.src=videoId?'https://i.ytimg.com/vi/'+videoId+'/mqdefault.jpg':'./scene'+art+'.webp'
    tile.append(cover,node('strong',title),node('small',genre+' · '+(videoId?'YouTube · ':'')+credit))
    container.append(tile)
  }
  if(!main&&results.length>limit)container.append(button('Show more',()=>films(container,query,limit+12),'more'))
  if(!results.length)container.append(node('p',catalog.length?'No matches. Try another title or filter.':'Loading movies…'))
}
async function catalogJSON(path){
  const res=await fetch(path,{cache:'no-cache',signal:AbortSignal.timeout(15000)})
  if(!res.ok)throw Error()
  const data=await res.json()
  if(!Array.isArray(data)||!data.length)throw Error()
  return data
}
async function loadCatalog(){
  if(loading)return
  loading=true
  try{
    let entries
    try{entries=await catalogJSON('https://'+host+'/api/movies')}
    catch{entries=(await Promise.all([catalogJSON('./movies.json'),catalogJSON('./classics.json')])).flat()}
    const validMovies=entries.filter(m=>m.title&&m.genre&&m.credit&&(m.videoId?/^[\w-]{11}$/.test(m.videoId):
      /^https:\/\/(archive\.org\/download|media\.w3\.org)\//.test(m.url)))
    if(!validMovies.length)throw Error()
    catalog=validMovies
    loadedAt=Date.now()
    if(category==='New arrivals'&&!catalog.some(m=>m.newArrival))category='All'
    filters()
    films($('films'),$('search').value)
    if(activeShelf?.isConnected)films(activeShelf,activeSearch.value)
  }catch{
    if(catalog.length)return
    const retry=()=>button('Reload free movies',loadCatalog)
    $('films').replaceChildren(retry())
    if(activeShelf?.isConnected)activeShelf.replaceChildren(retry())
  }finally{loading=false}
}
$('search').oninput=()=>{page=0;films($('films'),$('search').value)}
loadCatalog()
setInterval(()=>{if(!document.hidden&&Date.now()-loadedAt>=900000)loadCatalog()},60000)
function choose(){
  const shelf=activeShelf=node('div','','rail')
  const search=activeSearch=field('Find a movie','search')
  search.oninput=()=>films(shelf,search.value)
  films(shelf)
  modal('Choose a movie',search,button('Paste a video link',link),button('Share a video file',file),button('Personal Jellyfin library',library.open),button('Stop movie',()=>play({kind:'none'})),shelf)
}
$('choose').onclick=choose
$('library').onclick=library.open
function link(){
  const url=field('https://…','url')
  const form=node('form')
  form.append(url,node('p','Use a public YouTube or direct video link. Everyone sees the full URL. Never paste private access tokens.'),node('button','Watch together','primary'))
  form.onsubmit=e=>{
    e.preventDefault()
    try{
      const u=new URL(url.value)
      if(u.protocol!=='https:'||u.username||u.password||u.href.length>2000)throw Error()
      if(/(^|\.)(youtube(-nocookie)?\.com|youtu\.be)$/.test(u.hostname)){
        const videoId=u.searchParams.get('v')||u.pathname.split('/').pop()
        if(!/^[\w-]{11}$/.test(videoId))throw Error()
        play({kind:'youtube',videoId,title:'YouTube'})
      }else play({kind:'url',url:u.href,title:u.hostname})
    }catch{url.setCustomValidity('Use a complete HTTPS video link.');url.reportValidity()}
  }
  url.oninput=()=>url.setCustomValidity('')
  modal('Video link',form)
}
$('link').onclick=link
function file(){
  modal('Share a local video',node('p','Everyone in this room can receive a copy of the file while you share it. H.264 MP4 works best.'),button('Choose file',()=>$('upload').click(),'primary'))
}
$('file').onclick=file
$('upload').onchange=()=>{
  const f=$('upload').files[0]
  if(!f)return
  if(!f.size){close();toast("Choose a file with video data.");return}
  $('upload').value=''
  const fileId='f'+crypto.randomUUID()
  rtc.share(f,fileId)
  play({kind:'file',fileId,owner:id,name:f.name,title:f.name,mime:f.type,size:f.size})
}
