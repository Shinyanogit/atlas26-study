import { useEffect, useRef, useState } from 'react'
import type { ReaderSet, Target } from './contract'
import type { GuideEntry } from './privateKey'
import { serverTransport, StudyRequestError } from './serverTransport'
import type { ProposalPoint, TargetProposal } from './targetEditor'
export function useTargetEditor(scope:string|null,target:Target|undefined,set?:ReaderSet) {

  const [answer,setAnswer]=useState<{scope:string;editor:boolean}|null>(null),[on,setOn]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const [saved,setSaved]=useState<Record<string,TargetProposal>>({}),[drafts,setDrafts]=useState<Record<string,ProposalPoint>>({})

  const [guide,setGuide]=useState<Record<string,GuideEntry>|null|undefined>(undefined)
  const generation=useRef(0),live=useRef(scope),loadedSet=useRef(set);live.current=scope;loadedSet.current=set
  useEffect(()=>{
    const token=++generation.current
    setAnswer(null);setOn(false);setBusy(false);setError('');setSaved({});setDrafts({});setGuide(undefined)
    if(!scope)return
    void serverTransport.fetchTargetProposals().then(rows=>{
      if(token!==generation.current||live.current!==scope)return
      setAnswer({scope,editor:true});setSaved(Object.fromEntries(rows.map(p=>[p.targetId,p])))

      const current=loadedSet.current
      if(current)void serverTransport.fetchAuthorGuide(current).then(value=>{if(token===generation.current&&live.current===scope)setGuide(value)}).catch(()=>{if(token===generation.current&&live.current===scope)setGuide(null)})
      else setGuide(null)
    }).catch(()=>{if(token===generation.current&&live.current===scope)setAnswer({scope,editor:false})})
    return()=>{generation.current=token+1}
  },[scope])
  const settled=!!scope&&answer?.scope===scope,enabled=settled&&answer!.editor

  const guideAbsent=settled&&(!enabled||guide===null)
  const record=target?saved[target.targetId]:undefined
  const original:ProposalPoint|undefined=target?{carryingImageId:target.carryingImageId,pointPx:target.pointPx,note:''}:undefined
  const point=target?(drafts[target.targetId]??(record?.action==='save'?{carryingImageId:record.carryingImageId!,pointPx:record.pointPx!,note:''}:original)):undefined
  const run=async(work:()=>Promise<void>)=>{
    const token=generation.current,current=scope
    if(busy||!current)return
    setBusy(true);setError('')
    try{await work()}catch(e){if(token===generation.current&&live.current===current){setError(e instanceof Error?e.message:'Proposal could not be saved.');if(e instanceof StudyRequestError&&(e.status===403||e.status===401))setOn(false)}}
    finally{if(token===generation.current&&live.current===current)setBusy(false)}
  }
  const toggle=()=>{
    if(on){setOn(false);setError('');return}
    const token=generation.current
    void run(async()=>{const rows=await serverTransport.fetchTargetProposals();if(token===generation.current&&live.current===scope){setSaved(Object.fromEntries(rows.map(p=>[p.targetId,p])));setOn(true)}})
  }
  const change=(value:ProposalPoint)=>{if(target&&on&&!busy)setDrafts(d=>({...d,[target.targetId]:value}))}
  const write=(withdraw:boolean)=>{
    if(!target||!point||!on)return
    const id=target.targetId,token=generation.current
    void run(async()=>{
      const result=withdraw?await serverTransport.withdrawTargetProposal(id):await serverTransport.saveTargetProposal(id,{...point,note:''})
      if(token!==generation.current||live.current!==scope)return
      setSaved(s=>({...s,[id]:result}));setDrafts(d=>{const next={...d};delete next[id];return next})
    })
  }
  return {enabled,settled,on:enabled&&on,busy,error,point,record,dirty:!!target&&!!drafts[target.targetId],guide:enabled?guide??null:null,guideAbsent,toggle,change,
    reset:()=>{if(original)change(original)},save:()=>write(false),withdraw:()=>write(true)}
}
