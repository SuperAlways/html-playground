import {extensions} from './protocol.js'

const LIMIT = 256 * 1024 * 1024
const encoder = new TextEncoder()
async function digest(value) {
  const bytes = value instanceof Blob ? await value.arrayBuffer() : encoder.encode(value)
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), n => n.toString(16).padStart(2,'0')).join('')
}
function pathOf(key) {
  if (typeof key !== 'string' || key.length > 500 || /[\\:%?#\x00-\x1f]/.test(key)
      || key.split('/').some(part => ['', '.', '..', '__proto__', 'constructor','prototype'].includes(part))) {
    throw Error(`无效的资源路径 ${key}`)
  }
  return key
}
function validate(input) {
  const {entry='index.html',files}=input
  if (!Array.isArray(files) || !files.length || files.length>4096) throw Error('清单文件数量无效')
  const byPath = new Map()
  let bytes=0
  for (const {path,sha256,size,phase='start'} of files) {
    pathOf(path)
    if (typeof sha256!=='string' || byPath.has(path) || !/^[0-9a-f]{64}$/.test(sha256) || !Number.isSafeInteger(size) || size<0 ||
        !['start','next','later'].includes(phase) || (bytes+=size)>LIMIT) throw Error(`清单或体积无效 ${path}`)
    byPath.set(path,{path,sha256,size,phase})
  }
  if (!/\.html?$/i.test(entry)||byPath.get(entry)?.phase!=='start') throw Error('缺少启动 HTML 文件')
  for (const k of ['cover','story','rules']) if(input[k] && !byPath.has(input[k]))throw Error(`清单缺少 ${k}`)
  const str = (key,fallback) => typeof input[key]==='string' && input[key].trim() ? input[key].trim().slice(0,110) : fallback
  const modifiers=input.modifiers??[]
  if(!Array.isArray(modifiers)||modifiers.length>20||modifiers.some(field=>
    !field||typeof field.key!=='string'||!/^[A-Za-z][A-Za-z0-9_]{0,40}$/.test(field.key)||
    ['constructor','prototype'].includes(field.key)||typeof field.label!=='string'||field.label.length>32||
    !Number.isSafeInteger(field.min)||!Number.isSafeInteger(field.max)||field.min>field.max))throw Error('数值修改范围无效')
  return {...extensions(input,byPath),entry, modifiers:modifiers.map(({key,label,min,max})=>({key,label,min,max})), title:str('title',entry),version:str('version','1.0'),key:str('id',entry),cover:input.cover||'',story:input.story||'',rules:input.rules||'',files:[...byPath.values()].sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)}
}
async function identify(input,source) {
  const meta=validate(input)
  const family=await digest(JSON.stringify([source,meta.key]))
  const id=await digest(JSON.stringify([family,meta]))
  return {...meta,id,family,source}
}
async function indexPackage(blobs,source,description={}) {
  const paths=Object.keys(blobs).map(pathOf)
  const choices=paths.filter(k=>/\.html?$/i.test(k))
  const entry=description.entry || (paths.includes('index.html')?'index.html':choices.length===1?choices[0]:'')
  if (!entry) throw Error('需要明确的 index.html 入口')
  const files=[]
  for(const path of paths)files.push({path,sha256:await digest(blobs[path]),size:blobs[path].size})
  return identify({...description,entry,files},source)
}
function locate(url) {
  const u=new URL(url)
  if (u.username || u.password || !(u.protocol==='https:' || (u.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))) throw Error('仅支持 HTTPS 或本机开发地址')
  u.hash=''
  return u.href
}
function fileUrl(base,path) {
  return new URL(pathOf(path).split('/').map(encodeURIComponent).join('/'),base).href
}
async function checkBlob(file,blob){
  if(blob.size!==file.size || await digest(blob)!==file.sha256)throw Error(`校验失败 ${file.path}，原版本仍保留`)
  return blob
}
class Download {
  constructor(pkg,storage,fetchFile){
    this.pkg=pkg
    this.storage=storage
    this.fetchFile=fetchFile
    this.pending=new Map()
  }
  async need(path,signal){
    const file=this.pkg.files.find(f=>f.path===path)
    if(!file)throw Error(`清单里没有 ${path}`)
    const hit=await this.storage.get(file.sha256)
    if(hit)return hit
    if(this.pending.has(file.sha256)){
      try{return await this.pending.get(file.sha256)}
      catch(e){if(!signal&&e.name==='AbortError')return this.need(path); throw e}
    }
    const request=(async()=>{
      const blob=await checkBlob(file,await this.fetchFile(file,signal))
      await this.storage.put(file.sha256,blob)
      return blob
    })()
    this.pending.set(file.sha256,request)
    try{return await request}finally{this.pending.delete(file.sha256)}
  }
  async load(through='later',signal,progress=()=>{}){
    for(const phase of ['start','next','later']){
      for(const file of this.pkg.files.filter(f=>f.phase===phase)){
        signal?.throwIfAborted()
        await this.need(file.path,signal)
        progress(file)
      }
      if(phase===through)return
    }
  }
}

export { validate, digest, pathOf, indexPackage, identify, locate, fileUrl, checkBlob, Download, LIMIT }
