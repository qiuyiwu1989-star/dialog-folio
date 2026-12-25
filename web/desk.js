'use strict'
const desktopLeft=matchMedia('(min-width: 821px)')
const desktopRight=matchMedia('(min-width: 1101px)')
let folded=new Set(),directoryKey='',directoryBook='',visibleRound='',drawer=''
const symbols={
 left:'M3 4h18v16H3zM9 4v16m7-11-3 3 3 3',
 right:'M3 4h18v16H3zM15 4v16m-7-11 3 3-3 3',
 select:'M6 4h12M12 4v16M6 20h12M4 8V4m16 4V4',
 circle:'M20 8C14 0 2 6 2 13c0 6 9 9 16 5 6-4 4-12-3-13S5 8 5 10',
 pen:'M4 16 16 4q2-2 4 0t0 4L8 20l-5 1zM14 6l4 4',
 erase:'M10 20H7l-5-5L14 3l7 7-10 10ZM7 10l7 7m-4 3h11',
 undo:'M9 5 3 11l6 6M3 11h11q6 0 6 6v2',
 redo:'M15 5l6 6-6 6m6-6H10q-6 0-6 6v2'
}
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${symbols[k]}"/></svg>`
function drawerState(){
 const left=desktopLeft.matches?localStorage.folioLeft!=='off':drawer==='left'
 const right=view!=='notes'&&(desktopRight.matches?localStorage.folioRight!=='off':drawer==='right')
 const root=document.body
 root.classList.toggle('hasLeft',left)
 root.classList.toggle('hasRight',right)
 root.classList.toggle('overlay',!!drawer)
 for(const side of ['left','right']){
  const b=document.querySelector(`[data-do="${side}"]`)
  if(!b)continue
  const on=side==='left'?left:right
  b.setAttribute('aria-expanded',String(on))
  b.title=(on?'收起':'展开')+(side==='left'?'目录':'工具')
 }
}
function showDrawer(side=''){
 if(side&&(side==='left'?desktopLeft:desktopRight).matches){
  const key=side==='left'?'folioLeft':'folioRight'
  localStorage[key]=localStorage[key]==='off'?'on':'off'
  drawer=''
 }else drawer=drawer===side?'':side
 drawerState()
 if(side==='left')centerItem()
}
for(const size of [desktopLeft,desktopRight])size.addEventListener('change',()=>showDrawer())
function centerItem(){
 const list=$('toc'),b=list.querySelector('.active')
 if(b&&b.offsetHeight)list.scrollTop=b.offsetTop-(list.clientHeight-b.offsetHeight)/2
}
function toc(focus=false){
 if(!doc)return
 const list=$('toc'),before=list.scrollTop,key=$('find').value.trim().toLowerCase()
 const groups=new Map(),topics=mode==='topic'
 let count=0
 for(const t of mode==='order'?[...rounds].sort((a,b)=>a.number-b.number):rounds){
  if(key&&![t.title,t.topic,...t.items.map(r=>r.text)].join(' ').toLowerCase().includes(key))continue
  const first=1+Math.floor((t.number-1)/10)*10
  const name=topics?t.topic:mode==='order'?'第 '+first+' – '+Math.min(first+9,rounds.length)+' 轮':dateOf(t).slice(0,10).replaceAll('-',' . ')
  if(!groups.has(name))groups.set(name,[])
  groups.get(name).push(t);count++
 }
 const names=[...groups.keys()]
 if(desc&&!topics)names.reverse()
 const signature=JSON.stringify([doc.id,mode,desc,key])
 const reset=directoryKey!==signature
 if(reset){
  folded.clear();directoryKey=signature
  if(!key)for(const name of names)if(!groups.get(name).some(t=>t.id===current))folded.add(name)
 }
 $('total').textContent=(key?`${count} / `:'')+rounds.length+' 轮'
 $('groupBy').value=mode
 $('searchBtn').setAttribute('aria-expanded',String(!$('searchBox').hidden))
 const order=document.querySelector('[data-do=reverse]')
 order.textContent=desc?'↓':'↑'
 order.title=desc?'改为最早在前':'改为最新在前'
 list.innerHTML=names.map(k=>{
  const items=groups.get(k)
  if(desc)items.reverse()
  const here=items.some(t=>t.id===current)
  if(focus&&here)folded.delete(k)
  return `<details ${folded.has(k)?'':'open'}><summary><b>${esc(k)}</b></summary>`+
   items.map(t=>`<button type="button" class="${t.id===current?'active':''}" title="${esc(t.title)}" aria-current="${t.id===current}" data-do="turn" data-val="${t.id}"><span>${mode==='order'?t.number+' · ':''}${esc(t.title)}</span></button>`).join('')+'</details>'
 }).join('')||'<p class="dim">没有匹配的内容</p>'
 list.querySelectorAll('details').forEach((d,i)=>{
  d.addEventListener('toggle',()=>{
   if(!d.isConnected)return
   if(d.open)folded.delete(names[i]);else folded.add(names[i])
  })
 })
 list.scrollTop=reset?0:before
 if(focus)centerItem()
}
function initDesk(){
 $('groupBy').onchange=e=>{mode=e.target.value;localStorage.folioMode=mode;toc(true)}
 $('searchBtn').onclick=()=>{
  const box=$('searchBox')
  box.hidden=!box.hidden
  if(box.hidden){$('find').value='';toc(true)}
  else{$('find').focus();toc()}
 }
 $('find').oninput=()=>toc()
 $('find').onkeydown=e=>{if(e.key==='Enter')$('toc').querySelector('button')?.click()}
 document.addEventListener('keydown',e=>{
  if($('panel').open||!doc)return
  if(e.key==='Escape'&&document.activeElement===$('find')){$('searchBtn').click();return}
  if(e.key==='Escape'){showDrawer();setTool('select');$('tools').hidden=true;return}
  if(e.target.matches('textarea,input,select'))return
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&view==='read'){
   e.preventDefault();inkStep(e.shiftKey?'redo':'undo')
  }
 })
}
function setupDesk(t,index){
 if(directoryBook!==doc.id){
  directoryBook=doc.id;$('find').value='';visibleRound='';drawer='';$('searchBox').hidden=true
 }
 if(visibleRound!==current||view!=='read')tool='select'
 const nav=[['read','研讨原文'],['notes','我的批注'],['write','共写稿']]
 document.body.classList.add('desk')
 document.body.dataset.view=view
 $('name').textContent=doc.title
 $('name').title=doc.title+' · 重命名'
 $('nav').innerHTML=nav.map(([v,text])=>`<button data-do="view" data-val="${v}" aria-pressed="${view===v}" class="${view===v?'active':''}">${text}</button>`).join('')
 const hasCarry=view==='notes'&&doc.notes.some(n=>n.carry)
 $('primaryAction').innerHTML=view==='write'?btn('save','保存','','handoff'):hasCarry?btn('handoff','下一轮 ↗','','handoff'):btn('append','＋ 续写','','handoff')
 const gutter=side=>`<button class="gutter" data-do="${side}" aria-label="${side==='left'?'目录':'工具'}">${icon(side)}</button>`
 const navButton=delta=>`<button class="arr" data-do="turn" title="${delta<0?'前一问':'后一问'}" data-val="${rounds[index+delta]?.id||''}" ${rounds[index+delta]?'':'disabled'}>${delta<0?'←':'→'}</button>`
 $('heading').innerHTML=`${gutter('left')}${t&&view==='read'?`<div class="counter">${navButton(-1)}<button data-do="details" title="本轮详情">${index+1} / ${rounds.length}</button>${navButton(1)}</div>`:''}
 <div>${btn('tool','完成','select','done')}<button data-do="more" title="更多" aria-label="更多" class="more">···</button>${view==='notes'?'':gutter('right')}</div>`
 drawerState()
 toc(visibleRound!==current)
 visibleRound=current
}
function renderMargin(notes){
 const lines=Array.from(document.querySelectorAll('#paper .body strong')).filter(s=>s.textContent.length>7).slice(0,3)
 const tools=[['select','选词'],['circle','圈选'],['pen','画笔'],['erase','橡皮']]
 const palette=[['rust','朱砂'],['leaf','松绿'],['blue','黛蓝'],['ink','墨色']]
 const controls=`<div id="brush">
 <div class="toolset">${tools.map(([k,n])=>`<button data-do="tool" title="${inkHints[k]}" data-val="${k}">${icon(k)}${n}</button>`).join('')}</div>
 <div class="inkline"><div class="colors">${palette.map(([k,n])=>`<button data-do="color" data-val="${k}" aria-label="${n}" title="${n}" class="${k}"></button>`).join('')}
 <select id="weight" aria-label="笔宽"><option value="2">细</option><option value="4">中</option><option value="7">粗</option></select></div>
 <button data-do="undo" title="撤销" aria-label="撤销">${icon('undo')}</button><button data-do="redo" title="重做" aria-label="重做">${icon('redo')}</button></div>
 <button id="inkStatus" aria-live="polite"></button>
 <button id="inkNote" class="accent" hidden data-do="inkNote">批注圈内文字</button></div>`
 const sample=lines.length?`<details class="revisit"><summary>值得重读</summary>`+lines.map((line,i)=>{
  line.id='again'+i
  return btn('again',line.textContent,i,'reread')
 }).join('')+'</details>':''
 let content=''
 if(view==='read'&&active()){
  content=controls+`<button class="thoughtLink" data-do="whole" data-val="${active().first.id}">＋ 写下想法</button>`+
   notes.map(card).join('')+sample
 }else if(view==='write'){
  content='<h3>引用批注</h3>'+(notes.length?notes.map(card).join(''):btn('view','回原文选一句话 →','read'))
 }
 $('margin').innerHTML=content
 $('margin').scrollTop=0
 if($('weight')){
  $('weight').value=String(penWidth)
  $('weight').onchange=e=>{penWidth=Number(e.target.value);if(tool==='select'||tool==='erase')setTool('pen')}
 }
 updateTools()
}
// A rendered span retains the UTF-16 offset into the immutable source message.
function prose(r){
 const notes=doc.notes.filter(n=>n.mid===r.id)
 const raw=r.text
 function span(a,b){
  const split=notes.flatMap(n=>[n.start,n.end]).filter(p=>p>a&&p<b)
  const edges=[a,...new Set(split.sort((x,y)=>x-y)),b]
  return edges.slice(1).map((end,i)=>{
   const from=edges[i],hit=notes.filter(n=>n.start<=from&&n.end>=end).at(-1)
   const s=esc(raw.slice(from,end))
   return `<span data-at="${from}">${hit?`<mark class="${hit.circle?'oval':''}" data-kind="${hit.kind}" data-do="note" data-val="${hit.id}" title="${esc(hit.text||hit.kind)}">${s}</mark>`:s}</span>`
  }).join('')
 }
 function inline(a,b){
  let text='',start=a
  for(const m of raw.slice(a,b).matchAll(/\*\*([^*\n]+)\*\*|`([^`\n]+)`/g)){
   const pos=a+m.index,tag=m[1]?'strong':'code',skip=m[1]?2:1
   text+=span(start,pos)+`<${tag}>`+span(pos+skip,pos+m[0].length-skip)+`</${tag}>`
   start=pos+m[0].length
  }
  return text+span(start,b)
 }
 let result='',pos=0,block=false,table=false
 for(const line of raw.split('\n')){
  const start=pos,end=start+line.length
  pos=end+1
  if(table&&!line.trim().startsWith('|')){result+='</tbody></table></div>';table=false}
  if(line.startsWith('```')){result+=block?'</pre>':'<pre>';block=!block;continue}
  if(block){result+=span(start,end)+'\n';continue}
  if(!line.trim())continue
  if(/^---+$/.test(line)){result+='<hr>';continue}
  if(line.startsWith('|')&&line.endsWith('|')){
   if(/^[ |:-]+$/.test(line))continue
   if(!table){result+='<div class="table"><table><tbody>';table=true}
   let cursor=start+1
   result+='<tr>'+line.slice(1,-1).split('|').map(cell=>{
    const html=inline(cursor,cursor+cell.length)
    cursor+=cell.length+1
    return `<td>${html}</td>`
   }).join('')+'</tr>'
   continue
  }
  const prefix=line.match(/^(#{1,6} |[-*] |> )/)?.[0]||''
  const tag=prefix.startsWith('#')?(prefix.length<=3?'h2':'h3'):prefix==='> '?'blockquote':'p'
  result+=`<${tag}${['- ','* '].includes(prefix)?' class="bullet"':''}>`+inline(start+prefix.length,end)+`</${tag}>`
 }
 return result+(table?'</tbody></table></div>':'')+(block?'</pre>':'')
}
function rawRange(el,range){
 // Mouse, touch and WebKit can return element boundaries as well as text nodes.
 const spans=Array.from(el.querySelectorAll('[data-at]')).filter(s=>range.intersectsNode(s))
 if(!spans.length)return
 function point(span,node,offset,last){
  const r=document.createRange()
  r.selectNodeContents(span)
  if(span.contains(node))r.setEnd(node,offset)
  else if(!last)return Number(span.dataset.at)
  return Number(span.dataset.at)+r.toString().length
 }
 const start=point(spans[0],range.startContainer,range.startOffset,false)
 const end=point(spans.at(-1),range.endContainer,range.endOffset,true)
 const mid=el.dataset.mid,quote=original(mid).text.slice(start,end)
 if(quote.trim())return {mid,start,end,quote}
}
function reader(t,index){
 const message=r=>{
  const mine=r.role==='user'&&who(r)==='我'
  const by=mine?'':`<div class="by"><button data-do="details" title="查看发言详情" data-val="${r.id}">${esc(who(r))}</button></div>`
  return `<section class="message">${by}<div class="body ${r.role}" id="m${r.id}" data-mid="${r.id}">${prose(r)}</div></section>`
 }
 return `<div id="paper"><h1>${esc(t.title)}</h1>${t.items.map(message).join('')}
 <svg id="drawing" xmlns="http://www.w3.org/2000/svg" aria-label="原文笔迹"></svg></div>
 <div class="paging row">${index?btn('turn','← 前一问',rounds[index-1].id):btn('left','目录')}${doc.notes.some(n=>n.carry)?btn('handoff','下一轮讨论 ↗'):''}${rounds[index+1]?btn('turn','后一问 →',rounds[index+1].id):btn('append','续写 →')}</div>`
}
