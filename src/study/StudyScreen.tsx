import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {disposeRenderGeometries,retainRenderGeometries} from '../scene/renderGeometryCache'
import {SliceDemandContext} from './sliceDemand'
import { Check, ChevronLeft, ChevronRight, ChevronsDown } from 'lucide-react'
import { BrandMark } from '../components/BrandMark'
import { supportsDirectoryPicker } from '../localFiles/catalog'
import type { Response, ScoreAggregate, StudyImage } from './contract'
import { parseReferenceOverlay, type GuideEntry, type ImageOverlay, type PrivateReferenceKey, type ReferenceLabel } from './privateKey'
import { loadMaterials, materialsDirectory } from './materials'
import type { ViewerDocument } from '../viewerFile'
import { TeachingModel } from './TeachingModel'
import { warmTeachingModel } from './modelResources'
import { ShortcutGuide } from '../components/ShortcutGuide'
import { LoadingScreen } from '../components/LoadingScreen'
import { useStudyStore, assignedTargets, denominators, markerFor, projectionFor } from './studyStore'
import { LeaveTestWarning, StartDialog, TestTip } from './TestTips'
import { isCoarsePointer } from './pointer'
import { markTestTipsSeen, testTipsSeen } from './testTipsSeen'
import { localTransport } from './transport'
import { detectStudyServer, serverTransport, StudyRequestError } from './serverTransport'
import { StudyViewport } from './StudyViewport'
import { useTargetEditor } from './useTargetEditor'
import { outlineHint, placementReason } from './targetEditor'
import { policyProjections } from './targetProjection'
import { AnswerPicker } from './AnswerPicker'
import { pickerHierarchy } from './answerHierarchy'
import { teachingCrossLines, type LoadedTeaching, type TeachingCases } from './teaching'
import { TeachingMaterials } from './TeachingMaterials'
import { teachingAssetOrder } from './teachingExamples'
import { LearnCaseSelector } from './LearnCaseSelector'
import { PracticeScreen } from './PracticeScreen'
import { reviewAllowed, TestReview } from './TestReview'
import { practiceKey, practiceTargets, storedPracticeDone, usePracticeProgress, type LoadedPractice } from './practice'
import { pushStudyView, readStudyEntry, replaceStudyView, subscribeStudyHistory, leaveStudyHistory } from './studyHistory'
import { nextViewerPath, viewerHop } from './viewerNext'
import './study.css'

interface LearnEntry {examplesRequested:boolean;teaching:LoadedTeaching|null;model:ViewerDocument|null;preview:boolean;modelAbsent:boolean;modelError:string;retryModel?:()=>void;progress:string;error:string;pending:boolean;controller:AbortController;done:Promise<unknown>}
const disposeDocument=(doc:ViewerDocument)=>{doc.partition?.dispose();disposeRenderGeometries(doc.geometry)}

type Mode='learn'|'warmup'|'practice'
interface DraftSaveResult {attemptId:string;revision:number;state:'saved'|'error'|'submission_pending';message?:string}

const LEARN_READ_KEY='atlas26.study.learnRead'
const storedLearnRead=()=>{try{return localStorage.getItem(LEARN_READ_KEY)}catch{return null}}
const modeOf=(view:string|undefined):Mode=>view==='test'?'practice':view==='practice'?'warmup':'learn'
const viewOf=(mode:Mode)=>mode==='practice'?'test' as const:mode==='warmup'?'practice' as const:'learn' as const

const endsSession=(e:unknown)=>e instanceof StudyRequestError&&e.status===401
const SESSION_ENDED='Your session ended; sign in again.'

const SUBMITTED_SAVED='Your answers were submitted and saved before the session ended; you do not need to take the test again.'

export const LEARN_SPLIT_QUERY='(min-width: 1024px) and (orientation: landscape)'
function useLearnSplit() {
  const [split,setSplit]=useState(()=>typeof window.matchMedia==='function'&&window.matchMedia(LEARN_SPLIT_QUERY).matches)
  useEffect(()=>{
    if(typeof window.matchMedia!=='function')return
    const media=window.matchMedia(LEARN_SPLIT_QUERY),sync=()=>setSplit(media.matches)
    sync()
    media.addEventListener('change',sync)
    return()=>media.removeEventListener('change',sync)
  },[])
  return split
}

export function StudyInstructions({text}:{text:string}) {
  const lines=text.replaceAll('\r','').split('\n').map(line=>line.trim()).filter(Boolean)
  return <ul className="study-instructions">{lines.map((line,i)=>{
    const term=/^([A-Za-z][A-Za-z ]{0,23}):\s+(\S.*)$/.exec(line)
    return <li key={i}>{term?<><strong>{term[1]}:</strong> {term[2]}</>:line}</li>
  })}</ul>
}

const AxelGlyph=()=><svg className="study-axel-glyph" viewBox="0 0 12 12" aria-hidden="true"><circle cx="6" cy="6" r="4.5"/></svg>

function AuthorGuideCard({entry,name,where,onShow}:{entry:GuideEntry;name:(id:number)=>string;where:string|null;onShow:()=>void}) {
  const a=entry.axel,region=a&&a.regionId!==null?name(a.regionId):''
  const answer=!a?'':a.state==='not_evaluable'?'Cannot be judged':`${region}${a.regionNameThen&&a.regionNameThen!==region?`（当時 ${a.regionNameThen}）`:''}${a.state==='uncertain'?', Uncertain':''}`
  return <section className="study-guide" lang="ja" aria-label="ガイド" data-author-guide={entry.targetId}>
    <p className="study-guide-head">{entry.shownPoint==='axel'?<span className="study-guide-chip study-guide-chip--axel" data-guide-point="axel"><AxelGlyph/>Axel 先生が読んだ点</span>:<span className="study-guide-chip" data-guide-point="new">{a?'新しい点':'Axel 先生は未回答'}</span>}
      {a&&<span data-guide-answer>{entry.shownPoint==='new'?'Axel 先生（旧の点）':'Axel 先生'} <strong>{answer}</strong></span>}</p>
    {a?.comment&&<blockquote className="study-guide-quote" lang="en" data-guide-comment>{a.comment}</blockquote>}
    {entry.shownPoint==='new'&&entry.axelPoint&&where&&<p className="study-guide-where"><AxelGlyph/>Axel 先生の点は {where}<button type="button" onClick={onShow}>表示</button></p>}
    <p className="study-guide-todo">{entry.todo}</p>
    {entry.note&&<p className="study-guide-note">{entry.note}</p>}
  </section>
}

function ReviewerNotesCard({entry,name,where,onShow}:{entry:GuideEntry;name:(id:number)=>string;where:string|null;onShow:()=>void}) {
  const a=entry.axel,region=a&&a.regionId!==null?name(a.regionId):''
  const answer=!a?'':a.state==='not_evaluable'?'Cannot be judged':`${region}${a.regionNameThen&&a.regionNameThen!==region?` (then named ${a.regionNameThen})`:''}${a.state==='uncertain'?', uncertain':''}`
  return <section className="study-guide" lang="en" aria-label="Reviewer notes" data-reviewer-notes={entry.targetId}>
    <p className="study-guide-head">{entry.shownPoint==='axel'?<span className="study-guide-chip study-guide-chip--axel" data-notes-point="axel"><AxelGlyph/>The point you read</span>:<span className="study-guide-chip" data-notes-point="new">{a?'Moved since your read':'No earlier read'}</span>}
      {a&&<span data-notes-answer>{entry.shownPoint==='new'?'Your read of the earlier point':'Your read'} <strong>{answer}</strong></span>}</p>
    {a?.comment&&<blockquote className="study-guide-quote" data-notes-comment>{a.comment}</blockquote>}
    {entry.shownPoint==='new'&&entry.axelPoint&&where&&<p className="study-guide-where"><AxelGlyph/>Your earlier point is on {where}<button type="button" onClick={onShow}>Show</button></p>}
    <p className="study-guide-todo" data-notes-response>{entry.todo}</p>
    {entry.note&&<p className="study-guide-note">{entry.note}</p>}
  </section>
}

export function StudyScreen({onHome,onOpenViewer,onReleaseViewer,suspended=false,server:knownServer}:{onHome:()=>void;onOpenViewer?:(model:ViewerDocument)=>void;onReleaseViewer?:()=>Promise<void>;suspended?:boolean;server?:boolean}) {
  const [mode,setMode]=useState<Mode>(()=>modeOf(readStudyEntry()?.view))
  const [server,setServer]=useState(knownServer??import.meta.env.VITE_STUDY_SERVER==='1')

  const [learnLabels,setLearnLabels]=useState(true)
  const split=useLearnSplit()
  const [password,setPassword]=useState('')
  const [authenticated,setAuthenticated]=useState(false),[guide,setGuide]=useState(false)

  const [notice,setNotice]=useState(''),[materials,setMaterials]=useState(0)
  const authenticatedRef=useRef(false),sessionEndedRef=useRef(false)
  const [model,setModel]=useState<ViewerDocument|null>(null),[teaching,setTeaching]=useState<LoadedTeaching|null>(null)

  const [learnPreview,setLearnPreview]=useState(false),retiredPreviews=useRef(new Set<ViewerDocument>()),[retiring,setRetiring]=useState(0)
  const previewCases=useRef(new Set<string>())

  const [learnCases,setLearnCases]=useState<TeachingCases|null>(null),[learnCase,setLearnCase]=useState<string|null>(null),[learnLoading,setLearnLoading]=useState(false)
  const learnCaseRef=useRef<string|null>(null),[learnError,setLearnError]=useState('')
  const [learnExamplesRequested,setLearnExamplesRequested]=useState(false),startReader=useRef<(()=>void)|null>(null),retryLearnCases=useRef<(()=>void)|null>(null)
  const learnVersions=useRef<Pick<TeachingCases,'teachingVersion'|'namingVersion'>|'absent'|null>(null),learnListMissing=useRef(false)

  const [learnRead,setLearnRead]=useState<string|null>(storedLearnRead),[learnAtEnd,setLearnAtEnd]=useState(false)
  const learnColumn=useRef<HTMLDivElement>(null),learnEnd=useRef<HTMLDivElement>(null)
  const answerScroll=useRef<HTMLDivElement>(null),targetHead=useRef<HTMLDivElement>(null),shownTarget=useRef<string|null>(null)
  const releaseViewerRef=useRef(onReleaseViewer)
  releaseViewerRef.current=onReleaseViewer
  const learnCache=useRef(new Map<string,LearnEntry>()),shownLearn=useRef<LearnEntry|null>(null)

  const learnLines=teaching?teachingCrossLines(teaching.manifest):false
  const [modelAbsent,setModelAbsent]=useState(false),[modelError,setModelError]=useState('')
  const [progress,setProgress]=useState(''),[viewReset,setViewReset]=useState(0)
  const [checking,setChecking]=useState(knownServer===undefined)
  useEffect(()=>{if(server&&!checking)warmTeachingModel()},[server,checking])
  const transport=server?serverTransport:localTransport
  const name='Visitor',prior:string='unknown'
  const [loading,setLoading]=useState(false),[error,setError]=useState(''),[review,setReview]=useState(false)
  const [starting,setStarting]=useState(false),startingRef=useRef(false)
  const [draftSave,setDraftSave]=useState<DraftSaveResult|null>(null),[saveRetry,setSaveRetry]=useState(0)
  const [score,setScore]=useState<ScoreAggregate|null>(null)
  const [localKey,setLocalKey]=useState<PrivateReferenceKey|null>(null),[localOverlay,setLocalOverlay]=useState<Map<string,ImageOverlay>|null>(null)

  const [notes,setNotes]=useState<{attemptId:string;entries:Record<string,GuideEntry>|null}|null>(null)

  const [practice,setPractice]=useState<LoadedPractice|null|undefined>(undefined)
  const [practiceLoad,setPracticeLoad]=useState('')
  const practiceProgress=usePracticeProgress()

  const [testIntro,setTestIntro]=useState<string|null>(null)

  const [testReview,setTestReview]=useState<{attemptId:string;answers:Record<string,number|null>;overlay:boolean}|null>(null)
  const [reviewClosed,setReviewClosed]=useState(true),[reviewLoading,setReviewLoading]=useState(false)
  const request=useRef(0),filesInput=useRef<HTMLInputElement>(null),referenceBusy=useRef(false),overlayRequests=useRef(new Set<string>())
  const s=useStudyStore(),set=s.loaded?.set,attempt=s.attempt

  const eligible=server?s.authorEligible:localKey!==null

  const rvBody=(model?.partition?.dictionary??[]).filter(entry=>entry.shell==='rvfw'&&entry.role!=='outflowEntry')
  const rvSectors=['base','mid','apical'].map(level=>rvBody.filter(entry=>entry.level===level).map(entry=>entry.name).join(', ')).filter(Boolean).join('; ')
  const counts=denominators(s)
  const revision=s.revision

  const currentSave=draftSave?.attemptId===attempt?.attemptId&&draftSave?.revision===revision?draftSave:null
  useEffect(()=>()=>{request.current++},[])
  const modelRef=useRef(model),mountedRef=useRef(true)
  modelRef.current=model
  useEffect(()=>()=>clearLearnCache(),[])
  useEffect(()=>{
    if(suspended)return
    for(const doc of retiredPreviews.current)if(doc!==model){retiredPreviews.current.delete(doc);disposeDocument(doc)}
  },[model,suspended,retiring])
  useEffect(()=>{mountedRef.current=true;return()=>{mountedRef.current=false}},[])
  useEffect(()=>()=>{if(model&&!server)queueMicrotask(()=>{if(!mountedRef.current||modelRef.current!==model)model.partition?.dispose()})},[model,server])
  useEffect(()=>{if(knownServer!==undefined)return;let active=true;void detectStudyServer().then(value=>{if(active){setServer(value);setChecking(false)}});return()=>{active=false}},[knownServer])

  const loadingRef=useRef(loading)
  loadingRef.current=!server&&loading
  const onOpenViewerRef=useRef(onOpenViewer)
  onOpenViewerRef.current=onOpenViewer
  useEffect(()=>subscribeStudyHistory(entry=>{
    if(!entry)return
    setGuide(false);setMode(modeOf(entry.view))
    if(entry.view==='viewer'&&modelRef.current&&!shownLearn.current?.preview&&!loadingRef.current)onOpenViewerRef.current?.(modelRef.current)
  }),[])
  const navigate=(next:Mode)=>{if(next===mode)return;setMode(next);pushStudyView(viewOf(next))}

  const editing=attempt?.status==='editing'
  useEffect(()=>{
    if(!editing)return
    const guard=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue=''}
    window.addEventListener('beforeunload',guard)
    return()=>window.removeEventListener('beforeunload',guard)
  },[editing])
  useEffect(()=>{
    if(!server||attempt?.status!=='submitted'||!set?.resultPolicy.scoreEnabled)return
    let active=true
    void serverTransport.fetchScore(attempt.attemptId).then(value=>{if(active)setScore(value)}).catch(e=>{if(active&&!endsSession(e))setError(e instanceof Error?e.message:'Score unavailable.')})
    return()=>{active=false}
  },[server,attempt?.attemptId,attempt?.status,set?.resultPolicy.scoreEnabled])

  const signedIn=!server||authenticated
  useEffect(()=>{
    if(!attempt||attempt.status!=='editing'||!signedIn) return
    let active=true
    const identity={attemptId:attempt.attemptId,revision}
    void transport.saveDraft(attempt,revision).then(result=>{
      if(active)setDraftSave({...identity,state:result==='submission_pending'?'submission_pending':'saved'})
    }).catch(e=>{
      if(active&&!endsSession(e))setDraftSave({...identity,state:'error',message:e instanceof Error?e.message:'Draft save failed.'})
    })
    return()=>{active=false}
  },[attempt,revision,transport,signedIn,saveRetry])
  useEffect(()=>{
    if(!server||checking)return
    let active=true
    void serverTransport.authenticated().then(value=>{if(active){authenticatedRef.current=value;setAuthenticated(value)}}).catch(e=>{if(active)setError(e.message)})
    return()=>{active=false}
  },[server,checking])

  useEffect(()=>{
    if(!server)return
    return serverTransport.onSessionEnd(()=>{
      if(!authenticatedRef.current)return
      authenticatedRef.current=false;sessionEndedRef.current=true;request.current++
      startingRef.current=false;setStarting(false);setDraftSave(null)
      const current=useStudyStore.getState().attempt
      clearLearnCache();setPractice(undefined);setLearnError('');setLearnLoading(false);setAuthenticated(false);setLoading(false);setProgress('');setReview(false);setError('');setTeaching(null);setModel(null)
      setNotice(current?.status==='submitted'?`${SESSION_ENDED} ${SUBMITTED_SAVED}`:current?`${SESSION_ENDED} The test in progress cannot be continued and its answers are not carried over; start the test again after signing in.`:SESSION_ENDED)
    })
  },[server])
  useEffect(()=>{
    if(!server||!authenticated)return
    let active=true
    const controller=new AbortController(),live=()=>active&&authenticatedRef.current
    let started=false
    setLoading(false)
    warmTeachingModel()
    const recordError=(e:unknown)=>{if(live()&&!endsSession(e))setError(e instanceof Error?e.message:'Unable to load materials.')}
    startReader.current=()=>{
      if(started||!live())return
      started=true;setLoading(true)
      void serverTransport.fetchReaderSet(controller.signal).then(value=>{if(live())useStudyStore.getState().load(value)}).catch(recordError).finally(()=>{if(live())setLoading(false)})
    }
    let listing=false
    const loadCases=async()=>{
      if(!live()||listing)return
      listing=true;setLearnLoading(true);setLearnError('');learnListMissing.current=false
      try {
        const cases=await serverTransport.fetchTeachingCases(()=>{if(live())learnListMissing.current=true})
        if(!live())return
        const key=cases?(cases.learnCases.some(c=>c.key===learnCaseRef.current)?learnCaseRef.current!:cases.defaultCase):undefined
        learnVersions.current=cases;previewCases.current=new Set(cases?.learnCases.filter(c=>c.preview===true).map(c=>c.key))
        setLearnCases(cases);setLearnCase(key??null);if(key)learnCaseRef.current=key
        await loadLearn(key)
      } catch(e){if(live()&&!endsSession(e)){setLearnError(e instanceof Error?e.message:'Unable to load materials.');setLearnLoading(false)}}
      finally{listing=false}
    }
    retryLearnCases.current=()=>void loadCases()
    void loadCases()
    return()=>{active=false;startReader.current=null;retryLearnCases.current=null;controller.abort()}
  },[server,authenticated,materials])
  useEffect(()=>{
    if(!server||!authenticated)return
    if(mode==='practice'){startReader.current?.();return}
    if(!model||learnPreview||!teaching||!learnExamplesRequested||!teachingAssetOrder(teaching.manifest)[0].every(asset=>teaching.images.has(asset.assetId)))return

    const timer=setTimeout(()=>startReader.current?.(),0)
    return()=>clearTimeout(timer)
  },[server,authenticated,materials,mode,model,learnPreview,teaching,learnExamplesRequested])

  useEffect(()=>{
    if(!server||!authenticated)return
    let active=true
    const controller=new AbortController()
    void serverTransport.fetchPractice(controller.signal,(loaded,total)=>{if(active)setPracticeLoad(`${loaded} of ${total} images`)}).then(value=>{if(active)setPractice(value)}).catch(e=>{if(active&&!endsSession(e))setPractice(null)})
    return()=>{active=false;controller.abort()}
  },[server,authenticated,materials])

  useEffect(()=>{
    if(mode!=='warmup'||!server||!authenticated||!learnCases)return
    for(const other of learnCases.learnCases)if(!learnCache.current.has(other.key))void loadLearn(other.key,false,false)
  },[mode,server,authenticated,learnCases])

  useEffect(()=>{serverTransport.focus(mode==='learn'?'learn':mode==='warmup'?'practice':'test')},[mode])
  const learnCasesRef=useRef(learnCases);learnCasesRef.current=learnCases
  const demandSlice=useCallback((assetId:string)=>{if(server)serverTransport.demandTeachingAsset(assetId)},[server])
  function clearLearnCache() {
    shownLearn.current=null;learnVersions.current=null;learnListMissing.current=false;previewCases.current.clear();serverTransport.resetLearn()
    setModelAbsent(false);setModelError('');setLearnPreview(false)
    const entries=[...learnCache.current.values()],retired=[...retiredPreviews.current]
    learnCache.current.clear();retiredPreviews.current.clear()
    for(const entry of entries)entry.controller.abort()

    void (releaseViewerRef.current?.()??Promise.resolve()).then(()=>{
      for(const doc of [...entries.flatMap(entry=>entry.model?[entry.model]:[]),...retired])disposeDocument(doc)
    })
  }

  function showLearn(entry:LearnEntry) {
    if(!mountedRef.current||!authenticatedRef.current||shownLearn.current!==entry)return
    setLearnExamplesRequested(entry.examplesRequested);setTeaching(entry.teaching);setModel(entry.model);setModelAbsent(entry.modelAbsent);setModelError(entry.modelError);setLearnPreview(entry.preview);setProgress(entry.progress);setLearnLoading(entry.pending);setLearnError(entry.error)
  }

  function loadLearn(key:string|undefined,retry=false,show=true) {
    const cached=learnCache.current.get(key??'')
    if(cached&&(!retry||cached.pending)){if(show){shownLearn.current=cached;serverTransport.prioritizeLearn(cached.controller.signal);showLearn(cached)}return cached.done}
    const entry:LearnEntry=cached??{examplesRequested:false,teaching:null,model:null,preview:false,modelAbsent:false,modelError:'',progress:'Loading materials…',error:'',pending:true,controller:new AbortController(),done:Promise.resolve()}
    entry.pending=true;entry.error=''
    if(retry&&learnVersions.current==='absent')learnVersions.current=null
    learnCache.current.set(key??'',entry)
    if(show){shownLearn.current=entry;serverTransport.prioritizeLearn(entry.controller.signal);showLearn(entry)}
    const signal=entry.controller.signal,kept=()=>!signal.aborted&&learnCache.current.get(key??'')===entry
    const recordError=(e:unknown)=>{if(kept()&&!endsSession(e)){entry.error=e instanceof Error?e.message:'Unable to load materials.';showLearn(entry)}}
    let modelTask:Promise<unknown>|undefined,preview:Promise<boolean>|undefined
    const startModel=()=>{
      if(!kept()||entry.model&&!entry.preview||modelTask)return
      entry.modelAbsent=false;entry.modelError='';entry.progress=entry.preview?'Loading full model… 0%':'Loading 3D model… 0%';showLearn(entry)
      const progress=(value:string)=>{if(kept()){entry.progress=value;showLearn(entry)}}

      if(entry.preview){entry.progress='Loading full model… 0%';preview=Promise.resolve(true)}
      else if(show&&mode==='learn'&&key!==undefined&&previewCases.current.has(key))preview=serverTransport.fetchModelPreview(progress,key,signal).then(value=>{
        if(kept()&&!entry.model&&value.partition?.dictionary.length===26){retainRenderGeometries(value.geometry);entry.model=value;entry.preview=true;entry.progress='Loading full model… 0%';showLearn(entry);return true}
        disposeDocument(value);return false
      },()=>false)
      modelTask=serverTransport.fetchModel(progress,key,signal,preview).then(value=>{
        if(kept()){
          const replaced=entry.preview?entry.model:null
          entry.model=value;entry.preview=false;entry.progress='';retainRenderGeometries(value.geometry);showLearn(entry)
          if(replaced){retiredPreviews.current.add(replaced);setRetiring(n=>n+1)}

          if(show)for(const other of learnCasesRef.current?.learnCases??[])if(!learnCache.current.has(other.key))void loadLearn(other.key,false,false)
        } else value.partition?.dispose()
      }).catch(e=>{
        if(kept()&&!endsSession(e)){entry.modelAbsent=e instanceof StudyRequestError&&e.status===404;entry.modelError=e instanceof Error?e.message:'Unable to load the full model.';entry.progress='';recordError(e)}
      }).finally(()=>{modelTask=undefined})
    }
    entry.retryModel=()=>{if(!modelTask){entry.error='';startModel()}}
    startModel()
    entry.done=(async()=>{
      try {
        await serverTransport.fetchTeaching(key,value=>{if(kept()){entry.teaching=value;learnVersions.current??=value.manifest;showLearn(entry)}},undefined,signal,entry.teaching??undefined,()=>{if(kept()){entry.examplesRequested=true;showLearn(entry)}},preview)
      } catch(e){
        if(kept()&&key===undefined&&learnListMissing.current&&e instanceof StudyRequestError&&e.status===404)learnVersions.current='absent'
        recordError(e)
      }

      await modelTask
      if(kept()){entry.pending=false;entry.progress='';showLearn(entry)}
    })()
    return entry.done
  }
  const chooseLearnCase=(key:string)=>{
    if(!authenticatedRef.current||key===learnCaseRef.current)return
    learnCaseRef.current=key;setLearnCase(key)
    void loadLearn(key)
  }
  const authenticate=async()=>{
    setLoading(true);setError('');warmTeachingModel()
    try{
      await serverTransport.authenticate(password);setPassword('')

      const next=nextViewerPath(location.search,location.origin)
      if(next){viewerHop.go(next);return}

      if(sessionEndedRef.current){
        sessionEndedRef.current=false
        const dropped=useStudyStore.getState().attempt
        useStudyStore.getState().reset();setScore(null);setReview(false)
        setNotice(dropped?.status==='submitted'?SUBMITTED_SAVED:dropped?'The test in progress ended with the session. Start the test again.':'')
      }
      authenticatedRef.current=true
      setAuthenticated(true)

      if(readStudyEntry()?.depth===0)pushStudyView(viewOf(mode),true)
    }
    catch(e){setError(e instanceof Error?e.message:'Sign in failed.')}
    finally{setLoading(false)}
  }
  const openMaterials=async(source:()=>Promise<File[]>)=>{
    const token=++request.current
    setLoading(true);setError('')
    try {
      const loaded=await loadMaterials(await source(),value=>{if(token===request.current)setProgress(value)})
      if(token!==request.current){loaded.model?.partition?.dispose();return}
      if(loaded.reader){s.load(loaded.reader);setScore(null);setReview(false);setLocalKey(null);setLocalOverlay(null)}
      if(loaded.teaching)setTeaching(loaded.teaching)

      if(loaded.model){retainRenderGeometries(loaded.model.geometry);setModel(previous=>{if(previous&&previous!==loaded.model)disposeRenderGeometries(previous.geometry);return loaded.model})}
    } catch(e){if(token===request.current&&!(e instanceof DOMException&&e.name==='AbortError'))setError(e instanceof Error?e.message:'Materials could not be opened.')}
    finally{if(token===request.current){setLoading(false);setProgress('')}}
  }
  const materialsControl=!server&&<div className="study-materials-control"><button disabled={loading||checking} onClick={()=>supportsDirectoryPicker()?void openMaterials(materialsDirectory):filesInput.current?.click()}>Open materials folder</button><input ref={filesInput} className="visually-hidden" type="file" multiple accept=".json,.png,.a26p" aria-label="Materials files" onChange={e=>{const files=Array.from(e.target.files??[]);e.target.value='';if(files.length)void openMaterials(async()=>files)}}/></div>
  const start=async()=>{
    if(startingRef.current)return
    startingRef.current=true;setStarting(true)
    const token=++request.current
    setLoading(true);setError('')
    try{
      const previous=prior==='first'?false:prior==='again'?true:null
      if(server){
        const versionsReady=()=>learnVersions.current!==null&&(learnVersions.current!=='absent'||Boolean(learnCache.current.get('')?.model||learnCache.current.get('')?.modelAbsent))
        if(!versionsReady()){setError('Wait for Learn to load, then try starting the test again.');return}
        const loaded=await serverTransport.openSession('',name.trim(),previous)
        if(token!==request.current)return

        const versions=learnVersions.current,entries=[...learnCache.current.values()]
        if(!versions||!versionsReady()){setError('Wait for Learn to load, then try starting the test again.');return}
        const outdated=(value:Pick<TeachingCases,'teachingVersion'|'namingVersion'>)=>value.teachingVersion!==loaded.set.teachingVersion||value.namingVersion!==loaded.set.namingVersion
        if(versions!=='absent'&&outdated(versions)||entries.some(entry=>entry.teaching&&outdated(entry.teaching.manifest)||entry.model?.partition?.dictionaryVersion!==undefined&&entry.model.partition.dictionaryVersion!==loaded.set.namingVersion)){
          clearLearnCache();setTeaching(null);setModel(null);setMaterials(value=>value+1)
          setNotice('The study materials were updated. Review Learn again, then start the test.')
          return
        }
        s.load(loaded);setPassword('');setScore(null);setReview(false)
      }
      await useStudyStore.getState().start(name.trim(),previous,transport)
      if(token===request.current){setNotice('');const started=useStudyStore.getState();if(started.attempt&&started.revision===0)setTestIntro(started.attempt.attemptId)}
    }catch(e){if(token===request.current&&!endsSession(e))setError(e instanceof Error?e.message:'Unable to start the test.')}
    finally{if(token===request.current){setLoading(false);startingRef.current=false;setStarting(false)}}
  }
  const c=set?.cases.find(c=>c.caseId===s.caseId),t=c?.targets.find(t=>t.targetId===s.targetId),response=t?s.responses[t.targetId]:undefined

  const ready=set?.cases.filter(c=>c.status==='ready')??[],flat=useMemo(()=>set?assignedTargets(set):[],[set]),flatIndex=flat.findIndex(x=>x.targetId===s.targetId)

  const [tipsSeen,setTipsSeen]=useState<string|null>(null),[leaveWarning,setLeaveWarning]=useState(false)

  const [tipStep,setTipStep]=useState(0),[sliceMoved,setSliceMoved]=useState(false)
  useEffect(()=>{setTipStep(0);setSliceMoved(false)},[attempt?.attemptId])
  useEffect(()=>{if(attempt&&attempt.status==='editing'&&(flatIndex>0||counts.answered>0)&&!testTipsSeen(attempt.attemptId)){markTestTipsSeen(attempt.attemptId);setTipsSeen(attempt.attemptId)}},[attempt,flatIndex,counts.answered])
  const editor=useTargetEditor(server&&signedIn&&mode==='practice'&&eligible&&attempt?.authorReview&&editing?`${attempt.attemptId}/${set?.setId}/${set?.setVersion}`:null,t,set)
  const tutorial=mode==='practice'&&!!attempt&&attempt.status==='editing'&&signedIn&&!eligible&&!editor.enabled&&flatIndex===0&&counts.answered===0&&tipsSeen!==attempt.attemptId&&!testTipsSeen(attempt.attemptId)
  const showTip=(id:typeof TIP_ORDER[number])=>tutorial&&TIP_ORDER[tipStep]===id
  const advanceTip=useCallback(()=>{if(tipStep>=TIP_ORDER.length-1){if(attempt){markTestTipsSeen(attempt.attemptId);setTipsSeen(attempt.attemptId)}}else setTipStep(value=>value+1)},[tipStep,attempt])
  const guideEntry=t?editor.guide?.[t.targetId]:undefined

  const notesOn=editor.settled&&editor.guideAbsent&&s.referenceLabelsOn&&!!notes?.entries&&notes.attemptId===attempt?.attemptId
  const notesEntry=t&&notesOn?notes!.entries![t.targetId]:undefined,markEntry=guideEntry??notesEntry,marks=editor.guide??(notesOn?notes!.entries:null)
  const editTarget=editor.on&&editor.point&&t?{...t,...editor.point}:undefined
  const editProjections=set&&c&&editTarget?policyProjections(set.displayPolicy,c,editTarget):null
  const presentEditPoint=()=>{
    if(!editTarget||!c)return
    const im=c.images.find(i=>i.imageId===editTarget.carryingImageId)
    if(!im)return
    const state=useStudyStore.getState(),indices={...state.sliceIndices}
    indices[im.stackId]=c.images.filter(i=>i.stackId===im.stackId).toSorted((a,b)=>a.stackOrder-b.stackOrder).findIndex(i=>i.imageId===im.imageId)
    for(const [stack,p] of editProjections??[])indices[stack]=p.index
    useStudyStore.setState({sliceIndices:indices,focusedImageId:im.imageId,...(im.viewKind!=='SAX'?{laxKind:im.viewKind}:{})})
  }
  const presentEditRef=useRef(presentEditPoint);presentEditRef.current=presentEditPoint

  const stackPlace=(imageId:string)=>{const im=c?.images.find(i=>i.imageId===imageId),stack=im?c!.images.filter(i=>i.stackId===im.stackId).toSorted((a,b)=>a.stackOrder-b.stackOrder):[];return im?{im,index:stack.findIndex(i=>i.imageId===imageId),length:stack.length}:null}
  const showImage=(imageId:string)=>{const place=stackPlace(imageId);if(!place)return;const {im,index}=place;useStudyStore.setState(state=>({sliceIndices:{...state.sliceIndices,[im.stackId]:index},focusedImageId:im.imageId,...(im.viewKind!=='SAX'?{laxKind:im.viewKind}:{})}))}
  const placeLabel=(imageId:string)=>{const p=stackPlace(imageId);return p?`${p.im.viewKind} ${p.index+1}/${p.length}`:null}
  const axelPointOn=(image:StudyImage)=>markEntry?.axelPoint?.carryingImageId===image.imageId?markEntry.axelPoint.pointPx:undefined
  const editId=editTarget?.targetId,editImageId=editTarget?.carryingImageId,editColumn=editTarget?.pointPx[0],editRow=editTarget?.pointPx[1]
  useEffect(()=>{presentEditRef.current()},[editId,editImageId,editColumn,editRow])
  const editorProps=(image:StudyImage)=>editTarget&&t?{original:t,reason:placementReason(c!,image),disabled:editor.busy,onMove:(pointPx:[number,number])=>editor.change({carryingImageId:image.imageId,pointPx,note:''})}:undefined
  const shownMarker=(image:StudyImage)=>editTarget?(editTarget.carryingImageId===image.imageId?editTarget:null):markerFor(s,image.imageId)
  const shownProjection=(image:StudyImage)=>{
    if(!editTarget)return projectionFor(s,image.imageId)
    const p=editProjections?.get(image.stackId)
    return p?.imageId===image.imageId&&p.inside?{targetId:editTarget.targetId,displayNumber:editTarget.displayNumber,pointPx:p.pointPx,distanceMm:p.distanceMm}:null
  }
  const proposalImage=c?.images.find(i=>i.imageId===editor.point?.carryingImageId)
  const modelHint=editor.point?outlineHint(proposalImage,editor.point.pointPx,proposalImage?s.referenceOverlays[proposalImage.imageId]:null):null
  const saxStacks=[...new Set(c?.images.filter(i=>i.viewKind==='SAX').map(i=>i.stackId)??[])]
  const targetStack=c?.images.find(i=>i.imageId===t?.carryingImageId&&i.viewKind==='SAX')?.stackId
  const focusedStack=c?.images.find(i=>i.imageId===s.focusedImageId&&i.viewKind==='SAX')?.stackId
  const saxStack=focusedStack??targetStack??saxStacks[0]
  const sax=c?.images.filter(i=>i.stackId===saxStack).toSorted((a,b)=>a.stackOrder-b.stackOrder)??[]
  const saxImage=sax[s.sliceIndices[saxStack]??0]
  const lax=c?.images.filter(i=>i.viewKind===s.laxKind).toSorted((a,b)=>a.stackOrder-b.stackOrder)??[]
  const laxIndex=s.sliceIndices[lax[0]?.stackId]??0,laxImage=lax[laxIndex]
  const focusImage=c?.images.find(i=>i.imageId===s.focusedImageId)

  const mutual=set?.displayPolicy.crossReference==='mutual',laxSlider=set?.displayPolicy.laxStepControl==='slider',projecting=set?.displayPolicy.targetProjection!==undefined

  const overlayOn=eligible&&s.referenceLabelsOn&&attempt?.status==='editing'&&attempt.authorReview===true,attemptId=attempt?.attemptId
  useEffect(()=>{
    if(!server||!overlayOn||!attemptId||!set)return
    for(const image of [saxImage,laxImage]) {
      if(!image||overlayRequests.current.has(`${attemptId}/${image.imageId}`))continue
      overlayRequests.current.add(`${attemptId}/${image.imageId}`)

      void serverTransport.fetchReferenceOverlay(attemptId,image,set).catch(()=>null).then(value=>useStudyStore.getState().setReferenceOverlay(attemptId,image.imageId,value))
    }
  },[server,overlayOn,attemptId,set,saxImage,laxImage])
  const overlayFor=(imageId:string)=>!overlayOn?undefined:server?s.referenceOverlays[imageId]:localOverlay?.get(imageId)

  const notesWanted=server&&overlayOn&&editor.settled&&editor.guideAbsent
  useEffect(()=>{
    if(!notesWanted||!attemptId||!set||notes?.attemptId===attemptId)return
    let active=true
    void serverTransport.fetchReviewerNotes(attemptId,set).then(value=>{if(active)setNotes({attemptId,entries:value})}).catch(()=>{})
    return()=>{active=false}
  },[notesWanted,attemptId,set,notes?.attemptId])

  const arrowStack=focusImage?.stackId??saxStack
  const returnToTarget=()=>{if(editTarget)presentEditPoint();else s.returnToTarget();setViewReset(value=>value+1)}

  const stepStack=(stackId:string,direction:number)=>{const state=useStudyStore.getState();state.setSlice(stackId,(state.sliceIndices[stackId]??0)+direction)}
  const label=s.referenceLabelsOn&&t?s.referenceLabels?.[t.targetId]:undefined

  const picker=set?pickerHierarchy(set):null

  const answerFlags=(r:Response)=><><label><input type="checkbox" checked={r.state==='uncertain'} disabled={r.selectedRegionId===null} onChange={e=>s.respond({...r,state:e.target.checked?'uncertain':'answered'})}/>Uncertain</label><label><input type="checkbox" checked={r.state==='not_evaluable'} onChange={e=>{s.respond({...r,state:e.target.checked?'not_evaluable':'unanswered',selectedRegionId:null});setReview(false)}}/>Cannot be judged at this position</label></>
  const choiceName=(id:number|null)=>id===null?'None':`${id} · ${set?.segmentChoices.find(choice=>choice.id===id)?.name??''}`
  const answerText=(r:Response|undefined)=>!r||r.state==='unanswered'?'No answer':r.state==='not_evaluable'?'Cannot be judged':`${set?.segmentChoices.find(choice=>choice.id===r.selectedRegionId)?.name??r.selectedRegionId}${r.state==='uncertain'?', uncertain':''}`
  const toggleReference=async()=>{
    const state=useStudyStore.getState(),current=state.attempt,loadedSet=state.loaded?.set
    if(!eligible||!current||current.status!=='editing'||!loadedSet||referenceBusy.current)return
    if(state.referenceLabelsOn){state.hideReferenceLabels();return}
    if(current.authorReview&&state.referenceLabels){state.showReferenceLabels(Object.values(state.referenceLabels));return}
    referenceBusy.current=true;setError('')
    try {
      let labels:ReferenceLabel[]
      if(server){
        await serverTransport.markAuthorReview(current.attemptId)
        if(useStudyStore.getState().attempt?.attemptId===current.attemptId)useStudyStore.getState().markAuthorReview()
        labels=await serverTransport.fetchReference(current.attemptId)
      } else {
        if(!localKey)return
        const {authorLabels}=await import('./authorScoring')
        labels=authorLabels(localKey,loadedSet,current)
      }
      if(useStudyStore.getState().attempt?.attemptId===current.attemptId)useStudyStore.getState().showReferenceLabels(labels)
    }catch(e){if(!endsSession(e))setError(e instanceof Error?e.message:'Reference labels unavailable.')}
    finally{referenceBusy.current=false}
  }
  const toggleReferenceRef=useRef(toggleReference)
  toggleReferenceRef.current=toggleReference
  const defaultLabelsAttempt=useRef<string|null>(null)
  useEffect(()=>{
    if(!server||!signedIn||mode!=='practice'||!editing||!eligible||!s.referenceLabelsDefaultOn||!attemptId||defaultLabelsAttempt.current===attemptId)return
    defaultLabelsAttempt.current=attemptId
    if(!useStudyStore.getState().referenceLabelsOn)void toggleReferenceRef.current()
  },[server,signedIn,mode,editing,eligible,s.referenceLabelsDefaultOn,attemptId])
  const actionsRef=useRef({leave,returnToTarget})
  actionsRef.current={leave,returnToTarget}
  useEffect(()=>{
    if(suspended)return
    const keydown=(event:KeyboardEvent)=>{
      if(event.ctrlKey||event.metaKey||event.altKey||event.target instanceof Element&&event.target.closest('input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]),textarea,select,[contenteditable="true"]'))return
      const key=event.key.toLowerCase()

      if(testIntro&&mode==='practice'){if(key==='escape'){event.preventDefault();setTestIntro(null)}return}
      if(leaveWarning){if(key==='escape'){event.preventDefault();setLeaveWarning(false)}return}
      if(tutorial&&key==='enter'&&!(event.target instanceof Element&&event.target.closest('button,a,summary'))){event.preventDefault();advanceTip();return}
      if(key==='?'){event.preventDefault();setGuide(value=>!value);return}
      if(key==='escape'){event.preventDefault();if(guide)setGuide(false);else if(review)setReview(false);else if(mode==='practice')useStudyStore.setState({focusedImageId:null});return}
      if(guide)return
      if(!signedIn)return
      if(key==='b'||key==='home'){if(server)return;event.preventDefault();actionsRef.current.leave();return}

      if(mode==='learn'&&key==='c'&&learnLines){event.preventDefault();const state=useStudyStore.getState();state.setLearnCrossLinesOn(!state.learnCrossLinesOn);return}
      if(mode!=='practice')return
      if(key==='0'||key==='f'){event.preventDefault();setViewReset(value=>value+1);return}
      if(!attempt||attempt.status!=='editing'||!c||!t||!response)return
      if(key==='arrowup'||key==='arrowdown'){event.preventDefault();setSliceMoved(true);s.setSlice(arrowStack,(s.sliceIndices[arrowStack]??0)+(key==='arrowup'?-1:1))}
      else if(key==='arrowleft'||key==='arrowright'){event.preventDefault();const next=flat[flatIndex+(key==='arrowleft'?-1:1)];if(next)s.selectTarget(next.targetId)}
      else if(/^[1-8]$/.test(key)){event.preventDefault();const next=c.targets.find(target=>target.displayNumber===Number(key));if(next)s.selectTarget(next.targetId)}
      else if(key==='u'&&response.selectedRegionId!==null){event.preventDefault();s.respond({...response,state:response.state==='uncertain'?'answered':'uncertain'})}
      else if(key==='e'){event.preventDefault();s.respond({...response,state:response.state==='not_evaluable'?'unanswered':'not_evaluable',selectedRegionId:null})}
      else if(key==='c'){event.preventDefault();s.toggleCrossReference()}
      else if(key==='r'){event.preventDefault();actionsRef.current.returnToTarget()}
      else if(key==='v'&&eligible){event.preventDefault();void toggleReferenceRef.current()}
    }
    window.addEventListener('keydown',keydown)
    return()=>window.removeEventListener('keydown',keydown)
  },[guide,review,mode,attempt,c,t,response,s,arrowStack,flat,flatIndex,eligible,suspended,server,learnLines,signedIn,leaveWarning,tutorial,advanceTip,testIntro])

  function leave() {if(server)return;request.current++;s.reset();leaveStudyHistory();onHome()}

  const privateFiles=async(files:File[])=>{
    const key=files.length===1?files[0]:files.find(f=>f.name==='reference_key.json'),overlay=files.find(f=>f!==key&&f.name==='reference_overlay.json')
    if(!key)throw new Error('REFERENCE_KEY_MISSING')
    return {text:await key.text(),overlay:overlay?await overlay.text():null}
  }
  const keepPrivate=(key:PrivateReferenceKey,overlay:string|null,loadedSet:NonNullable<typeof set>)=>{const contours=overlay===null?null:parseReferenceOverlay(overlay,loadedSet);setLocalKey(key);setLocalOverlay(contours)}
  const chooseKey=async(files:File[])=>{
    const id=attempt!.attemptId
    setError('')
    try {
      const {text,overlay}=await privateFiles(files),{authorKey,authorScorer}=await import('./authorScoring')
      await localTransport.loadAuthorScorer(id,authorScorer(text))
      const result=await localTransport.fetchScore(id),loadedSet=useStudyStore.getState().loaded?.set
      if(useStudyStore.getState().attempt?.attemptId===id)setScore(result)
      if(loadedSet)keepPrivate(authorKey(text,loadedSet),overlay,loadedSet)
    }catch(e){setError(e instanceof Error?e.message:'Reference key rejected')}
  }
  const loadKey=async(files:File[])=>{
    setError('')
    try {
      const {text,overlay}=await privateFiles(files),{authorKey}=await import('./authorScoring'),loadedSet=useStudyStore.getState().loaded?.set
      if(loadedSet)keepPrivate(authorKey(text,loadedSet),overlay,loadedSet)
    }catch(e){setError(e instanceof Error?e.message:'Reference key rejected')}
  }
  const csv=async()=>{
    try {const text=await transport.exportCsv(attempt!.attemptId),url=URL.createObjectURL(new Blob([text],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=`study-${attempt!.attemptId}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}catch(e){if(!endsSession(e))setError(e instanceof Error?e.message:'Export failed')}
  }

  const learnShown=mode==='learn'&&signedIn,learnSplit=learnShown&&split

  const testShown=mode==='practice'&&attempt&&attempt.status!=='submitted'&&signedIn

  const reviewable=server&&reviewAllowed(attempt,set)&&score?.review===true
  const reviewShown=mode==='practice'&&signedIn&&reviewable&&!reviewClosed&&testReview?.attemptId===attempt?.attemptId
  const openTestReview=async()=>{
    if(!reviewable||!attempt)return
    if(testReview?.attemptId===attempt.attemptId){setReviewClosed(false);return}
    setReviewLoading(true);setError('')
    try{
      const value=await serverTransport.fetchReview(attempt.attemptId),first=set?.cases.find(x=>x.status==='ready')?.targets[0]
      if(first)s.selectTarget(first.targetId)
      setTestReview({attemptId:attempt.attemptId,...value});setReviewClosed(false)
    }
    catch(e){if(!endsSession(e))setError(e instanceof Error?e.message:'Review unavailable.')}
    finally{setReviewLoading(false)}
  }

  const practiceClosed=attempt?.status==='editing'&&!eligible
  const practiceShown=mode==='warmup'&&signedIn&&!practiceClosed,practiceRunShown=practiceShown&&Boolean(practice)&&!practiceProgress.reviewing

  const practiceExpected=server&&authenticated&&practice!==null
  const practiceDone=!practiceExpected||(practice?(practiceProgress.setKey===practiceKey(practice.loaded.set)&&practiceProgress.done)||storedPracticeDone()===practice.loaded.set.setId:storedPracticeDone()!==null)
  const teachingVersion=teaching?.manifest.teachingVersion,canWatch=typeof IntersectionObserver==='function'
  useEffect(()=>{
    const node=learnEnd.current
    if(!learnShown||!node||!teachingVersion||!canWatch){setLearnAtEnd(false);return}
    const observer=new IntersectionObserver(entries=>{
      const seen=entries.some(entry=>entry.isIntersecting)
      setLearnAtEnd(seen)
      if(seen){setLearnRead(teachingVersion);try{localStorage.setItem(LEARN_READ_KEY,teachingVersion)}catch{}}
    },{root:split?learnColumn.current:null})
    observer.observe(node)
    return()=>observer.disconnect()
  },[learnShown,split,teachingVersion,canWatch])
  const learnHold=server&&canWatch&&Boolean(set?.teachingVersion)&&learnRead!==set?.teachingVersion

  const learnPending=server&&canWatch&&Boolean(teachingVersion)&&learnRead!==teachingVersion,practicePending=!practiceDone
  const testLocked=!attempt&&((mode==='learn'&&learnPending)||(mode!=='practice'&&practicePending))

  useEffect(()=>{
    if(mode!=='practice'||attempt||!signedIn||!practice||practiceDone)return
    setMode('warmup');replaceStudyView('practice')
  },[mode,attempt,signedIn,practice,practiceDone])

  const learnDone=server&&Boolean(teachingVersion)&&learnRead===teachingVersion
  const doneMark=<Check role="img" aria-label="done" className="size-3.5 flex-none text-(--cyan)" strokeWidth={3}/>

  const practiceLocked=mode==='learn'&&learnPending

  const targetId=testShown?t?.targetId??null:null
  useEffect(()=>{
    if(!targetId){shownTarget.current=null;return}
    const first=shownTarget.current===null
    shownTarget.current=targetId
    const panel=answerScroll.current,head=targetHead.current
    if(first||!panel||!head||panel.scrollHeight<=panel.clientHeight)return
    panel.scrollTop+=head.getBoundingClientRect().top-panel.getBoundingClientRect().top-8
  },[targetId])
  const moreBelow=()=>{const column=split?learnColumn.current:null,target=column??window;if(typeof target.scrollBy==='function')target.scrollBy({top:(column?.clientHeight??window.innerHeight)*0.8,behavior:'smooth'})}
  return <div className="study-shell" style={suspended?{display:'none'}:undefined}>
    <header className="study-header">{server?<span className="study-brand"><BrandMark/></span>:<button onClick={leave} aria-label="Return to Atlas26 Home"><BrandMark/></button>}<nav aria-label="Study navigation"><button className="inline-flex items-center gap-1.5" aria-pressed={mode==='learn'} onClick={()=>{if(mode==='practice'&&attempt?.status==='editing'&&signedIn&&!eligible)setLeaveWarning(true);else navigate('learn')}}>Learn{learnDone&&doneMark}</button>{practiceExpected&&signedIn&&<button className="inline-flex items-center gap-1.5" aria-pressed={mode==='warmup'} aria-disabled={practiceClosed||practiceLocked||undefined} title={practiceClosed?'Practice closes once the test has started':practiceLocked?'Read Learn to the end to open the Practice':undefined} onClick={()=>{if(practiceLocked)moreBelow();else if(!practiceClosed)navigate('warmup')}}>Practice{practiceDone&&doneMark}</button>}<button className="inline-flex items-center gap-1.5" aria-pressed={mode==='practice'} aria-disabled={testLocked||undefined} title={testLocked?(mode==='learn'&&learnPending?'Read Learn to the end to open the Test':'Finish the practice to open the Test'):undefined} onClick={()=>{if(!testLocked)navigate('practice');else if(mode==='learn'&&learnPending)moreBelow();else navigate('warmup')}}>Test{attempt?.status==='submitted'&&doneMark}</button></nav>{!server&&!checking&&<span>local files</span>}</header>
    {testShown&&testIntro===attempt?.attemptId&&<StartDialog title="Test" start="Begin the test" onStart={()=>setTestIntro(null)}>
      <ul className="mb-3 grid list-disc gap-1.5 pl-5 text-(--text)"><li>Name the segment at each ring <b>on your own</b>: no feedback</li><li>Answers are <b>saved in this browser</b> as you go</li><li><b>Submit</b> at the end</li></ul>
      <div className="mb-3.5 text-[13px] text-(--text-secondary)">To continue later, come back in this browser.</div>
    </StartDialog>}
    {leaveWarning&&<LeaveTestWarning onStay={()=>setLeaveWarning(false)} onLeave={()=>{setLeaveWarning(false);navigate('learn')}}/>}{guide&&<ShortcutGuide onClose={()=>setGuide(false)} entries={(mode==='learn'?(learnLines?[...learnShortcuts,learnLineShortcut]:learnShortcuts):mode==='warmup'?practiceShortcuts:eligible?authorTestShortcuts:testShortcuts).filter(([keys])=>!server||keys!=='B / Home')} footer={mode==='learn'?'Drag to rotate · Click a region for its name · Double click the model or the full screen button for the viewer · Wheel to zoom':'Drag to pan · Ctrl, ⌘ or Shift + wheel to zoom'}/>}
    <main className={`study-body${testShown||practiceRunShown?' study-body--test':''}${learnSplit?' study-body--learn-split':''}`}>
      {notice&&<p role="status" className="study-notice">{notice}</p>}
      {(error||(mode==='learn'&&learnError)||(signedIn&&s.error))&&<p role="alert" className="study-error">{error||(mode==='learn'&&learnError)||s.error}</p>}
      {server&&!authenticated&&!checking&&sessionEndedRef.current&&<form className="study-intro" onSubmit={e=>{e.preventDefault();void authenticate()}}><button disabled={loading}>Continue</button></form>}
      {}
      {((mode==='learn'&&((!server&&loading)||(server&&learnLoading&&!teaching&&!model&&!modelError)))||starting||(mode==='warmup'&&signedIn&&practiceExpected&&practice===undefined)||(mode==='practice'&&loading&&!attempt))&&!suspended&&<LoadingScreen label={starting?'Starting the test and loading images':mode==='warmup'?`Loading the practice${practiceLoad?`, ${practiceLoad}`:''}`:mode==='practice'?'Loading the test':'Loading the teaching materials'}/>}
      {learnShown&&<section className={`study-intro study-learn${split?' study-learn--split':''}`} data-learn-layout={split?'split':'single'}>
        <div className="study-learn-model" data-learn-column="model"><h1 className={split?'visually-hidden':undefined}>Learn</h1>{learnCases&&<LearnCaseSelector cases={learnCases} selected={learnCase} busy={false} onSelect={chooseLearnCase}/>}{!suspended&&<TeachingModel key={learnCase??''} model={model} preview={learnPreview} progress={progress||(!model&&server&&authenticated&&!modelAbsent&&!modelError&&!learnError?'Loading 3D model…':'')} modelError={modelError} onRetryModel={server?()=>shownLearn.current?.retryModel?.():undefined} notice={!model&&server?(authenticated?(modelAbsent?'Teaching model unavailable.':learnError):'Select Continue to view the model.'):''} guideOpen={guide} onOpenViewer={!server&&loading||learnPreview?undefined:onOpenViewer} initialLabels={learnLabels} onLabelsChange={setLearnLabels}/>}</div>
        <div ref={learnColumn} className="study-learn-content" data-learn-column="content">{server&&(learnError||Boolean(teaching?.errors?.size))&&<button disabled={learnLoading} onClick={()=>shownLearn.current?void loadLearn(learnCase??undefined,true):retryLearnCases.current?.()}>Retry failed materials</button>}{teaching?<SliceDemandContext.Provider value={demandSlice}><TeachingMaterials key={learnCase??''} loaded={teaching} examplesFirst={split}/></SliceDemandContext.Provider>:learnLoading?<p role="status">Loading {learnCases?.learnCases.find(c=>c.key===learnCase)?.label}…</p>:<><h2>Reading a region name</h2><p>R, S and L identify RV free wall, septum and LV free wall.</p><p>A name also gives the level (basal, mid or apical) and the sector (anterior, inferior, lateral, anterolateral or inferolateral).</p><p>The RV outflow tract and the LV tip are separate regions. The RV body has three basal, three mid and two apical regions.</p>{rvSectors&&<p>R body: {rvSectors}.</p>}</>}
          {teaching&&<div ref={learnEnd} className="study-learn-end" data-learn-end><p>This is the end of Learn.</p>{server&&(practiceExpected?<button className="study-primary" onClick={()=>navigate('warmup')}>Go to Practice</button>:<button className="study-primary" onClick={()=>navigate('practice')}>Go to Test</button>)}</div>}
          {teaching&&canWatch&&!learnAtEnd&&<div className="study-learn-more-band"><button type="button" className="study-learn-more" onClick={moreBelow}><ChevronsDown aria-hidden="true"/>{server&&learnRead!==teachingVersion?'Scroll to the end to open the Test':'More below'}</button></div>}{materialsControl}</div></section>}
      {mode==='warmup'&&signedIn&&(practiceShown&&practice?<PracticeScreen practice={practice} model={learnPreview?null:model} modelCase={learnCase} progress={progress}
        learnCaseOf={c=>learnCases?.learnCases.find(x=>x.label===c.displayTitle)?.key} onShowCase={chooseLearnCase} onTest={()=>navigate('practice')}
        editorScope={server&&eligible&&attempt?.authorReview&&editing?`${attempt.attemptId}/${practice.loaded.set.setId}/${practice.loaded.set.setVersion}`:null}
        fetchOverlay={server?image=>serverTransport.fetchPracticeOverlay(image,practice.loaded.set):undefined} keysOff={guide||leaveWarning}/>
        :<section className="study-intro"><h1>Practice</h1><p role="status">{practiceClosed?'Practice closes once the test has started; it opens again after you submit.':practice===undefined?`Loading the practice…${practiceLoad?` ${practiceLoad}`:''}`:'Practice is not available.'}</p></section>)}
      {mode==='practice'&&!attempt&&<section className="study-intro"><h1>Test</h1>
        {}
        {practiceExpected&&!practiceDone&&<p className="study-practice-suggest" data-practice-hold>Please finish the practice before the test{practice?`: ${practiceTargets(practice.loaded.set).length} targets on the Learn cases, each answer checked at once.`:'.'} <button type="button" onClick={()=>navigate('warmup')}>Go to Practice</button></p>}
        {server&&<p className="study-start-note" data-start-note>Answers are saved in this browser only. To continue later, reopen this page in the same browser.</p>}
        {starting?<p role="status" data-test-start-status>Starting test and loading images… Please wait.</p>:loading&&<p role="status">{progress||'Loading materials…'}</p>}
        {set&&<><StudyInstructions text={set.instructions}/>{learnHold&&<p className="study-learn-hold" data-learn-hold>Please read Learn to the end before the test: scroll the materials on the Learn page down to the last section.</p>}<button className="study-primary" disabled={learnHold||!practiceDone||!name.trim()||!counts.total||loading||starting||checking||(server&&!authenticated)} onClick={()=>void start()}>{starting?'Starting test…':'Start test'}</button>{learnHold&&<button type="button" className="study-learn-back" onClick={()=>navigate('learn')}>Back to Learn</button>}</>}{materialsControl}
      </section>}
      {reviewShown&&testReview&&set&&<TestReview answers={testReview.answers} hasOverlay={testReview.overlay} fetchOverlay={image=>serverTransport.fetchReferenceOverlay(testReview.attemptId,image,set)} onClose={()=>setReviewClosed(true)} keysOff={guide||leaveWarning}/>}
      {mode==='practice'&&attempt?.status==='submitted'&&signedIn&&!reviewShown&&<section className="study-intro study-result" data-receipt={s.receipt?.status}><h1>Responses submitted</h1>{s.receipt?.status==='submitted_locally'&&<p>Saved on this computer.</p>}
        {score&&set?.resultPolicy.scoreEnabled?<ScoreSummary score={score}/>:null}
        {reviewable&&<div data-test-review-entry><p className="study-score-note">Optional: go through each target with the reference name and your answer, on the images. This is shown only here, until you reload or close this page.</p><div className="study-actions"><button className="study-primary" disabled={reviewLoading} onClick={()=>void openTestReview()}>{reviewLoading?'Opening review…':'Review answers'}</button></div></div>}
        {eligible&&attempt.authorReview&&<p><span className="study-tag" data-author-review-tag>Author review</span></p>}
        {}
        {(eligible||!server)&&<button onClick={()=>void csv()}>Download CSV</button>}
        {!server&&import.meta.env.DEV&&set?.resultPolicy.scoreEnabled&&<label className="study-author">Load reference key, author only<input type="file" accept=".json" multiple title="reference_key.json, optionally with reference_overlay.json" onChange={e=>{const f=Array.from(e.target.files??[]);e.target.value='';if(f.length)void chooseKey(f)}}/><small>Author use only: load a reference key to show the agreement summary.</small></label>}</section>}
      {testShown&&set&&c&&t&&response&&<div className="study-test">
        {}<header className="study-progress"><strong>{counts.answered} / {counts.total} answered</strong><nav className="study-target-bar" aria-label="Targets">{ready.map(group=><div key={group.caseId} className="study-target-group" data-case={group.caseId}><small>{group.displayTitle}</small><div className="study-targets" aria-label={`Targets ${group.caseId}`}>{group.targets.map(target=><button key={target.targetId} aria-pressed={target.targetId===t.targetId} aria-label={`${group.caseId} target ${target.displayNumber}`} title={marks?.[target.targetId]?.shownPoint==='axel'?(editor.guide?'Axel 先生が読んだ点':'The point you read'):undefined} onClick={()=>{s.selectTarget(target.targetId);setReview(false)}}>{marks?.[target.targetId]?.shownPoint==='axel'&&<AxelGlyph/>}{target.displayNumber}{s.responses[target.targetId]?.state!=='unanswered'?' ✓':''}</button>)}</div></div>)}{showTip('targets')&&<TestTip id="targets" step={1} of={TIP_ORDER.length} onDismiss={advanceTip}>Jump between targets here. A check mark means a target is answered.</TestTip>}</nav><div className="study-progress-toggles"><label><input type="checkbox" checked={s.crossReferenceOn} disabled={attempt.status!=='editing'} onChange={s.toggleCrossReference}/>Cross-reference line</label>{eligible&&!editor.enabled&&<label><input type="checkbox" checked={s.referenceLabelsOn} disabled={attempt.status!=='editing'} onChange={()=>void toggleReference()}/>Show reference labels</label>}</div></header>
        {attempt.status==='editing'&&<div className="study-save-status" aria-label="Response save status">
          <span role={currentSave?.state==='error'?'alert':'status'}>{currentSave?.state==='saved'?'':currentSave?.state==='submission_pending'?'Submission confirmation is pending. Open Review and submit to retry.':currentSave?.state==='error'?`Latest changes are not confirmed saved. ${currentSave.message}`:'Saving responses…'}</span>
          {currentSave?.state==='error'&&<button onClick={()=>{setDraftSave(null);setSaveRetry(value=>value+1)}}>Retry saving</button>}
        </div>}
        {!server&&import.meta.env.DEV&&!localKey&&<label className="study-author">Load reference key, author only<input type="file" accept=".json" multiple title="reference_key.json, optionally with reference_overlay.json" onChange={e=>{const f=Array.from(e.target.files??[]);e.target.value='';if(f.length)void loadKey(f)}}/></label>}
        <div className="study-practice"><div className="study-viewers" data-viewer-shares={saxImage&&laxImage?`${(saxImage.widthPx/saxImage.heightPx).toFixed(4)}fr ${(laxImage.widthPx/laxImage.heightPx).toFixed(4)}fr`:undefined} style={saxImage&&laxImage?{'--sax-share':`${(saxImage.widthPx/saxImage.heightPx).toFixed(4)}fr`,'--lax-share':`${(laxImage.widthPx/laxImage.heightPx).toFixed(4)}fr`} as React.CSSProperties:undefined}><div className="study-column">{showTip('sax')&&<TestTip id="sax" step={2} of={TIP_ORDER.length} onDismiss={advanceTip}>The ring with the target number marks the point to name. {isCoarsePointer()?'Drag to pan, zoom with + and −, and move through slices with the slider (a wheel or trackpad scrolls them too).':'Drag to pan; Ctrl + wheel to zoom; the wheel, the arrow keys or the slider move through slices.'}</TestTip>}{saxImage&&<StudyViewport resetView={viewReset} key={`${attempt.attemptId}/${c.caseId}/${saxImage.stackId}`} image={saxImage} sliceLabel={`SAX slice ${(s.sliceIndices[saxStack]??0)+1} / ${sax.length}`} blob={s.loaded!.images.get(saxImage.imageId)!} focusImage={focusImage} lineImage={mutual?laxImage:focusImage} editor={editorProps(saxImage)} axelPoint={axelPointOn(saxImage)} marker={shownMarker(saxImage)} projection={projecting?shownProjection(saxImage):undefined} crossReferenceOn={s.crossReferenceOn} onFocus={()=>s.focus(saxImage.imageId)} onStep={d=>{setSliceMoved(true);stepStack(saxImage.stackId,d)}} referenceOverlay={overlayFor(saxImage.imageId)} gestureHint={flatIndex<2} stepHint={flatIndex<2&&!sliceMoved}/>}{sax.length>0&&<label className="study-slider">SAX slice {(s.sliceIndices[saxStack]??0)+1} / {sax.length}<input type="range" min={0} max={sax.length-1} value={s.sliceIndices[saxStack]??0} onChange={e=>{setSliceMoved(true);s.setSlice(saxStack,Number(e.target.value))}}/></label>}</div>
          <div className="study-column">{showTip('lax')&&<TestTip id="lax" step={3} of={TIP_ORDER.length} onDismiss={advanceTip}>The same point in a long-axis view: a dashed ring on the nearest slice. The tabs switch 4CH, 2CH and 3CH.</TestTip>}{laxImage&&<StudyViewport resetView={`${viewReset}/${laxImage.stackId}`} key={`${attempt.attemptId}/${c.caseId}/lax`} image={laxImage} blob={s.loaded!.images.get(laxImage.imageId)!} focusImage={focusImage} lineImage={mutual?saxImage:focusImage} editor={editorProps(laxImage)} axelPoint={axelPointOn(laxImage)} marker={shownMarker(laxImage)} projection={projecting?shownProjection(laxImage):undefined} crossReferenceOn={s.crossReferenceOn} onFocus={()=>s.focus(laxImage.imageId)} onStep={d=>{setSliceMoved(true);stepStack(laxImage.stackId,d)}} referenceOverlay={overlayFor(laxImage.imageId)} gestureHint={flatIndex<2} stepHint={flatIndex<2&&!sliceMoved&&lax.length>1} tabs={<div className="study-tabs" role="tablist" aria-label="Long-axis views">{(['4CH','2CH','3CH'] as const).map(kind=><button key={kind} role="tab" aria-selected={s.laxKind===kind} disabled={!c.images.some(i=>i.viewKind===kind)} onClick={()=>{s.setLax(kind);if(editTarget){const stack=c.images.find(i=>i.viewKind===kind)?.stackId,p=stack?editProjections?.get(stack):undefined;if(p&&stack)s.setSlice(stack,p.index)}}}>{s.laxKind===kind&&lax.length>1?`${kind} ${laxIndex+1} / ${lax.length}`:kind}</button>)}</div>}/>}{lax.length===1&&<p className="study-slice-note" data-single-lax>This view has one slice. Use the tabs above to change long-axis view.</p>}{laxSlider&&lax.length>1&&<label className="study-slider">{s.laxKind} slice {laxIndex+1} / {lax.length}<input type="range" min={0} max={lax.length-1} value={laxIndex} onChange={e=>{setSliceMoved(true);s.setSlice(lax[0].stackId,Number(e.target.value))}}/></label>}</div>
        </div><aside className="study-answer"><div ref={answerScroll} className="study-answer-scroll"><details className="study-answer-instructions"><summary>Instructions</summary><StudyInstructions text={set.instructions}/></details>{label&&<p className="study-target-reference" data-reference-target={t.targetId}>Target {t.displayNumber}: {choiceName(label.referenceRegionId??label.compilerRegionId)}</p>}<div ref={targetHead} className="study-target-head"><h2>Target {t.displayNumber}</h2><button onClick={returnToTarget}>Return to target</button></div><p className="study-target-prompt">{t.prompt}</p>{guideEntry&&<AuthorGuideCard entry={guideEntry} name={id=>set.segmentChoices.find(choice=>choice.id===id)?.name??String(id)} where={guideEntry.axelPoint?placeLabel(guideEntry.axelPoint.carryingImageId):null} onShow={()=>{if(guideEntry.axelPoint)showImage(guideEntry.axelPoint.carryingImageId)}}/>}{notesEntry&&<ReviewerNotesCard entry={notesEntry} name={id=>set.segmentChoices.find(choice=>choice.id===id)?.name??String(id)} where={notesEntry.axelPoint?placeLabel(notesEntry.axelPoint.carryingImageId):null} onShow={()=>{if(notesEntry.axelPoint)showImage(notesEntry.axelPoint.carryingImageId)}}/>}{editor.enabled&&<section className="study-editor" aria-label="Author point editor"><label><input type="checkbox" checked={s.referenceLabelsOn} disabled={attempt.status!=='editing'} onChange={()=>void toggleReference()}/>Show reference labels</label><label><input type="checkbox" checked={editor.on} disabled={editor.busy} onChange={editor.toggle}/>Edit point</label>
            {editor.error&&<p role="alert">{editor.error}</p>}
            <p role="status">{[editor.record?`${editor.record.action==='save'?'Saved':'Withdrawn'} ${new Date(editor.record.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}`:'',editor.dirty?'Unsaved':''].filter(Boolean).join(' · ')}</p>
            {editor.on&&editor.point&&<>{modelHint&&<p data-model-outline-hint>{modelHint.name}{modelHint.distanceMm===null?'':`, ${modelHint.distanceMm.toFixed(1)} mm to ${modelHint.differentName}`}</p>}
              <div className="study-actions"><button className="study-primary" disabled={editor.busy} onClick={editor.save}>Save</button><button className="study-editor-secondary" disabled={editor.busy} onClick={editor.reset}>Reset</button><button className="study-editor-secondary" disabled={editor.busy||editor.record?.action!=='save'} onClick={editor.withdraw}>Withdraw</button></div></>}
          </section>}
          {s.referenceLabelsOn&&<div className="study-reference" aria-label="Reference label" data-reference-target={t.targetId}>{label?<dl><dt>Candidate</dt><dd>{choiceName(label.compilerRegionId)}</dd>{label.referenceRegionId!==null&&<><dt>Author label</dt><dd>{choiceName(label.referenceRegionId)}</dd></>}<dt>Status</dt><dd>{reviewStatusText[label.reviewStatus]}</dd>{label.pointOrigin!==undefined&&!markEntry&&<><dt>Point origin</dt><dd data-point-origin>{label.pointOrigin}</dd></>}{label.flags.length>0&&<><dt>Flags</dt><dd>{label.flags.map(flag=>flag.replaceAll('_',' ')).join(', ')}</dd></>}</dl>:<p>No reference label for this target.</p>}</div>}{showTip('answer')&&<TestTip id="answer" step={4} of={TIP_ORDER.length} onDismiss={advanceTip}>Choose Wall, then Level, then Sector. A complete name answers the target; the comment is optional. These tips appear on the first target only.</TestTip>}<fieldset disabled={attempt.status!=='editing'}>{response.state==='unanswered'&&response.comment.trim()!==''&&<p className="study-answer-hint">Choose a complete segment name to answer this target. A comment alone leaves it unanswered.</p>}{picker?<AnswerPicker key={`${attempt.attemptId}/${t.targetId}`} table={picker} response={response} heading={null} disabled={attempt.status!=='editing'} onRespond={r=>{s.respond(r);setReview(false)}}>{answerFlags(response)}</AnswerPicker>:<><label>Segment<select value={response.selectedRegionId??''} onChange={e=>{const id=e.target.value?Number(e.target.value):null;s.respond({...response,state:id===null?'unanswered':response.state==='uncertain'?'uncertain':'answered',selectedRegionId:id});setReview(false)}}><option value="">Select a segment</option>{set.segmentChoices.toSorted((a,b)=>a.id-b.id).map(choice=><option value={choice.id} key={choice.id}>{choice.id} · {choice.name}</option>)}</select></label>{answerFlags(response)}</>}<label><span>Comment <small>(optional)</small></span><textarea value={response.comment} onChange={e=>s.respond({...response,comment:e.target.value})}/></label></fieldset><div className="study-actions study-target-nav"><button disabled={flatIndex<=0} aria-label="Previous target" title="Previous target (←)" onClick={()=>{s.selectTarget(flat[flatIndex-1].targetId);setReview(false)}}><ChevronLeft aria-hidden="true"/><span className="visually-hidden">Previous</span></button><button disabled={flatIndex<0||flatIndex>=flat.length-1} aria-label="Next target" title="Next target (→)" onClick={()=>{s.selectTarget(flat[flatIndex+1].targetId);setReview(false)}}><ChevronRight aria-hidden="true"/><span className="visually-hidden">Next</span></button></div></div><div className="study-submit"><button className="study-primary" disabled={attempt.status!=='editing'} onClick={()=>setReview(true)}>Review and submit</button>{counts.unanswered>0&&<span role="status">{counts.unanswered} unanswered</span>}</div></aside></div>
        {review&&<section className="study-review" aria-label="Submission review"><h2>Review responses</h2>{counts.unanswered>0&&<p role="status">{counts.unanswered} unanswered. Select a complete segment name for each target, or choose “Cannot be judged at this position” when appropriate. Viewing images or adding a comment does not complete an answer. Choose a target below to return to it.</p>}{!server&&<p>Submission saves this attempt locally.</p>}<ol className="study-review-list">{set.cases.filter(c=>c.status==='ready').flatMap(c=>c.targets.map(t=><li key={t.targetId}><button onClick={()=>{s.selectTarget(t.targetId);setReview(false)}}>{c.displayTitle} · Target {t.displayNumber}: {answerText(s.responses[t.targetId])}</button></li>))}</ol><div className="study-actions"><button disabled={attempt.status!=='editing'||counts.unanswered>0} onClick={()=>void s.submit(transport)}>{attempt.status==='submitting'?(server?'Submitting…':'Saving locally…'):(server?'Submit responses':'Submit locally')}</button><button disabled={attempt.status!=='editing'} onClick={()=>setReview(false)}>Continue editing</button></div></section>}
      </div>}
    </main>
  </div>
}

const TIP_ORDER=['targets','sax','lax','answer'] as const
const sharedShortcuts:readonly (readonly [string,string])[]=[['?', 'Show / hide this guide'],['B / Home','Return to Atlas26 Home'],['0','Default view'],['F','Fit'],['Esc','Close dialog / clear focus']]
const learnShortcuts=[...sharedShortcuts,['Space','Pause / resume rotation'],['L','Show / hide labels'],['↑ / ↓','Move example slice (image selected)']] as const
const learnLineShortcut=['C','Show / hide cross-reference lines'] as const

const practiceShortcuts=[['?', 'Show / hide this guide'],['0','Default view'],['F','Fit'],['Esc','Close dialog / clear focus'],['↑ / ↓','Move slice in the selected view'],['← / →','Previous / next target'],['1 to 9','Jump to target'],['Enter','Check answer / next target'],['C','Toggle cross-reference line'],['R','Return to target image']] as const
const testShortcuts=[...sharedShortcuts,['↑ / ↓','Move slice in the selected view'],['← / →','Previous / next target'],['1 to 8','Jump to target'],['U','Toggle uncertain'],['E','Toggle cannot be judged'],['C','Toggle cross-reference line'],['R','Return to target image']] as const
const authorTestShortcuts=[...testShortcuts,['V','Show / hide reference labels']] as const

function ScoreSummary({score}:{score:ScoreAggregate}) {
  const provisional=score.basis==='provisional'
  return <div className="study-score" data-score-basis={score.basis}>
    <p className="study-score-value" aria-label={`Reference agreement ${score.matched} of ${score.scorable}`}>{score.matched} / {score.scorable}</p>
    <p className="study-score-note">{provisional?'Provisional reference':'Author-confirmed reference'} {score.referenceVersion}</p>
    {provisional&&<p className="study-score-note">Author-confirmed {score.confirmed.matched} / {score.confirmed.scorable}; provisional (model candidate) {score.provisional.matched} / {score.provisional.scorable}</p>}
    {score.excludedReference>0&&<p className="study-score-note">Without a usable reference: {score.excludedReference}</p>}
    {score.notEvaluable>0&&<p className="study-score-note">Not evaluable: {score.notEvaluable}</p>}
  </div>
}
const reviewStatusText:Record<ReferenceLabel['reviewStatus'],string>={unreviewed:'Not reviewed',author_confirmed:'Confirmed by author',ambiguous:'Ambiguous',not_evaluable:'Not evaluable'}
