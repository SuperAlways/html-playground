const version='opengame-shell-7'
const path=s=>new URL(s,self.registration.scope).href
const shell=['./','index.html','app.js','mobile.js','protocol.js','studio.js','studio-ui.js','snapshot.js','versions.js','library.js','icons.js','installer.js','player.js','session.js','qinglan/core.js','style.css','manifest.webmanifest','vendor/fflate.js','art/icon.png','art/icon512.png','art/harbor.jpg','art/fight.jpg','art/lantern.jpg'].map(path)
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(cache=>cache.addAll(shell))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
  for(const k of await caches.keys())if(k.startsWith('opengame-shell-')&&k!==version)await caches.delete(k)
  await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url)
  if(e.request.method!=='GET')return
  if(e.request.mode==='navigate')u.search=''
  if(!shell.includes(u.href)||u.href===path('qinglan/core.js')&&e.request.destination!=='script')return
  e.respondWith((async()=>{
    const cache=await caches.open(version)
    return await cache.match(u.href)||fetch(e.request)
  })())
})
