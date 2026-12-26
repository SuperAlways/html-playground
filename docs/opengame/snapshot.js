import {indexPackage,pathOf,LIMIT} from './installer.js'

// Statically discover only resources inside the entry's directory. The
// template is inert and never attached to the document.
async function snapshot(address,read){
  const root=new URL('.',address)
  const raw=new URL(address)
  const entry=/\.html?$/i.test(raw.pathname)?decodeURIComponent(raw.pathname.split('/').pop()):'index.html'
  const queue=new Map([[pathOf(entry),address]])
  const files=Object.create(null)
  let title=entry,remaining=LIMIT
  function include(src,from){
    if(!src||/^(?:data:|blob:|#)/i.test(src))return
    const u=new URL(src,from)
    u.hash=''
    if(!u.href.startsWith(root.href)||src.startsWith('/')||u.username||u.password)throw Error('资源不在游戏目录内，请导入作者提供的 ZIP')
    const path=pathOf(decodeURIComponent(u.pathname.slice(root.pathname.length)))
    if(queue.has(path)&&queue.get(path)!==u.href)throw Error('同名资源参数不同，请使用 ZIP')
    queue.set(path,u.href)
    if(queue.size>512)throw Error('静态资源超过 512 个，请使用 ZIP 或清单')
  }
  function css(src,from){
    for(const m of src.matchAll(/url\(\s*['"]?([^"')\s]+)['"]?\s*\)/gi))include(m[1],from)
  }
  function js(src,from){
    for(const m of src.matchAll(/(?:\bfrom\s*|\bimport\s*(?:\(\s*)?)['"](\.{1,2}\/[^'"]+)['"]/g))include(m[1],from)
    for(const m of src.matchAll(/\bfetch\(\s*['"]([^'"]+)['"]\s*\)/g))include(m[1],address)
  }
  for(const [path,url] of queue){
    const data=await read(url,remaining)
    if(path!==entry&&/\.(?:m?js|css|json|wasm|png|webp|jpe?g|woff2?)$/i.test(path)&&
      /^\s*<(?:!doctype\s+html|html|head|title|body)\b/i.test(await data.slice(0,1024).text())){
      throw Error(path+' 返回了网页，请检查文件地址')
    }
    remaining-=data.size
    files[path]=data
    if(path===entry){
      const src=await data.text()
      if(!/<(?:!doctype|html|head|body|title|script|canvas|main|button|div|p)\b/i.test(src))throw Error('未识别到可下载的 HTML')
      const template=document.createElement('template')
      template.innerHTML=src
      const doc=template.content
      if(doc.querySelector('base[href]'))throw Error('自定义资源根目录需要作者清单')
      title=doc.querySelector('title')?.textContent.trim().slice(0,110)||raw.hostname
      for(const el of doc.querySelectorAll('[src],[poster],link[rel=stylesheet]')){
        for(const k of ['src','poster','href'])include(el.getAttribute(k),address)
      }
      for(const el of doc.querySelectorAll('script:not([src])'))js(el.textContent,address)
      for(const el of doc.querySelectorAll('style'))css(el.textContent,address)
      for(const el of doc.querySelectorAll('[style]'))css(el.getAttribute('style'),address)
    }else if(/\.m?js$/i.test(path))js(await data.text(),url)
    else if(/\.css$/i.test(path))css(await data.text(),url)
  }
  const pkg=await indexPackage(files,address,{title,entry,version:'网页快照',id:'html'})
  return {pkg:{...pkg,format:'html',tag:files[entry].tag},files}
}

export { snapshot }
