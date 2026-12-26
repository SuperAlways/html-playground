function initial(){
  return {month:3,place:'town',count:0,training:0,round:0,hp:100,passed:false,likes:{qinghe:40,lin:33},notice:''}
}
function validateRules(r) {
  const used=new Set(['gate','hit','town','train','month','walk','confess','cave','retry'])
  if (!Array.isArray(r.routes)||r.routes.length>8)throw Error('支线数量不正确')
  for(const item of r.routes){
    if(!item||typeof item.id!=='string'||!/^[a-z][a-z0-9_]{0,24}$/.test(item.id)||used.has(item.id)||
      typeof item.label!=='string'||!item.label.trim()||item.label.length>16||
      typeof item.result!=='string'||!item.result.trim()||item.result.length>240)throw Error('支线需要独立 ID、选项和结果')
    used.add(item.id)
  }
  return r
}
function proposal(base,{id,label,result}) {
  return validateRules({...base,routes:[...base.routes,{id,label,result}]})
}
function applyAction(state,action){
  const s=structuredClone(state)
  if (action.type==='invite'&&action.person==='qinghe'&&s.month===3&&!s.invite){
    s.invite=4
  }else if(action.type==='cancel'&&s.invite){
    delete s.invite
  }else if(action.type==='affinity'&&['lin','qinghe'].includes(action.person)&&Number.isInteger(action.value)&&action.value>=0&&action.value<=100){
    s.likes[action.person]=action.value
  }else throw Error('当前人物、月份或数值不符合条件')
  return s
}
function play(state,action,rules,boost=0){
  const s=structuredClone(state)
  s.count++
  s.notice=''
  const route=rules.routes.find(r=>r.id===action)
  if (action==='town')s.place='town'
  else if(action==='train'&&s.place==='town'){
    s.training=Math.min(4,s.training+1)
    s.notice='修行有成，攻击力 '+(20+5*s.training)
  }else if(action==='gate'){
    s.place='gate'; s.round=0;s.hp=100
  }else if(s.place==='gate'&&route){
    s.passed=true;s.place='summit';s.notice=route.result
  }else if(s.place==='gate'&&action==='hit'){
    s.round++
    const atk=boost||20+5*s.training
    s.hp=Math.max(0,s.hp-atk)
    s.notice=`第 ${s.round} 剑 · 造成 ${atk} 点伤害`
    if(!s.hp){s.passed=true;s.place='summit';s.notice='第三声钟前，山门向你敞开。'}
    else if(s.round===3){s.place='lost';s.notice='钟声已落，回村修行或另寻过关之法。'}
  }else if(action==='cave'&&s.passed){
    s.place='cave'
  }else if(action==='month'&&s.place==='town'){
    s.month++
    if(s.month===s.invite){
      delete s.invite;s.likes.qinghe=Math.max(75,s.likes.qinghe);s.place='lantern'
    }else s.notice='又过去一个月。'
  }else if(s.place==='lantern'&&['confess','walk'].includes(action)){
    s.partner=action==='confess'&&s.likes.qinghe>=75
    s.place='town'
    s.notice=s.partner?'沈青禾答应了。明年灯会，还在桥上见。':'两盏河灯，一路并肩漂向远方。'
  }else throw Error('这里还不能这么做')
  return s
}
function verifyRules(rules){
  validateRules(rules)
  const start=play(initial(),'gate',rules)
  for(const route of rules.routes) if(!play(start,route.id,rules).passed)throw Error('支线无法通关')
  let s=start
  for(let i=0;i<3;i++)s=play(s,'hit',rules,40)
  if(!s.passed)throw Error('战斗路线验证失败')
  return `战斗可通关，另有 ${rules.routes.length} 条支线可通关`
}

export { initial, validateRules, proposal, applyAction, play, verifyRules }
