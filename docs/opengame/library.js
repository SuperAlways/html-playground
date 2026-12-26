import {digest,pathOf,indexPackage,identify,locate,fileUrl,checkBlob,Download,LIMIT} from './installer.js'
import {zipSync,unzipSync} from './vendor/fflate.js'
import {newSession} from './session.js'

import {publication} from './studio.js'
import {snapshot} from './snapshot.js'
import {manifest as describe} from './protocol.js'

const request=req=>new Promise((resolve,reject)=>{
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
})
const open=indexedDB.open('opengame-1',1)
open.onupgradeneeded=()=>{for(const name of ['assets','library'])open.result.createObjectStore(name)}
const db=await request(open)
async function write(store,key,value){
  const tx=db.transaction(store,'readwrite')
  const done=new Promise((resolve,reject)=>{
    tx.oncomplete=resolve
    tx.onabort=()=>reject(tx.error||Error('本机空间不足'))
  })
  tx.objectStore(store).put(value,key)
  return done
}
const read=(store,k)=>request(db.transaction(store).objectStore(store).get(k))
const have=new Set(await request(db.transaction('assets').objectStore('assets').getAllKeys()))
const library=await read('library','data')||{games:[],current:'',sessions:{},chats:[],draft:null,log:[],books:{}}
library.preferred??={}
function activateGame(g){
  library.current=g.id
  library.preferred[g.family]=g.id
}
const last=library.games.find(g=>g.id===library.current&&!g.link)
if(last)activateGame(last)
const save=()=>write('library','data',library)
const bytes=pkg=>pkg.files.reduce((sum,f)=>sum+f.size,0)
const missing=pkg=>pkg.files.filter(f=>!have.has(f.sha256))
const ready=pkg=>!pkg.link&&!missing(pkg).some(f=>f.phase==='start')
const storage={
  get:k=>read('assets',k),
  async put(k,data){
    await write('assets',k,data)
    have.add(k)
    document.dispatchEvent(new Event('asset'))
  }
}
const loaders=new Map()
const jobs=new Map()
const issues=new Map()
async function retrieve(url,signal,limit){
  const r=await fetch(url,{signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store'})
  if(!r.ok)throw Object.assign(Error(`下载失败 HTTP ${r.status}`),{status:r.status})
  const reader=r.body.getReader(),chunks=[]
  let size=0
  for(;;){
    const {done,value}=await reader.read()
    if(done)break
    if((size+=value.length)>limit){
      await reader.cancel()
      throw Error('文件大于清单标注的大小')
    }
    chunks.push(value)
  }
  return Object.assign(new Blob(chunks),{tag:r.headers.get('etag')||r.headers.get('last-modified')})
}
function loader(pkg){
  if(!loaders.has(pkg.id))loaders.set(pkg.id,new Download(pkg,storage,(f,signal)=>{
    if(!pkg.remote)throw Error('文件缺失，请重新导入原包')
    return retrieve(fileUrl(pkg.source,f.path),signal,f.size)
  }))
  return loaders.get(pkg.id)
}
function resume(pkg){
  if(jobs.has(pkg.id)||!pkg.remote||!missing(pkg).length)return
  const c=new AbortController()
  jobs.set(pkg.id,c)
  issues.delete(pkg.id)
  pkg.paused=false
  save()
  loader(pkg).load('later',c.signal).catch(e=>{
    if(!c.signal.aborted)issues.set(pkg.id,e.message)
  }).finally(()=>{
    jobs.delete(pkg.id)
    document.dispatchEvent(new Event('asset'))
  })
  document.dispatchEvent(new Event('asset'))
}
async function pause(pkg){
  pkg.paused=true
  await save()
  jobs.get(pkg.id)?.abort()
}
const staged=new WeakMap()
async function readVersion(pkg,path){
  return staged.get(pkg)?.[path]||loader(pkg).need(path)
}
async function stage(pkg,files){
  for(const f of pkg.files)if(files[f.path]&&!have.has(f.sha256)){
    await storage.put(f.sha256,await checkBlob(f,files[f.path]))
  }
}
async function persistPackage(pkg){
  const files=staged.get(pkg)
  if(files){
    await stage(pkg,files)
    staged.delete(pkg)
  }
}
async function urlPackage(address,format=''){
  const url=locate(address)
  const direct=/\/opengame\.json($|\?)/i.test(url)
  const read=(u,limit)=>retrieve(u,AbortSignal.timeout(30000),limit)
  if(format==='zip'||/\.zip($|\?)/i.test(url)){
    const blob=await read(url,LIMIT)
    return Object.assign(await unpack([new File([blob],'game.zip')],url),{tag:blob.tag})
  }
  const endpoint=direct?url:new URL('opengame.json',url).href
  if(format!=='html'){
    let file
    try{file=await read(endpoint,2*1024*1024)}
    catch(e){
      if(direct||format==='manifest'||(e.status&&![404,410].includes(e.status)))throw e
    }
    if(file){
      const raw=await file.text()
      if(direct||format==='manifest'||!raw.trimStart().startsWith('<')){
        let parsed
        try{parsed=JSON.parse(raw)}catch{throw Error('无法解析 opengame.json，请核对地址')}
        const pkg=await identify(parsed,endpoint)
        return {...pkg,remote:true,format:'manifest'}
      }
    }
  }
  try{
    const {pkg,files}=await snapshot(url,read)
    staged.set(pkg,files)
    return pkg
  }catch(e){
    if(format)throw e
    return {link:url,id:await digest(url),title:new URL(url).hostname,files:[],version:'网页链接',source:url,reason:e.message}
  }
}
async function unpack(list,address=''){
  if(!list.length)throw Error('请先选择文件')
  const raw=Object.create(null)
  let size=0
  const check=(name,n)=>{
    pathOf(name)
    if(Object.hasOwn(raw,name)||(size+=n)>LIMIT||Object.keys(raw).length>=4096)throw Error('文件重复或超出 256 MiB / 4096 个文件限制')
  }
  if(list.length===1&&/\.zip$/i.test(list[0].name)){
    if(list[0].size>LIMIT)throw Error('压缩包过大')
    const zip=unzipSync(new Uint8Array(await list[0].arrayBuffer()),{filter:f=>{
      if(f.name.endsWith('/'))return false
      check(f.name,f.originalSize)
      raw[f.name]=null
      return true
    }})
    for(const [name,data] of Object.entries(zip))raw[name]=new Blob([data])
  }else for(const f of list){
    const name=f.webkitRelativePath||f.name
    check(name,f.size)
    raw[name]=f
  }
  const names=Object.keys(raw),prefix=names[0]?.split('/')[0]+'/'
  const files=Object.fromEntries(names.map(n=>[names.every(k=>k.startsWith(prefix))?n.slice(prefix.length):n,raw[n]]))
  const manifest=files['opengame.json']
  const title=list[0].webkitRelativePath?.split('/')[0]||list[0].name.replace(/\.(html?|zip)$/i,'')
  const source=address||'local/'+await digest(JSON.stringify(await Promise.all(Object.keys(files).sort().map(async k=>[k,await digest(files[k])]))))
  const pkg=manifest?await identify(JSON.parse(await manifest.text()),source):await indexPackage(files,source,{title})
  for(const f of pkg.files){
    if(!files[f.path])throw Error(`缺少 ${f.path}`)
    await checkBlob(f,files[f.path])
  }
  if(address)pkg.format='zip'
  staged.set(pkg,files)
  if(!address)await persistPackage(pkg)
  return pkg
}
function session(pkg){
  return library.sessions[pkg.id]??=newSession()
}
async function add(pkg,activate=true){
  await persistPackage(pkg)
  const previous=library.current,preferred=library.preferred[pkg.family]
  const item=library.games.find(g=>g.id===pkg.id)||pkg
  if(item===pkg){
    if(pkg.format&&!pkg.base&&!pkg.edition){
      pkg.edition=1+Math.max(0,...library.games.filter(x=>x.family===pkg.family&&!x.base).map(x=>x.edition||1))
    }
    library.games.unshift(item)
  }
  if(!item.link){
    session(item)
    if(activate&&ready(item))activateGame(item)
  }
  try{await save()}catch(e){
    if(item===pkg)library.games=library.games.filter(x=>x!==item)
    library.current=previous
    if(pkg.family)library.preferred[pkg.family]=preferred
    throw e
  }
  return item
}
async function fork(pkg,path,text){
  pathOf(path)
  const blob=new Blob([text])
  const sha256=await digest(blob)
  const files=pkg.files.map(f=>f.path===path?{...f,sha256,size:blob.size}:f)
  if(!files.some(f=>f.path===path))throw Error('文件不存在')
  const info={...describe(pkg),files,version:`二创 ${sha256.slice(0,6)}`}
  if(pkg.protocolVersion){
    info.release={id:'remix-'+(await digest(pkg.id+path+sha256)).slice(0,20),previous:pkg.release.id,notes:'个人二创 · '+path}
    info.save={...pkg.save,compatibility:undefined}
  }
  const copy=await identify(info,pkg.source)
  await storage.put(sha256,blob)
  return {...copy,remote:pkg.remote,base:pkg.id,lastPublication:pkg.protocolVersion?publication(pkg):undefined}
}
async function bundle(pkg){
  const files={}
  for(const f of pkg.files)files[f.path]=new Uint8Array(await (await loader(pkg).need(f.path)).arrayBuffer())
  files['opengame.json']=new TextEncoder().encode(JSON.stringify(describe(pkg),null,2))
  return new Blob([zipSync(files,{level:0})],{type:'application/zip'})
}
async function clean(){
  const keep=new Set([...library.games,library.draft?.pkg].filter(Boolean).flatMap(p=>p.files.map(f=>f.sha256)))
  const unused=[...have].filter(k=>!keep.has(k))
  const tx=db.transaction('assets','readwrite')
  for(const k of unused)tx.objectStore('assets').delete(k)
  await new Promise((ok,fail)=>{tx.oncomplete=ok;tx.onabort=()=>fail(tx.error)})
  for(const k of unused)have.delete(k)
  return unused.length
}

export { activateGame, stage, readVersion, persistPackage, library, save, bytes, missing, ready, loader, resume, pause, jobs, issues, urlPackage, unpack, session, add, fork, bundle, clean }
