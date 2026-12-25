'use strict'
const $=id=>document.getElementById(id)
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const btn=(cmd,text,val='',cls='')=>`<button type="button" data-do="${cmd}" data-val="${esc(val)}" class="${cls}">${esc(text)}</button>`
const kinds=['重点','认同','存疑','想法']
const who=r=>r.author||({user:'我',assistant:'AI',peer:'同伴'}[r.role])
const pretty=time=>time.slice(0,16).replace('T',' ')
const options=(names,current)=>names.map(k=>`<option ${k===current?'selected':''}>${esc(k)}</option>`).join('')
const dateOf=t=>pretty(t.first.time)
let doc=null,books=[],rounds=[],current='',view='read',filter='',selected,working=false
let mode=localStorage.folioMode||'time',desc=localStorage.folioOrder==='desc',timer,pending=false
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
   rounds.push({id:r.id,first:r,title:r.title||r.text.trim().replace(/\s+/g,' ').slice(0,35),topic:r.topic||'未分主题',items:[]})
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
 doc=null;current='';rounds=[];pending=false;view='read'
 document.title='共读 · Dialog Folio'
 $('nav').innerHTML=btn('new','新建对话 ＋','','accent')
 $('heading').innerHTML=`<div class="eyebrow">DIALOG FOLIO</div><h1>我的对话</h1><p class="dim">沿着原话回看思路，留下判断，带进下一轮讨论。</p>`
 $('page').innerHTML=books.length?books.map(b=>`<button class="entry" data-do="book" data-val="${b.id}"><small>${pretty(b.updated)} 更新　${b.following?'· 持续接入':''}</small><h2>${esc(b.title)}</h2><div class="row"><span>${b.amount} 条发言</span><span class="accent">继续阅读 →</span></div></button>`).join(''):`<div class="actions">${btn('new','新建对话','','primary')}${btn('demo','试读一段街道观察 →')}</div>`
 status()
}
function openRound(id){
 current=id||''
 if(current)localStorage['folio:'+doc.id]=current
 view='read';render();window.scrollTo(0,0)
}
function catalog(){
 dialog('对话目录',`<input id="find" type="search" placeholder="搜索原文、标题或主题" aria-label="搜索">
 <div class="row" id="filters">${btn('mode','按时间','time')}${btn('mode','按主题','topic')}<select id="jump" aria-label="跳至分组"></select>${btn('reverse','最早在前 ↑')}</div><div id="toc"></div>`,'')
 $('find').oninput=()=>toc(false)
 $('find').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('toc').querySelector('button')?.click()}}
 $('jump').onchange=e=>{
  const h=$('toc').querySelectorAll('h3')[e.target.selectedIndex-1]
  if(h)$('toc').scrollTop=h.nextElementSibling.offsetTop-h.offsetHeight
  e.target.selectedIndex=0
 }
 toc(true)
}
function toc(focus){
 const groups=new Map(),key=$('find').value.toLowerCase().trim(),topics=mode==='topic'
 for(const t of rounds){
  if(key&&![t.title,t.topic,...t.items.map(r=>r.text)].join(' ').toLowerCase().includes(key))continue
  const name=topics?t.topic:dateOf(t).slice(0,10)
  if(!groups.has(name))groups.set(name,[])
  groups.get(name).push(t)
 }
 const names=[...groups.keys()]
 if(desc&&!topics)names.reverse()
 document.querySelectorAll('[data-do=mode]').forEach(b=>{b.classList.toggle('active',b.dataset.val===mode);b.setAttribute('aria-pressed',b.dataset.val===mode)})
 document.querySelector('[data-do=reverse]').textContent=desc?'最新在前 ↓':'最早在前 ↑'
 $('jump').innerHTML=options([topics?'跳至主题':'跳至日期',...names])
 $('toc').innerHTML=names.map(k=>{
  const g=groups.get(k)
  if(desc)g.reverse()
  return `<h3>${esc(k)}</h3>`+g.map(t=>`<button type="button" class="${t.id===current?'active':''}" data-do="turn" data-val="${t.id}"><span>${esc(t.title)}</span><time>${dateOf(t).slice(topics?5:11)}</time></button>`).join('')
 }).join('')||'<p>没有匹配的内容。</p>'
 const el=$('toc').querySelector('.active')
 $('toc').scrollTop=focus&&el?el.offsetTop-($('toc').clientHeight-el.offsetHeight)/2:0
}

function annotated(r){
 const notes=doc.notes.filter(n=>n.mid===r.id)
 const cuts=[...new Set([0,r.text.length,...notes.flatMap(n=>[n.start,n.end])])].sort((a,b)=>a-b)
 return cuts.slice(1).map((end,i)=>{
  const start=cuts[i],hit=notes.filter(n=>n.start<=start&&n.end>=end).at(-1)
  const s=esc(r.text.slice(start,end))
  return hit?`<mark class="${hit.circle?'oval':''}" data-kind="${hit.kind}" data-do="note" data-val="${hit.id}" title="${esc(hit.text||hit.kind)}">${s}</mark>`:s
 }).join('')
}
function card(n){
 const r=original(n.mid)
 return `<section class="note" id="n${n.id}"><div class="row"><b class="accent">${n.kind}${n.carry?' · 下一轮':''}</b><small>${esc(who(r))}　${pretty(r.time)}</small></div>
 <div class="quote">${esc(n.quote)}</div><div class="thought">${esc(n.text)}</div>
 ${n.replies.map(p=>`<div class="reply"><small>${esc(p.author)} · ${pretty(p.time)}</small><div class="thought">${esc(p.text)}</div></div>`).join('')}
 <div class="actions">${btn('locate','原文',n.id)}${btn('note','编辑',n.id)}${btn('reply','回复',n.id)}${btn('carry',n.carry?'移出下轮':'带入下轮',n.id)}${btn('cite','引用到稿中',n.id)}</div></section>`
}
function render(){
 const t=active(),index=rounds.indexOf(t),page=$('page')
 document.title=doc.title+' · 共读'
 $('tools').hidden=true
 $('nav').innerHTML=btn('toc','目录')+[['read','原文'],['notes','批注'+(doc.notes.length?` ${doc.notes.length}`:'')],['write','共写']].map(([v,name])=>btn('view',name,v,view===v?'active':'')).join('')+btn('append','续写 ＋','','accent')
 $('heading').innerHTML=`<div class="row"><button class="eyebrow" data-do="rename">${esc(doc.title)}</button>${btn('more','更多 ···')}</div>`
 if(view==='read'&&t){
  const notes=doc.notes.filter(n=>t.items.some(m=>m.id===n.mid))
  page.innerHTML=`<h1>${esc(t.title)}</h1><div class="row"><div>${dateOf(t)}　·　${esc(t.topic)}</div>${btn('label','改标题与主题')}</div>`+
   t.items.map(r=>`<div class="by">${esc(who(r))}<span></span><time>${pretty(r.time).slice(11)}</time>${btn('whole','批注',r.id)}</div><div class="body ${r.role}" id="m${r.id}" data-mid="${r.id}">${annotated(r)}</div>`).join('')+
   `<div class="paging row">${index?btn('turn','← 前一问',rounds[index-1].id):btn('toc','目录')}${btn('toc',`${index+1} / ${rounds.length}`)}${rounds[index+1]?btn('turn','后一问 →',rounds[index+1].id):btn('append','继续讨论 →')}</div>`+
   notes.map(card).join('')
 }else if(view==='read'){
  page.innerHTML=`<h1>从第一句话开始</h1><div class="actions">${btn('append','写下第一问','','primary')}${btn('import','导入对话')}</div>`
 }else if(view==='notes'){
  const list=doc.notes.filter(n=>!filter||(filter==='下一轮'?n.carry:n.kind===filter))
  page.innerHTML=`<h1>批注与讨论</h1><div class="row"><select id="kind" aria-label="筛选">${options(['全部批注',...kinds,'下一轮'],filter)}</select>${btn('handoff',`下一轮讨论 · ${doc.notes.filter(n=>n.carry).length} ↗`,'','accent')}</div>`+
   (list.length?list.slice().reverse().map(card).join(''):'<p class="dim">选中原文中的一句话，标出重点或写下想法。</p>')
  $('kind').onchange=e=>{filter=e.target.selectedIndex?e.target.value:'';render()}
 }else{
  page.innerHTML=`<h1>共写稿</h1><label>引用下方的批注，或直接开始写作。<textarea id="draft" rows="12">${esc(doc.draft)}</textarea></label><div class="actions">${btn('save','保存书稿','','primary')}${btn('download','导出 Markdown','draft')}<small id="saved">已保存至本机</small></div>`+doc.notes.map(card).join('')
  $('draft').oninput=()=>{$('saved').textContent=dirty()?'尚未保存':'已保存至本机';status()}
 }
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
 if(view!=='read'||!doc||$('panel').open)return
 const s=getSelection()
 if(!s.rangeCount||s.isCollapsed)return
 const range=s.getRangeAt(0),el=range.startContainer.parentElement?.closest('.body')
 if(!el||!el.contains(range.endContainer))return
 const pre=document.createRange()
 pre.selectNodeContents(el);pre.setEnd(range.startContainer,range.startOffset)
 const start=pre.toString().length,quote=range.toString()
 if(!quote.trim())return
 selected={mid:el.dataset.mid,start,end:start+quote.length,quote}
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
function markdown(what){
 const title='# '+doc.title+'\n\n'
 if(what==='draft')return title+doc.draft
 if(what==='next')return title+'## 下一轮讨论\n\n以下是我选中的原话、批注与回复。请区分引用内容和我的判断，逐条讨论。\n\n'+doc.notes.filter(n=>n.carry).map(citation).join('\n---\n\n')
 return title+rounds.map(t=>`## ${t.title} · ${t.topic}\n\n`+t.items.map(r=>`### ${who(r)} · ${pretty(r.time)}\n\n${r.text}\n\n`).join('')).join('')+
  '## 批注与回复\n\n'+doc.notes.map(citation).join('\n---\n\n')+'\n## 共写稿\n\n'+doc.draft
}
function download(what){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([markdown(what)],{type:'text/markdown;charset=utf-8'}))
 a.download=doc.title+'-'+({all:'共读记录',draft:'共写稿',next:'下一轮'})[what]+'.md'
 a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
function more(){
 dialog('管理对话',`<div class="actions">${btn('import','追加已有对话')}${btn('rename','重命名')}${btn('download','导出完整记录','all')}</div><p class="dim">共 ${rounds.length} 轮，${doc.messages.length} 条发言，${doc.notes.length} 条批注。</p>`+
  (doc.following?`<p>正在持续接入指定文件。停止后，现有记录仍然保留。</p>${btn('detach','停止接入','','accent')}`:''))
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
 if(round)$('m'+mid).scrollIntoView({block:'center'})
}
async function saveDraft(){
 if(!dirty())return
 const draft=$('draft')
 draft.readOnly=true
 try{await change({op:'draft',text:draft.value});$('saved').textContent='已保存至本机';status()}
 finally{draft.readOnly=false}
}
async function run(cmd,val){
 if(working)return
 if(cmd==='close'){$('panel').close();return}
 if(cmd==='cite'&&view==='write'){
  const d=$('draft')
  d.setRangeText('\n'+citation(noteBy(val))+'\n',d.selectionStart,d.selectionEnd,'end')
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
 case 'toc':catalog();break
 case 'turn':$('panel').close();openRound(val);break
 case 'mode':mode=val;localStorage.folioMode=mode;toc(true);break
 case 'reverse':desc=!desc;localStorage.folioOrder=desc?'desc':'asc';toc(false);break
 case 'label':editRound();break
 case 'view':view=val;render();window.scrollTo(0,0);break
 case 'more':more();break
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
  dialog('如何接入对话',`<h3>粘贴或导入</h3><p>在「共读」首页点「新建对话」。每段发言另起一行，以「我：」「AI：」或「同伴：」开头。已有记录可从「更多」继续追加。</p><h3>持续记录本机对话</h3><p>在 Mac 上双击项目中的「接入会话.command」，选取指定的 Codex 或 Claude Code 会话 JSONL。接入后会持续读取新增文字，在「更多」可停止。</p><h3>从讨论到共写</h3><p>选中原句写下你的判断，点「回复」继续讨论。勾选「带入下一轮」后可复制给 AI，也能引用到共写稿。所有记录仅保存在本机。</p>`);break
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
 if(working||document.hidden||$('panel').open||getSelection().toString())return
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
 if(prev!==doc||view!=='read'||working||getSelection().toString()||$('panel').open)return
 const y=window.scrollY
 install(next);render();window.scrollTo(0,y);toast('对话已更新，保留当前阅读位置')
}
window.addEventListener('beforeunload',e=>{
 if(dirty()||working||$('panel').open&&$('form').querySelector('textarea:not([readonly])')?.value){
  e.preventDefault();e.returnValue=''
 }
})
window.addEventListener('popstate',async()=>{
 try{await saveDraft();await route()}catch(e){toast(e.message)}
})
route().catch(err=>{toast(err.message);$('page').innerHTML=btn('home','返回我的对话')})
setInterval(()=>refresh().catch(()=>{$('status').textContent='暂时离线，请检查本机服务'}),5000)
