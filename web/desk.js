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
 const right=desktopRight.matches?localStorage.folioRight!=='off':drawer==='right'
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
  if(topics&&!key)for(const name of names)if(!groups.get(name).some(t=>t.id===current))folded.add(name)
 }
 $('total').textContent=(key?`${count} / `:'')+rounds.length+' 轮'
 document.querySelectorAll('[data-do=mode]').forEach(b=>{
  b.classList.toggle('active',b.dataset.val===mode)
  b.setAttribute('aria-pressed',String(b.dataset.val===mode))
 })
 const order=document.querySelector('[data-do=reverse]')
 order.textContent=desc?'倒序 ↓':'正序 ↑'
 order.title=desc?'改为最早在前':'改为最新在前'
 list.innerHTML=names.map(k=>{
  const items=groups.get(k)
  if(desc)items.reverse()
  const here=items.some(t=>t.id===current)
  if(focus&&here)folded.delete(k)
  return `<details ${folded.has(k)?'':'open'}><summary><b>${esc(k)}</b><small>${items.length}</small></summary>`+
   items.map(t=>`<button type="button" class="${t.id===current?'active':''}" aria-current="${t.id===current}" data-do="turn" data-val="${t.id}"><span>${mode==='order'?t.number+' · ':''}${esc(t.title)}</span><time>${dateOf(t).slice(mode==='time'?11:5)}</time></button>`).join('')+'</details>'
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
 $('find').oninput=()=>toc()
 $('find').onkeydown=e=>{if(e.key==='Enter')$('toc').querySelector('button')?.click()}
 document.addEventListener('keydown',e=>{
  if($('panel').open||!doc)return
  if(e.key==='Escape'){showDrawer();setTool('select');$('tools').hidden=true;return}
  if(e.target.matches('textarea,input,select'))return
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&view==='read'){
   e.preventDefault();inkStep(e.shiftKey?'redo':'undo')
  }
 })
}
function setupDesk(t,index){
 if(directoryBook!==doc.id){
  directoryBook=doc.id;$('find').value='';visibleRound='';drawer=''
 }
 if(visibleRound!==current||view!=='read')tool='select'
 const nav=[['read','研讨原文'],['notes','我的批注'],['write','共写稿']]
 document.body.classList.add('desk')
 document.body.dataset.view=view
 $('name').textContent=doc.title
 $('name').title=doc.title+' · 重命名'
 $('nav').innerHTML=nav.map(([v,text])=>`<button data-do="view" data-val="${v}" class="${view===v?'active':''}">${text}${v==='notes'?`<small>${doc.notes.length}</small>`:''}</button>`).join('')
 const gutter=side=>`<button class="gutter" data-do="${side}">${icon(side)}<span>${side==='left'?'目录':'工具'}</span></button>`
 const navButton=delta=>`<button class="arr" data-do="turn" title="${delta<0?'前一问':'后一问'}" data-val="${rounds[index+delta]?.id||''}" ${rounds[index+delta]?'':'disabled'}>${delta<0?'←':'→'}</button>`
 $('heading').innerHTML=`<div>${gutter('left')}${t&&view==='read'?`<div class="counter">${navButton(-1)}<span>${index+1} / ${rounds.length}</span>${navButton(1)}</div>`:''}</div>
 <div>${view==='read'&&t?btn('tool','完成','select','done')+btn('turn','最新',rounds.at(-1).id,'latest')+btn('tool','◯ 圈选','circle','quick')+btn('whole','＋ 批注',t.first.id,'quick'):''}
 ${btn('append','＋ 续写','','accent')}${btn('more','···','','more')}${gutter('right')}</div>`
 drawerState()
 toc(visibleRound!==current)
 visibleRound=current
}
function renderMargin(notes){
 const lines=Array.from(document.querySelectorAll('#paper .body strong')).filter(s=>s.textContent.length>7).slice(0,3)
 const heading=(title,other='')=>`<div class="marginTitle"><h3>${title}</h3><small>${other}</small></div>`
 const tools=[['select','选词'],['circle','圈选'],['pen','画笔'],['erase','橡皮']]
 const palette=[['rust','朱砂'],['leaf','松绿'],['blue','黛蓝'],['ink','墨色']]
 const controls=heading('常用工具','<button id="inkStatus" aria-live="polite"></button>')+`<div id="brush">
 <div class="toolset">${tools.map(([k,n])=>`<button data-do="tool" data-val="${k}">${icon(k)}${n}</button>`).join('')}</div>
 <div class="inkline">${palette.map(([k,n])=>`<button data-do="color" data-val="${k}" aria-label="${n}" title="${n}" class="${k}"></button>`).join('')}
 <select id="weight" aria-label="笔宽"><option value="2">细</option><option value="4">中</option><option value="7">粗</option></select>
 <button data-do="undo" title="撤销" aria-label="撤销">${icon('undo')}</button><button data-do="redo" title="重做" aria-label="重做">${icon('redo')}</button></div>
 <div id="tip" class="dim"></div><button id="inkNote" class="accent" hidden data-do="inkNote">给圈内文字写批注</button></div>`
 const sample=lines.length?heading('值得重读')+lines.map((line,i)=>{
  line.id='again'+i
  return btn('again',line.textContent,i,'reread')
 }).join(''):''
 const blank=`<p class="dim">选中原文，留下你的判断。</p><div class="legend">${kinds.map((k,i)=>`<span class="key${i}">${k}</span>`).join('')}</div>`
 $('margin').innerHTML=(view==='read'&&active()?controls:'')+
   (view==='notes'?heading('下一轮讨论')+`<p class="dim">已带入 ${doc.notes.filter(n=>n.carry).length} 条批注。核对原句和回复后，再复制给 AI。</p>${btn('handoff','查看摘录 ↗','','accent')}`:
   heading(view==='write'?'可引用的批注':'页边批注',notes.length+' 条')+(notes.length?notes.map(card).join(''):blank)+sample)+
   `<div class="sideEnd">${btn('download','导出文字记录 ↗','all')}${btn('help','使用说明')}</div>`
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
 const message=r=>`<section class="message"><div class="by"><b class="avatar ${r.role}">${esc(r.role==='assistant'?'AI':Array.from(who(r))[0])}</b><b>${esc(who(r))}</b><time>${pretty(r.time).slice(11)}</time>${btn('whole','整条批注',r.id)}</div>
 <div class="body ${r.role}" id="m${r.id}" data-mid="${r.id}">${prose(r)}</div></section>`
 return `<div id="paper"><div class="meta"><button data-do="label" title="修改标题和主题">${dateOf(t).slice(0,10).replaceAll('-',' . ')}　/　${esc(t.topic)}</button>${btn('label','编辑标题与主题')}</div>
 <h1>${esc(t.title)}</h1>${t.items.map(message).join('')}
 <svg id="drawing" xmlns="http://www.w3.org/2000/svg" aria-label="原文笔迹"></svg></div>
 <div class="paging row">${index?btn('turn','← 前一问',rounds[index-1].id):btn('left','目录')}${btn('append','＋ 续写')}${rounds[index+1]?btn('turn','后一问 →',rounds[index+1].id):btn('append','继续讨论 →')}</div>`
}
