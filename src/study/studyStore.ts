import { create } from 'zustand'
import type { Attempt, DisplayPolicy, ReaderSet, Response, StudyCase } from './contract'
import { policyProjections } from './targetProjection'
import type { LoadedReaderSet } from './readerSet'
import type { Receipt, Transport } from './transport'
import type { LoadedTeaching } from './teaching'
import type { ImageOverlay, ReferenceLabel } from './privateKey'
interface StudyState {
  teaching:LoadedTeaching|null
  loadTeaching:(teaching:LoadedTeaching)=>void

  learnRotationPaused:boolean
  setLearnRotationPaused:(paused:boolean)=>void

  learnCrossLinesOn:boolean
  setLearnCrossLinesOn:(on:boolean)=>void

  learnModelTipSeen:boolean
  setLearnModelTipSeen:(seen:boolean)=>void
  loaded:LoadedReaderSet|null
  attempt:Attempt|null
  responses:Record<string,Response>
  caseId:string|null
  targetId:string|null
  focusedImageId:string|null
  sliceIndices:Record<string,number>
  laxKind:'4CH'|'2CH'|'3CH'
  crossReferenceOn:boolean
  authorEligible:boolean
  referenceLabelsDefaultOn:boolean
  referenceLabelsOn:boolean
  referenceLabels:Record<string,ReferenceLabel>|null

  referenceOverlays:Record<string,ImageOverlay|null>
  revision:number
  idempotencyKey:string
  submittedRevision:number|null
  receipt:Receipt|null
  error:string|null
  generation:number
  load:(loaded:LoadedReaderSet)=>void
  start:(name:string,prior:boolean|null,transport:Transport)=>Promise<void>
  selectCase:(id:string)=>void
  selectTarget:(id:string)=>void
  setSlice:(stackId:string,index:number)=>void
  focus:(imageId:string)=>void
  setLax:(kind:'4CH'|'2CH'|'3CH')=>void
  returnToTarget:()=>void
  respond:(response:Response)=>void
  toggleCrossReference:()=>void
  markAuthorReview:()=>void
  showReferenceLabels:(labels:ReferenceLabel[])=>void
  hideReferenceLabels:()=>void
  setReferenceOverlay:(attemptId:string,imageId:string,overlay:ImageOverlay|null)=>void
  submit:(transport:Transport)=>Promise<void>
  saveDraft:(transport:Transport)=>Promise<void>
  reset:()=>void
}
const initial=()=>({loaded:null,attempt:null,responses:{},caseId:null,targetId:null,focusedImageId:null,sliceIndices:{},laxKind:'4CH' as const,crossReferenceOn:true,authorEligible:false,referenceLabelsDefaultOn:false,referenceLabelsOn:false,referenceLabels:null,referenceOverlays:{},revision:0,idempotencyKey:'',submittedRevision:null,receipt:null,error:null,generation:0})
const stackImages=(c:StudyCase,stackId:string)=>c.images.filter(i=>i.stackId===stackId).toSorted((a,b)=>a.stackOrder-b.stackOrder)

function selection(c:StudyCase,policy:DisplayPolicy|undefined,targetId=c.targets[0]?.targetId) {
  const target=c.targets.find(t=>t.targetId===targetId)
  const im=c.images.find(im=>im.imageId===target?.carryingImageId)
  const sliceIndices:Record<string,number>={}
  for(const stackId of new Set(c.images.map(i=>i.stackId))) sliceIndices[stackId]=Math.floor(stackImages(c,stackId).length/2)
  if(im) sliceIndices[im.stackId]=stackImages(c,im.stackId).findIndex(i=>i.imageId===im.imageId)
  const projections=policy?policyProjections(policy,c,target):new Map()
  for(const [stackId,projection] of projections) sliceIndices[stackId]=projection.index

  const rings=[...projections.values()].filter(p=>p.inside).map(p=>({p,kind:c.images.find(i=>i.imageId===p.imageId)?.viewKind}))
    .filter((x):x is {p:typeof x.p;kind:'4CH'|'2CH'|'3CH'}=>x.kind!==undefined&&x.kind!=='SAX').toSorted((a,b)=>a.p.distanceMm-b.p.distanceMm)
  const four=rings.find(r=>r.kind==='4CH')
  const ringView=four&&four.p.distanceMm<=halfStep(c,'4CH')+1e-6?'4CH' as const:rings[0]?.kind
  return {caseId:c.caseId,targetId:target?.targetId??null,focusedImageId:im?.imageId??null,sliceIndices,laxKind:im&&im.viewKind!=='SAX'?im.viewKind:ringView??'4CH' as const}
}

function halfStep(c:StudyCase,kind:'4CH'|'2CH'|'3CH') {
  const [a,b]=c.images.filter(i=>i.viewKind===kind).toSorted((x,y)=>x.stackOrder-y.stackOrder)
  if(!a?.geometry||!b?.geometry)return 0
  const m=a.geometry.pixelToPatient,q=b.geometry.pixelToPatient,n=[m[2],m[6],m[10]],len=Math.hypot(n[0],n[1],n[2])||1
  return Math.abs((q[3]-m[3])*n[0]+(q[7]-m[7])*n[1]+(q[11]-m[11])*n[2])/len/2
}
export function assignedTargets(set:ReaderSet) {return set.cases.filter(c=>c.status==='ready').flatMap(c=>c.targets)}
export function denominators(state:Pick<StudyState,'loaded'|'responses'>) {
  const targets=state.loaded?assignedTargets(state.loaded.set):[]
  return {total:targets.length,answered:targets.filter(t=>['answered','uncertain','not_evaluable'].includes(state.responses[t.targetId]?.state)).length,unanswered:targets.filter(t=>!state.responses[t.targetId]||state.responses[t.targetId].state==='unanswered').length}
}
export function markerFor(state:Pick<StudyState,'loaded'|'caseId'|'targetId'>,imageId:string) {
  const t=state.loaded?.set.cases.find(c=>c.caseId===state.caseId)?.targets.find(t=>t.targetId===state.targetId)
  return t?.carryingImageId===imageId?t:null
}

export function projectionFor(state:Pick<StudyState,'loaded'|'caseId'|'targetId'>,imageId:string) {
  const set=state.loaded?.set,c=set?.cases.find(c=>c.caseId===state.caseId),t=c?.targets.find(t=>t.targetId===state.targetId),im=c?.images.find(i=>i.imageId===imageId)
  if(!set||!c||!t||!im)return null
  const projection=policyProjections(set.displayPolicy,c,t).get(im.stackId)
  return projection?.imageId===imageId&&projection.inside?{targetId:t.targetId,displayNumber:t.displayNumber,pointPx:projection.pointPx,distanceMm:projection.distanceMm}:null
}
export const createStudyStore=()=>create<StudyState>((set,get)=>({
  ...initial(),
  teaching:null,
  learnRotationPaused:false,
  setLearnRotationPaused:learnRotationPaused=>set({learnRotationPaused}),
  learnCrossLinesOn:true,
  setLearnCrossLinesOn:learnCrossLinesOn=>set({learnCrossLinesOn}),
  learnModelTipSeen:false,
  setLearnModelTipSeen:learnModelTipSeen=>set({learnModelTipSeen}),
  loadTeaching:teaching=>set({teaching}),
  reset:()=>set({...initial(),teaching:null,learnRotationPaused:false,learnCrossLinesOn:true,learnModelTipSeen:false,generation:get().generation+1}),
  load:loaded=>{
    const c=loaded.set.cases.find(c=>c.status==='ready')
    set({...initial(),loaded,generation:get().generation+1,crossReferenceOn:loaded.set.displayPolicy.crossReferenceDefault,...(c?selection(c,loaded.set.displayPolicy):{})})
  },
  start:async(name,prior,transport)=>{
    const s=get();if(!s.loaded||s.attempt) return
    const manifest=s.loaded.set
    const responses=Object.fromEntries(assignedTargets(manifest).map(t=>[t.targetId,{targetId:t.targetId,state:'unanswered' as const,selectedRegionId:null,comment:''}]))
    const attempt:Attempt={participantId:crypto.randomUUID(),displayName:name,priorParticipationSelfReport:prior,attemptId:crypto.randomUUID(),assignedCaseIds:manifest.cases.filter(c=>c.status==='ready').map(c=>c.caseId),setId:manifest.setId,setVersion:manifest.setVersion,teachingVersion:manifest.teachingVersion,namingVersion:manifest.namingVersion,appVersion:'study-b1',startedAt:new Date().toISOString(),submittedAt:null,status:'editing',crossReferenceDefault:manifest.displayPolicy.crossReferenceDefault,toggleUsage:[],responses:Object.values(responses)}
    const started=await transport.startSession(manifest,attempt)
    if(get().generation!==s.generation) return
    const active=started?.attempt??attempt
    set({attempt:active,authorEligible:started?.authorEligible===true,referenceLabelsDefaultOn:started?.referenceLabelsDefaultOn===true,responses:Object.fromEntries(active.responses.map(r=>[r.targetId,r])),revision:started?.revision??0,crossReferenceOn:active.toggleUsage.at(-1)?.on??active.crossReferenceDefault,idempotencyKey:crypto.randomUUID()})
  },
  selectCase:id=>{const c=get().loaded?.set.cases.find(c=>c.caseId===id&&c.status==='ready');if(c) set({...selection(c,get().loaded?.set.displayPolicy),generation:get().generation+1,error:null})},

  selectTarget:id=>{const c=get().loaded?.set.cases.find(c=>c.status==='ready'&&c.targets.some(t=>t.targetId===id));if(c) set({...selection(c,get().loaded?.set.displayPolicy,id),generation:get().generation+1})},
  setSlice:(stackId,index)=>{
    const s=get(),c=s.loaded?.set.cases.find(c=>c.caseId===s.caseId),images=c?stackImages(c,stackId):[]
    if(!images.length) return
    const next=Math.min(images.length-1,Math.max(0,Math.round(index)))
    set({sliceIndices:{...s.sliceIndices,[stackId]:next},focusedImageId:images[next].imageId,generation:s.generation+1})
  },
  focus:id=>{if(get().loaded?.set.cases.find(c=>c.caseId===get().caseId)?.images.some(i=>i.imageId===id)) set({focusedImageId:id})},

  setLax:kind=>{
    const s=get(),c=s.loaded?.set.cases.find(c=>c.caseId===s.caseId),stackId=c?.images.find(i=>i.viewKind===kind)?.stackId
    if(!c||stackId===undefined) return
    const nearest=policyProjections(s.loaded!.set.displayPolicy,c,c.targets.find(t=>t.targetId===s.targetId)).get(stackId)?.index
    const images=stackImages(c,stackId),index=nearest??Math.min(images.length-1,s.sliceIndices[stackId]??Math.floor(images.length/2))
    set({laxKind:kind,focusedImageId:images[index].imageId,sliceIndices:{...s.sliceIndices,[stackId]:index},generation:s.generation+1})
  },
  returnToTarget:()=>{const s=get();if(s.targetId) s.selectTarget(s.targetId)},
  respond:r=>{
    const s=get();if(s.attempt?.status!=='editing'||!s.responses[r.targetId]) return
    if(['answered','uncertain'].includes(r.state)&&!s.loaded?.set.segmentChoices.some(c=>c.id===r.selectedRegionId)) throw new Error('RESPONSE_REGION')
    if(!['unanswered','answered','uncertain','not_evaluable'].includes(r.state)) throw new Error('RESPONSE_STATE')
    const response={...r,selectedRegionId:['unanswered','not_evaluable'].includes(r.state)?null:r.selectedRegionId}
    const responses={...s.responses,[r.targetId]:response}
    set({responses,attempt:{...s.attempt,responses:Object.values(responses)},revision:s.revision+1,error:null,...(s.submittedRevision!==null?{idempotencyKey:crypto.randomUUID(),submittedRevision:null}:{})})
  },
  toggleCrossReference:()=>{
    const s=get();if(!s.attempt||s.attempt.status!=='editing') return
    const on=!s.crossReferenceOn
    set({crossReferenceOn:on,revision:s.revision+1,attempt:{...s.attempt,toggleUsage:[...s.attempt.toggleUsage,{at:new Date().toISOString(),on}]},...(s.submittedRevision!==null?{idempotencyKey:crypto.randomUUID(),submittedRevision:null}:{})})
  },

  markAuthorReview:()=>{
    const s=get();if(!s.attempt||s.attempt.status!=='editing'||s.attempt.authorReview) return
    set({attempt:{...s.attempt,authorReview:true},revision:s.revision+1,...(s.submittedRevision!==null?{idempotencyKey:crypto.randomUUID(),submittedRevision:null}:{})})
  },
  showReferenceLabels:labels=>{
    const s=get();if(!s.attempt||s.attempt.status!=='editing') return
    const targets=new Set(s.attempt.responses.map(r=>r.targetId))
    s.markAuthorReview()
    set({referenceLabelsOn:true,referenceLabels:Object.fromEntries(labels.filter(l=>targets.has(l.targetId)).map(l=>[l.targetId,l]))})
  },
  hideReferenceLabels:()=>set({referenceLabelsOn:false}),
  setReferenceOverlay:(attemptId,imageId,overlay)=>{
    const s=get();if(s.attempt?.attemptId!==attemptId||!s.attempt.authorReview) return
    set({referenceOverlays:{...s.referenceOverlays,[imageId]:overlay}})
  },
  saveDraft:async transport=>{const s=get();if(s.attempt?.status==='editing') await transport.saveDraft(s.attempt,s.revision)},
  submit:async transport=>{
    const s=get();if(!s.attempt||s.attempt.status!=='editing') return
    const snapshot=s.attempt, id=snapshot.attemptId
    set({attempt:{...snapshot,status:'submitting'},submittedRevision:s.revision,error:null})
    try {
      await transport.saveDraft(snapshot,s.revision)
      const receipt=await transport.submit(snapshot,s.revision,s.idempotencyKey)
      if(get().attempt?.attemptId!==id) return
      set({attempt:{...snapshot,status:'submitted',submittedAt:receipt.submittedAt},receipt})
    } catch(e) {
      if(get().attempt?.attemptId===id) set({attempt:snapshot,error:e instanceof Error?e.message:'SUBMIT_FAILED'})
    }
  },
}))
export const useStudyStore=createStudyStore()
