'use strict'
const dialog=$('dialog'),shade=$('shade')
let draft=null
const note=$('note')
function updateNotePages(){
  $('notePages').hidden=note.hidden||note.scrollHeight<=note.clientHeight+1
  document.querySelector('[data-act=up]').disabled=note.scrollTop<1
  document.querySelector('[data-act=down]').disabled=note.scrollTop+note.clientHeight>=note.scrollHeight-1
}
function renderNote(){
  const covered=!!state.covered
  navIcon('privacy',covered?'reveal':'eye',covered?'':'隐藏手账内容')
  document.querySelector('[data-act=privacy]').setAttribute('aria-label',covered?'恢复正文':'隐藏正文')
  note.hidden=covered
  document.querySelector('.noteFoot').hidden=covered
  const value=covered?'':state.notes[selected]||''
  if(note.dataset.day!==selected||note.value!==value){
    note.dataset.day=selected;note.value=value;note.scrollTop=0
    $('saved').textContent=''
  }
  updateNotePages()
}
function storeNote(day,value){
  if(value)state.notes[day]=value
  else delete state.notes[day]
  save();renderWeek()
  notice(localWeb?'保存中…':$('storage').hidden?'已保存':'未保存')
}
note.addEventListener('input',()=>{
  if(state.covered)return
  storeNote(note.dataset.day,note.value);updateNotePages()
})
note.addEventListener('scroll',updateNotePages)
window.addEventListener('resize',updateNotePages)

note.addEventListener('blur',flush)
// Local desktop only. The active field is handed to one native IME control.
// No keyboard hook, global shortcut or clipboard access.
let editor=null
const activeDesktop=localWeb
async function finishEditor(){
  const old=editor
  if(!old)return
  await old.send('close').catch(()=>{})
  await old.finished
}
async function nativeEdit(target,plan){
  if(editor){
    if(!plan&&editor.day===selected&&editor.field==='note'){await editor.send('show').catch(()=>{});return}
    await finishEditor()
  }
  const field=plan?(plan.original?'edit':'task'):'note'
  const day=plan?plan.day:target.dataset.day
  if(!plan&&(state.covered||day!==selected||document.body.classList.contains('quiet')))return
  const value=plan?(plan.original?.name||''):target.value
  const r=target.getBoundingClientRect()
  const percent=(n,d)=>Math.max(0,Math.min(10000,Math.round(n*10000/d)))
  const area=[percent(r.left,innerWidth),percent(r.top,innerHeight),percent(r.width,innerWidth),percent(r.height,innerHeight),
    percent(parseFloat(getComputedStyle(target).fontSize),innerHeight),target.selectionStart||0,target.selectionEnd||0,
    percent(parseFloat(getComputedStyle(target).lineHeight),innerHeight),plan?0:Math.round(10000*target.scrollTop/innerHeight)].join(',')
  const token=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
  let seen=0,finish
  const send=action=>fetch('/compose',{method:'POST',cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(12000),
    body:action==='open'?value:undefined,
    headers:{'X-Orbit-Vault':vault,'X-Orbit-Action':action,'X-Orbit-Key':token,'X-Orbit-Field':field,'X-Orbit-Theme':state.theme,'X-Orbit-Rect':area,'X-Orbit-Seen':String(seen)}})
  const session=editor={send,day,field,finished:new Promise(resolve=>finish=resolve)}
  if(!plan){target.readOnly=true;target.classList.add('editing')}
  let action='open',failures=0
  try{
    for(;;){
      let result,data
      try{
        result=await send(action)
        if(result.status===202){action='poll';failures=0;continue}
        if(result.status!==200)throw Error('unavailable')
        data=await result.json()
        action='poll';failures=0
      }catch(err){
        if(++failures>=3)throw err
        await new Promise(resolve=>setTimeout(resolve,300));continue
      }
      seen=data.version
      if(data.action==='error')throw Error('native')
      if(!plan&&data.value!==(state.notes[day]||'')){
        storeNote(day,data.value)
        if(!state.covered&&selected===day){
          target.value=data.value
          updateNotePages()
        }
      }
      if(!data.closed)continue
      if(!plan&&selected===day&&Number.isFinite(data.scroll)){target.scrollTop=innerHeight*data.scroll/10000;updateNotePages()}
      if(plan){
        if(data.action==='save')putTask(plan,data.value)
        else if(data.action==='cancel')plans()
        else if(data.action==='remove'){
          const items=state.tasks[day]||[],index=items.indexOf(plan.original)
          if(index>=0){items.splice(index,1);save();refresh()}
        }
      }
      await flush()
      await send('ack').catch(()=>{})
      break
    }
  }catch{
    if(plan&&plan.day===selected)mountTask(plan,false)
    toast('系统输入框暂不可用，已切换到网页输入')
  }finally{
    if(editor===session)editor=null
    if(!plan){target.readOnly=false;target.classList.remove('editing');target.blur()}
    finish()
  }
}
if(activeDesktop){
  note.addEventListener('click',()=>nativeEdit(note))
  window.addEventListener('resize',()=>{if(editor)finishEditor()})
  window.addEventListener('pagehide',()=>{if(editor)editor.send('close').catch(()=>{})})
}

const btn=(act,content,id='',title='')=>`<button type="button" data-act="${act}" data-id="${esc(id)}" title="${esc(title)}">${content}</button>`
function show(title,body,confirm='保存',remove=false){
  dialog.innerHTML=`<h2 id="dialogTitle">${title}<span class="push"></span><button class="close" type="button" data-act="cancel" title="关闭">${icon('close')}</button></h2>
  ${body}<div class="actions">${remove?btn('remove','删除'):''}<span class="push"></span>${confirm!=='完成'?btn('cancel','取消'):''}<button class="primary" type="submit">${confirm}</button></div>`
  shade.hidden=false
}
function closeDialog(){shade.hidden=true;draft=null;dialog.replaceChildren()}
function stepper(field,label,value,min,max,step=1){
  return `<div class="step" data-min="${min}" data-max="${max}" data-step="${step}">${label}<span class="push"></span>${btn('less',icon('minus'),field,'减少'+label)}<output id="${field}">${pad(value)}</output>${btn('more',icon('plus'),field,'增加'+label)}</div>`
}
function step(el,sign){
  const field=el.dataset.id,{min,max,step}=el.parentElement.dataset
  const val=Number($(field).value)+sign*Number(step)
  $(field).value=pad(Math.min(+max,Math.max(+min,val)))
}
function drawCalendar(){
  const k=draft.month,d=at(k),first=weekday(k)
  const count=new Date(d.getFullYear(),d.getMonth()+1,0).getDate()
  $('calendar').innerHTML=`<div class="step">${btn('month',icon('left'),-1,'上个月')}${d.getFullYear()} 年 ${d.getMonth()+1} 月${btn('month',icon('right'),1,'下个月')}</div>
  <div class="picker">${[...days].map(x=>'<small>'+x+'</small>').join('')}${'<i></i>'.repeat(first)}${Array.from({length:count},(_,i)=>{
    const day=shift(k,i)
    return `<button type="button" class="${day===draft.date?'selected':''} ${day===today?'now':''}" data-act="pick" data-id="${day}" ${draft.type==='record'&&day>today?'disabled':''}>${i+1}</button>`
  }).join('')}</div>`
  $('chosen').textContent=draft.date
}
const dateInput='<div class="field split">日期 <span id="chosen"></span></div><div id="calendar"></div>'
async function editTask(id){
  const index=id===''?-1:Number(id),original=state.tasks[selected]?.[index]
  const plan={type:'task',index,original,day:selected}
  if(editor)await finishEditor()
  if(selected!==plan.day)return
  mountTask(plan,activeDesktop)
}
function mountTask(plan,native){
  const parent=$('tasks')
  if($('inlinePlan'))plans()
  const line=document.createElement('div')
  line.id='inlinePlan'
  const item=plan.original?(state.tasks[plan.day]||[]).indexOf(plan.original):-1
  const replace=item>=0?parent.querySelector('[data-act=task][data-id="'+item+'"]')?.closest('.task'):parent.querySelector('.empty')
  if(replace)replace.replaceWith(line)
  else parent.insertBefore(line,parent.querySelector('.pager'))
  line.innerHTML='<input type="text" id="name" maxlength="200" aria-label="计划名称" autocomplete="off">'+
    (plan.original?'<button type="button" data-inline="remove">删除</button>':'')+
    '<button type="button" data-inline="cancel">取消</button><button type="button" data-inline="save">保存</button>'
  const field=$('name')
  field.value=plan.original?.name||''
  if(native){
    field.readOnly=true
    nativeEdit(line,plan)
    return
  }
  const accept=()=>{if(!putTask(plan,field.value))field.focus()}
  line.addEventListener('click',e=>{
    const action=e.target.dataset.inline
    if(action==='save')accept()
    else if(action==='cancel')plans()
    else if(action==='remove'){
      if(e.target.textContent==='删除'){e.target.textContent='确定';return}
      const items=state.tasks[plan.day]||[],index=items.indexOf(plan.original)
      if(index>=0){items.splice(index,1);save()}
      refresh()
    }
  })
  field.addEventListener('keydown',e=>{
    if(e.isComposing||e.keyCode===229)return
    if(e.key==='Enter'){e.preventDefault();accept()}
    else if(e.key==='Escape'){e.stopPropagation();plans()}
  })
  field.focus();field.select()
}
function putTask(plan,value){
  const name=value.trim().slice(0,200)
  if(!name){toast('请输入计划内容');return false}
  const {original,day}=plan,items=state.tasks[day]||=[]
  const index=original?items.indexOf(original):items.length
  if(index<0){toast('原计划已删除');return false}
  items[index]={name,done:original?.done||false,time:original?.time||''}
  if(selected===day)taskPage=Math.floor(index/pageSize)
  save();refresh()
  return true
}

function editRecord(date){
  draft={type:'record',date,month:date.slice(0,8)+'01'}
  show('补记学习时间',dateInput+stepper('length','补记分钟数',25,1,720)+
    '<div class="chips">'+[5,10,15,25,30,45,60].map(n=>btn('length',n,n)).join('')+'</div><p id="logged"></p>','添加')
  drawCalendar();recordLabel()
}
function recordLabel(){
  const n=Math.floor((state.log[draft.date]||0)/minute)
  $('logged').innerHTML='当日已入账 '+n+' 分钟　'+(n?btn('clearDay','清除此日记录'):'')
}
function settings(day=selected,all=false){
  draft={type:'settings',day,all}
  const any=Object.values(state.tasks).some(list=>list.some(x=>x.sample))
  const plans=all?Object.values(state.tasks).some(list=>list.length):!!state.tasks[day]?.length
  const notes=all?Object.values(state.notes).some(Boolean):!!state.notes[day]
  const option=(id,label,active)=>'<button type="button" data-act="scope" data-id="'+id+'" aria-pressed="'+active+'">'+label+'</button>'
  const clear=(id,label,enabled)=>'<button type="button" data-act="erase" data-id="'+id+'" '+(enabled?'':'disabled')+'>'+label+'</button>'
  show('桌面设置',`<div class="step">星空与轨道动画<span class="push"></span><button class="minor" type="button" data-act="motion">${state.motion?'已开启':'已关闭'}</button></div>
    <div class="eraseScope"><span>清除范围</span><div role="group" aria-label="清除范围">${option('day',day,!all)}${option('all','全部日期',all)}</div></div>
    <div class="eraseActions">${clear('tasks','清除计划',plans)}${clear('notes','清除手账',notes)}${clear('both','同时清除',plans||notes)}</div>
    ${any?'<div class="chips">'+btn('clear','清除未修改的示例')+'</div>':''}`,'完成')
}
function confirmErase(kind){
  if(draft?.type!=='settings'||!['tasks','notes','both'].includes(kind))return
  const {day,all}=draft
  const keys=all?[...new Set([...Object.keys(state.tasks),...Object.keys(state.notes)])]:[day]
  const count=keys.reduce((n,k)=>n+(state.tasks[k]?.length||0),0)
  const pages=keys.filter(k=>state.notes[k]).length
  const label=kind==='tasks'?'计划':kind==='notes'?'手账':'计划和手账'
  const affected=[]
  if(kind!=='notes')affected.push(count+' 条计划')
  if(kind!=='tasks')affected.push(pages+' 篇手账')
  const scope=all?'全部日期':day
  const before=snapshot()
  confirmAction('清除'+label+'？', '将从本机清除'+scope+'的 '+affected.join('和 ')+'。此操作无法撤销，学习统计保留。',()=>{
    if(before!==snapshot()){toast('记录有更新，请重新确认');return}
    for(const k of keys){
      if(kind!=='notes')delete state.tasks[k]
      if(kind!=='tasks')delete state.notes[k]
    }
    if(kind!=='notes')taskPage=0
  })
  dialog.querySelector('.primary').textContent='确认清除'
}
function duration(){
  draft={type:'duration'}
  show('计时设置',modes.map((s,i)=>stepper('duration'+i,s+'（分钟）',state.durations[i],1,99)).join('')+'<p>更改当前模式的时长会重置倒计时，保留已专注时间。专注结束后等待手动开始休息。</p>')
}
function confirmAction(title,message,fn){
  draft={type:'confirm',fn}
  show(title,'<p>'+esc(message)+'</p>','确认')
}
function commit(e){
  e.preventDefault()
  if(!draft)return
  const {type,index,original,day,date,fn}=draft

  if(type==='confirm')fn()
  else if(type==='duration'){
    const times=modes.map((_,i)=>Number($('duration'+i).value)),mode=state.timer.mode
    const changed=times[mode]!==state.durations[mode]
    state.durations=times
    if(changed)reset(mode)
  }else if(type==='record'){
    const n=Number($('length').value)
    state.log[date]=(state.log[date]||0)+n*minute
    toast(date+' 已补记 '+n+' 分钟')
  }
  closeDialog();save();refresh()
}
dialog.addEventListener('submit',commit)
document.addEventListener('keydown',e=>{
  if(e.key!=='Escape')return
  if(!shade.hidden)closeDialog()
  else note.blur()
})
document.addEventListener('click',e=>{
  if(e.target===shade){closeDialog();return}
  const el=e.target.closest('[data-act]')
  if(!el||el.disabled)return
  const {act,id=''}=el.dataset
  if(act==='task'){editTask(id);return}
  if(editor&&['quiet','privacy','theme','day','yesterday','tomorrow','prevWeek','nextWeek','today','page','check','record','duration'].includes(act))editor.send('close').catch(()=>{})
  switch(act){
    case 'theme':applyTheme(id);save();break
    case 'yesterday':case 'tomorrow':choose(shift(selected,act==='tomorrow'?1:-1));break
    case 'privacy':state.covered=!state.covered;save();renderNote();renderWeek();break
    case 'up':case 'down':{
      const line=parseFloat(getComputedStyle(note).lineHeight)
      note.scrollTop+=(act==='up'?-1:1)*Math.max(line,Math.floor(note.clientHeight/line)*line);updateNotePages();break
    }
    case 'quiet':{
      const quiet=document.body.classList.toggle('quiet')
      sky.orbit(quiet)
      updateNotePages()
      navIcon('quiet',quiet?'reveal':'eye',quiet?'返回完整首页':'进入简洁模式')
      break
    }
    case 'sound':state.sound=!state.sound;prepareSound();soundIcon();save();chime(true);break
    case 'motion':state.motion=!state.motion;sky.motion(state.motion);save();settings(draft.day,draft.all);break
    case 'settings':
      if(editor)finishEditor().then(()=>settings())
      else settings()
      break
    case 'scope':settings(draft.day,id==='all');break
    case 'erase':confirmErase(id);break
    case 'cancel':closeDialog();break
    case 'today':choose(today);break
    case 'day':choose(id);break
    case 'prevWeek':case 'nextWeek':choose(shift(selected,act==='nextWeek'?7:-7));break
    case 'page':taskPage+=Number(el.dataset.d);plans();break
    case 'check':{
      const task=state.tasks[selected][id]
      task.done=!task.done;delete task.sample;save();plans();break
    }
    case 'record':editRecord(id||today);break
    case 'duration':duration();break
    case 'mode':if(+id!==state.timer.mode){reset(+id);tick()}break
    case 'toggle':toggle();tick();break
    case 'reset':reset();tick();break
    case 'length':$('length').value=pad(id);break
    case 'less':case 'more':step(el,act==='more'?1:-1);break
    case 'pick':draft.date=id;drawCalendar();if(draft.type==='record')recordLabel();break
    case 'month':{
      const d=at(draft.month);d.setMonth(d.getMonth()+Number(id))
      draft.month=key(d);drawCalendar();break
    }
    case 'clearDay':{
      const {date}=draft
      confirmAction('清除当日记录','清除 '+date+' 已入账的学习时间？正在运行的计时不受影响。',()=>delete state.log[date]);break
    }
    case 'clear':confirmAction('清除示例','只删除尚未修改的示例条目，保留你的计划、手账和学习记录。',()=>{
      for(const k in state.tasks)state.tasks[k]=state.tasks[k].filter(t=>!t.sample)
    });break
  }
})
window.wallpaperPropertyListener={
  applyGeneralProperties(props){if(props.fps)sky.fps(props.fps)},
  setPaused(paused){sky.pause(paused);if(!paused)tick()}
}
if(localWeb){document.querySelector('.shell').inert=true;connect()}else save()
refresh();setInterval(tick,500)
window.addEventListener('pageshow',tick)
document.addEventListener('visibilitychange',()=>{if(!document.hidden)tick()})

function changedFile(){
  conflict=true
  if(state.diskPending||editor||draft||$('inlinePlan')){
    warning('已切换文件，当前更改未写入新文件。请切回原文件再继续。')
  }else location.reload()
}
setInterval(async()=>{
  try{
    const r=await fetch('/active',{cache:'no-store',signal:AbortSignal.timeout(3000)})
    if(r.status!==200)return
    const id=await r.text()
    if(id!==vault)changedFile()
    else if(conflict&&$('storage').textContent.startsWith('已切换文件'))location.reload()
  }catch{}
},4000)
