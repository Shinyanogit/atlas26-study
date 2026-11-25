import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Check, X } from 'lucide-react'
import type { Attempt, ReaderSet, Response, StudyImage } from './contract'
import type { ImageOverlay } from './privateKey'
import { PracticeViewers, ScoreRing } from './PracticeScreen'
import { describeRegion } from './regionNames'
import { useStudyStore } from './studyStore'

export const reviewAllowed=(attempt:Pick<Attempt,'status'>|null|undefined,set:Pick<ReaderSet,'resultPolicy'>|null|undefined)=>
  attempt?.status==='submitted'&&set?.resultPolicy.scoreEnabled===true&&set.resultPolicy.perTargetDisclosure==='after_session_submit'

const WALLS=[[2,'RV free wall'],[3,'Septum'],[1,'LV free wall']] as const

export function TestReview({answers,hasOverlay,fetchOverlay,onClose,keysOff=false}:{
  answers:Readonly<Record<string,number|null>>
  hasOverlay:boolean
  fetchOverlay:(image:StudyImage)=>Promise<ImageOverlay>
  onClose:()=>void
  keysOff?:boolean
}) {
  const s=useStudyStore(),set=s.loaded!.set
  const cases=useMemo(()=>set.cases.filter(c=>c.status==='ready'),[set])
  const flat=useMemo(()=>cases.flatMap(c=>c.targets),[cases])
  const c=cases.find(x=>x.caseId===s.caseId),t=c?.targets.find(x=>x.targetId===s.targetId),index=flat.findIndex(x=>x.targetId===s.targetId)
  const name=(id:number|null)=>id===null?'':set.segmentChoices.find(choice=>choice.id===id)?.name??String(id)
  const said=(id:number|null)=>id===null?'No reference for this target':describeRegion(id,name(id))
  const yours=(r:Response|undefined)=>!r||r.state==='unanswered'?'No answer':r.state==='not_evaluable'?'Cannot be judged':`${name(r.selectedRegionId)}${r.state==='uncertain'?', uncertain':''}`

  const right=(targetId:string)=>{const r=s.responses[targetId];return answers[targetId]!==null&&(r?.state==='answered'||r?.state==='uncertain')&&r.selectedRegionId===answers[targetId]}
  const scored=flat.filter(x=>answers[x.targetId]!==null),matched=scored.filter(x=>right(x.targetId)).length
  const [viewReset,setViewReset]=useState(0)
  const [overlays,setOverlays]=useState<Record<string,ImageOverlay|null>>({}),asked=useRef(new Set<string>())
  const wantOverlay=hasOverlay?(image:StudyImage)=>{
    if(asked.current.has(image.imageId))return
    asked.current.add(image.imageId)
    void fetchOverlay(image).then(overlay=>setOverlays(value=>({...value,[image.imageId]:overlay}))).catch(()=>setOverlays(value=>({...value,[image.imageId]:null})))
  }:undefined

  const list=useRef<HTMLElement>(null)
  useEffect(()=>{list.current?.querySelector('[aria-pressed=true]')?.scrollIntoView?.({block:'nearest'})},[s.targetId])
  const keys=useRef<((event:KeyboardEvent)=>void)|null>(null)
  useEffect(()=>{
    if(keysOff)return
    const keydown=(event:KeyboardEvent)=>{
      if(event.ctrlKey||event.metaKey||event.altKey||event.target instanceof Element&&event.target.closest('input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]),textarea,select,[contenteditable="true"]'))return
      keys.current?.(event)
    }
    window.addEventListener('keydown',keydown)
    return()=>window.removeEventListener('keydown',keydown)
  },[keysOff])
  if(!c||!t||!s.loaded)return null
  keys.current=event=>{
    const key=event.key.toLowerCase()
    if(key==='arrowleft'||key==='arrowright'){const next=flat[index+(key==='arrowleft'?-1:1)];if(next){event.preventDefault();s.selectTarget(next.targetId)}}
    else if(key==='arrowup'||key==='arrowdown'){
      const stack=c.images.find(i=>i.imageId===s.focusedImageId)?.stackId??c.images.find(i=>i.imageId===t.carryingImageId&&i.viewKind==='SAX')?.stackId??c.images.find(i=>i.viewKind==='SAX')?.stackId
      if(stack){event.preventDefault();s.setSlice(stack,(s.sliceIndices[stack]??0)+(key==='arrowup'?-1:1))}
    }

    else if(key==='c'){event.preventDefault();useStudyStore.setState({crossReferenceOn:!s.crossReferenceOn})}
    else if(key==='r'){event.preventDefault();s.returnToTarget();setViewReset(value=>value+1)}
    else if(key==='0'||key==='f'){event.preventDefault();setViewReset(value=>value+1)}
  }
  const numberOf=(targetId:string)=>(flat.find(x=>x.targetId===targetId)?.displayNumber??1)-1
  const badge=(number:number)=><span className="study-practice-number" style={{'--point-color':'var(--cyan)'} as CSSProperties}>{number}</span>
  return <section className="study-practice-review" aria-label="Test review">
    <header className="study-practice-score flex items-center gap-4.5" aria-label={`Test review: ${matched} of ${scored.length} match the reference`}>
      <ScoreRing correct={matched} total={scored.length}/>
      <div className="leading-snug"><div role="heading" aria-level={2} className="text-[15px] font-semibold text-(--text-secondary)">Test review</div><div className="study-practice-score-line text-lg text-(--text)"><b className="text-[26px]">{matched} of {scored.length}</b> match the reference</div>
        <div className="text-[13px] text-(--text-secondary)">{WALLS.flatMap(([wall,label])=>{const here=scored.filter(x=>Math.floor(answers[x.targetId]!/100)===wall);return here.length?[`${label} ${here.filter(x=>right(x.targetId)).length}/${here.length}`]:[]}).join(' · ')}</div></div>
    </header>
    <div className="study-practice-review-body study-test-review-body">
      <nav ref={list} className="study-test-review-list" aria-label="Test targets">{cases.map(group=><div key={group.caseId} data-case={group.caseId}><h3>{group.displayTitle}</h3><ol className="study-practice-list">{group.targets.map(target=>{
        const ok=right(target.targetId),none=answers[target.targetId]===null
        return <li key={target.targetId}><button aria-pressed={target.targetId===t.targetId} onClick={()=>s.selectTarget(target.targetId)}>
          {badge(target.displayNumber)}<span className={ok?'study-practice-ok':'study-practice-miss'}>{ok?<Check aria-hidden="true"/>:<X aria-hidden="true"/>}</span>
          <span>{none?'No reference':<b>{name(answers[target.targetId])}</b>}{ok?'':`, your answer ${yours(s.responses[target.targetId])}`}</span>
        </button></li>
      })}</ol></div>)}</nav>
      <div className="study-test-review-main">
        <p className="study-practice-answer" data-test-review-answer={t.targetId}>{c.displayTitle}, target {t.displayNumber}: {said(answers[t.targetId])}</p>
        <p className="study-score-note">Your answer: {yours(s.responses[t.targetId])}</p>
        <PracticeViewers useStore={useStudyStore} c={c} images={s.loaded.images} viewReset={viewReset} numbering={{numberOf,colorOf:()=>undefined}} overlays={wantOverlay?overlays:undefined} wantOverlay={wantOverlay}/>
        {hasOverlay&&<p className="study-score-note">The outlines come from the 3D model and are approximate; the name above is the reference that was scored.</p>}
      </div>
    </div>
    <div className="study-actions justify-end"><button onClick={onClose}>Back to result</button></div>
  </section>
}
