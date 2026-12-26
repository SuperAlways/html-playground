import {manifest} from './protocol.js'
import {identify} from './installer.js'

function project(input){
  const {title,kind,reward}=input
  if(!['inn','stars'].includes(kind)||typeof title!=='string'||!title.trim()||title.length>48||
    !Number.isInteger(reward)||reward<1||reward>50)throw Error('请选择模板，填写 1 至 48 字标题和 1 至 50 的整数奖励')
  return {title:title.trim(),kind,reward}
}
function template(input){
  const {title,kind,reward}=project(input)
  const inn=kind==='inn'
  const label=inn?'铜钱':'星星'
  const event=inn?'安排下一位客人包场':'安排下一次流星雨'
  const key=inn?'banquet':'meteor'
  const safe=title.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
  const content=`<!doctype html>
<html lang="zh"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${safe}</title>
<style>
body{background:radial-gradient(ellipse at top,${inn?'#874436,#2e1722':'#3547a2,#101c39'});color:white;text-align:center;min-height:100svh;display:grid;place-items:center;margin:0;font-family:system-ui}
main{max-width:90vw;overflow-wrap:anywhere}button{background:#ffde99;color:#331c0c;padding:16px 32px;border:0;border-radius:16px;font-size:20px;cursor:pointer}
i{font:64px serif;color:#ffde99}p{font-size:20px}small{display:block;margin:20px 0}
</style>
<main><i>${inn?'茶':'✧'}</i><h1>${safe}</h1>
<button disabled>${inn?'开门迎客':'点亮星星'}</button><p></p><small></small></main>
<script>
const reward=${reward}
const button=document.querySelector('button')
const local='opengame-${kind}-'+document.title
let state
function show(){
document.querySelector('p').textContent='${inn?'账房结余 ':'已收集 '}'+(state.score||0)+' ${inn?'枚铜钱':'颗星'}'
document.querySelector('small').textContent=state.${key}?'${inn?'贵客已订下明天的酒席':'流星雨即将到来'}':state.note||'${inn?'在渡口开一家小客栈':'今夜，第一颗星在哪里？'}'
}
function start(data){
state=data||{score:0}
show()
button.disabled=false
}
if(window.OpenGame)OpenGame.ready.then(({state})=>start(state))
else start(JSON.parse(localStorage.getItem(local)||'null'))
button.onclick=()=>{
const special=!!state.${key}
state.score=(state.score||0)+reward*(special?5:1)
state.note=special?'${inn?'客满，众人举杯到天明':'星光如雨，划过屋顶'} · 五倍收益':'${inn?'又一盏灯亮了':'夜空亮了一点'}'
state.${key}=false
if(window.OpenGame)OpenGame.save(state)
else localStorage.setItem(local,JSON.stringify(state))
show()
}
</script></html>`
  const docs={
    'index.html':content,
    'creation.md':`# ${title}\n入口 index.html。奖励常量 reward。保留 score 与 ${key}，不得抹去未识别的旧档字段。`,
    'skills/balance.md':'先算普通和特殊两次操作的收益。特殊事件只触发一次，后续操作恢复正常。验收时重开作品核对。',
    'assets.md':'文字和 CSS 绘制，无外部资源。修改入口样式后测试横屏和竖屏。',
    'checks.md':`普通操作增加 ${reward}，导演安排后下一次增加 ${5*reward}。检查重开读档与回退。`,
    'world.md':inn?'渡口的夜晚，掌柜靠迎客积攒铜钱。客人有时会预订整间客栈。':'一名观星者在屋顶点亮星辰。流星雨偶尔经过。',
    'director.md':`${event}。${key} 为 true 时不可重复安排。玩家亲自点击后消费事件，奖励是平时的五倍。`
  }
  return {files:Object.fromEntries(Object.entries(docs).map(([name,t])=>[name,new Blob([t])])),
    info:{protocolVersion:'0.1',id:kind+'-'+crypto.randomUUID(),title,version:'1.0.0',entry:'index.html',
      release:{id:'r1',notes:'首个可玩版本'},save:{mode:'managed',schemaVersion:1},network:'offline',
      creation:{guide:'creation.md',skills:['skills/balance.md'],assets:'assets.md',checks:'checks.md'},
      world:{index:'world.md'},modifiers:[{key:'score',label,min:0,max:1000000}],
      director:{guide:'director.md',events:[{id:key,label:event,key,value:true}]}}}
}
function guidePaths(g,kind){
  const c=g.creation
  return [...new Set([g.world?.index,...(kind==='director'?[g.director?.guide]:
    [c?.guide,...(c?.skills||[]),c?.assets,c?.checks])].filter(Boolean))]
}
function publication(g){
  if(g.lastPublication)return g.lastPublication
  const {release,version,family,save}=g
  return {release,version,family,save}
}
const editorText=text=>text.replace(/\r\n?/g,'\n')
function change(text,{find,replace}){
  if(typeof find!=='string'||!find||typeof replace!=='string'||find===replace||replace.length>6000||
     text.indexOf(find)<0||text.indexOf(find)!==text.lastIndexOf(find))throw Error('需要唯一匹配原文的一段修改')
  return text.replace(find,()=>replace)
}
async function reissue(pkg,version,notes,action,prior=pkg){
  if(!pkg.protocolVersion||!version.trim()||version===prior.version||!notes.trim()||
    !['direct','restart','unknown'].includes(action)||prior.family!==pkg.family)throw Error('请核对版本、来源和更新说明')
  const save={...pkg.save,compatibility:undefined}
  if(save.mode!=='none'&&action!=='unknown'&&prior.save?.mode===save.mode){
    save.compatibility=[{fromRelease:prior.release.id,fromSchema:prior.save.schemaVersion,action}]
  }
  const release={id:crypto.randomUUID(),previous:prior.release.id,notes}
  return identify({...manifest(pkg),version:version.trim(),save,release},pkg.source)
}

export { publication, editorText, template, project, guidePaths, change, reissue }
