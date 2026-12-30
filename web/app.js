'use strict'
const $=id=>document.getElementById(id)
const paths={
  check:'M4 12l5 5L20 6',left:'m15 5-7 7 7 7',right:'m9 5 7 7-7 7',
  plus:'M12 4v16M4 12h16',minus:'M4 12h16',close:'M5 5l14 14M19 5 5 19',
  reset:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  sliders:'M3 7h4m4 0h10M3 17h10m4 0h4M9 5a2 2 0 1 0 .01 0M15 15a2 2 0 1 0 .01 0',
  eye:'M1.5 12Q12-4 22.5 12Q12 28 1.5 12ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0',
  reveal:'M3 3l18 18M9 5.6Q16 3 22 12l-3 4M5 8l-3 4q6 10 15 6M10 10a3 3 0 0 0 4 4',
  sound:'M3 9h4l5-5v16l-5-5H3ZM16 8q4 4 0 8M19 5q7 7 0 14',
  mute:'M3 9h4l5-5v16l-5-5H3ZM16 10l5 5m0-5-5 5',
  settings:'M10 2h4l.7 2.6 2.4 1.3 2.6-.7 2 3.5-2 2v2.6l2 2-2 3.5-2.6-.7-2.4 1.3L14 22h-4l-.7-2.6-2.4-1.3-2.6.7-2-3.5 2-2v-2.6l-2-2 2-3.5 2.6.7 2.4-1.3ZM15.5 12a3.5 3.5 0 1 0-7 0 3.5 3.5 0 1 0 7 0',
  play:'M6 3.8a1 1 0 0 1 1.5-.9l13 8.2a1 1 0 0 1 0 1.8l-13 8.2a1 1 0 0 1-1.5-.9Z',
  pause:'M5 4h5v16H5ZM14 4h5v16h-5Z'
}
const icon=name=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}" ${['play','pause'].includes(name)?'style="stroke:none;fill:currentColor"':''}/></svg>`
document.querySelectorAll('[data-ico]').forEach(el=>el.innerHTML=icon(el.dataset.ico))
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const pad=n=>String(n).padStart(2,'0')
const key=d=>[d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
const at=k=>new Date(k+'T12:00:00')
function shift(k,n){let d=at(k);d.setDate(d.getDate()+n);return key(d)}
const weekday=k=>(at(k).getDay()+6)%7
const weekOf=k=>Array.from({length:7},(_,i)=>shift(k,i-weekday(k)))
const days='一二三四五六日',modes=['专注','短休息','长休息']
let today=key(new Date()),selected=today
const vault='{{VAULT}}',STORE='orbit.helper.v1.'+vault,minute=60000
const initial=()=>({
  theme:'night',notes:{},
  tasks:{},
  log:{},durations:[25,5,15],timer:{mode:0,left:25*minute,start:0},motion:!matchMedia('(prefers-reduced-motion: reduce)').matches,sound:false
})
let state
try{state=JSON.parse(localStorage.getItem(STORE))}catch{$('storage').hidden=false}
state ||= initial()
state.notes ||= {}
function applyTheme(value){
  state.theme=value==='day'?'day':'night'
  document.documentElement.dataset.theme=state.theme
  for(const el of document.querySelectorAll('[data-act=theme]')){
    el.setAttribute('aria-pressed',String(el.dataset.id===state.theme))
  }
}
applyTheme(state.theme)
const localWeb=location.origin==='http://127.0.0.1:48159'
const snapshot=()=>JSON.stringify({notes:state.notes,tasks:state.tasks})
// An initial read may span a suspend. Never block the entire desktop on disk I/O.
let ready=!localWeb,writing=false,reading=false,conflict=false,delay,retry,last=snapshot(),noticeTimer
const pendingRequests=new Map()
function requestSignal(ms){
  const controller=new AbortController()
  const timer=setTimeout(()=>controller.abort(),ms)
  pendingRequests.set(controller,Date.now()+ms)
  return {signal:controller.signal,done(){clearTimeout(timer);pendingRequests.delete(controller)}}
}
function recoverConnection(){
  for(const [controller,until] of pendingRequests)if(Date.now()>=until)controller.abort()
  if(!localWeb||conflict)return
  if(!ready)connect()
  else if(state.diskPending)flush()
}
function cache(){
  try{localStorage.setItem(STORE,JSON.stringify(state));return true}catch{return false}
}
function warning(text){
  $('storage').textContent=text
  $('storage').hidden=!text
}
function notice(text){
  clearTimeout(noticeTimer)
  $('saved').textContent=state.covered?'':text
  if(text)noticeTimer=setTimeout(()=>$('saved').textContent='',1800)
}
function save(){
  const changed=localWeb&&ready&&snapshot()!==last
  if(changed)state.diskPending=true
  if(!cache())warning('本地缓存不可用，请确认文件已保存')
  if(!localWeb||!ready||conflict||(!changed&&!state.diskPending))return
  clearTimeout(delay)
  delay=setTimeout(flush,220)
}
async function sendData(path,body){
  const req=requestSignal(path==='read'?3500:10000)
  try{
  const response=await fetch('/'+path,{method:'POST',cache:'no-store',credentials:'omit',
    headers:{'X-Orbit-Vault':vault,'X-Orbit-Data':'1','X-Orbit-Version':state.diskVersion||'empty','Content-Type':'application/json'},
    body,keepalive:!!body&&body.length<15000,signal:req.signal})
  if(response.status===412){changedFile();throw Error('different file')}
  if(response.status===409){
    conflict=true
    warning('本地文件已变更或格式异常，已停止覆盖。请保留当前页面并检查 所选的 Markdown 文件')
    throw Error('conflict')
  }
  if(!response.ok||!response.headers.get('X-Orbit-Version'))throw Error('unavailable')
  const data=path==='read'&&response.status===200?await response.json():null
  return {status:response.status,version:response.headers.get('X-Orbit-Version'),data}
  }finally{req.done()}
}
function failed(){
  if(conflict)return
  warning(!ready?'正在重连本机服务，计划和手账暂时只读':cache()?'文件暂未更新，已在本机缓存，稍后自动重试':'尚未保存，请勿关闭壁纸')
  clearTimeout(retry)
  retry=setTimeout(()=>ready?flush():connect(),3500)
}
async function flush(){
  if(!localWeb||!ready||writing||conflict||!state.diskPending)return
  const value=snapshot()
  writing=true
  try{
    const response=await sendData('save',value)
    state.diskVersion=response.version
    last=value
    state.diskPending=value!==snapshot()
    if(cache())warning('')
    if(state.diskPending){clearTimeout(delay);delay=setTimeout(flush,50)}
    else if($('saved').textContent==='保存中…')notice('已保存')
  }catch{failed()}finally{writing=false}
}
async function connect(){
  if(reading||ready||conflict)return
  reading=true
  try{
    const response=await sendData('read')
    const version=response.version
    if(response.status===200){
      const data=response.data
      last=JSON.stringify({notes:data.notes,tasks:data.tasks})
      if(!state.diskPending||snapshot()===last){
        state.notes=data.notes;state.tasks=data.tasks;state.diskPending=false
      }else if(state.diskVersion!==version){
        conflict=true
        warning('文件与尚未同步的本机缓存不同，已暂停覆盖 所选的 Markdown 文件')
        return
      }
    }else state.diskPending=true
    state.diskVersion=version
    ready=true
    clearTimeout(retry)
    if(cache())warning('')
    refresh()
    await flush()
  }catch{failed()}finally{reading=false}
}
window.addEventListener('pagehide',flush)
document.addEventListener('visibilitychange',()=>{if(document.hidden)flush()})
let timeout
function toast(text,ms=3000){
  $('toast').textContent=text;$('toast').hidden=false
  clearTimeout(timeout);timeout=setTimeout(()=>$('toast').hidden=true,ms)
}
let taskPage=0
const pageSize=5
function listTasks(data,render){
  const count=pageSize,max=Math.ceil(data.length/count)
  const p=taskPage=Math.max(0,Math.min(taskPage,max-1))
  let rows=data.slice(p*count,(p+1)*count).map((item,i)=>render(item,p*count+i)).join('')
  if(max>1)rows+=`<div class="pager"><button data-act="page" data-d="-1" title="上一页" ${p?'':'disabled'}>${icon('left')}</button>${p+1} / ${max}<button data-act="page" data-d="1" title="下一页" ${p===max-1?'disabled':''}>${icon('right')}</button></div>`
  $('tasks').innerHTML=rows||'<button class="empty" data-act="task">添加计划</button>'
}
function track(value){return `<span class="track"><i style="width:${value}%"></i></span>`}
function renderWeek(){
  const week=weekOf(selected)
  $('week').innerHTML=week.map((k,i)=>`<button class="day ${k===today?'now':''} ${k===selected?'selected':''} ${state.tasks[k]?.length||(!state.covered&&state.notes[k])?'has':''}" data-act="day" data-id="${k}" title="${k}" aria-pressed="${k===selected}">${days[i]}<strong>${k.slice(-2)}</strong></button>`).join('')
}
function plans(){
  renderWeek();renderNote()
  $('date').textContent=selected.replaceAll('-',' / ')+'　星期'+days[weekday(selected)]
  $('returnToday').hidden=selected===today
  const tasks=state.tasks[selected]||[],finished=tasks.filter(t=>t.done).length
  const percent=tasks.length?Math.round(100*finished/tasks.length):0
  $('planTitle').textContent=selected===today?'今日计划':'当日计划'
  $('count').textContent=finished+' / '+tasks.length
  $('progress').title='已完成 '+percent+'%'
  $('progress').innerHTML=track(percent)
  listTasks(tasks,(t,i)=>`<div class="task ${t.done?'done':''}"><button class="split" data-act="task" data-id="${i}" title="${esc(t.name)} · 点击编辑"><span class="name">${esc(t.name)}</span></button><button class="check" role="checkbox" aria-checked="${t.done}" aria-label="${esc(t.name)}" data-act="check" data-id="${i}">${t.done?icon('check'):''}</button></div>`)
}
function choose(k){selected=k;taskPage=0;plans()}
// Split elapsed intervals at local midnight, including on daylight-saving transitions.
function accrue(log,start,end){
  while(start<end){
    const d=new Date(start),k=key(d),until=Math.min(end,d.setHours(24,0,0,0))
    log[k]=(log[k]||0)+(until-start)
    start=until
  }
}
function activeLog(now){
  const log={...state.log},t=state.timer
  if(t.start && t.mode===0)accrue(log,t.start,Math.min(now,t.start+t.left))
  return log
}
const fmt=ms=>{
  const n=Math.floor(ms/minute)
  return `<strong>${Math.floor(n/60)}</strong><span>时</span><strong>${n%60}</strong><span>分</span>`
}
function stats(now=Date.now()){
  const week=weekOf(today),log=activeLog(now),values=week.map(k=>log[k]||0)
  const total=values.reduce((a,b)=>a+b,0),max=Math.max(...values,minute)
  $('totals').innerHTML=`<div><small>今日学习</small>${fmt(log[today]||0)}</div><div><small>本周累计</small>${fmt(total)}</div>`
  $('chart').innerHTML=values.map((v,i)=>{
    const label=Math.floor(v/minute)+' 分钟'
    return `<button class="bar ${today===week[i]?'today':''}" data-act="record" data-id="${week[i]}" data-label="${label}" aria-label="${week[i]} ${label}" ${week[i]>today?'disabled':''}><i style="height:${4.45*v/max}rem"></i>${days[i]}</button>`
  }).join('')
}
let audio
function prepareSound(){
  if(state.sound && window.AudioContext){
    audio ||= new AudioContext()
    if(audio.state==='suspended')audio.resume().catch(()=>{})
  }
}
let ringing=null
function stopChime(){
  if(ringing){ringing.stop();ringing=null}
}
function chime(preview=false){
  stopChime()
  prepareSound()
  if(!state.sound||!audio)return
  const s=audio.createOscillator(),g=audio.createGain(),t=audio.currentTime
  const count=preview?1:5,spacing=1.25
  s.frequency.value=740
  g.gain.setValueAtTime(0,t)
  for(let i=0;i<count;i++){
    const at=t+i*spacing
    g.gain.setValueAtTime(0,at)
    g.gain.linearRampToValueAtTime(.10,at+.02)
    g.gain.exponentialRampToValueAtTime(.001,at+1.15)
    g.gain.linearRampToValueAtTime(0,at+1.2)
  }
  ringing=s
  s.onended=()=>{s.disconnect();g.disconnect();if(ringing===s)ringing=null}
  s.connect(g).connect(audio.destination)
  s.start(t);s.stop(t+(count-1)*spacing+1.2)
}
function settle(now){
  const t=state.timer
  if(!t.start)return
  const elapsed=Math.min(t.left,Math.max(0,now-t.start))
  if(!t.mode)accrue(state.log,t.start,t.start+elapsed)
  t.left-=elapsed;t.start=0
}
function reset(mode=state.timer.mode){
  stopChime();settle(Date.now())
  state.timer={mode,left:state.durations[mode]*minute,start:0}
  save();timerUI();stats()
}
function toggle(){
  stopChime();prepareSound()
  const t=state.timer,now=Date.now()
  if(t.start)settle(now)
  else t.start=now
  save();timerUI();stats()
}
function timerUI(){
  const t=state.timer
  document.querySelectorAll('[data-act=mode]').forEach((el,i)=>el.classList.toggle('selected',i===t.mode))
  $('play').innerHTML=icon(t.start?'pause':'play')
  $('play').title=t.start?'暂停':'开始'
  $('live').hidden=!t.start
}
let lastMinute='',lastStudy=-1
function tick(){
  const now=Date.now(),d=new Date(now),k=key(d)
  if(k!==today){
    if(selected===today && document.activeElement!==$('note') && editor?.field!=='note'){selected=k;taskPage=0}
    today=k;plans();stats(now)
  }
  const time=pad(d.getHours())+':'+pad(d.getMinutes())
  if(lastMinute!==k+time){
    $('time').textContent=time
    stats(now);lastMinute=k+time
  }
  let t=state.timer,left=t.left-(t.start?Math.max(0,now-t.start):0)
  if(left<=0){
    const mode=t.mode
    reset(mode?0:1);t=state.timer;left=t.left
    chime();toast(mode?'休息结束，可以开始下一次专注':'专注完成，休息一下吧',9000)
  }
  if(t.start && !t.mode){
    const n=Math.floor((activeLog(now)[today]||0)/minute)
    if(n!==lastStudy){stats(now);lastStudy=n}
  }
  const seconds=Math.ceil(left/1000),digits=pad(Math.floor(seconds/60))+':'+pad(seconds%60)
  if($('digits').textContent!==digits)$('digits').textContent=digits
  if(t.start && $('live').textContent!==modes[t.mode]+' · '+digits)$('live').textContent=modes[t.mode]+' · '+digits
}
function navIcon(action,name,title){
  const button=document.querySelector('[data-act='+action+']')
  button.innerHTML=icon(name);button.title=title
}
function soundIcon(){navIcon('sound',state.sound?'sound':'mute',(state.sound?'关闭':'开启')+'计时结束提示音')}
function refresh(){
  plans();timerUI();stats();soundIcon();sky.motion(state.motion);tick()
}
