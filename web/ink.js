'use strict'
let tool='select',penColor='rust',penWidth=2,inkPage=null,drag=null
const svgNS='http://www.w3.org/2000/svg'
const inkHints={select:'选中文字，划重点或写批注。',circle:'在原文上拖出一个圈，松开后自动保存。',pen:'直接在原文上书写。按 Esc 回到选词。',erase:'点选或划过要擦除的笔迹。'}
function updateTools(){
 document.body.dataset.tool=tool
 document.querySelectorAll('[data-do="tool"],[data-do="color"]').forEach(el=>{
  const on=el.dataset.val===(el.dataset.do==='tool'?tool:penColor)
  el.setAttribute('aria-pressed',String(on));el.classList.toggle('active',on)
 })
 for(const step of ['undo','redo']){
  const b=document.querySelector(`[data-do="${step}"]`)
  if(b)b.disabled=!inkPage?.[step].length
 }
 if($('tip'))$('tip').textContent=inkHints[tool]
}
function setTool(next){
 if(drag)return
 tool=next
 getSelection()?.removeAllRanges()
 $('tools').hidden=true
 updateTools()
}
function svgNode(tag,attrs){
 const el=document.createElementNS(svgNS,tag)
 for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v))
 return el
}
function makePath(s){
 return svgNode(s.type==='circle'?'ellipse':'path',{
  'data-stroke':s.id,'class':s.color,'stroke-width':s.width,fill:'none',
  'stroke-linejoin':'round','stroke-linecap':'round','vector-effect':'non-scaling-stroke'
 })
}
function shape(el,kind,points){
 if(kind==='circle'){
  const [x,y,u,v]=points
  el.setAttribute('cx',(x+u)/2);el.setAttribute('cy',(y+v)/2)
  el.setAttribute('rx',Math.max(1,Math.abs(x-u)/2));el.setAttribute('ry',Math.max(1,Math.abs(y-v)/2))
 }else{
  el.setAttribute('d','M'+points.join(' ')+(points.length===2?'l.1 .1':''))
 }
}
function textPoint(span,index){
 const node=span.querySelector('mark')?.firstChild||span.firstChild
 if(!node||node.nodeType!==3)return
 const range=document.createRange()
 range.setStart(node,index);range.setEnd(node,index+1)
 const rect=range.getBoundingClientRect()
 return {x:rect.left+rect.width/2,y:rect.top+rect.height/2}
}
// Store a nearby character, then anchor the same path after the column reflows.
function nearest(svg,s){
 const box=svg.getBoundingClientRect()
 let xMin=Infinity,xMax=-Infinity,yMin=Infinity,yMax=-Infinity
 for(let i=0;i<s.points.length;i+=2){
  const x=s.points[i],y=s.points[i+1]
  xMin=Math.min(xMin,x);xMax=Math.max(xMax,x);yMin=Math.min(yMin,y);yMax=Math.max(yMax,y)
 }
 const x=(xMin+xMax)/2+box.left,y=(yMin+yMax)/2+box.top
 let best=Infinity,anchor
 for(const el of $('paper').querySelectorAll('[data-at]')){
  const r=el.getBoundingClientRect()
  if(r.top>y+60||r.bottom<y-60||r.left>x+140||r.right<x-140)continue
  const n=el.textContent.length
  // Skip distant lines in a very long unbroken paragraph.
  let low=0,high=n
  if(n>250){
   while(low<high){
    const i=(low+high)>>1
    if(textPoint(el,i).y<y-48)low=i+1
    else high=i
   }
  }
  for(let i=low;i<n;i++){
   const p=textPoint(el,i)
   if(!p)continue
   if(p.y>y+60)break
   const dist=Math.hypot(x-p.x,y-p.y)
   if(dist<best){
    anchor={mid:el.closest('.body').dataset.mid,offset:Number(el.dataset.at)+i,x:p.x-box.left,y:p.y-box.top}
    best=dist
   }
  }
 }
 return best<115?anchor:{mid:'',offset:0,x:x-box.left,y:y-box.top}
}
// A circle that spans several new lines is split into one oval per line.
function reflowCircle(p,s,el,box){
 const [start,end]=s.bounds,lines=[]
 for(const span of $('m'+s.mid).querySelectorAll('[data-at]')){
  const at=Number(span.dataset.at),node=span.querySelector('mark')?.firstChild||span.firstChild
  if(at>=end||!node||at+node.length<=start)continue
  const range=document.createRange()
  range.setStart(node,Math.max(0,start-at));range.setEnd(node,Math.min(node.length,end-at))
  for(const r of range.getClientRects()){
   if(!r.width)continue
   const line=lines.at(-1)
   if(line&&Math.abs(r.top-line.top)<5)line.right=Math.max(line.right,r.right)
   else lines.push({top:r.top,left:r.left,right:r.right,bottom:r.bottom})
  }
 }
 if(!lines.length)return false
 const d=lines.map(line=>{
  const x=(line.left+line.right)/2-box.left,y=(line.top+line.bottom)/2-box.top
  const rx=(line.right-line.left)/2+6,ry=(line.bottom-line.top)/2+6
  return 'M'+(x-rx)+' '+y+'a'+rx+' '+ry+' 0 1 0 '+(rx*2)+' 0a'+rx+' '+ry+' 0 1 0 '+(-rx*2)+' 0'
 }).join(' ')
 if(el.tagName!=='path'){
  const path=makePath({...s,type:'pen'})
  el.replaceWith(path);el=path
 }
 el.setAttribute('d',d)
 return true
}
function place(p,s,el){
 const box=p.svg.getBoundingClientRect()
 if(s.bounds&&Math.abs(s.w-box.width)>1&&reflowCircle(p,s,el,box))return
 if(s.type==='circle'&&el.tagName==='path'){
  const restored=makePath(s)
  shape(restored,s.type,s.points)
  el.replaceWith(restored);el=restored
 }
 let x=s.x*box.width/s.w,y=s.y
 if(s.mid){
  const span=Array.from($('m'+s.mid)?.querySelectorAll('[data-at]')||[]).find(el=>{
   const at=Number(el.dataset.at)
   return at<=s.offset&&s.offset<at+el.textContent.length
  })
  if(span){
   const pt=textPoint(span,s.offset-Number(span.dataset.at))
   if(pt){x=pt.x-box.left;y=pt.y-box.top}
  }
 }
 const scale=Math.min(1,box.width/s.w)
 el.setAttribute('transform',`translate(${x} ${y}) scale(${scale}) translate(${-s.x} ${-s.y})`)
}
function drawSaved(p,s){
 const el=makePath(s)
 shape(el,s.type,s.points);p.svg.append(el);place(p,s,el)
}
function syncInk(p,op,s){
 p.queue=p.queue.then(async()=>{
  try{
   await api('/ink',{book:p.book,page:p.page,op,id:s.id,path:s})
   p.failed.delete(s.id)
  }catch(e){
   p.failed.set(s.id,{op,s})
   toast('笔迹未保存，点「重试保存」')
  }finally{
   p.pending--;inkPending--
   if(inkPage===p)inkStatus(p)
  }
 })
 p.pending++;inkPending++;inkStatus(p)
}
let inkPending=0
function inkStatus(p){
 if($('inkNote')&&p===inkPage)$('inkNote').hidden=!lastCircle()
 const el=$('inkStatus')
 if(el&&inkPage===p){
  el.textContent=p.failed.size?'重试保存':p.pending?'保存中…':p.strokes.size?`${p.strokes.size} 笔`:''
  el.dataset.do=p.failed.size?'retryInk':''
 }
}
function applyStroke(p,s,op,track=true){
 if(op==='draw'){
  if(p.strokes.has(s.id))return
  p.strokes.set(s.id,s)
  drawSaved(p,s)
 }else{
  if(!p.strokes.delete(s.id))return
  p.svg.querySelector(`[data-stroke="${s.id}"]`)?.remove()
 }
 if(track){p.undo.push({op,s});p.redo=[]}
 syncInk(p,op,s);updateTools()
}
function inkStep(step){
 const p=inkPage
 if(!p||drag||!p[step].length)return
 const entry=p[step].pop(),undo=step==='undo'
 p[undo?'redo':'undo'].push(entry)
 applyStroke(p,entry.s,undo?(entry.op==='draw'?'erase':'draw'):entry.op,false)
}
function pointer(p,e){
 const b=p.svg.getBoundingClientRect()
 return [Math.round((e.clientX-b.left)*10)/10,Math.round((e.clientY-b.top)*10)/10]
}
function eraseAt(p,e){
 const target=document.elementsFromPoint(e.clientX,e.clientY).find(x=>x.dataset.stroke)
 if(target&&p.strokes.has(target.dataset.stroke))applyStroke(p,p.strokes.get(target.dataset.stroke),'erase')
}
function beginStroke(e){
 const p=inkPage
 if(!p?.loaded||tool==='select'||drag||e.button!==0||!e.isPrimary)return
 e.preventDefault()
 p.svg.setPointerCapture(e.pointerId)
 drag={pointer:e.pointerId}
 if(tool==='erase'){eraseAt(p,e);return}
 const xy=pointer(p,e)
 const s={id:crypto.randomUUID().replaceAll('-',''),type:tool,color:penColor,width:penWidth,
  w:p.svg.getBoundingClientRect().width,points:tool==='circle'?[...xy,...xy]:xy}
 const el=makePath(s)
 drag.s=s;drag.el=el
 shape(el,tool,s.points);p.svg.append(el)
}
function moveStroke(e){
 if(!drag||drag.pointer!==e.pointerId)return
 if(!drag.s){eraseAt(inkPage,e);return}
 const [x,y]=pointer(inkPage,e),a=drag.s.points
 if(drag.s.type==='circle'){a[2]=x;a[3]=y}
 else if(Math.hypot(x-a.at(-2),y-a.at(-1))>.65&&a.length<24000)a.push(x,y)
 shape(drag.el,drag.s.type,a)
}
function endStroke(e){
 if(!drag||drag.pointer!==e.pointerId)return
 if(e.type==='pointerup')moveStroke(e)
 const {s,el}=drag
 drag=null
 if(!s)return
 el.remove()
 if(e.type!=='pointerup')return
 if(s.type==='circle'&&Math.abs(s.points[2]-s.points[0])+Math.abs(s.points[3]-s.points[1])<6)return
 Object.assign(s,nearest(inkPage.svg,s))
 if(s.type==='circle'&&s.mid){
  const [x,y,u,v]=s.points,b=inkPage.svg.getBoundingClientRect()
  s.bounds=insideCircle(s,new DOMRect(b.left+Math.min(x,u),b.top+Math.min(y,v),Math.abs(u-x),Math.abs(v-y)))
 }
 applyStroke(inkPage,s,'draw')
}
function bindInk(){
 const svg=$('drawing')
 const prior=inkPage
 prior?.observer?.disconnect()
 drag=null
 inkPage=null
 if(!svg)return
 const page=current,book=doc.id
 const reusable=prior?.book===book&&prior.page===page&&prior.loaded
 const p=inkPage=reusable?prior:{book,page,strokes:new Map(),undo:[],redo:[],queue:Promise.resolve(),pending:0,failed:new Map()}
 p.svg=svg
 p.observer=new ResizeObserver(()=>{
  if(p!==inkPage)return
  for(const el of p.svg.querySelectorAll('[data-stroke]')){
   const s=p.strokes.get(el.dataset.stroke)
   if(s)place(p,s,el)
  }
 })
 p.observer.observe($('paper'))
 svg.onpointerdown=beginStroke
 svg.onpointermove=moveStroke
 svg.onpointerup=svg.onpointercancel=svg.onlostpointercapture=endStroke
 if(reusable){
  for(const s of p.strokes.values())drawSaved(p,s)
  inkStatus(p);return
 }
 api('/ink/'+book+'/'+page).then(strokes=>{
  if(p!==inkPage)return
  for(const s of strokes){p.strokes.set(s.id,s);drawSaved(p,s)}
  p.loaded=true
  inkStatus(p)
 }).catch(()=>{if(p===inkPage)toast('笔迹加载失败，请刷新页面')})
}
function lastCircle(){
 return inkPage&&[...inkPage.strokes.values()].reverse().find(s=>s.type==='circle'&&s.mid)
}
function annotateCircle(){
 const s=lastCircle()
 if(!s)return
 const el=inkPage.svg.querySelector(`[data-stroke="${s.id}"]`)
 const bounds=s.bounds||insideCircle(s,el.getBoundingClientRect())
 if(!bounds){toast('圈内没有可定位的文字，试试选词批注。');return}
 const [start,end]=bounds
 setTool('select');showDrawer()
 noteEditor({mid:s.mid,start,end,quote:original(s.mid).text.slice(start,end),kind:'想法'})
}
function insideCircle(s,rect){
 const body=$('m'+s.mid),rx=rect.width/2,ry=rect.height/2
 if(!rx||!ry)return
 let start=Infinity,end=0
 for(const span of body.querySelectorAll('[data-at]')){
  const b=span.getBoundingClientRect()
  if(b.bottom<rect.top||b.top>rect.bottom||b.left>rect.right||b.right<rect.left)continue
  const text=span.textContent
  for(let i=0;i<text.length;i++){
   const point=textPoint(span,i)
   if(!point)continue
   const dx=(point.x-rect.left-rx)/rx,dy=(point.y-rect.top-ry)/ry
   if(dx*dx+dy*dy<=1){
    const at=Number(span.dataset.at)+i
    start=Math.min(start,at);end=Math.max(end,at+1)
   }
  }
 }
 if(!end)return
 const raw=original(s.mid).text
 if(/[\uDC00-\uDFFF]/.test(raw[start]))start--
 if(/[\uD800-\uDBFF]/.test(raw[end-1]))end++
 return [start,end]
}
