import {publication,editorText,guidePaths,project,template,change,reissue} from './studio.js'
import {indexPackage,identify,digest} from './installer.js'
import {manifest,availableEvents} from './protocol.js'
import {loader,session,stage} from './library.js'
import {ticket,record,update} from './session.js'

function studioUI({$,btn,esc,show,guard,agent,call,notify,install,editor,game,detail,createCopy,remember,log,refresh}){
  const prompt=(kind,note,wish='')=>agent()?`<section class="panel stack">
    <b>DSH · ${esc(kind)}</b><small>${esc(note)}</small>
    <textarea id="request" maxlength="600" placeholder="说说你的想法">${esc(wish)}</textarea>
    <button class="soft" id="suggest">发送给 DSH</button></section>`:''
  function connect(kind,source,done){
    if(!$('#suggest'))return
    const input=$('#request'),button=$('#suggest')
    button.onclick=guard(async()=>{
      const wish=input.value.trim()
      if(!wish)throw Error('先输入想法')
      button.disabled=true
      try{
        const data=await source()
        if(!button.isConnected||!$('dialog').open)return
        notify('DSH 正在查看你选择的资料…')
        const reply=await call({kind,wish,game:data})
        if(!button.isConnected||!$('dialog').open||input.value.trim()!==wish)return
        await done(reply.candidate,wish,data)
      }finally{button.disabled=false}
    })
  }
  function newGame(){
    show('新建原生游戏',`<p>OpenGame 0.1 · 生成可编辑的 HTML、世界观、创作指南和导演事件。存档由播放器分版本保存。</p>
      <label>游戏名<input maxlength="48" id="title" value="星光收集者"></label>
      <label>玩法<select id="kind"><option value="stars">收集星星 · 流星雨</option><option value="inn">经营客栈 · 预约包场</option></select></label>
      <label>每次基础奖励<input type="number" value="1" min="1" max="50" id="reward"></label>
      ${btn('创建并打开工程','create','primary','code')}
      ${prompt('构思游戏','只发送你的描述，建议会填入上方表单。')}`)
    $('#kind').onchange=()=>{
      if(['小小客栈','星光收集者'].includes($('#title').value))$('#title').value=$('#kind').value==='inn'?'小小客栈':'星光收集者'
    }
    connect('create',()=>({}),candidate=>{
      const draft=project(candidate)
      for(const name of ['title','kind','reward'])$('#'+name).value=draft[name]
      notify('已填入建议，可修改后创建。')
      $('#title').scrollIntoView({block:'nearest'})
    })
  }
  async function create(){
    const {info,files}=template({kind:$('#kind').value,title:$('#title').value,reward:$('#reward').valueAsNumber})
    const source='local/'+info.id
    const pkg=await indexPackage(files,source,info)
    await stage(pkg,files)
    return editor(await install(pkg))
  }
  function paths(g,kind){return guidePaths(g,kind).slice(0,8)}
  async function guides(g,kind){
    return Promise.all(paths(g,kind).map(async p=>[p,(await (await loader(g).need(p)).text()).slice(0,900)]))
  }
  const note=(g,k)=>'发送描述、'+(k==='director'?'当前可用事件名称和标识':'选中文件全文（限 10000 字）')+
    (paths(g,k).length?'、下列资料各前 900 字：'+paths(g,k).join('、'):'')+'。不发送存档。'
  function assistant(g,wish){
    if(!agent())return ''
    return prompt('工程试改',note(g,'remix'),wish)
  }
  function listen(g){
    connect('remix',async()=>{
      const path=$('#path').value,text=$('#content').value
      if(!path||!text||text.length>10000)throw Error('请选择 10000 字以内的文本文件')
      if(text!==editorText(await (await loader(g).need(path)).text()))throw Error('请先为手动编辑生成副本')
      return {path,text,guides:await guides(g,'remix')}
    },(proposal,wish,{text,path})=>{
      if(path!==$('#path').value||text!==$('#content').value)throw Error('文件已切换，请重新发送')
      return createCopy(g,path,change(text,proposal),wish,'DSH 提出一处替换。请先核对原文、改动和试玩效果。')
    })
  }
  const controls=g=>`<div class="row">${g.protocolVersion?
    btn('协议与发布','publish','soft','layers',g.id):btn('创建原生副本','convert','soft','layers',g.id)}</div>`
  async function convert(id){
    show('创建原生副本',`<p>保留原来的游戏和进度。新副本独立开局，附带可编辑指南。默认按本机存储处理，未接入的游戏不会自动获得剧情导演能力。请确认你有权修改。</p>${btn('生成原生工程','convertNow','primary','',id)}`)
  }
  async function convertNow(id){
    const g=game(id)
    const path='creation-'+crypto.randomUUID().slice(0,8)+'.md'
    const files={[path]:new Blob([`# ${g.title}\n入口 ${g.entry}。补充玩法、资源许可和试屏要求。测试重新打开及存档。`])}
    const extra={path,size:files[path].size,sha256:await digest(files[path])}
    const info={...manifest(g),protocolVersion:'0.1',version:'1.0.0',release:{id:crypto.randomUUID(),notes:'从已有游戏创建原生副本'},
      files:[...g.files,extra],creation:{guide:path},save:{mode:'local',schemaVersion:1}}
    const pkg=await identify(info,g.source)
    pkg.base=g.id
    pkg.remote=g.remote
    await stage(pkg,files)
    return editor(await install(pkg))
  }
  function publish(id){
    const g=game(id)
    const prior=publication(g)
    const list=[...new Set([...guidePaths(g,'remix'),...guidePaths(g,'director')])]
    show('协议与发布',`<b>OpenGame ${esc(g.protocolVersion)} · ${esc(g.version)}</b>
      <small>作品 ${esc(g.key)} · 存档 ${esc(g.save.mode)} ${g.save.schemaVersion||''}</small>
      <details><summary>随包资料 · ${list.length}</summary>${list.map(p=>`<p>${esc(p)}</p>`).join('')}</details>
      <p>在本机生成新版本，随后可导出 ZIP 自行托管。原来的版本和存档保留。</p>
      <label>新版本号<input id="nextVersion" maxlength="110" placeholder="例如 1.1.0"></label>
      <label>更新说明<textarea id="notes" maxlength="5000"></textarea></label>
      ${g.save.mode!=='none'?`<label>从 ${esc(prior.version)} 读档<select id="rule"><option value="unknown">兼容性未知</option><option value="direct">已验证可以直接复制</option><option value="restart">需要重新开始</option></select></label>`:''}
      <small>更复杂的存档转换可在 opengame.json 声明。</small>
      <button class="primary" id="issue">生成新版本</button>${btn('导出当前版本 ZIP','export','soft','download',id)}`)
    $('#issue').onclick=guard(async()=>{
      const next=await reissue(g,$('#nextVersion').value,$('#notes').value,$('#rule')?.value||'unknown',prior)
      next.authored=true
      next.previousId=g.id
      next.remote=g.remote
      detail(await install(next,false))
    })
  }
  function events(g,wish){
    const all=g.director?.events||[]
    if(!all.length)return ''
    const active=availableEvents(g,session(g).state)
    return `<section class="panel stack"><h3>剧情导演</h3><small>下一步由游戏处理。已安排或条件不满足的事件不可重复选择。</small>${
      active.map(e=>btn(e.label,'event','soft','',e.id)).join('')||'<small>当前没有可安排的事件。</small>'}</section>`+
      (active.length?prompt('导演建议',note(g,'director'),wish):'')
  }
  function direct(g,token){
    connect('director',async()=>({events:availableEvents(g,session(g).state).map(({id,label})=>({id,label})),guides:await guides(g,'director')}),
      ({id},wish)=>{
        const s=session(g),action=availableEvents(g,s.state).find(e=>e.id===id)
        if(!action||ticket(s)!==token)throw Error('事件已失效，请重新打开辅助')
        remember(g,wish,action.label)
        show('确认导演安排',`<p>${esc(action.label)}</p>${btn('确认应用','event','primary','',id)}`)
      })
  }
  async function applyEvent({g,token},id){
    const s=session(g),event=availableEvents(g,s.state).find(e=>e.id===id)
    if(ticket(s)!==token||!event)throw Error('进度或可用事件已改变')
    record(s,'导演安排前 · '+event.label)
    update(s,token,{state:{...s.state,[event.key]:event.value}})
    log(g,event.label,'world')
    await refresh(g)
  }
  return {assistant,listen,events,direct,controls,applyEvent,actions:{new:newGame,create,publish,convert,convertNow}}
}

export { studioUI }
