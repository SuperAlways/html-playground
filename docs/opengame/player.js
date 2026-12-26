const types={html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',png:'image/png',jpeg:'image/jpeg',jpg:'image/jpeg',gif:'image/gif',svg:'image/svg+xml',webp:'image/webp',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',mp4:'video/mp4',woff2:'font/woff2',wasm:'application/wasm'}
const mime=path=>types[path.split('.').pop().toLowerCase()]||'application/octet-stream'
const asUrl=blob=>new Promise((ok,fail)=>{
  const reader=new FileReader()
  reader.onload=()=>ok(reader.result)
  reader.onerror=()=>fail(reader.error)
  reader.readAsDataURL(blob)
})
// Runs inside the opaque origin. A private port belongs to one launch only.
function bridge(base,storage64){
  const ch=new MessageChannel()
  const requests=new Map()
  let n=0
  ch.port1.onmessage=({data:{id,value,error}})=>{
    const request=requests.get(id)
    if(!request)return
    requests.delete(id)
    if(error)request.reject(Error(error))
    else request.resolve(value)
  }
  parent.postMessage('og-ready','*',[ch.port2])
  const call=(type,payload)=>new Promise((resolve,reject)=>{
    requests.set(++n,{resolve,reject})
    ch.port1.postMessage({type,payload,id:n})
  })
  const storage=new Map(Object.entries(JSON.parse(decodeURIComponent(storage64))))
  const sync=()=>call('storage',Object.fromEntries(storage))
  Object.defineProperty(window,'localStorage',{value:{
    get length(){return storage.size},key:i=>[...storage.keys()][i]??null,
    getItem:k=>storage.get(String(k))??null,
    setItem(k,v){storage.set(String(k),String(v));sync()},
    removeItem(k){storage.delete(String(k));sync()},
    clear(){storage.clear();sync()}
  }})
  window.OpenGame={ready:call('init'),save:(state,boost=0)=>call('save',{state,boost}),pause:()=>call('pause'),loading:value=>call('loading',value)}
  const nativeFetch=window.fetch
  window.fetch=async (input,opts)=>{
    const u=new URL(input.url||input,base)
    if(['data:','blob:'].includes(u.protocol))return nativeFetch(input,opts)
    if(u.origin!=='https://game.invalid')throw Error('只允许读取游戏包内文件')
    const path=decodeURIComponent(u.pathname.slice(1))
    const file=await call('read',path)
    return new Response(file,{headers:{'Content-Type':file.type}})
  }
  addEventListener('keydown',e=>{if(e.key==='Escape')window.OpenGame.pause()})
}
async function page(pkg,load,storage){
  const template=document.createElement('template')
  template.innerHTML=await (await load(pkg.entry)).text()
  const origin='https://game.invalid/'
  const base=new URL(pkg.entry,origin).href
  const local=(src,from=base)=>{
    const target=new URL(src,from)
    if(target.origin!==new URL(base).origin)throw Error('外部资源需要随包提供')
    return decodeURIComponent(target.pathname.slice(1))
  }
  const cache=new Map()
  async function resource(path,chain=[]){
    if(cache.has(path))return cache.get(path)
    if(chain.includes(path))throw Error('暂不支持循环模块依赖')
    let blob=await load(path)
    const type=mime(path)
    if(type==='text/javascript'||type==='text/css'){
      let text=await blob.text()
      const pattern=type==='text/css'?/url\(\s*["']?([^"')\s]+)["']?\s*\)/g:/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"](\.{1,2}\/[^'"]+)['"]/g
      for(const [match,src] of [...text.matchAll(pattern)]){
        if(/^(?:data:|blob:|#)/.test(src))continue
        const href=await resource(local(src,new URL(path,origin)),[...chain,path])
        text=text.replace(match,()=>match.replace(src,()=>href))
      }
      blob=new Blob([text])
    }
    const href=await asUrl(blob.slice(0,blob.size,type))
    cache.set(path,href)
    return href
  }
  const root=template.content
  for(const el of root.querySelectorAll('base,meta[http-equiv],link:not([rel=stylesheet])'))el.remove()
  for(const el of root.querySelectorAll('[src],[poster],link[href]')){
    for(const attr of ['src','poster','href']){
      const src=el.getAttribute(attr)
      if(src&&!/^(data:|blob:|#)/.test(src))el.setAttribute(attr,await resource(local(src)))
    }
  }
  const policy="default-src 'none'; script-src 'unsafe-inline' data: blob:; style-src 'unsafe-inline' data: blob:; img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src blob: data:; worker-src blob:; base-uri 'none'; form-action 'none'"
  const code=`(${bridge.toString()})(${JSON.stringify(base)},${JSON.stringify(encodeURIComponent(JSON.stringify(storage)))})`
  return `<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="${policy}"><script>${code.replaceAll('</','<\\/')}</script>`+template.innerHTML
}
async function mount(container,pkg,load,session,commit,pause,report){
  const html=await page(pkg,load,session.storage)
  const iframe=document.createElement('iframe')
  iframe.title=pkg.title
  iframe.sandbox='allow-scripts allow-pointer-lock'
  iframe.referrerPolicy='no-referrer'
  let active=true,port
  const onMessage=event=>{
    if(event.source!==iframe.contentWindow||event.data!=='og-ready'||!event.ports[0]||port)return
    port=event.ports[0]
    port.onmessage=async({data:{type,payload,id}})=>{
      if(!active)return
      try{
        let value
        if(type==='init')value={state:session.state,boost:session.boost,version:pkg.version}
        else if(type==='read'){
          const blob=await load(payload)
          value=blob.slice(0,blob.size,mime(payload))
        }else if(type==='save')await commit({state:JSON.parse(JSON.stringify(payload.state)),boost:payload.boost})
        else if(type==='storage')await commit({storage:JSON.parse(JSON.stringify(payload))})
        else if(type==='loading'){
          for(const b of document.querySelectorAll('#bar button:not([data-a=exit]):not([data-a=full])'))b.disabled=!!payload
        }else if(type==='pause')pause()
        else throw Error('未知请求')
        if(active)port.postMessage({id,value})
      }catch(e){
        if(active){port.postMessage({id,error:e.message});report(e.message)}
      }
    }
  }
  window.addEventListener('message',onMessage)
  iframe.srcdoc=html
  container.replaceChildren(iframe)
  return ()=>{
    active=false
    port?.close()
    window.removeEventListener('message',onMessage)
    iframe.remove()
  }
}

export { mount, asUrl, mime }
