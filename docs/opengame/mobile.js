// Examine tags outside script, style, comments and text areas. Keep source formatting.
function scan(html){
  const tags=[]
  const pattern=/<!--[\s\S]*?-->|<(script|style|textarea|title|template)\b(?:[^>"']|"[^"]*"|'[^']*')*>[\s\S]*?<\/\1\s*>|<\/?[\w:-]+\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi
  for(const match of html.matchAll(pattern)){
    const name=match[0].match(/^<([/\w:-]+)/)?.[1].toLowerCase()
    if(name)tags.push({name,text:match[0],at:match.index})
  }
  return tags
}
const viewportTag=t=>t.name==='meta'&&/\bname\s*=\s*["']?viewport(?:["'\s>])/i.test(t.text)
function inspectLayout(html){
  const tags=scan(html)
  const meta=tags.find(viewportTag)
  return {
    viewport:meta?(/width\s*=\s*device-width/i.test(meta.text)?'device':'fixed'):'missing',
    canvas:tags.some(t=>t.name==='canvas'),buttons:tags.filter(t=>t.name==='button').length,
    hasSafeArea:/safe-area-inset/.test(html),hasPointer:/pointerdown/i.test(html)
  }
}
function checkPlan({target,mode}){
  if(![40,44,48].includes(target)||!['fit','flow'].includes(mode))throw Error('请选择可用的手机布局和触控大小')
  return {target,mode}
}
function adaptLayout(html,plan){
  const {target,mode}=checkPlan(plan)
  const meta='<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'
  const css=`<style id="opengame-mobile">
@media (pointer:coarse), (max-width:900px), (max-height:500px) {
html { box-sizing:border-box; -webkit-text-size-adjust:100%; }
body { margin:0; box-sizing:border-box; max-width:100%; padding-block:max(env(safe-area-inset-top),0px) max(env(safe-area-inset-bottom),0px); padding-inline:env(safe-area-inset-left) env(safe-area-inset-right); }
:where(button, [role="button"], input[type="button"], input[type="submit"], select) { min-width:${target}px; min-height:${target}px; touch-action:manipulation; }
dialog { max-width:calc(100vw - 24px); max-height:calc(100dvh - 24px); box-sizing:border-box; overflow:auto; overscroll-behavior:contain; }
nav { flex-wrap:wrap; }
${mode==='fit'?`canvas,video { max-width:100%; max-height:100dvh; object-fit:contain; }
canvas { touch-action:none; }`:`body { overflow-y:auto; overflow-wrap:anywhere; }
main, section, article, img, video, canvas { max-width:100%; box-sizing:border-box; }
textarea,input { max-width:100%; box-sizing:border-box; }`}
}
</style>`
  const tags=scan(html)
  const vp=tags.filter(viewportTag)
  const previous=tags.find(t=>t.name==='style'&&/^<style id="opengame-mobile">/.test(t.text))
  const head=tags.find(t=>t.name==='head')||tags.find(t=>t.name==='html')
  const start=head?head.at+head.text.length:(html.match(/^\s*<!doctype[^>]*>/i)?.[0].length||0)
  const end=tags.find(t=>t.name==='/head'||t.name==='body')?.at??start
  const edits=vp.map((t,i)=>[t.at,t.text.length,i?'':meta])
  if(previous)edits.push([previous.at,previous.text.length,css])
  else edits.push([end,0,css])
  if(!vp.length)edits.push([start,0,meta])
  for(const [at,n,replace] of edits.sort((a,b)=>b[0]-a[0]))html=html.slice(0,at)+replace+html.slice(at+n)
  return html
}

export { adaptLayout, inspectLayout, checkPlan }
