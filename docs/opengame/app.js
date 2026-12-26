import {activateGame,library as db, save, bytes, missing, ready, loader, resume, pause, jobs, issues, urlPackage, unpack, session, add, fork, bundle, clean} from './library.js'
import {uid,record,restore,ticket,newSession,update} from './session.js'
import {mount,asUrl,mime} from './player.js'
import {initial,applyAction,proposal,verifyRules} from './qinglan/core.js'
import {I} from './icons.js'
import {versionUI,listGames} from './versions.js'
import {digest} from './installer.js'
import {manifest} from './protocol.js'
import {studioUI} from './studio-ui.js'
import {inspectLayout,adaptLayout} from './mobile.js'


const $=sel=>document.querySelector(sel)
const esc=value=>String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]))
const size=n=>n>1048576?`${(n/1048576).toFixed(1)} MB`:`${Math.ceil(n/1024)} KB`
const date=n=>new Date(n).toLocaleString('zh-CN',{hour12:false})
const icon=(name,n)=>name?I(name,n):''
const btn=(label,act,cls='',name='',id='')=>`<button class="${cls}" data-a="${act}" data-id="${esc(id)}" aria-label="${esc(label||({plus:'导入游戏',close:'关闭',search:'搜索',upArrow:'发送'}[name]))}">${icon(name)}${esc(label)}</button>`
const game=id=>db.games.find(g=>g.id===id)
const current=()=>game(db.current)||db.games.find(g=>ready(g))
const demo=new URL('qinglan/opengame.json',location.href).href
const adapted=g=>g?.key==='qinglan'&&g.rules==='maps/gate.json'
const place=s=>({town:'青石镇',gate:'山门试剑',lost:'试剑未成',summit:'云开见山',cave:'幽篁洞',lantern:'灯河之约'}[s?.place]||'渡口春深')
const subtitle=g=>`${g.edition&&!g.protocolVersion&&!g.base?'第 '+g.edition+' 版 · ':''}${esc(g.version)} · ${g.id.slice(0,6)}`
const meta=g=>adapted(g)?`${place(session(g).state)} · ${esc(session(g).state?.month||3)} 月`:'本机游戏'
const status=g=>g.format==='html'?'<span class="badge">已缓存静态文件</span>':g.link||missing(g).length?'<span class="badge partial">未下载完全</span>':'<span class="badge">已下载完全</span>'
const modal=$('dialog')
const covers=new Map(),stories=new Map()
const contentId=g=>digest(JSON.stringify(manifest(g)))
const source=g=>g.source.startsWith('local/')?'本机导入':new URL(g.source).hostname
const cover=g=>covers.get(g?.id)||(g?.source===demo||!g?'art/harbor.jpg':'art/icon.png')
const story=g=>stories.get(g?.id)
const counts=g=>({n:story(g)?.chapters.length??(!g?6:0),f:story(g)?.episodes.length??(!g?3:0)})
let view='home',dispose,playing,noticeTimer,onlineAgent=false,thread='',background=false
function notify(msg){
  if(modal.open){
    $('#warning').textContent=msg
    $('#warning').scrollIntoView({block:'nearest'})
  }else{
    const toast=$('#toast')
    toast.textContent=msg
    toast.hidden=false
    clearTimeout(noticeTimer)
    noticeTimer=setTimeout(()=>toast.hidden=true,4300)
  }
}
const guard=fn=>async(...args)=>{
  try{await fn(...args)}
  catch(e){notify(e.name==='QuotaExceededError'?'本机空间不足，请先释放空间':e.message)}
}
function show(title,content,wide=false){
  modal.className=wide?'wide':''
  modal.innerHTML=`<div class="bar"><h2>${esc(title)}</h2>${btn('','close','','close')}</div><div class="stack">${content}<p id="warning" class="error" role="alert"></p></div>`
  $('#toast').hidden=true
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
const brand=`<div class="brand"><img src="art/icon.png" alt=""><div>OpenGame<small class="desktop">基于 DSH 构建</small><small class="mobile">基于 DSH Go 和 DSH 构建</small></div></div>`
const tabs=[['home','首页','game'],['library','游戏库','book'],['studio','创作台','code'],['downloads','下载管理','download'],['history','修改记录','clock'],['settings','设置','settings']]
const nav=(i,phone=false)=>btn(phone&&i===3?'下载':tabs[i][1],tabs[i][0],tabs[i][0]===view?'on':'',tabs[i][2])
const agent=()=>onlineAgent
const studio=studioUI({$,btn,esc,show,guard,agent,call,notify,install,editor,game,detail,createCopy,remember,log,refresh})
const versions=versionUI({start,agent,call,$,show,btn,esc,game,size,date,detail,notify,install,subtitle,render,log})
const unique=()=>[...new Map(db.games.filter(g=>!g.link).map(g=>[g.family,g])).values()]
function projects(){
  const chats=db.chats.filter(t=>game(t.game))
  const link=t=>`<button class="child" data-a="thread" data-id="${t.id}"><span>${esc(t.title)}</span></button>`
  return `<small>项目</small>`+unique().map(g=>`<button data-a="project" data-id="${g.id}">${I('folder')}<span>${esc(g.title)}</span></button>`+
    chats.filter(t=>t.family===g.family).slice(0,3).map(link).join('')).join('')+
    (!db.games.length?btn('导入游戏','import','','plus'):'')+
    '<small>最近对话</small>'+(chats.slice(0,6).map(link).join('')||'<small>发起创作后保存在本机</small>')
}
function grid(games,addMore=true){
  return `<div class="grid">${games.map(g=>{
    const {n,f}=counts(g)
    return `<button class="tile" data-a="detail" data-id="${g.id}"><div><img src="${cover(g)}" alt="">${status(g)}</div>
      <span><b>${esc(g.title)}${db.watch?.[g.family]?.found?' · 有变化':''}</b><small>${subtitle(g)}${n||f?`　小说 ${n} 章 · 影视 ${f} 集`:''}</small></span></button>`
  }).join('')}${addMore?btn('导入游戏','import','add','plus'):''}</div>`
}
const heading=(title,extra='')=>`<div class="heading"><h2>${esc(title)}</h2>${extra}</div>`
function changes(){
  return db.log.map(l=>`<div class="line">${I(l.kind==='world'?'bolt':'layers')}<div class="grow"><b>${esc(l.text)}</b><small>${esc(l.title)} · ${date(l.at)}</small></div>${game(l.id)?btn('查看','detail','soft','',l.id):''}</div>`).join('')||'<p class="muted">采用、放弃和回退记录会显示在这里。</p>'
}
function log(g,text,kind='edit'){
  db.log.unshift({id:g.id,title:`${g.title} · ${g.version}`,text,kind,at:Date.now()})
}
function home(){
  const g=current(),{n,f}=counts(g)
  return `<div class="feature"><section class="hero"><img src="${cover(g)}" alt=""><div class="bar"><span class="row">${I('clock',15)}${g?'最近游玩':'随附试玩'}</span>${g?status(g):'<span class="guest">无需账号</span>'}</div>
    <div><h2>${esc(g?.title||'青岚剑录')}</h2><p>${g?`${meta(g)}　｜　${esc(g.version)}`:'渡口春深　｜　原版 1.0'}</p>
    <div class="row">${btn(g?'继续游戏':'开始试玩','play','primary','play')}${n?btn(`小说 ${n} 章`,'read','','book'):''}${f?btn(`影视 ${f} 集`,'watch','','movie'):''}</div></div></section>
    <section class="studio"><div class="bar"><h2>${I('bolt',21)}创作与辅助</h2>${btn('修改记录','history','muted','clock')}</div>
    <button class="choice" data-a="edit"><b>${I('layers')}游戏二创</b><small class="desktop">新增玩法、改写主线、设计支线</small><small class="mobile">加玩法、写剧情</small></button>
    <button class="choice world" data-a="world"><b>${I('settings')}游玩辅助</b><small>数值修改器 · 剧情导演</small></button>
    <form class="wish">${I('chat',17)}<input id="wish" maxlength="600" placeholder="想在《${esc(g?.title||'青岚剑录')}》里做什么？" required>${btn('','wish','primary','upArrow')}</form></section></div>
    ${heading(`我的游戏　${listGames().length}`,btn('全部','library','muted','right'))}${grid(listGames().slice(0,4))}
    ${heading('继续创作',btn('新建游戏','new','soft','plus'))}${work()}`
}
function work(){
  const d=db.draft
  if(d)return `<div class="line"><img src="${cover(game(d.base))}" alt=""><div class="grow"><b>${esc(d.pkg.title)} · ${esc(d.title)}</b><small>待确认的副本 · ${esc(d.path)}</small></div>${btn('查看副本','preview','soft','code')}</div>`
  const g=current()
  return `<div class="line"><img src="${g?'art/fight.jpg':'art/lantern.jpg'}" alt=""><div class="grow"><b>${esc(g?.title||'青岚剑录')} · ${!g||adapted(g)?'山门支线':'本机工程'}</b><small>${g?'打开游戏二创，原版保持不变':'试着让主角收剑取灯，和平过关'}</small></div>${btn('打开工程','edit','soft','code')}</div>`
}
function downloads(){
  return db.games.map(g=>{
    const left=missing(g),total=bytes(g),done=total-left.reduce((n,f)=>n+f.size,0)
    return `<div class="panel"><div class="bar"><b>${esc(g.title)} · ${subtitle(g)}</b>${status(g)}</div>
      ${g.link?'<p>未识别到资源清单，仅保存链接。</p>':`<progress value="${done}" max="${total||1}"></progress><small>${size(done)} / ${size(total)} · 剩余 ${left.length} 个文件</small>`}
      <p class="error">${esc(issues.get(g.id))}</p><div class="row">${g.remote&&left.length?(jobs.has(g.id)?btn('暂停','pause','soft','pause',g.id):btn('继续下载','resume','soft','download',g.id)):''}
      ${ready(g)?btn('开始游戏','play','primary','play',g.id):''}${btn('详情','detail','','',g.id)}</div></div>`
  }).join('')||'<p>导入游戏后可以在这里管理本机文件。</p>'
}
function render(){
  $('aside').innerHTML=brand+[0,1,2,3,4].map(i=>nav(i)).join('')+`<div class="projects">${projects()}</div>`+nav(5)
  $('footer').innerHTML=[0,1,2,3,5].map(i=>nav(i,true)).join('')
  $('main').innerHTML=`<div class="bar"><h1 class="desktop">${tabs.find(t=>t[0]===view)[1]}</h1><div class="mobile">${brand}</div><div class="row">
    ${btn('项目','projects','mobile project-label soft','folder')}${btn('','search','mobile','search')}${btn('','import','mobile primary','plus')}
    <button class="desktop search" data-a="search">${I('search')}搜索游戏<small>Ctrl K</small></button>${btn('导入游戏','import','desktop primary','plus')}</div></div>
    ${view==='home'?home():heading(tabs.find(t=>t[0]===view)[1])+({
      library:()=>grid(listGames()),downloads:()=>`<div class="stack">${downloads()}</div>`,history:changes,
      studio:()=>work()+heading('项目',btn('新建游戏','new','soft','plus'))+`<div class="stack">${projects()}</div>`,
      settings:()=>`<div class="stack"><div class="panel"><h3>OpenGame · 本机存储</h3><p>游戏包、项目与存档保存在当前浏览器和站点。清除站点数据会移除这些内容。请先导出重要版本与存档。</p><div class="row">${btn('申请持久存储','persist','soft')}${btn('清理未引用文件','clean','soft')}${btn('体验青岚剑录','example','soft')}</div></div>
        <div class="panel"><h3>DSH · ${onlineAgent?'本机接入已开启':'未连接'}</h3><p>${onlineAgent?'仅点选 DSH 后发送愿望、相关游戏规则或人物状态。模型调用可能计费。':'可使用本机编辑器和辅助工具。在 PC 启用 DSH 接入后，可让模型检索并提交方案。'}</p></div>
        <div class="panel"><h3>安装到设备</h3><p>在浏览器菜单中选择安装或添加到主屏幕。确认游戏下载完全，再断网重开。</p><a class="soft" href="https://github.com/SuperAlways/dsh-opengame" rel="noopener noreferrer" target="_blank">源代码与使用说明</a></div></div>`
    }[view]())}`
}


async function prepare(g){
  if(g.cover&&!covers.has(g.id)&&!missing(g).some(f=>f.path===g.cover)){
    const data=await loader(g).need(g.cover)
    if(mime(g.cover).startsWith('image/'))covers.set(g.id,URL.createObjectURL(data.slice(0,data.size,mime(g.cover))))
  }
  if(g.story&&!story(g)&&!missing(g).some(f=>f.path===g.story)){
    try{
      const data=JSON.parse(await (await loader(g).need(g.story)).text())
      if([data.chapters,data.episodes].every(series=>Array.isArray(series)&&series.every(item=>Array.isArray(item)&&item.every(v=>typeof v==='string'))))stories.set(g.id,data)
    }catch{issues.set(g.id,'故事目录无法读取')}
  }
}
async function install(pkg,activate=true){
  if(pkg.remote)await loader(pkg).load('start')
  const g=await add(pkg,activate)
  if(g.remote){
    if(!g.paused)resume(g)
  }
  await save()
  await prepare(g)
  render()
  return g
}
async function selected(id){
  const g=game(id)||current()
  if(g?.link)throw Error('网页链接请在详情中打开')
  if(g&&ready(g))return g
  try{
    notify('正在核对启动文件…')
    return await install(g||await urlPackage(demo))
  }catch(e){
    if(g)issues.set(g.id,e.message)
    render()
    throw e
  }
}
function importBox(){
  show('导入游戏',`<label>粘贴作者的游戏链接<input id="url" type="url" placeholder="https://…/index.html"></label>${btn('读取链接','url','primary','download')}
    <div class="row"><label class="file">选择 HTML 或 ZIP<input id="file" type="file" accept=".htm,.html,.zip"></label>
    <label class="file">选择文件夹<input type="file" id="folder" multiple webkitdirectory></label></div>
    <small>支持公开的 HTML、ZIP 和 OpenGame 清单。只导入可信作品。无法跨域读取时可选择本机文件。</small>
    ${btn('体验青岚剑录','example','soft','game')}`)
  if(document.querySelector('meta[name="og-native"]'))$('#folder').parentElement.hidden=true
  for(const el of ['#file','#folder'])$(el).onchange=guard(async e=>{
    const list=[...e.target.files]
    if(!list.length)return
    notify('正在校验本机文件…')
    detail(await install(await unpack(list)))
  })
}
function detail(g){
  const s=session(g)
  const {n,f}=counts(g)
  show(g.title,`<div class="row">${status(g)}<b>${subtitle(g)}</b></div><small>${esc(source(g))} · ${size(bytes(g))} · ${g.files.length} 个文件</small>
    ${g.link?`<p>作者没有提供可读取的清单，打开后会离开播放器。</p><a class="primary" target="_blank" rel="noopener noreferrer" href="${esc(g.link)}">在浏览器打开</a>`:
    `${ready(g)?`<div class="row">${btn('开始游戏','play','primary','play',g.id)}${btn('游戏二创','edit','soft','layers',g.id)}${btn('游玩辅助','world','soft','bolt',g.id)}
    ${n?btn(`小说 ${n} 章`,'read','','book',g.id):''}${f?btn(`影视 ${f} 集`,'watch','','movie',g.id):''}</div>
    <div class="panel"><b>${meta(g)}</b><small>自动保存 · ${date(s.updated)}</small><div class="row">${btn('存档与回退','saves','soft','clock',g.id)}${btn('设为首页','select','','',g.id)}</div></div>`:''}
    <div class="row">${btn('导出 ZIP','export','soft','download',g.id)}${btn('导出存档','backup','','',g.id)}
    <label class="file">恢复存档<input type="file" id="backup" accept=".json"></label></div>`}
    ${versions.info(g)}
    <div class="row">${btn('下载管理','downloads','','download')}${btn('移出游戏库','remove','danger','',g.id)}</div>`)
  if($('#backup'))$('#backup').onchange=guard(async e=>{
    const file=e.target.files[0]
    if(!file||file.size>1000000)throw Error('存档过大')
    const data=JSON.parse(await file.text())
    if((data.id!==g.id&&data.contentId!==await contentId(g))||!data.save||!data.save.storage||typeof data.save.storage!=='object')throw Error('请导入此版本的存档')
    restore(s,newSession(data.save))
    log(g,'从文件恢复存档','world')
    await save()
    detail(g)
  })
}
function saves(g){
  const s=session(g)
  show('存档与回退',`<p>${esc(g.title)} · ${subtitle(g)}</p><small>回退前自动保留当前进度。每版保留最近 32 个检查点。</small>
    <div class="row">${btn('保存检查点','mark','primary','plus',g.id)}${btn('从头开始','restart','soft','reload',g.id)}</div>
    ${s.history.slice().reverse().map(x=>`<div class="line"><div class="grow"><b>${esc(x.label)}</b><small>${date(x.at)}</small></div>${btn('读档','restore','soft','',g.id+'|'+x.id)}</div>`).join('')}`)
}
async function download(blob,name){
  const native=document.querySelector('meta[name="og-native"]')?.content
  if(native){
    const r=await fetch('/native/save',{method:'POST',headers:{'X-OpenGame':native,'X-Name':encodeURIComponent(name)},body:blob})
    if(!r.ok)throw Error('导出已取消或不可用')
    return
  }
  const a=document.createElement('a')
  a.href=URL.createObjectURL(blob)
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),60000)
}
function leave(){
  dispose?.()
  dispose=null
  playing=null
  $('#screen').hidden=true
  if(document.fullscreenElement)document.exitFullscreen().catch(()=>{})
  render()
}
async function start(g,trial=false,reading=null){
  modal.close()
  dispose?.()
  const previous=db.current,preferred=db.preferred[g.family]
  const s=reading?.copy||session(g)
  const identity=uid()
  playing={g,trial,identity,reading}
  $('#bar').innerHTML=`${btn('退出','exit','','arrow')}<b>${reading?'试读旧档 · ':''}${trial?'试玩副本':esc(g.title)}</b>${reading?'':trial?btn('重试','retry','soft','reload'):`${btn('二创','edit','','layers',g.id)}${btn('辅助','world','','bolt',g.id)}${btn('存档','saves','','clock',g.id)}`}${document.fullscreenEnabled?btn('全屏','full','','full'):''}`
  $('#screen').hidden=false
  $('#frame').textContent='正在打开本机文件…'
  let token=ticket(s)
  try{
    const stop=await mount($('#frame'),g,path=>loader(g).need(path),s,async patch=>{
      if(playing?.identity!==identity)throw Error('本次游玩已结束')
      update(s,token,patch)
      token=ticket(s)
      if(!reading)await save()
    },()=>actions.exit(),notify)
    if(playing?.identity!==identity)stop()
    else {dispose=stop;if(!trial&&!reading){activateGame(g);await save()}}
  }catch(e){
    if(playing?.identity===identity){
      if(!trial&&!reading){db.current=previous;db.preferred[g.family]=preferred}
      leave()
      if(reading)versions.actions.compare(reading.a.id+'|'+g.id)
    }
    throw e
  }
}
async function refresh(g){
  await save()
  if(playing?.g.id===g.id)await start(g)
  else{modal.close();render()}
}
async function media(g,type,index){
  const series=story(g)?.[type]
  if(!series?.length)throw Error('作品尚未附带此内容')
  const key=g.id+type
  const i=index??db.books[key]??0
  const [name,photo,...parts]=series[i]
  const episode=type==='episodes'
  const prefix=episode?'分镜':'章节'
  const art=await asUrl((await loader(g).need(photo)).slice(0,undefined,mime(photo)))
  db.books[key]=i
  await save()
  const step=(text,j)=>btn(text,'media','soft','',`${g.id}|${type}|${j}`)
  const paired=episode?i*2:Math.floor(i/2)
  const peer=episode?'chapters':'episodes'
  show(`${prefix} ${i+1} · ${name}`,`<img src="${art}" alt="" class="still"><div class="story">${parts.map(p=>`<p>${esc(p)}</p>`).join('')}</div>
    <div class="row">${i?step('上一页',i-1):''}${i+1<series.length?step('下一页',i+1):''}
    ${story(g)[peer][paired]?btn(episode?'读小说':'看分镜','media','','',`${g.id}|${peer}|${paired}`):''}
    ${btn('继续游戏','play','primary','play',g.id)}</div>
    <select id="catalog" aria-label="目录">${series.map(([t],j)=>`<option value="${j}" ${i===j?'selected':''}>${j+1} · ${esc(t)}</option>`).join('')}</select>`,true)
  $('#catalog').onchange=guard(e=>media(g,type,Number(e.target.value)))
}
function openChat(g){
  const active=db.chats.find(t=>t.id===thread&&t.game===g.id)
  return active?.items.map(x=>`<div class="panel">${esc(x)}</div>`).join('')||''
}
function remember(g,wish,answer){
  let t=db.chats.find(t=>t.id===thread&&t.game===g.id)
  if(!t){
    t={title:wish.slice(0,24),id:uid(),game:g.id,family:g.family,items:[]}
    thread=t.id
  }
  t.items.push(wish,answer)
  db.chats=[t,...db.chats.filter(c=>c.id!==t.id)]
}
const modelInput=wish=>`<textarea id="prompt" placeholder="描述你想要的变化" maxlength="600">${esc(wish)}</textarea>${onlineAgent?btn('交给 DSH 检索并试改','ask','primary','chat'):'<small>未连接 DSH。可直接使用下方工具，或在本机开启模型后再发送。</small>'}`
let context
function edit(g,wish=''){
  if(db.draft)return preview()
  context={g,kind:'edit',wish,token:ticket(session(g))}
  show('游戏二创',`<p>${esc(g.title)} · ${subtitle(g)}　修改副本，试玩后再决定是否保留。</p>
    ${openChat(g)}${adapted(g)?`${modelInput(wish)}
    <div class="panel stack"><h3>新增山门过关路线</h3><label>选项<input id="label" maxlength="16" value="收剑取灯"></label>
    <label>过关结果<textarea id="result" maxlength="240">你收剑拾起纸灯。赤霄让开石阶，山门缓缓开启。</textarea></label>
    ${btn('生成试玩副本','branch','primary','layers')}</div>`:'<small>此作品可通过文件编辑器二创。请确认你有权修改。</small>'}
    ${studio.controls(g)}${btn('手机适配','mobileEdit','soft','phone',g.id)}${btn('编辑工程文件','code','soft','code',g.id)}`)
}
async function mobileEdit(g){
  const raw=await (await loader(g).need(g.entry)).text()
  const stats=inspectLayout(raw)
  const wish=$('#prompt')?.value||'把游戏调整到手机上容易点击，旋转后也能继续操作。'
  context={g,kind:'mobile',raw,stats,token:ticket(session(g))}
  show('手机适配',`<div class="panel"><b>${esc(g.title)} · ${esc(g.entry)}</b>
    <p>${({device:'已使用设备宽度',fixed:'检测到固定视口',missing:'缺少视口声明'})[stats.viewport]} · ${stats.buttons} 个按钮${stats.canvas?' · 包含画布':''}</p>
    <small>只在副本调整入口布局。自绘按钮和坐标换算需要在试玩中手动核对。</small></div>
    <label>页面类型<select id="layout"><option value="flow">内容重排 · 菜单和文字冒险</option><option value="fit">画布适配 · 实时战斗</option></select></label>
    <label>最小触控边长<select id="target"><option value="40">40 px · 紧凑</option><option value="44" selected>44 px · 标准</option><option value="48">48 px · 宽松</option></select></label>
    ${btn('生成手机副本','adapt','primary','phone')}
    ${onlineAgent?`<small>DSH 只接收你的描述与布局特征。</small>${modelInput(wish)}`:''}`)
  $('#layout').value=stats.canvas?'fit':'flow'
}
async function mobileCopy(plan,wish){
  const {g,raw,token}=context
  if(ticket(session(g))!==token)throw Error('进度已改变，请重新打开手机适配')
  const title=wish||'手机适配 · '+(plan.mode==='fit'?'画布适配':'内容重排')
  return createCopy(g,g.entry,adaptLayout(raw,plan),title,`触控目标 ${plan.target} px。请切换横竖屏，试点按钮和弹窗。`)
}
let closeAudit,serial=0
function endAudit(){
  serial++
  closeAudit?.()
  closeAudit=null
}
modal.addEventListener('close',endAudit)
async function checkScreen(){
  const d=db.draft
  const original=game(d.base)
  const formats=[[320,568],[390,844],[844,390],[568,254]]
  let active=1
  show('手机试屏',`<div class="row"><select class="grow" aria-label="对比版本" id="variant"><option value="trial">副本</option><option value="base">原版</option></select><select class="grow" aria-label="屏幕尺寸" id="size">${formats.map(([x,y],i)=>`<option value="${i}" ${i===active?'selected':''}>${x} × ${y}</option>`).join('')}</select></div>
    <div id="sandbox"><div id="device"></div></div><div id="metrics" role="status"></div>
    <small>可在上方直接操作。仅检测可见网页控件的中心点与尺寸。自绘、刘海和输入延迟需真机复核。试屏不会写入游戏存档。</small>
    ${btn('返回副本','backPreview','soft','arrow')}`,true)
  const stage=$('#sandbox'),device=$('#device'),info=$('#metrics')
  const resize=()=>{
    const [w,h]=formats[active]
    const scale=Math.min(1,stage.clientWidth/w,Math.max(180,innerHeight*.51)/h)
    stage.style.height=h*scale+'px'
    device.style.cssText=`width:${w}px;height:${h}px;transform:translateX(-50%) scale(${scale})`
  }
  $('#size').onchange=e=>{active=+e.target.value;resize()}
  const launch=async()=>{
    endAudit()
    const id=serial
    const g=$('#variant').value==='base'?original:d.pkg
    resize()
    info.textContent='正在读取场景…'
    const local=newSession(structuredClone(d.seed))
    const stop=await mount(device,g,path=>loader(g).need(path),local,
      async patch=>update(local,ticket(local),patch),()=>actions.backPreview(),notify,m=>{
        if(!m||id!==serial||!Array.isArray(m.samples))return
        info.textContent=`${+m.width} × ${+m.height} · 可见 ${+m.visible} · 小于 40 px 的控件 ${+m.small} · 中心被挡 ${+m.blocked} · 横向溢出 ${+m.overflow} px`+
          (m.samples.length?' · 请检查 '+m.samples.slice(0,3).join('、').slice(0,60):'')
      })
    if(id!==serial){stop();return}
    window.addEventListener('resize',resize)
    closeAudit=()=>{stop();window.removeEventListener('resize',resize)}
  }
  $('#variant').onchange=guard(launch)
  await launch()
}
async function editor(g,wish=''){
  const files=g.files.filter(f=>/\.(html?|m?js|json|css|txt|md)$/i.test(f.path)&&f.size<=1024*1024)
  const file=async()=>{
    const path=$('#path').value,area=$('#content')
    area.value=''
    area.disabled=true
    const text=await (await loader(g).need(path)).text()
    if(area.isConnected&&$('#path').value===path){area.value=text;area.disabled=false}
  }
  show('工程文件',`<select id="path" aria-label="选择文件">${files.map(f=>`<option>${esc(f.path)}</option>`).join('')}</select>
    <textarea class="code" spellcheck="false" id="content"></textarea><small>单次编辑一个文本文件，最大 1 MB。切换文件前请先生成副本。</small>${btn('生成试玩副本','copy','primary','play',g.id)}${studio.controls(g)}${studio.assistant(g,wish)}`,true)
  $('#path').onchange=guard(file)
  if(files.length){
    if(files.some(f=>f.path===g.entry))$('#path').value=g.entry
    await file()
    studio.listen(g)
  }
}
async function createCopy(g,path,text,title,report){
  if(db.draft)throw Error('请先处理已有副本')
  const old=await (await loader(g).need(path)).text()
  if(old.includes('\r\n')&&!text.includes('\r'))text=text.replaceAll('\n','\r\n')
  if(old===text)throw Error('内容没有变化')
  if(new Blob([text]).size>1024*1024)throw Error('单个文本文件不能超过 1 MiB')
  if(path.endsWith('.json'))JSON.parse(text)
  if(adapted(g)&&path===g.rules)report=verifyRules(JSON.parse(text))
  const pkg=await fork(g,path,text)
  if(game(pkg.id))throw Error('游戏库中已有相同的副本')
  const seed=newSession(structuredClone(session(g)))
  db.draft={pkg,base:g.id,path,title,report,seed,old:old.slice(0,3000),text:text.slice(0,3000)}
  db.sessions[pkg.id]=newSession(seed)
  remember(g,title,`${path} · ${report}`)
  await save()
  render()
  preview()
}
const rules=async g=>JSON.parse(await (await loader(g).need(g.rules)).text())
async function branch(g,route,wish){
  const r=proposal(await rules(g),route)
  await createCopy(g,g.rules,JSON.stringify(r,null,2),wish,verifyRules(r))
}
function preview(){
  const d=db.draft
  show('试玩副本',`<p>${esc(d.title)} · ${esc(d.path)}</p><div class="panel">${esc(d.report)}</div>
    <details><summary>查看原文与改动（各前 3000 字）</summary><h3>原文</h3><pre>${esc(d.old)}</pre><h3>副本</h3><pre>${esc(d.text)}</pre></details>
    <small>每次试玩都从创建副本时的进度开始。保留后新版本沿用最后一次试玩进度。</small>
    <div class="row">${btn('手机试屏','checkScreen','soft','phone')}${btn('开始试玩','trial','primary','play')}${d.tried?btn('保留新版本','keep','soft','layers'):''}${btn('放弃副本','discard','danger')}</div>`)
}
function world(g,wish=''){
  if(!adapted(g)&&(g.modifiers?.length||g.director?.events.length)){
    const s=session(g)
    context={g,kind:'world',token:ticket(s)}
    show('游玩辅助',studio.events(g,wish)+g.modifiers.map(({label,key,min,max},i)=>`<label>${esc(label)} · ${min} 至 ${max}<input type="number" id="value${i}" min="${min}" max="${max}" value="${esc(s.state?.[key]??min)}"></label>${btn('应用 '+label,'modifier','soft','',i)}`).join('')+'<small>每次修改前自动保存。</small>'+btn('存档与回退','saves','soft','clock',g.id))
    studio.direct(g,context.token)
    return
  }
  if(!adapted(g))return show('游玩辅助','<p>这款游戏没有开放可调整的数值或剧情事件。你可以通过游戏二创编辑自己的副本。</p>'+btn('游戏二创','edit','soft','layers',g.id))
  const s=session(g),v=s.state||initial()
  context={g,kind:'world',token:ticket(s)}
  show('游玩辅助',`<p>${esc(g.title)} · ${place(v)} · ${esc(v.month)} 月</p>
    <div class="panel"><h3>数值修改器</h3>
    <p>攻击 ${esc(s.boost||20+5*v.training)} · 基础 ${esc(20+5*v.training)}</p>
    ${v.place==='gate'?`<div class="row"><input class="grow" type="number" value="40" min="1" max="100" id="power">${btn('本场生效','power','primary')}${btn('恢复原值','reset','soft')}</div><small>战斗结束后自动恢复。</small>`:'<small>上山试剑后可调整本场攻击。</small>'}
    <div class="row"><select class="grow" id="person" aria-label="角色"><option value="qinghe">沈青禾</option><option value="lin">林舟</option></select>
    <input class="grow" type="number" id="affinity" aria-label="好感" value="${esc(v.likes.qinghe)}" min="0" max="100">${btn('调整好感','affinity','soft')}</div></div>
    <div class="panel"><h3>剧情导演 · 四月灯会</h3><p>${v.invite?'已安排沈青禾的邀约。':v.month===3?'下月与沈青禾相遇，好感至少达到 75。是否表白由你选择。':'可在三月安排邀约。'}</p>
    ${v.month===3?`<div class="row">${v.invite?btn('取消邀约','cancel','soft'):btn('安排下月邀约','invite','primary')}</div>`:''}</div>
    ${modelInput(wish)}${btn('存档与回退','saves','soft','clock',g.id)}`)
  $('#person').onchange=e=>{$('#affinity').value=v.likes[e.target.value]}
}
async function adjust(action,title){
  const {g,token}=context,s=session(g)
  if(ticket(s)!==token)throw Error('进度已变化，请重新打开辅助')
  const v=s.state||initial()
  let patch
  if(action.type==='attack'){
    if(v.place!=='gate'||!Number.isInteger(action.value)||action.value<0||action.value>100)throw Error('战斗中可设置 1 至 100 点攻击')
    patch={boost:action.value}
  }else patch={state:applyAction(v,action)}
  record(s,'辅助前 · '+title)
  update(s,token,patch)
  log(g,title,'world')
  await refresh(g)
  notify('已应用，辅助前进度已保存')
}


function confirmImport(g){
  if(versions.reimport(g))return
  show('确认导入',`<h3>${esc(g.title)}</h3><small>${esc(source(g))} · ${subtitle(g)}</small>
    ${g.format==='html'?'<small>将保存已识别的静态资源。运行时动态请求和在线服务可能无法使用。</small>':''}
    <p>${g.link?'仅可保存网址 · '+esc(g.reason||'无法读取游戏文件'):`${g.files.length} 个文件，共 ${size(bytes(g))}。启动文件就绪后可立即游玩，剩余内容在后台下载。`}</p>
    <button id="add" class="primary">${g.link?'保存链接':'导入到本机'}</button>`)
  $('#add').onclick=guard(async()=>{
    notify('正在导入…')
    try{detail(await install(g))}
    catch(e){issues.set(g.id,e.message);render();throw e}
  })
}
async function call(body){
  const r=await fetch('./api/wish',{method:'POST',headers:{'Content-Type':'application/json','X-OpenGame':'1'},body:JSON.stringify(body)})
  const result=await r.json()
  if(!r.ok)throw Error(result.error)
  return result
}
async function ask(){
  const {g,kind,token}=context,original=context
  const wish=$('#prompt').value.trim()
  if(!wish)throw Error('先说说你的愿望')
  const s=session(g),v=s.state||initial()
  notify('DSH 正在检索，完成后会请你确认…')
  const body={wish,kind,game:kind==='mobile'?{stats:original.stats}:kind==='edit'?{rules:await rules(g)}:{month:v.month,likes:v.likes,invite:v.invite,place:v.place}}
  const result=await call(body)
  if(context!==original||!modal.open||ticket(s)!==token||!$('#prompt')||$('#prompt').value.trim()!==wish)throw Error('场景已切换，未应用迟到的操作')
  if(kind==='mobile')return mobileCopy(result.candidate,wish)
  if(kind==='edit')return branch(g,result.candidate,wish)
  original.action=result.candidate
  original.summary=result.summary
  remember(g,wish,result.summary)
  await save()
  show('确认游玩辅助',`<p>${esc(result.summary)}</p><small>${esc(result.tools.join(' → '))}</small>${btn('确认应用','apply','primary')}`)
}
const actions={
  close:()=>modal.close(),
  import:importBox,
  url:async()=>{const u=$('#url').value.trim();notify('读取清单中…');confirmImport(await urlPackage(u))},
  ...versions.actions,
  example:async()=>{notify('准备启动文件…');await start(await install(await urlPackage(demo)))},
  search:()=>{
    show('搜索游戏',`<input id="query" placeholder="输入游戏名称或版本"><div id="matches">${grid(db.games,false)}</div>`)
    $('#query').oninput=e=>{$('#matches').innerHTML=grid(db.games.filter(g=>(g.title+g.version).toLowerCase().includes(e.target.value.toLowerCase())),false)}
    $('#query').focus()
  },
  ...studio.actions,
  event:id=>studio.applyEvent(context,id),
  detail:id=>detail(game(id)),projects:()=>show('项目与对话',projects()),
  project:id=>{
    const g=game(id)
    show(g.title,grid(db.games.filter(x=>x.family===g.family),false)+btn('新建对话','edit','primary','chat',g.id)+db.chats.filter(t=>t.family===g.family).map(t=>btn(t.title,'thread','soft','chat',t.id)).join(''))
  },
  thread:id=>{thread=id;edit(game(db.chats.find(t=>t.id===id).game))},
  select:async id=>{activateGame(game(id));await save();go('home')},
  play:async id=>start(await selected(id)),
  exit:()=>{const old=playing;leave();if(old?.trial)preview();if(old?.reading)versions.finishRead(old.reading)},
  full:()=>document.fullscreenElement?document.exitFullscreen():$('#screen').requestFullscreen(),
  read:async id=>media(await selected(id),'chapters'),
  watch:async id=>media(await selected(id),'episodes'),
  media:id=>{const [k,t,i]=id.split('|');return media(game(k),t,+i)},
  export:async id=>{const g=game(id);notify('正在补齐文件并打包…');await download(await bundle(g),g.title+'.zip');notify('已生成 ZIP')},
  backup:async id=>{const g=game(id);await download(new Blob([JSON.stringify({id,contentId:await contentId(g),save:newSession(session(g))})],{type:'application/json'}),g.title+'-存档.json')},
  remove:async id=>{
    const g=game(id)
    if(db.draft?.base===id)throw Error('请先处理该作品的副本')
    await pause(g)
    db.games=db.games.filter(x=>x.id!==id)
    if(db.current===id)db.current=''
    await save()
    go('library')
    notify('存档仍保留在本机，重新导入同一版本可继续')
  },
  persist:async()=>notify(await navigator.storage.persist()?'已获得持久存储':'浏览器没有授予持久存储，请备份重要内容'),
  clean:async()=>notify('已释放 '+await clean()+' 个未引用文件'),
  pause:id=>pause(game(id)),resume:id=>resume(game(id)),
  saves:id=>saves(game(id)),
  mark:async id=>{const g=game(id);record(session(g),meta(g));await save();saves(g)},
  restart:async id=>{const g=game(id);restore(session(g),newSession());log(g,'从头开始','world');await refresh(g)},
  restore:async id=>{
    const [k,key]=id.split('|'),g=game(k),s=session(g)
    const x=s.history.find(x=>x.id===key)
    restore(s,x)
    log(g,'读档 · '+x.label,'world')
    await refresh(g)
  },
  edit:async id=>{thread='';edit(await selected(id))},
  world:async id=>world(await selected(id)),
  wish:async()=>{
    const wish=$('#wish').value.trim()
    if(!wish)throw Error('先输入你的想法')
    const g=await selected()
    thread=''
    show('选择操作',`<p>${esc(wish)}</p><button class="primary" id="editWish">游戏二创 · 改作品</button><button class="soft" id="worldWish">游玩辅助 · 调整进度</button>`)
    $('#editWish').onclick=()=>edit(g,wish)
    $('#worldWish').onclick=()=>world(g,wish)
  },
  code:id=>editor(game(id),context?.wish),
  mobileEdit:id=>mobileEdit(game(id)),
  adapt:()=>mobileCopy({target:+$('#target').value,mode:$('#layout').value}),
  checkScreen,backPreview:()=>{endAudit();preview()},
  copy:id=>createCopy(game(id),$('#path').value,$('#content').value,'编辑 '+$('#path').value,'手动编辑，请在试玩中核对效果'),
  branch:()=>branch(context.g,{id:'route_'+uid().slice(0,8),label:$('#label').value.trim(),result:$('#result').value.trim()},'新增支线 · '+$('#label').value.trim()),
  preview,trial:async()=>{
    const d=db.draft
    db.sessions[d.pkg.id]=newSession(d.seed)
    await start(d.pkg,true)
    d.tried=true
    await save()
  },
  retry:()=>actions.trial(),
  keep:async()=>{
    const {pkg}=db.draft
    log(pkg,'保留副本 · '+db.draft.title)
    db.draft=null
    await install(pkg)
    go('home')
    detail(pkg)
  },
  discard:async()=>{
    const {base,title,pkg}=db.draft
    log(game(base),'放弃副本 · '+title)
    delete db.sessions[pkg.id]
    db.draft=null
    await save()
    modal.close()
    render()
  },
  modifier:async id=>{
    const {g,token}=context,s=session(g)
    const {key,label,min,max}=g.modifiers[Number(id)]
    const value=$('#value'+id).valueAsNumber
    if(!Number.isSafeInteger(value)||value<min||value>max)throw Error('请在指定范围内填写整数')
    if(ticket(s)!==token)throw Error('进度已变化，请重试')
    record(s,'修改前 · '+label)
    update(s,token,{state:{...s.state,[key]:value}})
    log(g,label+'调整至 '+value,'world')
    await refresh(g)
  },
  ask,apply:()=>adjust(context.action,context.summary),
  power:()=>{
    const value=Number($('#power').value)
    if(!value)throw Error('请输入 1 至 100 的整数')
    return adjust({type:'attack',value},'本场攻击 '+value)
  },
  reset:()=>adjust({type:'attack',value:0},'恢复基础攻击'),
  invite:()=>adjust({type:'invite',person:'qinghe'},'安排四月邀约'),
  cancel:()=>adjust({type:'cancel'},'取消四月邀约'),
  affinity:()=>adjust({type:'affinity',person:$('#person').value,value:Number($('#affinity').value)},$('#person').selectedOptions[0].textContent+'好感 '+$('#affinity').value)
}


function go(tab){
  modal.close()
  view=tab
  render()
  window.scrollTo(0,0)
}
document.addEventListener('click',guard(async e=>{
  const b=e.target.closest('button[data-a]')
  if(!b)return
  e.preventDefault()
  const a=b.dataset.a
  if(tabs.some(t=>t[0]===a))return go(a)
  if(b.disabled)return
  b.disabled=true
  try{await actions[a](b.dataset.id)}finally{b.disabled=false}
}))
document.addEventListener('submit',e=>{e.preventDefault();guard(actions.wish)()})
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'&&!modal.open&&playing)actions.exit()
  if((e.ctrlKey||e.metaKey)&&e.key==='k'&&!playing){e.preventDefault();actions.search()}
})
document.addEventListener('asset',()=>{if(view==='downloads'||(view==='home'&&!$('#wish')?.value&&document.activeElement!==$('#wish')))render()})
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)guard(versions.daily)()
  if(document.hidden&&playing&&adapted(playing.g)){
    background=playing
    dispose?.()
  }else if(!document.hidden&&background){
    if(background===playing)guard(start)(playing.g,playing.trial,playing.reading)
    background=false
  }
})
window.openGameBack=()=>{
  if(modal.open){modal.close();return true}
  if(playing){actions.exit();return true}
  if(view!=='home'){go('home');return true}
  return false
}
const init=async()=>{
  await Promise.all(db.games.map(prepare))
  render()
  for(const g of db.games)if(!g.paused)resume(g)
  guard(versions.daily)()
  if(!document.querySelector('meta[name="og-native"]')&&'serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>notify('离线启动尚未就绪'))
  if(['127.0.0.1','localhost'].includes(location.hostname)){
    try{onlineAgent=(await (await fetch('./api/status')).json()).enabled}catch{}
  }
  const link=new URLSearchParams(location.hash.slice(1)).get('import')
  if(link){history.replaceState(null,'',location.pathname);importBox();$('#url').value=link}
}
if(navigator.locks)navigator.locks.request('opengame-library',{ifAvailable:true},async lock=>{
  if(!lock){$('main').textContent='游戏库已在另一个窗口打开。请关闭它后刷新此页。';return}
  await guard(init)()
  await new Promise(done=>window.addEventListener('pagehide',done,{once:true}))
})
else await guard(init)()
