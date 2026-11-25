import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Check, X } from 'lucide-react'
import type { Response, StudyCase, StudyImage, Target } from './contract'
import type { ViewerDocument } from '../viewerFile'
import { AnswerPicker } from './AnswerPicker'
import { pickerHierarchy } from './answerHierarchy'
import { StudyViewport } from './StudyViewport'
import { TeachingModel } from './TeachingModel'
import { StartDialog } from './TestTips'
import { markerFor, projectionFor, useStudyStore } from './studyStore'
import { patientPoint, policyProjections } from './targetProjection'
import { useTargetEditor } from './useTargetEditor'
import { placementReason } from './targetEditor'
import { useAtlasStore, type StudyPoint } from '../store'
import { describeRegion, useRegionPicker } from './regionNames'
import type { ImageOverlay } from './privateKey'
import { PRACTICE_POINT_COLORS, PRACTICE_POINT_LABELS, practiceTargets, usePracticeProgress, usePracticeStore, type LoadedPractice } from './practice'
import { playPracticeSound } from './practiceSound'

export function PracticeScreen({practice,model,modelCase,progress,learnCaseOf,onShowCase,onTest,editorScope=null,fetchOverlay,keysOff=false}:{
  practice:LoadedPractice

  keysOff?:boolean

  fetchOverlay?:(image:StudyImage)=>Promise<ImageOverlay>

  editorScope?:string|null

  model:ViewerDocument|null
  modelCase:string|null
  progress?:string

  learnCaseOf:(c:StudyCase)=>string|undefined
  onShowCase:(key:string)=>void
  onTest:()=>void
}) {
  const s=usePracticeStore(),p=usePracticeProgress()
  useEffect(()=>{p.begin(practice)},[p,practice])
  const set=practice.loaded.set,flat=useMemo(()=>practiceTargets(set),[set])
  const c=set.cases.find(x=>x.caseId===s.caseId),t=c?.targets.find(x=>x.targetId===s.targetId)
  const index=flat.findIndex(x=>x.targetId===s.targetId)
  const numberOf=(targetId:string)=>flat.findIndex(x=>x.targetId===targetId)
  const colorOf=(targetId:string)=>PRACTICE_POINT_COLORS[numberOf(targetId)%PRACTICE_POINT_COLORS.length]
  const labelOf=(targetId:string)=>PRACTICE_POINT_LABELS[numberOf(targetId)]??String(numberOf(targetId)+1)
  const name=(id:number|null)=>id===null?'':set.segmentChoices.find(choice=>choice.id===id)?.name??String(id)
  const said=(id:number|null)=>id===null?'no answer':describeRegion(id,name(id))
  const meaning=(id:number)=>said(id).slice(name(id).length).replace(/^: /,'')
  const right=(targetId:string)=>p.responses[targetId]?.selectedRegionId===practice.answers[targetId]
  const checkedCount=flat.filter(x=>p.checked[x.targetId]).length,correctCount=flat.filter(x=>p.checked[x.targetId]&&right(x.targetId)).length
  const allChecked=checkedCount===flat.length
  const [viewReset,setViewReset]=useState(0)

  const [overlays,setOverlays]=useState<Record<string,ImageOverlay|null>>({}),asked=useRef(new Set<string>())
  const wantOverlay=p.reviewing&&practice.hasOverlay&&fetchOverlay?(image:StudyImage)=>{
    if(asked.current.has(image.imageId))return
    asked.current.add(image.imageId)
    void fetchOverlay(image).then(overlay=>setOverlays(value=>({...value,[image.imageId]:overlay}))).catch(()=>setOverlays(value=>({...value,[image.imageId]:null})))
  }:undefined
  const editor=useTargetEditor(editorScope,t,set)
  const editTarget=editor.on&&editor.point&&t?{...t,...editor.point}:undefined
  const {pick}=useRegionPicker()

  const partition=useAtlasStore(state=>state.partition)
  const retries=useRef<(()=>void)|null>(null)

  const learnKey=c?learnCaseOf(c):undefined,answer=t?practice.answers[t.targetId]:undefined
  const pointOf=(target:{carryingImageId:string;pointPx:[number,number]},images:readonly StudyImage[])=>{
    const im=images.find(i=>i.imageId===target.carryingImageId)
    return im?.geometry?patientPoint(im.geometry,target.pointPx) as [number,number,number]:null
  }
  const modelShown=p.reviewing&&Boolean(model)&&Boolean(partition)&&learnKey!==undefined&&learnKey===modelCase
  useEffect(()=>{if(p.reviewing&&learnKey&&learnKey!==modelCase)onShowCase(learnKey)},[p.reviewing,learnKey,modelCase,onShowCase])
  useEffect(()=>{
    if(!modelShown||!c)return

    const points:StudyPoint[]=c.targets.flatMap(target=>{const position=pointOf(target,c.images);return position?[{id:target.targetId,label:labelOf(target.targetId),color:colorOf(target.targetId),position,muted:target.targetId!==t?.targetId}]:[]})
    useAtlasStore.getState().setStudyPoints(points)
    return()=>useAtlasStore.getState().setStudyPoints([])
  },[modelShown,c?.caseId,t?.targetId])
  useEffect(()=>{
    if(!modelShown||!c||!t||answer===undefined)return

    const septal=Math.floor(answer/100)===3,point=pointOf(t,c.images)
    const turn=()=>{const atlas=useAtlasStore.getState();if(septal||!point)atlas.requestFaceRegion(answer);else atlas.requestFacePoint(point)}
    useStudyStore.getState().setLearnModelTipSeen(true);pick(answer);turn()

    const again=[800,2000,4000].map(ms=>setTimeout(turn,ms))
    retries.current=()=>again.forEach(clearTimeout)
    return()=>again.forEach(clearTimeout)
  },[modelShown,t?.targetId])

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
  const response=p.responses[t.targetId]??{targetId:t.targetId,state:'unanswered',selectedRegionId:null,comment:''}
  const checked=Boolean(p.checked[t.targetId])
  const table=pickerHierarchy(set)
  const respond=(r:Response)=>p.respond({...r,state:r.selectedRegionId===null?'unanswered':'answered',comment:''})

  const next=()=>{
    if(allChecked){p.review(true);s.selectTarget(flat[0].targetId);return}
    const following=[...flat.slice(index+1),...flat.slice(0,index)].find(x=>!p.checked[x.targetId])
    if(following)s.selectTarget(following.targetId)
  }
  const intro=!p.reviewing&&!p.introSeen&&checkedCount===0
  keys.current=event=>{
    const key=event.key.toLowerCase(),onButton=event.target instanceof Element&&Boolean(event.target.closest('button,a,summary'))
    if(intro){if(key==='escape'||key==='enter'&&!onButton){event.preventDefault();p.seeIntro()}return}
    const go=(target:Target|undefined)=>{if(target){event.preventDefault();s.selectTarget(target.targetId)}}
    if(key==='arrowleft'||key==='arrowright')go(flat[index+(key==='arrowleft'?-1:1)])
    else if(/^[1-9]$/.test(key))go(flat[Number(key)-1])
    else if(key==='arrowup'||key==='arrowdown'){
      const focus=c.images.find(i=>i.imageId===s.focusedImageId)
      const stack=focus?.stackId??c.images.find(i=>i.imageId===t.carryingImageId&&i.viewKind==='SAX')?.stackId??c.images.find(i=>i.viewKind==='SAX')?.stackId
      if(stack){event.preventDefault();s.setSlice(stack,(s.sliceIndices[stack]??0)+(key==='arrowup'?-1:1))}
    }
    else if(key==='c'){event.preventDefault();usePracticeStore.setState({crossReferenceOn:!s.crossReferenceOn})}
    else if(key==='r'){event.preventDefault();s.returnToTarget();setViewReset(value=>value+1)}
    else if(key==='0'||key==='f'){event.preventDefault();setViewReset(value=>value+1)}
    else if(key==='escape'){event.preventDefault();usePracticeStore.setState({focusedImageId:null})}
    else if(key==='enter'&&!onButton&&!p.reviewing){event.preventDefault();if(checked)next();else if(response.selectedRegionId!==null)p.check(t.targetId)}
  }
  const numbering={numberOf,colorOf}
  const editing=editTarget?{target:editTarget,original:t,busy:editor.busy,onMove:(image:StudyImage,pointPx:[number,number])=>editor.change({carryingImageId:image.imageId,pointPx,note:''})}:undefined

  const viewers=<PracticeViewers c={c} images={s.loaded.images} viewReset={viewReset} numbering={numbering} editing={editing} overlays={wantOverlay?overlays:undefined} wantOverlay={wantOverlay}/>
  const badge=(targetId:string)=><span className="study-practice-number" style={{'--point-color':colorOf(targetId)} as CSSProperties}>{labelOf(targetId)}</span>
  const targetButtons=<div className="study-targets" aria-label="Practice targets">{flat.map((target,i)=><button key={target.targetId} aria-pressed={target.targetId===t.targetId} aria-label={`Practice target ${i+1}${p.checked[target.targetId]?(right(target.targetId)?', correct':', not correct'):''}`} className="inline-flex items-center justify-center" onClick={()=>s.selectTarget(target.targetId)}>{badge(target.targetId)}{p.checked[target.targetId]&&(right(target.targetId)?<Check className="ml-1 size-3.5 flex-none text-(--cyan)" strokeWidth={3} aria-hidden="true"/>:<X className="ml-1 size-3.5 flex-none text-(--text-secondary)" strokeWidth={3} aria-hidden="true"/>)}</button>)}</div>
  if(p.reviewing)return <section className="study-practice-review" aria-label="Practice review">
    <header className="study-practice-score flex items-center gap-4.5" aria-label={`Practice review: ${correctCount} of ${flat.length} correct`}>
      <ScoreRing correct={correctCount} total={flat.length}/>
      <div className="leading-snug"><div role="heading" aria-level={2} className="text-[15px] font-semibold text-(--text-secondary)">Practice review</div><div className="study-practice-score-line text-lg text-(--text)"><b className="text-[26px]">{correctCount} of {flat.length}</b> correct</div>
        <div className="text-[13px] text-(--text-secondary)">{WALL_NAMES.flatMap(([wall,label])=>{const here=flat.filter(x=>Math.floor(practice.answers[x.targetId]/100)===wall);return here.length?[`${label} ${here.filter(x=>right(x.targetId)).length}/${here.length}`]:[]}).join(' · ')}</div></div>
    </header>
    <ol className="study-practice-list">{flat.map(target=>{
      const ok=right(target.targetId),here=practice.loaded.set.cases.find(x=>x.targets.includes(target))
      return <li key={target.targetId}><button aria-pressed={target.targetId===t.targetId} onClick={()=>s.selectTarget(target.targetId)}>
        {badge(target.targetId)}<span className={ok?'study-practice-ok':'study-practice-miss'}>{ok?<Check aria-hidden="true"/>:<X aria-hidden="true"/>}</span>
        <span>{here?`${here.displayTitle}: `:''}<b>{name(practice.answers[target.targetId])}</b>{ok?'':`, your answer ${name(p.responses[target.targetId]?.selectedRegionId??null)||'none'}`}</span>
      </button></li>
    })}</ol>
    <div className="study-practice-review-body">
      {viewers}
      <div className="study-practice-model" onPointerDownCapture={()=>retries.current?.()}>
        <p className="study-practice-answer" data-practice-answer={t.targetId}>{badge(t.targetId)} {said(practice.answers[t.targetId])}</p>
        {learnKey?<TeachingModel model={learnKey===modelCase?model:null} progress={learnKey===modelCase?progress:'Loading the Learn model…'}/>:<p>This case has no Learn model.</p>}
      </div>
    </div>
    {}
    <div className="study-actions justify-end"><button onClick={()=>p.restart(practice)}>Practice again</button><button className="study-primary" onClick={onTest}>Go to Test</button></div>
  </section>
  return <div className="study-test study-practice-run">
    {intro&&<StartDialog title="Practice" start="Start practice" onStart={p.seeIntro}>
      <ul className="mb-3 grid list-disc gap-1.5 pl-5 text-(--text)"><li><b>{flat.length} targets</b> from the Learn cases, in the test screen</li><li><b>Check answer</b> shows the right name at once</li><li>Answers are <b>not saved</b> and do not count</li></ul>
      <div className="mb-3.5 text-[13px] text-(--text-secondary)">At the end, review every point on the images and the 3D model. Then the test opens.</div>
    </StartDialog>}
    <header className="study-progress"><strong>Practice {checkedCount} / {flat.length}</strong><nav className="study-target-bar" aria-label="Practice targets">{targetButtons}</nav>
      <div className="study-progress-toggles"><label><input type="checkbox" checked={s.crossReferenceOn} onChange={()=>usePracticeStore.setState({crossReferenceOn:!s.crossReferenceOn})}/>Cross-reference line</label></div></header>
    <div className="study-practice">{viewers}
      <aside className="study-answer"><div className="study-answer-scroll">
        <p className="study-practice-intro">Practice: each answer is checked at once and nothing is recorded.</p>
        <div className="study-target-head"><h2>Practice target {badge(t.targetId)}</h2><button onClick={()=>{s.returnToTarget();setViewReset(value=>value+1)}}>Return to target</button></div>
        <p className="study-target-prompt">{t.prompt}</p>
        {editor.enabled&&<section className="study-editor" aria-label="Author point editor">
          <p data-practice-editor-answer>Practice answer: <b>{said(practice.answers[t.targetId])}</b></p>
          <label><input type="checkbox" checked={editor.on} disabled={editor.busy} onChange={editor.toggle}/>Edit point</label>
          {editor.error&&<p role="alert">{editor.error}</p>}
          <p role="status">{[editor.record?`${editor.record.action==='save'?'Saved':'Withdrawn'} ${new Date(editor.record.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}`:'',editor.dirty?'Unsaved':''].filter(Boolean).join(' · ')}</p>
          {editor.on&&editor.point&&<div className="study-actions"><button className="study-primary" disabled={editor.busy} onClick={editor.save}>Save</button><button className="study-editor-secondary" disabled={editor.busy} onClick={editor.reset}>Reset</button><button className="study-editor-secondary" disabled={editor.busy||editor.record?.action!=='save'} onClick={editor.withdraw}>Withdraw</button></div>}
          <p className="study-practice-intro">A saved move is a proposal for the practice set; the practice changes when the proposals are applied.</p>
        </section>}
        <fieldset disabled={checked}>{table?<AnswerPicker key={t.targetId} table={table} response={response} heading={null} disabled={checked} onRespond={respond}/>
          :<label>Segment<select value={response.selectedRegionId??''} onChange={e=>respond({...response,selectedRegionId:e.target.value?Number(e.target.value):null})}><option value="">Select a segment</option>{set.segmentChoices.toSorted((a,b)=>a.id-b.id).map(choice=><option key={choice.id} value={choice.id}>{choice.name}</option>)}</select></label>}</fieldset>
        {checked&&<div role="status" key={t.targetId} data-practice-result={right(t.targetId)?'correct':'incorrect'} className={`study-practice-result mt-3.5 flex items-start gap-3.5 rounded-[10px] border px-4 py-3.5 leading-snug animate-[study-result-in_180ms_ease-out] motion-reduce:animate-none ${right(t.targetId)?'border-(--cyan) bg-(--cyan-soft)':'border-(--border-strong) bg-(--surface-2)'}`}>
          <span aria-hidden="true" className={`inline-flex size-10 flex-none items-center justify-center rounded-full text-(--bg) motion-reduce:animate-none ${right(t.targetId)?'bg-(--cyan) animate-[study-result-pop_260ms_cubic-bezier(.2,.9,.3,1.4)]':'bg-(--text) animate-[study-result-shake_300ms_ease-in-out]'}`}>{right(t.targetId)?<Check className="size-6" strokeWidth={3}/>:<X className="size-6" strokeWidth={3}/>}</span>
          <div className="text-(--text)"><div className={`study-practice-result-title text-xl font-bold ${right(t.targetId)?'text-(--cyan)':''}`}>{right(t.targetId)?'Correct':'Incorrect'}</div>
            {!right(t.targetId)&&<div className="text-sm text-(--text-secondary)">Your answer {name(response.selectedRegionId)}</div>}
            <div className="mt-0.5 text-base">{right(t.targetId)?'':'Answer '}<b className="text-xl">{name(practice.answers[t.targetId])}</b></div>
            <div className="text-[13px] text-(--text-secondary)">{meaning(practice.answers[t.targetId])}</div></div>
        </div>}
        <div className="study-actions">{checked?<button className="study-primary" onClick={next}>{allChecked?'See all the answers':'Next target'}</button>
          :<button className="study-primary" disabled={response.selectedRegionId===null} onClick={()=>{playPracticeSound(right(t.targetId));p.check(t.targetId)}}>Check answer</button>}</div>
      </div></aside>
    </div>
  </div>
}

export function ScoreRing({correct,total}:{correct:number;total:number}) {
  const r=34,length=2*Math.PI*r
  return <svg className="size-21 flex-none" viewBox="0 0 84 84" aria-hidden="true">
    <circle cx="42" cy="42" r={r} className="fill-none stroke-(--surface-3) stroke-7"/>
    <circle cx="42" cy="42" r={r} className="study-practice-ring-fill fill-none stroke-(--cyan) stroke-7 motion-reduce:animate-none" style={{'--ring-length':length,'--ring-rest':length*(1-(total?correct/total:0))} as CSSProperties} transform="rotate(-90 42 42)"/>
    <text x="42" y="42" textAnchor="middle" dominantBaseline="central" className="fill-(--text)"><tspan className="text-[26px] font-bold">{correct}</tspan><tspan className="fill-(--text-secondary) text-sm" dx="2">/{total}</tspan></text>
  </svg>
}
const WALL_NAMES=[[2,'RV free wall'],[3,'Septum'],[1,'LV free wall']] as const

export function PracticeViewers({useStore=usePracticeStore,c,images,viewReset,numbering,editing,overlays,wantOverlay}:{c:StudyCase;images:ReadonlyMap<string,Blob>;viewReset:number;numbering:{numberOf:(targetId:string)=>number;colorOf:(targetId:string)=>string|undefined}

  useStore?:typeof usePracticeStore
  overlays?:Readonly<Record<string,ImageOverlay|null>>
  wantOverlay?:(image:StudyImage)=>void

  editing?:{target:Target;original:Target;busy:boolean;onMove:(image:StudyImage,pointPx:[number,number])=>void}}) {
  const s=useStore(),set=s.loaded!.set,t=c.targets.find(x=>x.targetId===s.targetId)
  const saxStacks=[...new Set(c.images.filter(i=>i.viewKind==='SAX').map(i=>i.stackId))]
  const targetStack=c.images.find(i=>i.imageId===t?.carryingImageId&&i.viewKind==='SAX')?.stackId
  const focusedStack=c.images.find(i=>i.imageId===s.focusedImageId&&i.viewKind==='SAX')?.stackId
  const saxStack=focusedStack??targetStack??saxStacks[0]
  const sax=c.images.filter(i=>i.stackId===saxStack).toSorted((a,b)=>a.stackOrder-b.stackOrder),saxImage=sax[s.sliceIndices[saxStack]??0]
  const lax=c.images.filter(i=>i.viewKind===s.laxKind).toSorted((a,b)=>a.stackOrder-b.stackOrder)
  const laxIndex=s.sliceIndices[lax[0]?.stackId]??0,laxImage=lax[laxIndex]
  const focusImage=c.images.find(i=>i.imageId===s.focusedImageId)
  const mutual=set.displayPolicy.crossReference==='mutual',projecting=set.displayPolicy.targetProjection!==undefined,laxSlider=set.displayPolicy.laxStepControl==='slider'
  const step=(stackId:string,direction:number)=>{const state=useStore.getState();state.setSlice(stackId,(state.sliceIndices[stackId]??0)+direction)}
  const shares=saxImage&&laxImage?{'--sax-share':`${(saxImage.widthPx/saxImage.heightPx).toFixed(4)}fr`,'--lax-share':`${(laxImage.widthPx/laxImage.heightPx).toFixed(4)}fr`} as CSSProperties:undefined

  useEffect(()=>{if(saxImage)wantOverlay?.(saxImage);if(laxImage)wantOverlay?.(laxImage)},[saxImage?.imageId,laxImage?.imageId,Boolean(wantOverlay)])
  const edited=editing?policyProjections(set.displayPolicy,c,editing.target):null
  const viewport=(image:StudyImage,extra:Partial<Parameters<typeof StudyViewport>[0]>)=>{
    const p=edited?.get(image.stackId)
    const marker=editing?(editing.target.carryingImageId===image.imageId?editing.target:null):markerFor(s,image.imageId)
    const projection=!projecting?undefined:editing?(p?.imageId===image.imageId&&p.inside?{targetId:editing.target.targetId,displayNumber:editing.target.displayNumber,pointPx:p.pointPx,distanceMm:p.distanceMm}:null):projectionFor(s,image.imageId)
    const editor=editing?{original:editing.original,reason:placementReason(c,image),disabled:editing.busy,onMove:(pointPx:[number,number])=>editing.onMove(image,pointPx)}:undefined
    return <StudyViewport image={image} blob={images.get(image.imageId)!} focusImage={focusImage} editor={editor} referenceOverlay={overlays?overlays[image.imageId]:undefined}
      marker={marker?{...marker,displayNumber:numbering.numberOf(marker.targetId)+1}:null} markerColor={t?numbering.colorOf(t.targetId):undefined}
      projection={projection?{...projection,displayNumber:numbering.numberOf(projection.targetId)+1}:projection} crossReferenceOn={s.crossReferenceOn} onFocus={()=>s.focus(image.imageId)} onStep={d=>step(image.stackId,d)} {...extra}/>
  }
  return <div className="study-viewers" style={shares}>
    <div className="study-column">{saxImage&&viewport(saxImage,{key:`practice/${c.caseId}/${saxImage.stackId}`,resetView:viewReset,sliceLabel:`SAX slice ${(s.sliceIndices[saxStack]??0)+1} / ${sax.length}`,lineImage:mutual?laxImage:focusImage,gestureHint:false} as never)}
      {sax.length>0&&<label className="study-slider">SAX slice {(s.sliceIndices[saxStack]??0)+1} / {sax.length}<input type="range" min={0} max={sax.length-1} value={s.sliceIndices[saxStack]??0} onChange={e=>s.setSlice(saxStack,Number(e.target.value))}/></label>}</div>
    <div className="study-column">{laxImage&&viewport(laxImage,{key:`practice/${c.caseId}/lax`,resetView:`${viewReset}/${laxImage.stackId}`,lineImage:mutual?saxImage:focusImage,gestureHint:false,
      tabs:<div className="study-tabs" role="tablist" aria-label="Long-axis views">{(['4CH','2CH','3CH'] as const).map(kind=><button key={kind} role="tab" aria-selected={s.laxKind===kind} disabled={!c.images.some(i=>i.viewKind===kind)} onClick={()=>s.setLax(kind)}>{s.laxKind===kind&&lax.length>1?`${kind} ${laxIndex+1} / ${lax.length}`:kind}</button>)}</div>} as never)}
      {laxSlider&&lax.length>1&&<label className="study-slider">{s.laxKind} slice {laxIndex+1} / {lax.length}<input type="range" min={0} max={lax.length-1} value={laxIndex} onChange={e=>s.setSlice(lax[0].stackId,Number(e.target.value))}/></label>}</div>
  </div>
}
