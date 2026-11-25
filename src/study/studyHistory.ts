export type StudyView='learn'|'practice'|'test'|'viewer'
export interface StudyEntry {view:StudyView;depth:number}
type Listener=(entry:StudyEntry|null)=>void
const KEY='atlas26Study'
const listeners=new Set<Listener>(),queued:(()=>void)[]=[]
let pendingPops=0,pendingTimer:ReturnType<typeof setTimeout>|undefined

export function readStudyEntry(state:unknown=globalThis.history?.state):StudyEntry|null {
  const entry=state&&typeof state==='object'?(state as Record<string,unknown>)[KEY]:null
  if(!entry||typeof entry!=='object')return null
  const {view,depth}=entry as Record<string,unknown>
  return (view==='learn'||view==='practice'||view==='test'||view==='viewer')&&Number.isSafeInteger(depth)&&Number(depth)>=0?{view,depth:Number(depth)}:null
}
const stateFor=(entry:StudyEntry|null)=>entry?{[KEY]:entry}:null
function settle() {
  pendingPops=0;clearTimeout(pendingTimer)

  while(queued.length&&!pendingPops)queued.shift()!()
}
function whenSettled(task:()=>void) {if(pendingPops)queued.push(task);else task()}
function traverse(delta:number) {
  pendingPops++
  clearTimeout(pendingTimer)

  pendingTimer=setTimeout(settle,1500)
  history.go(delta)
}
function onPop(event:PopStateEvent) {
  if(pendingPops>0){if(--pendingPops===0)settle();return}
  const entry=readStudyEntry(event.state)
  listeners.forEach(listener=>listener(entry))
}
export function subscribeStudyHistory(listener:Listener) {
  if(!listeners.size)window.addEventListener('popstate',onPop)
  listeners.add(listener)
  return ()=>{listeners.delete(listener);if(!listeners.size)window.removeEventListener('popstate',onPop)}
}

export function pushStudyView(view:StudyView,force=false) {
  whenSettled(()=>{
    const current=readStudyEntry()
    if(current?.view===view&&!force)return
    history.pushState(stateFor({view,depth:(current?.depth??0)+1}),'')
  })
}

export function replaceStudyView(view:StudyView) {
  whenSettled(()=>{
    const current=readStudyEntry()
    history.replaceState(stateFor({view,depth:current?.depth??0}),'')
  })
}

export function backFromStudyView(view:StudyView) {
  whenSettled(()=>{
    const current=readStudyEntry()
    if(current?.view===view&&current.depth>0)traverse(-1)
  })
}

export function leaveStudyHistory() {
  whenSettled(()=>{
    const current=readStudyEntry()
    if(current&&current.depth>0)traverse(-current.depth)
  })
}

export function markStudyRoot() {
  const current=readStudyEntry()
  if(!current)history.replaceState(stateFor({view:'learn',depth:0}),'')
  else if(current.view==='viewer')history.replaceState(stateFor({view:'learn',depth:current.depth}),'')
}

export function clearStudyEntry() {
  if(readStudyEntry())history.replaceState(stateFor(null),'')
}
