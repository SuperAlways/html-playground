import {digest,pathOf,indexPackage,identify,locate,fileUrl,checkBlob,Download,LIMIT} from './installer.js'
import {zipSync,unzipSync} from './vendor/fflate.js'
import {newSession} from './session.js'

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
  if(!r.ok)throw Error(`下载失败 HTTP ${r.status}`)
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
  return new Blob(chunks)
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
  jobs.get(pkg.id)?.abort()
  await save()
}
async function urlPackage(address){
  const url=locate(address)
  const manifest=new URL('opengame.json',url).href
  const strict=/\/opengame\.json($|\?)/i.test(url)
  let file
  try{file=await retrieve(strict?url:manifest,AbortSignal.timeout(20000),2*1024*1024)}
  catch(e){
    if(strict)throw e
    return {link:url,id:await digest(url),title:new URL(url).hostname,files:[],version:'网页链接',source:url}
  }
  const pkg=await identify(JSON.parse(await file.text()),strict?url:manifest)
  return {...pkg,remote:true}
}
async function unpack(list){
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
  const source='local/'+await digest(JSON.stringify(await Promise.all(Object.keys(files).sort().map(async k=>[k,await digest(files[k])]))))
  const pkg=manifest?await identify(JSON.parse(await manifest.text()),source):await indexPackage(files,source,{title})
  for(const f of pkg.files){
    if(!files[f.path])throw Error(`缺少 ${f.path}`)
    await checkBlob(f,files[f.path])
  }
  for(const f of pkg.files)if(!have.has(f.sha256))await storage.put(f.sha256,files[f.path])
  return pkg
}
function session(pkg){
  return library.sessions[pkg.id]??=newSession()
}
async function add(pkg){
  const item=library.games.find(g=>g.id===pkg.id)||pkg
  if(item===pkg)library.games.unshift(item)
  if(!item.link){
    session(item)
    if(ready(item))library.current=item.id
  }
  await save()
  return item
}
async function fork(pkg,path,text){
  pathOf(path)
  const blob=new Blob([text])
  const sha256=await digest(blob)
  const files=pkg.files.map(f=>f.path===path?{...f,sha256,size:blob.size}:f)
  if(!files.some(f=>f.path===path))throw Error('文件不存在')
  const copy=await identify({...pkg,id:pkg.key,files,version:`二创 ${sha256.slice(0,6)}`},pkg.source)
  await storage.put(sha256,blob)
  return {...copy,remote:pkg.remote,base:pkg.id}
}
async function bundle(pkg){
  const files={}
  for(const f of pkg.files)files[f.path]=new Uint8Array(await (await loader(pkg).need(f.path)).arrayBuffer())
  const {key,title,version,entry,story,rules,cover,modifiers}=pkg
  files['opengame.json']=new TextEncoder().encode(JSON.stringify({id:key,title,version,entry,story,rules,cover,modifiers,files:pkg.files},null,2))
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

export { library, save, bytes, missing, ready, loader, resume, pause, jobs, issues, urlPackage, unpack, session, add, fork, bundle, clean }
