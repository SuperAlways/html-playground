import {newSession,update,ticket} from './session.js'

const fields=['protocolVersion','release','save','creation','director','world','extensions','author','license','network']
const object=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
const text=(v,n=110)=>typeof v==='string'&&v.trim()&&v.length<=n
const scalar=v=>typeof v==='boolean'||Number.isSafeInteger(v)||text(v,256)
const key=v=>typeof v==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(v)&&!['constructor','prototype'].includes(v)
const positive=v=>Number.isSafeInteger(v)&&v>0
function check(value,field){
  if(!value)throw Error('OpenGame 0.1 声明无效 · '+field)
}
function mapFields(data,valid,field){
  if(data===undefined)return
  check(object(data)&&Object.keys(data).length<=64&&Object.entries(data).every(([k,v])=>key(k)&&valid(v)),field)
}
function stable(value){
  if(Array.isArray(value))return value.map(stable)
  if(!object(value))return value
  return Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])]))
}
function extensions(input,files){
  if(input.protocolVersion===undefined)return {}
  check(input.protocolVersion==='0.1','protocolVersion')
  check(text(input.id)&&text(input.version)&&text(input.title),'作品、名称与版本')
  const {release,save,creation,director,world}=input
  check(object(release)&&text(release.id),'release.id')
  if(release.previous!==undefined)check(text(release.previous)&&release.previous!==release.id,'release.previous')
  if(release.notes!==undefined)check(typeof release.notes==='string'&&release.notes.length<=5000,'release.notes')
  for(const name of ['author','license','network'])if(name in input)check(text(input[name],300),name)
  check(object(save)&&['none','local','managed'].includes(save.mode),'save.mode')
  if(save.mode!=='none')check(positive(save.schemaVersion),'save.schemaVersion')
  if(save.compatibility!==undefined){
    check(Array.isArray(save.compatibility)&&save.compatibility.length<=128&&save.mode!=='none','save.compatibility')
    for(const rule of save.compatibility){
      check(object(rule)&&positive(rule.fromSchema)&&['direct','restart','migrate'].includes(rule.action),'兼容策略')
      check((text(rule.fromRelease)&&rule.fromVersion===undefined)||(text(rule.fromVersion)&&rule.fromRelease===undefined),'来源版本')
      if(rule.action==='migrate'){
        check(save.mode==='managed'&&(rule.rename||rule.defaults),'迁移字段')
        mapFields(rule.rename,key,'迁移重命名')
        const targets=Object.values(rule.rename||{})
        check(new Set(targets).size===targets.length&&!targets.some(k=>Object.hasOwn(rule.rename,k)),'迁移字段重叠')
        mapFields(rule.defaults,scalar,'迁移初值')
      }
      if(rule.required!==undefined)check(Array.isArray(rule.required)&&rule.required.every(key),'存档必需字段')
    }
  }
  const reference=p=>text(p,500)&&files.has(p)&&files.get(p).size<=1024*1024
  if(world!==undefined)check(object(world)&&reference(world.index),'world.index')
  if(creation!==undefined){
    check(object(creation)&&reference(creation.guide),'creation.guide')
    if(creation.skills!==undefined)check(Array.isArray(creation.skills)&&creation.skills.length<=32&&creation.skills.every(reference),'creation.skills')
    for(const k of ['assets','checks'])if(creation[k]!==undefined)check(reference(creation[k]),'creation.'+k)
  }
  if(director!==undefined){
    check(object(director)&&save.mode==='managed','导演需要托管存档')
    if(director.guide!==undefined)check(reference(director.guide),'director.guide')
    check(Array.isArray(director.events)&&director.events.length<=24,'director.events')
    const ids=new Set()
    for(const event of director.events){
      check(object(event)&&key(event.id)&&!ids.has(event.id)&&text(event.label,60)&&key(event.key)&&scalar(event.value),'导演动作')
      ids.add(event.id)
      mapFields(event.when,scalar,'事件条件')
    }
  }
  if(input.extensions!==undefined)check(object(input.extensions),'extensions')
  const out=Object.fromEntries(fields.filter(k=>input[k]!==undefined).map(k=>[k,input[k]]))
  check(JSON.stringify(out).length<=120000,'声明过大')
  return stable(out)
}
function manifest(pkg){
  const {key:id,title,version,entry,story,rules,cover,modifiers,files}=pkg
  const out={id,title,version,entry,story,rules,cover,modifiers,files}
  if(pkg.protocolVersion)for(const name of fields)if(pkg[name]!==undefined)out[name]=pkg[name]
  return out
}
function changes(a,b){
  const index=g=>new Map(g.files.map(f=>[f.path,f.sha256]))
  const from=index(a),to=index(b)
  const added=[],removed=[],changed=[]
  for(const [name,value] of to){
    if(!from.has(name))added.push(name)
    else if(from.get(name)!==value)changed.push(name)
  }
  for(const name of from.keys())if(!to.has(name))removed.push(name)
  return {added,removed,changed}
}
function compatibility(a,b){
  const unknown={action:'unknown'}
  if(!a||!b||a.family!==b.family||a.source!==b.source||a.key!==b.key||
     a.save?.mode==='none'||b.save?.mode==='none')return {action:'restart'}
  if(a.base||b.base||!a.save||!b.save||a.save.mode!==b.save.mode||a.release?.id===b.release?.id)return unknown
  const matches=(b.save.compatibility||[]).filter(rule=>rule.fromSchema===a.save.schemaVersion&&
    (rule.fromRelease!==undefined?rule.fromRelease===a.release?.id:rule.fromVersion===a.version))
  if(matches.some(rule=>rule.action==='restart'))return {action:'restart'}
  return matches.length===1?matches[0]:unknown
}
function copySave(a,b,old,allowTrial=false){
  const rule=compatibility(a,b)
  if(rule.action==='restart'||(rule.action==='unknown'&&!allowTrial))throw Error('此档不能直接用于目标版本')
  const {state,storage,boost}=structuredClone(old)
  if(rule.action==='migrate'){
    if(!object(state))throw Error('存档不是可转换的对象')
    for(const [k,to] of Object.entries(rule.rename||{})){
      if(!Object.hasOwn(state,k)||Object.hasOwn(state,to))throw Error('存档迁移缺少字段或名称冲突 · '+k)
      state[to]=state[k]
      delete state[k]
    }
    for(const [k,value] of Object.entries(rule.defaults||{}))if(!Object.hasOwn(state,k))state[k]=value
  }
  for(const k of rule.required||[])if(!object(state)||!Object.hasOwn(state,k))throw Error('无法恢复存档字段 · '+k)
  const result=newSession()
  update(result,ticket(result),{state,storage,boost})
  return result
}
function availableEvents(game,state){
  return (game.director?.events||[]).filter(event=>
    Object.entries(event.when||{}).every(([k,v])=>state?.[k]===v)&&state?.[event.key]!==event.value)
}

export { extensions, manifest, changes, compatibility, copySave, availableEvents }
