import { create } from 'zustand'
import type { ReaderSet, Response } from './contract'
import { loadReaderSet, parseReaderSet, type LoadedReaderSet } from './readerSet'
import { createStudyStore } from './studyStore'

export interface LoadedPractice {
  loaded:LoadedReaderSet
  answers:Readonly<Record<string,number>>

  hasOverlay:boolean
}
export function parsePracticeAnswers(set:Pick<ReaderSet,'cases'|'segmentChoices'>,raw:unknown):Record<string,number> {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('PRACTICE_ANSWERS')
  const given=raw as Record<string,unknown>,ids=set.cases.flatMap(c=>c.targets.map(t=>t.targetId))
  const valid=(value:unknown)=>Number.isInteger(value)&&set.segmentChoices.some(choice=>choice.id===value)
  if(Object.keys(given).length!==ids.length||!ids.every(id=>valid(given[id])))throw new Error('PRACTICE_ANSWERS')
  return Object.fromEntries(ids.map(id=>[id,given[id] as number]))
}

export async function loadPractice(text:string,fetchImage:(assetId:string)=>Promise<Blob>,progress?:(loaded:number,total:number)=>void):Promise<LoadedPractice> {
  let data:unknown
  try{data=JSON.parse(text)}catch{throw new Error('PRACTICE_JSON')}
  if(!data||typeof data!=='object'||!['answers,set','answers,overlay,set'].includes(Object.keys(data).sort().join())||!['undefined','boolean'].includes(typeof (data as {overlay?:unknown}).overlay))throw new Error('PRACTICE_JSON')
  const {set,answers,overlay}=data as {set:unknown;answers:unknown;overlay?:unknown},setText=JSON.stringify(set),parsed=parseReaderSet(setText),files=new Map<string,Blob>()
  const all=parsed.cases.flatMap(c=>c.images);let count=0;progress?.(0,all.length)
  await Promise.all(all.map(async im=>{files.set(im.assetId,await fetchImage(im.assetId));progress?.(++count,all.length)}))
  const loaded=await loadReaderSet(setText,files)
  return {loaded,answers:parsePracticeAnswers(loaded.set,answers),hasOverlay:overlay===true}
}
export const practiceTargets=(set:ReaderSet)=>set.cases.filter(c=>c.status==='ready').flatMap(c=>c.targets)
export const practiceKey=(set:Pick<ReaderSet,'setId'|'setVersion'>)=>`${set.setId}/${set.setVersion}`

const DONE_KEY='atlas26.study.practiceDone'
export function storedPracticeDone():string|null {try{return localStorage.getItem(DONE_KEY)}catch{return null}}
function storePracticeDone(key:string) {try{localStorage.setItem(DONE_KEY,key)}catch{}}

export const PRACTICE_POINT_COLORS=['#22D3EE','#F8FAFC','#60A5FA','#FBBF24','#F472B6'] as const
export const PRACTICE_POINT_LABELS=['①','②','③','④','⑤','⑥','⑦','⑧','⑨'] as const

export const usePracticeStore=createStudyStore()
const blank=(targetId:string):Response=>({targetId,state:'unanswered',selectedRegionId:null,comment:''})
interface PracticeProgress {

  setKey:string|null
  setId:string|null
  responses:Record<string,Response>
  checked:Record<string,boolean>
  reviewing:boolean

  introSeen:boolean

  done:boolean
  begin:(practice:LoadedPractice)=>void
  respond:(response:Response)=>void
  check:(targetId:string)=>void
  review:(on:boolean)=>void
  seeIntro:()=>void
  restart:(practice:LoadedPractice)=>void
}
export const usePracticeProgress=create<PracticeProgress>((set,get)=>({
  setKey:null,setId:null,responses:{},checked:{},reviewing:false,introSeen:false,done:false,

  begin:practice=>{
    const key=practiceKey(practice.loaded.set)
    if(get().setKey===key&&usePracticeStore.getState().loaded===practice.loaded)return
    if(usePracticeStore.getState().loaded!==practice.loaded)usePracticeStore.getState().load(practice.loaded)
    if(get().setKey!==key)set({setKey:key,setId:practice.loaded.set.setId,responses:Object.fromEntries(practiceTargets(practice.loaded.set).map(t=>[t.targetId,blank(t.targetId)])),checked:{},reviewing:false,introSeen:false,done:storedPracticeDone()===practice.loaded.set.setId})
  },

  respond:response=>{const s=get();if(!s.responses[response.targetId]||s.checked[response.targetId])return;set({responses:{...s.responses,[response.targetId]:response}})},
  check:targetId=>{
    const s=get();if(s.responses[targetId]?.selectedRegionId==null)return
    const checked={...s.checked,[targetId]:true},all=Object.keys(s.responses).every(id=>checked[id])
    if(all&&s.setId)storePracticeDone(s.setId)
    set({checked,done:s.done||all})
  },
  review:reviewing=>set({reviewing}),
  seeIntro:()=>set({introSeen:true}),

  restart:practice=>{const done=get().done;set({setKey:null});usePracticeStore.getState().load(practice.loaded);get().begin(practice);set({done,introSeen:true})},
}))
