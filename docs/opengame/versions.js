import {changes,compatibility,copySave} from './protocol.js'
import {library as db,save,readVersion,session,missing,urlPackage} from './library.js'

const canCheck=g=>!!(g&&!g.link&&!g.base&&!g.authored&&(g.remote||g.format))
const inFamily=g=>db.games.filter(x=>!x.link&&x.family===g.family)
const upstream=g=>inFamily(g).find(canCheck)
const saveLabels={unknown:'兼容性未知',direct:'作者声明可直接复制',migrate:'需要转换旧档',restart:'从头开始'}
const hasData=s=>s.state!==null||Object.keys(s.storage).length>0||s.boost||s.history.length>0
function listGames(){
  const seen=new Set()
  return db.games.filter(g=>{
    const key=g.family||g.id
    if(seen.has(key))return false
    seen.add(key)
    return true
  }).map(g=>db.games.find(x=>x.family===g.family&&x.id===db.preferred[g.family]&&!g.link)||g)
}
function textDiff(a,b){
  const left=a.split(/\r?\n/),right=b.split(/\r?\n/)
  let start=0,end=0
  while(start<left.length&&left[start]===right[start])start++
  while(end<Math.min(left.length,right.length)-start&&left.at(-end-1)===right.at(-end-1))end++
  const lines=(set,prefix)=>set.slice(start,Math.min(set.length-end,start+60)).map(t=>prefix+' '+t.slice(0,320)).join('\n')
  return `从第 ${start+1} 行起 · 各显示至多 60 行，每行 320 字\n${lines(left,'−')}\n${lines(right,'+')}`
}
function versionUI({start,agent,call,$,show,btn,esc,game,size,date,detail,notify,install,subtitle,render,log}){
  db.watch??={}
  let review,checking=false,selection
  $('dialog').addEventListener('close',()=>{if(!$('dialog').open){review=null;selection=null}})
  const watchers=g=>db.watch[g.family]??={}
  const info=g=>{
    if(g.link)return btn('重试下载','check','soft','reload',g.id)
    const author=upstream(g),watch=db.watch[g.family]
    return `<section class="panel version-box"><div class="bar"><b>${g.protocolVersion?'OpenGame '+esc(g.protocolVersion):g.format==='html'?'网页快照':'游戏版本'}</b>
      ${btn('全部版本 · '+inFamily(g).length,'versions','soft','layers',g.id)}</div>
      ${g.release?.notes?`<p class="notes">${esc(g.release.notes)}</p>`:''}
      ${author?`<div class="row">${btn('检查更新','check','soft','reload',g.id)}
        ${btn(watch?.enabled?'每日检查已开':'开启每日检查','subscribe','','',g.id)}</div>
        <small>${author.format==='html'||author.format==='zip'?'手动检查将重新下载可读取的文件。每日检查只核对入口响应信息。':'每日检查只读取作者清单。'}${watch?.message?' '+esc(watch.message):''}</small>`:''}</section>`
  }
  function versions(id){
    const g=game(id)
    show('全部版本',`<h3>${esc(g.title)}</h3><p>每版独立存档。打开详情可继续游戏或导出，比较以当前所选版本为起点。</p>`+
      inFamily(g).map(v=>{
        const parent=game(v.base||v.previousId)
        return `<section class="panel version-box"><small>${v.id===db.current?'上次游玩 · ':''}${v.base?'个人二创':v.authored?'本机发布':v.protocolVersion?'作者发布':'本机收录'}${parent?' · 来自 '+subtitle(parent):''}</small>
          <b>${subtitle(v)}</b><small>${esc(v.release?.notes||'')} ${hasData(session(v))?' · 有本地进度':''}</small>
          <div class="row">${btn('版本详情','detail',v.id===id?'primary':'soft','',v.id)}
          ${v.id===id?'':btn('比较与存档','compare','','',g.id+'|'+v.id)}</div></section>`
      }).join(''))
  }
  function compare(a,b,pending=false){
    review={a,b,pending}
    const diff=changes(a,b)
    const total=missing(b).reduce((n,f)=>n+f.size,0)
    const rule=compatibility(a,b)
    const files=Object.entries(diff).map(([kind,paths])=>{
      const label={added:'新增',changed:'修改',removed:'移除'}[kind]
      return `<details ${paths.length?'open':''}><summary>${label} ${paths.length}</summary>`+
        paths.slice(0,100).map(path=>`<div class="row"><code class="grow">${esc(path)}</code>${
          kind==='changed'&&/\.(html?|css|m?js|json|txt|md)$/i.test(path)?btn('查看文本','compareText','soft','',path):''}</div>`).join('')+
        (paths.length>100?'<small>仅展示前 100 项</small>':'')+'</details>'
    }).join('')
    const eligible=!pending&&rule.action!=='restart'&&hasData(session(a))&&!hasData(session(b))
    const reason=pending?'':hasData(session(b))?'目标已有进度，保留原档。':!hasData(session(a))?'来源没有可复制的进度。':''
    show(pending?'发现新版本':'版本比较',`<section class="panel version-box">
      <h3>${esc(b.title)}</h3><div class="versions-pair">${subtitle(a)} → ${subtitle(b)}</div>
      ${a.version===b.version&&b.protocolVersion?'<small>作者版本号相同，清单或内容发生变化</small>':''}
      ${b.release?.notes?`<b>作者说明</b><p class="notes">${esc(b.release.notes)}</p>`:''}
      <b>旧档 · ${saveLabels[rule.action]}</b>
      ${pending&&missing(a).length?'<small>旧版尚未下载完全，作者若移除旧资源，可能无法再补齐。请先备份可用内容。</small>':''}
      <small>${pending?'保留旧版和存档，下载不会切换正在玩的版本。':reason}</small></section>
      <div class="row">${pending?btn(b.remote&&total?'下载并保留两版 · '+size(total):'保留两版','acceptUpdate','primary','download'):
        (eligible?btn(rule.action==='unknown'?'试读旧档副本':rule.action==='migrate'?'转换旧档副本':'复制旧档继续','carry','primary','clock'):'')+
        btn('查看目标版本','detail','soft','',b.id)}</div>
      <div class="panel version-box">${Object.values(diff).some(paths=>paths.length)?files:'<small>游戏文件未变，版本清单不同。</small>'}<div id="difference"></div></div>
      ${pending?btn('稍后再说','close','soft'):btn('返回版本列表','versions','soft','',a.id)}`)
  }
  async function check(id){
    const source=game(id)
    if(source.link){
      const g=await urlPackage(source.source)
      if(g.link)throw Error('仍无法读取，请使用本地 HTML 或 ZIP')
      return detail(await install(g,false))
    }
    const a=upstream(source)
    if(!a)throw Error('找不到原始更新地址')
    notify('正在检查更新，当前进度不受影响…')
    const panel=$('#warning')
    let b
    try{b=await urlPackage(a.source,a.format||'manifest')}
    catch(e){throw Error('检查未完成 · '+e.message)}
    if(!$('dialog').open||panel!==$('#warning')||!game(a.id))return
    if(b.family!==a.family)throw Error('地址指向另一款作品，请作为新游戏导入。原存档已保留。')
    const w=watchers(a)
    w.last=Date.now()
    w.tag=b.tag
    w.found=b.id!==a.id
    w.message=date(w.last)+' · '+(w.found?'来源内容有变化':'未发现变化')
    await save()
    if(b.id===a.id){
      detail(source)
      notify(b.format==='html'?'已识别的静态文件未发现变化':'未发现变化')
    }else if(game(b.id)){
      versions(source.id)
      notify('来源指向已收录的历史版本，没有重复下载。')
    }else{
      b.edition=(a.edition||1)+1
      compare(a,b,true)
    }
  }
  async function compareText(path){
    const current=review,{a,b}=current
    for(const pkg of [a,b]){
      const f=pkg.files.find(x=>x.path===path)
      if(!f||f.size>512*1024)throw Error('仅支持比较 512 KB 内的文本文件')
    }
    const [x,y]=await Promise.all([a,b].map(async pkg=>(await readVersion(pkg,path)).text()))
    if(current!==review||!$('#difference'))return
    const diff=textDiff(x,y)
    selection={path,diff:diff.slice(0,10000)}
    $('#difference').innerHTML=`<b>${esc(path)}</b><pre>${esc(diff)}</pre>${agent()?
      '<small>把可见文件名和差异的前 10000 字发送给模型。解读仅供参考。</small>'+btn('请 DSH 解读差异','explain','soft','chat')+'<p id="explanation"></p>':''}`
    $('#difference').scrollIntoView({block:'nearest'})
  }
  async function explain(){
    const box=$('#explanation')
    box.textContent='正在分析所选片段…'
    const result=await call({kind:'diff',wish:'请概括这个文件的变化及可能的玩法影响',game:selection})
    if(box.isConnected)box.textContent='DSH 解读 · '+result.summary
  }
  async function acceptUpdate(){
    const {a,b,pending}=review
    if(!pending||upstream(a)?.id!==a.id)throw Error('来源已改变，请重新检查')
    b.previousId=a.id
    notify('正在校验新版…')
    const panel=$('#warning')
    const target=await install(b,false)
    const w=watchers(a)
    w.found=false
    w.message='已保留新版 · '+date(Date.now())
    await save()
    if($('dialog').open&&panel===$('#warning'))compare(a,target)
    else if(!$('dialog').open)notify('新版已加入游戏库，未切换版本')
  }
  function carry(){
    const {a,b}=review
    const trial=compatibility(a,b).action==='unknown'
    show('复制进度到目标版本',`<p>${subtitle(a)} → ${subtitle(b)}</p>
      <p>${trial?'兼容性未知。确认信任新版后临时运行，退出时再决定是否保留试读进度。':'将按作者声明处理，进入后请核对进度。'}旧版保持原样，不会复制聊天记录。</p>
      ${btn(trial?'开始试读':'确认复制','confirmCarry','primary')}`)
  }
  async function confirmCarry(){
    const {a,b}=review
    if(!game(a.id)||!game(b.id)||hasData(session(b)))throw Error('目标已有进度或版本已移除')
    const copy=copySave(a,b,session(a),true)
    if(compatibility(a,b).action==='unknown')return start(b,false,{a,b,copy})
    await persistCopy({a,b,copy})
  }
  function finishRead({a,b,copy}){
    review={a,b,copy}
    show('试读结束',`<p>${subtitle(a)} → ${subtitle(b)}</p>
      <p>进度是否正确？确认后把试读中的进度保存到目标版。放弃或关闭不会写入，仍可重新试读。</p>
      ${btn('采用试读进度','adoptRead','primary')}${btn('放弃试读','discardRead','soft')}`)
  }
  async function persistCopy({a,b,copy}){
    if(!game(a.id)||!game(b.id)||hasData(session(b)))throw Error('目标已有进度或版本已移除')
    const prior=session(b)
    copy.copiedFrom=a.id
    db.sessions[b.id]=copy
    try{await save()}catch(e){db.sessions[b.id]=prior;throw e}
    detail(b)
    notify('已复制存档，请在目标版本中核对。旧档保持不变。')
  }
  async function watch(id){
    const g=game(id),w=watchers(g)
    w.enabled=!w.enabled
    w.tag=upstream(g)?.tag
    w.last=Date.now()
    w.message=w.enabled?'已订阅 · 应用打开时每 24 小时检查一次':'已关闭每日检查'
    await save()
    detail(g)
  }
  async function daily(){
    if(checking||document.hidden)return
    checking=true
    try{
      for(const [family,w] of Object.entries(db.watch)){
        if(!w.enabled||Date.now()-w.last<86400000)continue
        const a=db.games.find(g=>g.family===family&&canCheck(g))
        if(!a)continue
        w.last=Date.now()
        try{
          if(a.remote){
            const remote=await urlPackage(a.source,'manifest')
            w.found=a.id!==remote.id
            w.message=w.found?'作者清单已变化，请检查更新':'清单未变化'
          }else{
            const r=await fetch(a.source,{method:'HEAD',cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(10000)})
            if(!r.ok)throw Error('无法检查')
            const tag=r.headers.get('etag')||r.headers.get('last-modified')
            if(tag&&w.tag&&tag!==w.tag)w.found=true
            w.tag=tag
            w.message=w.found?'入口响应已变化，请检查更新':'请手动检查全部文件'
          }
        }catch{w.message='检查未完成，可手动重试'}
        await save()
        if(!$('dialog').open)render()
        if(w.enabled&&w.found&&!$('dialog').open)notify(`${a.title} · ${w.message}`)
      }
    }finally{checking=false}
  }
  function reimport(b){
    if(b.link)return false
    const a=upstream(b)
    if(!a)return false
    if(game(b.id)){
      detail(game(b.id))
      notify('此版本已在游戏库，已保留原来的进度。')
    }else{
      b.edition=(a.edition||1)+1
      compare(a,b,true)
    }
    return true
  }
  return {info,daily,reimport,finishRead,actions:{adoptRead:()=>persistCopy(review),discardRead:()=>compare(review.a,review.b),versions,check,explain,compareText,acceptUpdate,carry,confirmCarry,subscribe:watch,
    compare(pair){const [x,y]=pair.split('|');compare(game(x),game(y))}}}
}

export { versionUI, listGames, textDiff }
