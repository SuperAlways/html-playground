const uid=()=>crypto.randomUUID()
const ticket=s=>s.token
function newSession(seed={}){
  return {token:uid(),history:[],state:seed.state??null,boost:seed.boost||0,storage:seed.storage||{},updated:Date.now()}
}
function update(s,token,{state=s.state,boost=s.boost,storage=s.storage}){
  if(token!==ticket(s))throw Error('进度已改变，请重新操作')
  if(JSON.stringify({state,storage}).length>120000||!Number.isInteger(boost)||boost<0||boost>100)throw Error('存档大小或数值超限')
  Object.assign(s,{state,boost,storage,updated:Date.now(),token:uid()})
}
function record(s,label){
  const {state,storage,boost}=s
  const entry=structuredClone({state,storage,boost,label,at:Date.now(),id:uid()})
  s.history.push(entry)
  if(s.history.length>32)s.history.shift()
  return entry
}
function restore(s,entry){
  record(s,'回退前')
  update(s,ticket(s),entry)
}

export { newSession, update, ticket, record, restore, uid }
