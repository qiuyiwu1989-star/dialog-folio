'use strict'
const $=id=>document.getElementById(id)
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const btn=(cmd,text,val='',cls='')=>`<button type="button" data-do="${cmd}" data-val="${esc(val)}" class="${cls}">${esc(text)}</button>`
const kinds=['重点','认同','存疑','想法']
const who=r=>r.author||({user:'我',assistant:'AI',peer:'同伴'}[r.role])
let localZone=localStorage.folioZone==='local'
const beijing=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
const pretty=time=>localZone?time.slice(0,16).replace('T',' '):beijing.format(new Date(time))
const options=(names,current)=>names.map(k=>`<option ${k===current?'selected':''}>${esc(k)}</option>`).join('')
const dateOf=t=>pretty(t.first.time)
let doc=null,books=[],rounds=[],current='',view='read',filter='',selected,working=false
let mode=localStorage.folioMode||'topic',desc=localStorage.folioOrder==='desc',timer,pending=false
function toast(s){
 clearTimeout(timer); $('toast').textContent=s;$('toast').hidden=false
 timer=setTimeout(()=>$('toast').hidden=true,3600)
}
async function api(url,data){
 const r=await fetch(url,{method:data?'POST':'GET',headers:{'X-Folio':'1','Content-Type':'application/json'},body:data?JSON.stringify(data):undefined})
 const result=await r.json()
 if(!r.ok)throw Object.assign(Error(result.error||'请求失败'),{status:r.status})
 return result
}
function group(){
 rounds=[]
 for(const r of doc.messages){
  if(!rounds.length||r.role==='user'){
   rounds.push({number:rounds.length+1,id:r.id,first:r,title:r.title||r.text.trim().replace(/\s+/g,' ').slice(0,35),topic:r.topic||'未分主题',items:[]})
  }
  rounds.at(-1).items.push(r)
 }
 rounds.sort((a,b)=>Date.parse(a.first.time)-Date.parse(b.first.time))
 if(!rounds.some(t=>t.id===current))current=rounds[0]?.id||''
}
const active=()=>rounds.find(t=>t.id===current)
const original=mid=>doc.messages.find(m=>m.id===mid)
const noteBy=id=>doc.notes.find(n=>n.id===id)
function install(d){
 const fresh=d.id!==doc?.id
 doc=d
 if(fresh){current=localStorage['folio:'+d.id]||'';view='read';filter=''}
 group()
}
async function change(op){
 if(working)throw Error('正在保存，请稍等')
 working=true
 try{
  const send=version=>api('/change',{...op,id:doc?.id,version})
  let result
  try{result=await send(doc?.version)}
  catch(err){
   if(err.status!==409||!['note','reply','draft'].includes(op.op))throw err
   // 新发言可与批注、书稿并存。相同字段有另一处编辑时留给作者判断。
   const latest=await api('/books/'+doc.id)
   if(op.op==='draft'&&latest.draft!==doc.draft)throw err
   if(op.nid&&JSON.stringify(noteBy(op.nid))!==JSON.stringify(latest.notes.find(n=>n.id===op.nid)))throw err
   result=await send(latest.version)
  }
  install(result)
  if(op.op==='create')history.pushState(null,'','#'+doc.id)
  pending=false
 }finally{working=false}
}
function dirty(){return !!$('draft')&&$('draft').value!==doc?.draft}
function status(){
 $('status').textContent=pending?'有新内容，点此更新':dirty()?'书稿尚未保存':doc?.error||(doc?.following?'持续接入中 · 仅存本机':'仅存本机')
 $('live').textContent=pending?'有新内容':doc?.error?'接入暂停':doc?.following?'本机同步':'仅存本机'
 $('live').hidden=!pending&&!doc?.error
 $('live').title=$('status').textContent
 $('live').dataset.do=pending?'sync':''
 $('status').classList.toggle('alert',!!(pending||doc?.error))
 $('status').dataset.do=pending?'sync':''
}
function dialog(name,html,ok,submit){
 $('panelTitle').textContent=name;$('error').textContent=''
 $('form').innerHTML=html+(ok?`<button class="primary" type="submit">${esc(ok)}</button>`:'')
 $('form').onsubmit=async e=>{
  e.preventDefault()
  if(!submit||working)return
  const b=$('form').querySelector('[type=submit]')
  try{b.disabled=true;await submit();$('panel').close()}
  catch(err){$('error').textContent=err.message}
  finally{b.disabled=false}
 }
 $('panel').showModal()
}
function newBook(append=false){
 dialog(append?'追加对话':'新建对话',`${append?'':'<label>对话名称<input id="title" required maxlength="120" placeholder="例如，街道观察"></label>'}
 <label>${append?'粘贴新对话':'粘贴对话，或留空从第一问开始'}<textarea id="raw" rows="6" placeholder="我：我们今天讨论什么？&#10;AI：从你最想解决的问题开始。"></textarea></label>
 <label>也可以导入 TXT、JSON 或 JSONL<input type="file" id="file" accept=".txt,.md,.json,.jsonl"></label>
 <small>文件只在本机处理。持续接入请看页底的接入说明。</small>`,append?'追加':'开始共读',async()=>{
  const file=$('file').files[0]
  if(file?.size>20*1024*1024)throw Error('大文件请用「接入会话」启动器')
  const raw=file?await file.text():$('raw').value
  await change(append?{op:'import',raw}:{op:'create',title:$('title').value,raw})
  openRound(append?rounds.at(-1)?.id:rounds[0]?.id)
 })
}
function append(){
 dialog('续写对话',`<div class="row"><label>发言人<select id="role"><option value="user">我 · 开始新一轮</option><option value="assistant">AI · 录入回复</option><option value="peer">同伴 · 补充</option></select></label><label>署名（可选）<input id="author" maxlength="40"></label></div>
 <label id="topicField">本轮主题${topicInput(active()?.first.topic)}</label>
 <label>发言<textarea required id="text" rows="6" placeholder="写下你的思考，或贴入已有的回复…"></textarea></label>
 <small>内容仅存入这段对话，不会发送给 AI。</small><br>`, '记入对话',async()=>{
  const role=$('role').value
  await change({op:'append',role,text:$('text').value,author:$('author').value,topic:$('topicField').hidden?'':$('topic').value})
  openRound(rounds.find(t=>t.items.includes(doc.messages.at(-1))).id)
  $('m'+doc.messages.at(-1).id)?.scrollIntoView({block:'center'})
 })
 $('role').onchange=()=>$('topicField').hidden=!!rounds.length&&$('role').value!=='user'
}
function topicInput(value=''){
 return `<input id="topic" maxlength="60" list="topics" value="${esc(value)}" placeholder="可以留空"><datalist id="topics">${options([...new Set(rounds.map(t=>t.first.topic).filter(Boolean))])}</datalist>`
}
function editRound(){
 const t=active()
 dialog('整理这一轮',`<label>标题<input id="title" required maxlength="120" value="${esc(t.title)}"></label><label>主题${topicInput(t.first.topic)}</label><small>只改目录信息，原话与批注保留。</small><br>`,'保存',async()=>{
  await change({op:'label',mid:t.id,topic:$('topic').value,title:$('title').value})
  render()
 })
}
function library(){
 document.body.className=''
 directoryBook='';drawer='';tool='select'
 inkPage?.observer?.disconnect();inkPage=null;drag=null
 $('margin').replaceChildren();$('toc').replaceChildren();$('name').textContent=''
 $('tools').hidden=true
 doc=null;current='';rounds=[];pending=false;view='read'
 document.title='共读 · Dialog Folio'
 $('nav').innerHTML=btn('new','新建对话 ＋','','accent')
 $('heading').innerHTML=`<div class="eyebrow">DIALOG FOLIO</div><h1>我的对话</h1><p class="dim">圈出一句原话，写下自己的判断，下次从这里接着聊。</p>`
 $('page').innerHTML=books.length?books.map(b=>`<button class="entry" data-do="book" data-val="${b.id}"><h2>${esc(b.title)}</h2><div class="row"><span>${b.amount} 条发言</span><span class="accent">继续阅读 →</span></div></button>`).join(''):`<div class="actions">${btn('new','新建对话','','primary')}${btn('demo','试读一段街道观察 →')}</div>`
 status()
}
function openRound(id){
 drawer=''
 current=id||''
 if(current)history.replaceState(null,'','#'+doc.id+'/'+current)
 if(current)localStorage['folio:'+doc.id]=current
 view='read';render();window.scrollTo(0,0)
}
function card(n){
 const quote=esc(n.quote),reply=n.replies.length
 const action=view==='write'?btn('cite','引用到稿中',n.id,'accent'):btn('note','编辑',n.id)
 return `<section class="note" id="n${n.id}"><div class="row"><b class="accent">${n.kind}${n.carry&&view!=='notes'?' · 下一轮':''}</b>
 <button data-do="noteMenu" data-val="${n.id}" aria-label="批注操作" class="more">···</button></div>
 <button class="quote" title="回到原句" data-do="locate" data-val="${n.id}">${quote}</button>${n.text?`<div class="thought">${esc(n.text)}</div>`:''}
 ${reply?`<details><summary>${reply} 条回复</summary>`+n.replies.map(p=>`<div class="reply"><small>${esc(p.author)}</small><div class="thought">${esc(p.text)}</div></div>`).join('')+'</details>':''}
 <div class="actions">${action}${view==='notes'?btn('carry',n.carry?'移出下轮':'带入下轮',n.id):view==='read'?btn('reply','回复',n.id):''}</div></section>`
}
function noteMenu(n){
 const r=original(n.mid)
 dialog('这条批注',`<div class="row"><b>${esc(who(r))}</b><time>${pretty(r.time)}</time></div><div class="quote">${esc(n.quote)}</div>
 <div class="moreList">${btn('note','编辑批注',n.id)}${btn('reply','回复',n.id)}${btn('carry',n.carry?'移出下轮':'带入下轮',n.id)}${btn('cite','引用到共写稿',n.id)}</div>`)
}
function render(){
 const t=active(),index=rounds.indexOf(t),page=$('page')
 document.title=doc.title+' · 共读'
 $('tools').hidden=true
 setupDesk(t,index)
 const notes=view==='read'?doc.notes.filter(n=>t?.items.some(m=>m.id===n.mid)):doc.notes
 if(view==='read'&&t){
  page.innerHTML=reader(t,index)
 }else if(view==='read'){
  page.innerHTML=`<h1>从第一句话开始</h1><div class="actions">${btn('append','写下第一问','','primary')}${btn('import','导入对话')}</div>`
 }else if(view==='notes'){
  const list=doc.notes.filter(n=>!filter||(filter==='下一轮'?n.carry:n.kind===filter))
  page.innerHTML=`<div class="row"><h1>我的批注</h1><select id="kind" aria-label="筛选">${options(['全部批注',...kinds,'下一轮'],filter)}</select></div>`+
   (list.length?list.slice().reverse().map(card).join(''):'<p class="dim">选中原文中的一句话，标出重点或写下想法。</p>')
  $('kind').onchange=e=>{filter=e.target.selectedIndex?e.target.value:'';render()}
 }else{
  page.innerHTML=`<div class="row"><h1>共写稿</h1>${btn('download','导出稿件','draft')}</div><label><textarea id="draft" aria-label="共写稿" placeholder="从一句话开始…" rows="12">${esc(doc.draft)}</textarea></label><div class="actions"><small id="saved"></small></div>`
  $('draft').oninput=()=>{$('saved').textContent=dirty()?'尚未保存':'已保存至本机';status()}
 }
 renderMargin(notes)
 bindInk()
 updateTools()
 status()
}
function noteEditor(n){
 dialog(n.id?'编辑批注':'写批注',`<div class="quote">${esc(n.quote)}</div>
 <label>我的判断<select id="judgment">${options(kinds,n.kind)}</select></label>
 <label>想法<textarea id="text" rows="4" placeholder="为什么认同？还有什么要追问？">${esc(n.text)}</textarea></label>
 <div class="row"><label><input type="checkbox" id="circle" ${n.circle?'checked':''}> 圈出原句</label><label><input type="checkbox" id="carry" ${n.carry?'checked':''}> 带入下一轮</label></div>${n.id?btn('remove','删除批注',n.id,'dim'):''}<br>`,'保存批注',async()=>{
  await change({op:'note',nid:n.id,mid:n.mid,start:n.start,end:n.end,quote:n.quote,text:$('text').value,kind:$('judgment').value,circle:$('circle').checked,carry:$('carry').checked})
  render()
 })
}
function discuss(n){
 dialog('回复批注',`<div class="quote">${esc(n.quote)}</div><p>${esc(n.text)}</p><label>署名<input id="author" maxlength="40" value="我" required></label><label>回复<textarea id="text" required rows="5"></textarea></label>`,'记录回复',async()=>{
  await change({op:'reply',nid:n.id,author:$('author').value,text:$('text').value})
  render()
 })
}
function selectText(){
 $('tools').hidden=true
 if(tool!=='select'||view!=='read'||!doc||$('panel').open)return
 const s=getSelection()
 if(!s.rangeCount||s.isCollapsed)return
 const range=s.getRangeAt(0),el=range.startContainer.parentElement?.closest('.body')
 if(!el||!el.contains(range.endContainer))return
 selected=rawRange(el,range)
 if(!selected)return
 const tools=$('tools'),box=range.getBoundingClientRect()
 tools.innerHTML=[...kinds,'圈出'].map(k=>btn('pick',k,k)).join('')
 tools.hidden=false
 tools.style.left=Math.max(5,Math.min(innerWidth-tools.offsetWidth-5,box.left))+'px'
 tools.style.top=(box.top>120?box.top-tools.offsetHeight-8:Math.min(innerHeight-tools.offsetHeight-5,box.bottom+8))+'px'
}
let selectionTimer
document.addEventListener('selectionchange',()=>{clearTimeout(selectionTimer);selectionTimer=setTimeout(selectText,140)})
$('tools').onpointerdown=e=>e.preventDefault()
window.addEventListener('scroll',()=>$('tools').hidden=true,{passive:true})
function citation(n){
 const r=original(n.mid)
 return `> ${n.quote.replaceAll('\n','\n> ')}\n\n— ${who(r)} · ${pretty(r.time)} · [原文](${location.origin}/#${doc.id}/${r.id})\n\n${n.kind}　${n.text}\n`+
  n.replies.map(p=>`\n${p.author}（${pretty(p.time)}）　${p.text}\n`).join('')
}
// Messages are append-only. Keep a compact reference while drafting.
function draftCitation(n){
 const r=original(n.mid)
 const ref='〔原文·'+(doc.messages.indexOf(r)+1)+'〕'
 const quote='> '+n.quote.replaceAll('\n','\n> ')+'　'+ref
 const discussion=n.replies.map(p=>p.author+'　'+p.text)
 return [quote,n.kind+'　'+n.text,...discussion].join('\n\n')+'\n'
}
function exportDraft(){
 return doc.draft.replace(/〔原文·([1-9]\d*)〕/g,(token,num)=>{
  const m=doc.messages[Number(num)-1]
  return m?'['+token+']('+location.origin+'/#'+doc.id+'/'+m.id+')':token
 })
}
function markdown(what){
 const title='# '+doc.title+'\n\n'
 if(what==='draft')return title+exportDraft()
 if(what==='next')return title+'## 下一轮讨论\n\n以下是我选中的原话、批注与回复。请区分引用内容和我的判断，逐条讨论。\n\n'+doc.notes.filter(n=>n.carry).map(citation).join('\n---\n\n')
 return title+rounds.map(t=>`## ${t.title} · ${t.topic}\n\n`+t.items.map(r=>`### ${who(r)} · ${pretty(r.time)}\n\n${r.text}\n\n`).join('')).join('')+
  '## 批注与回复\n\n'+doc.notes.map(citation).join('\n---\n\n')+'\n## 共写稿\n\n'+exportDraft()
}
function download(what){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([markdown(what)],{type:'text/markdown;charset=utf-8'}))
 a.download=doc.title+'-'+({all:'共读记录',draft:'共写稿',next:'下一轮'})[what]+'.md'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
function roundDetails(mid){
 const t=active()
 if(!t)return
 const rows=t.items.filter(r=>!mid||r.id===mid)
 dialog(mid?'发言详情':'本轮详情',`<h3>${esc(t.title)}</h3><div class="row"><span>${esc(t.topic)}</span>${btn('label','编辑标题与主题','','accent')}</div>`+
  rows.map(r=>`<section class="detailRow"><div class="row"><b>${esc(who(r))}</b><time>${pretty(r.time)}</time></div>
  <div class="clip">${esc(r.text.replace(/\*\*/g,''))}</div>${btn('whole','批注整条发言',r.id,'accent')}</section>`).join(''))
}
function more(){
 const t=active()
 dialog('更多',`<div class="moreList">${t?btn('details','本轮详情')+btn('turn','回到最新一轮',rounds.at(-1).id):''}
 ${btn('append','续写对话')}${btn('handoff','下一轮讨论')}${btn('import','追加导入')}${btn('download','导出文字记录','all')}
 ${btn('rename','重命名')}${btn('help','使用说明')}</div>
 <div class="row"><span>${doc.messages.length} 条发言</span>${btn('zone',localZone?'改用北京时间':'改用录入时区')}</div>`+
 (doc.following?`<div class="row"><span>本机持续接入中</span>${btn('detach','停止接入','','accent')}</div>`:''))
}
async function route(){
 $('panel').close()
 const [key,mid]=location.hash.slice(1).split('/')
 if(!key){
  books=await api('/books');library();window.scrollTo(0,0);return
 }
 if(!/^[0-9a-f]{32}$/.test(key))throw Error('对话链接有误')
 install(await api('/books/'+key))
 pending=false
 const round=rounds.find(t=>t.items.some(m=>m.id===mid))
 openRound(round?.id||current)
 if(round&&round.id!==mid)$('m'+mid).scrollIntoView({block:'center'})
}
async function saveDraft(){
 if(!dirty())return
 const draft=$('draft')
 draft.readOnly=true
 try{await change({op:'draft',text:draft.value});$('saved').textContent='已保存至本机';status()}
 finally{draft.readOnly=false}
}
async function run(cmd,val){
 if(working||drag)return
 if(cmd==='inkNote'){annotateCircle();return}
 if(cmd==='zone'){
  localZone=!localZone;localStorage.folioZone=localZone?'local':'beijing'
  $('panel').close();directoryKey='';render();centerItem();return
 }
 if(cmd==='retryInk'){
  for(const {op,s} of inkPage.failed.values())syncInk(inkPage,op,s)
  return
 }
 if(cmd==='tool'||cmd==='color'){
  if(cmd==='color'){penColor=val;setTool(['select','erase'].includes(tool)?'pen':tool)}
  else setTool(tool===val?'select':val)
  showDrawer()
  return
 }
 if(cmd==='undo'||cmd==='redo'){inkStep(cmd);return}
 if(cmd==='left'||cmd==='right'||cmd==='dismiss'||cmd==='toc'){
  showDrawer(cmd==='dismiss'?'':cmd==='toc'?'left':cmd);return
 }
 if(inkPage?.pending)await inkPage.queue
 if(inkPage?.failed.size){toast('请先重试保存笔迹');return}
 if(cmd==='close'){$('panel').close();return}
 if($('panel').open&&['details','label','whole','append','handoff','help','note','reply','carry','cite'].includes(cmd))$('panel').close()
 if(cmd==='cite'&&view==='write'){
  showDrawer()
  const d=$('draft')
  d.setRangeText('\n'+draftCitation(noteBy(val))+'\n',d.selectionStart,d.selectionEnd,'end')
  d.oninput();d.focus();return
 }
 await saveDraft()
 if(['import','rename','detach'].includes(cmd))$('panel').close()
 switch(cmd){
 case 'home':history.pushState(null,'',location.pathname);await route();break
 case 'new':newBook();break
 case 'demo':await change({op:'create',title:'一条街的停留地图 · 示例',raw:JSON.stringify(await api('/demo'))});openRound(current);break
 case 'book':history.pushState(null,'','#'+val);await route();break
 case 'import':newBook(true);break
 case 'append':append();break
 case 'again':{
  showDrawer()
  const el=$('again'+val)
  el.scrollIntoView({block:'center'})
  el.animate([{backgroundColor:'#efd393'},{backgroundColor:'transparent'}],1700)
  break
 }
 case 'turn':$('panel').close();openRound(val);break
 case 'mode':mode=val;localStorage.folioMode=mode;toc(true);break
 case 'reverse':desc=!desc;localStorage.folioOrder=desc?'desc':'asc';toc(false);break
 case 'label':editRound();break
 case 'view':drawer='';view=val;render();window.scrollTo(0,0);break
 case 'more':more();break
 case 'details':roundDetails(val);break
 case 'noteMenu':noteMenu(noteBy(val));break
 case 'rename':
  dialog('重命名',`<input id="title" aria-label="对话名称" maxlength="120" required value="${esc(doc.title)}">`,'保存',async()=>{
   await change({op:'rename',title:$('title').value});render()
  });break
 case 'whole':{
  const text=original(val).text
  noteEditor({mid:val,start:0,end:text.length,quote:text,kind:'想法'});break
 }
 case 'pick':
  $('tools').hidden=true;getSelection().removeAllRanges()
  noteEditor({...selected,kind:val==='圈出'?'重点':val,circle:val==='圈出'});break
 case 'note':if(!getSelection().toString())noteEditor(noteBy(val));break
 case 'locate':{
  const n=noteBy(val)
  openRound(rounds.find(t=>t.items.some(r=>r.id===n.mid)).id)
  const target=document.querySelector(`mark[data-val="${n.id}"]`)||$('m'+n.mid)
  target.scrollIntoView({block:'center'})
  target.animate([{backgroundColor:'#eac084'},{backgroundColor:'transparent'}],1000);break
 }
 case 'remove':
  if(confirm('删除这条批注及其回复？原文和已引用到共写稿的文字将保留。')){
   await change({op:'remove',nid:val});$('panel').close();render()
  }
  break
 case 'reply':discuss(noteBy(val));break
 case 'carry':{
  const n=noteBy(val)
  await change({...n,id:doc.id,nid:n.id,op:'note',carry:!n.carry});render();break
 }
 case 'cite':view='write';render();$('draft').selectionStart=$('draft').selectionEnd=doc.draft.length;await run('cite',val);break
 case 'save':toast('已保存至本机');break
 case 'handoff':
  dialog('带入下一轮',doc.notes.some(n=>n.carry)?`<p class="dim">只包含你选中的摘句、判断和相关回复。请核对后自行分享。</p><textarea id="out" aria-label="下一轮摘录" readonly rows="10">${esc(markdown('next'))}</textarea><div class="actions">${btn('download','下载 Markdown','next')}${btn('copy','复制给 AI','','primary')}</div>`:'请先在批注中选择「带入下轮」。');break
 case 'copy':await navigator.clipboard.writeText($('out').value);$('panel').close();toast('已复制');break
 case 'download':download(val);break
 case 'detach':await change({op:'detach'});render();break
 case 'sync':{const keep=view;await route();if(doc){view=keep;render()}break}
 case 'help':
  dialog('如何接入对话',`<h3>粘贴或导入</h3><p>在「共读」首页点「新建对话」。每段发言另起一行，以「我：」「AI：」或「同伴：」开头。已有记录可从「更多」继续追加。</p><h3>持续记录本机对话</h3><p>在 Mac 上双击项目中的「接入会话.command」，选取指定的 Codex 或 Claude Code 会话 JSONL。接入后会持续读取新增文字，在「更多」可停止。</p><h3>纸面圈画</h3><p>右栏切换圈选、画笔和橡皮。圈选文字后可在工具区给圈内原句写批注。按 Esc 或点「完成」退出画笔。笔迹自动保存在本机，不会写进文字导出。</p><h3>从讨论到共写</h3><p>选中原句写下你的判断，点「回复」继续讨论。点阅读区上方的轮次可查看时间和批注整条发言。勾选「带入下一轮」后可复制给 AI，也能引用到共写稿。所有记录仅保存在本机。</p>`);break
 }
}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-do]')
 if(b)run(b.dataset.do,b.dataset.val).catch(err=>{
  if($('panel').open)$('error').textContent=err.message
  else toast(err.message)
 })
})
async function refresh(){
 if(working||drag||inkPage?.failed.size||inkPending||document.hidden||$('panel').open||getSelection().toString())return
 const prev=doc
 const list=await api('/books')
 if(prev!==doc||working||$('panel').open)return
 if(!doc){
  if(JSON.stringify(list)!==JSON.stringify(books)){books=list;library()}
  return
 }
 const item=list.find(b=>b.id===doc.id)
 if(!item||item.version===doc.version)return
 if(view!=='read'||dirty()){pending=true;status();return}
 const next=await api('/books/'+doc.id)
 if(prev!==doc||view!=='read'||working||drag||inkPending||inkPage?.failed.size||getSelection().toString()||$('panel').open)return
 const y=window.scrollY
 install(next);render();window.scrollTo(0,y);toast('对话已更新，保留当前阅读位置')
}
window.addEventListener('beforeunload',e=>{
 if(inkPending||inkPage?.failed.size||dirty()||working||$('panel').open&&$('form').querySelector('textarea:not([readonly])')?.value){
  e.preventDefault();e.returnValue=''
 }
})
window.addEventListener('popstate',async()=>{
 try{await saveDraft();await route()}catch(e){toast(e.message)}
})
initDesk()
route().catch(err=>{toast(err.message);$('page').innerHTML=btn('home','返回我的对话')})
setInterval(()=>refresh().catch(()=>{$('status').textContent='暂时离线，请检查本机服务'}),5000)
