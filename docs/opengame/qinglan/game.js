import {initial,play} from './core.js'

const host=window.OpenGame
const key='qinglan-solo-1'
const init=host?await host.ready:JSON.parse(localStorage.getItem(key)||'{}')
const $=s=>document.querySelector(s)
let state=init.state||initial(),boost=init.boost||0,busy=false
const images=new Map()
const read=async path=>{
  const response=await fetch(window.offlineAssets?.[path]||path)
  if(!response.ok)throw Error(path)
  return response
}
function button(label,act){
  const b=document.createElement('button')
  b.textContent=label
  b.onclick=()=>step(act)
  $('nav').append(b)
}
let rules
async function step(act){
  if(busy)return
  busy=true
  host?.loading?.(true)
  const pending=setTimeout(()=>{$('#notice').textContent='正在读取场景…'},250)
  $('#fail').textContent=''
  try{
    rules??=await (await read('maps/gate.json')).json()
    const next=act?play(state,act,rules,boost):state
    const {place,month,count,training,likes,round,hp}=next
    const scene=place==='lantern'?'lantern':['town','cave'].includes(place)?'harbor':'fight'
    const cave=place==='cave'?await (await read('maps/cave.json')).json():null
    if(!images.has(scene)){
      const image=await (await read(`art/${scene}.png`)).blob()
      images.set(scene,URL.createObjectURL(image))
    }
    const power=place==='gate'?boost:0
    if(host)await host.save(next,power)
    else localStorage.setItem(key,JSON.stringify({state:next,boost:power}))
    state=next
    boost=power
    const currentUrl=images.get(scene)
    $('main').style.setProperty('--bg',`url("${currentUrl}")`)
    $('#time').textContent=`${month} 月 · 第 ${count} 步 · ${init.version||'1.0'}`
    $('#stats').textContent=`攻击 ${boost||20+5*training}${boost?'（本场辅助）':''}　沈青禾 ${likes.qinghe}　林舟 ${likes.lin}`
    const [title,content]={
      town:['渡口春深',next.partner?'沈青禾在桥上等你。':next.invite?'四月灯会，记得去赴约。':'山门前的石虎只给你三剑。可以先在渡口练剑。'],
      gate:[rules.title,`石虎 · 余血 ${hp}　还可出剑 ${3-round} 次`],
      lost:['试剑未成','在渡口练剑四次，下一次便有胜算。'],
      summit:['云开见山','你已通过山门。石阶尽头，竹影下还有一条小径。'],
      lantern:['灯河之约','“你要是有话，现在可以说了。”青禾把灯轻轻放入水中。'],
      cave:[cave?.title,cave?.text]
    }[place]
    $('h1').textContent=title
    $('#story').textContent=content
    $('#notice').textContent=next.notice
    $('progress').style.display=place==='gate'?'block':'none'
    $('progress').value=hp
    $('nav').replaceChildren()
    if(place==='town'){
      button('上山试剑','gate')
      if(training<4)button('练剑 +5','train')
      button(next.invite?'下月赴约':'进入下月','month')
    }
    if(place==='gate'){
      button('出剑','hit')
      for(const r of rules.routes)button(r.label,r.id)
    }
    if(place==='lost')button('重新挑战','gate')
    if(place==='lantern'){button('向她表白','confess');button('一起放河灯','walk')}
    if(next.passed&&['town','summit'].includes(place))button('探索幽篁洞','cave')
    if(!['town','lantern'].includes(place))button('回村','town')
  }catch(e){
    $('#notice').textContent=state.notice||''
    $('#fail').textContent=`未能继续，已保留进度。${e.message}`
    if(!$('nav button'))button('重新加载',null)
  }finally{clearTimeout(pending);busy=false;host?.loading?.(false)}
}
document.addEventListener('keydown',e=>{if(e.key==='j'&&!e.repeat)$('nav button')?.click()})
await step()
