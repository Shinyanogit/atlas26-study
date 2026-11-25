import { LoadingMark } from '../components/LoadingScreen'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Hand, Maximize2, RotateCcw } from 'lucide-react'
import { useAtlasStore } from '../store'
import { mountTeachingModel, teachingViewState } from './teachingModelState'
import { useStudyStore } from './studyStore'
import type { ViewerDocument } from '../viewerFile'

import { loadTeachingScene } from './modelResources'
const AtlasScene=lazy(loadTeachingScene)
const pauseRotation=()=>useStudyStore.getState().setLearnRotationPaused(true)
const toggleRotation=()=>{
  const state=useStudyStore.getState()
  state.setLearnRotationPaused(!state.learnRotationPaused)
}

export function TeachingModel({model,progress,notice,guideOpen=false,onOpenViewer,initialLabels=true,onLabelsChange,preview=false,modelError,onRetryModel}:{model:ViewerDocument|null;progress?:string;notice?:string;guideOpen?:boolean;onOpenViewer?:(model:ViewerDocument)=>void;initialLabels?:boolean;onLabelsChange?:(on:boolean)=>void;preview?:boolean;modelError?:string;onRetryModel?:()=>void}) {
  const [mounted,setMounted]=useState<ViewerDocument|null>(null)
  const [presented,setPresented]=useState<ViewerDocument|null>(null)
  const onPresented=useCallback(()=>setPresented(model),[model])
  const previous=useRef<{preview:boolean;view:ReturnType<typeof teachingViewState>}|null>(null)
  const manualPause=useStudyStore(s=>s.learnRotationPaused)
  const tipSeen=useStudyStore(s=>s.learnModelTipSeen)
  const [interactionPause,setInteractionPause]=useState(false)
  const onLabelsChangeRef=useRef(onLabelsChange)
  onLabelsChangeRef.current=onLabelsChange
  const dragging=useRef(false),labelsAtMount=useRef(initialLabels)
  labelsAtMount.current=initialLabels
  const hovered=useAtlasStore(s=>s.hoveredRegionId),selection=useAtlasStore(s=>s.selection)

  const labels=useAtlasStore(s=>s.overlays.annotations)
  useLayoutEffect(()=>{
    if(!model)return
    const preserve=previous.current?.preview&&!preview?previous.current.view:undefined
    const restore=mountTeachingModel(model,labelsAtMount.current,preserve)
    setMounted(model)
    return ()=>{previous.current={preview,view:teachingViewState()};restore()}
  },[model,preview])
  useEffect(()=>{
    const release=()=>{
      if(!dragging.current)return
      dragging.current=false
      setInteractionPause(false)
    }
    window.addEventListener('pointerup',release)
    window.addEventListener('pointercancel',release)
    window.addEventListener('blur',release)
    return()=>{window.removeEventListener('pointerup',release);window.removeEventListener('pointercancel',release);window.removeEventListener('blur',release)}
  },[])
  useEffect(()=>{
    const key=(event:KeyboardEvent)=>{
      if(!model||guideOpen||event.defaultPrevented||event.ctrlKey||event.metaKey||event.altKey)return
      const target=event.target as HTMLElement|null
      if(target instanceof Element&&target.closest('input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]),textarea,select,[contenteditable="true"],[role="textbox"]'))return
      const k=event.key.toLowerCase()

      if(k===' '&&target instanceof Element&&target.closest('button,input'))return
      if(k===' '){event.preventDefault();if(!event.repeat)toggleRotation()}
      if(k==='0'){event.preventDefault();pauseRotation();useAtlasStore.getState().requestDefaultView()}
      if(k==='f'){event.preventDefault();pauseRotation();useAtlasStore.getState().requestFit()}
      if(k==='l'){event.preventDefault();if(!event.repeat)toggleLabels()}
      if(k==='escape'){useAtlasStore.getState().clearSelection();useAtlasStore.getState().setHoveredRegion(null)}
    }
    window.addEventListener('keydown',key)
    return()=>window.removeEventListener('keydown',key)
  },[model,guideOpen])
  const active=!manualPause&&!interactionPause&&!guideOpen
  function toggleLabels() {
    useAtlasStore.getState().toggleOverlay('annotations')
    onLabelsChangeRef.current?.(useAtlasStore.getState().overlays.annotations)
  }
  const id=hovered??(selection.kind==='region'?Array.from(selection.ids)[0]:null)
  const region=mounted===model?model?.partition?.dictionary.find(entry=>entry.id===id):undefined
  const ready=model!==null&&mounted===model
  const resetView=()=>{pauseRotation();useAtlasStore.getState().requestDefaultView()}
  const openViewer=()=>{if(ready&&onOpenViewer){pauseRotation();onOpenViewer(model)}}
  const pointerDown=()=>{
    if(!ready)return
    if(!tipSeen)useStudyStore.getState().setLearnModelTipSeen(true)
    dragging.current=true;pauseRotation();setInteractionPause(true);useAtlasStore.getState().setHoveredRegion(null)
  }

  return <section className="study-model" aria-label="Teaching model" data-rotation={active?'auto':'paused'}>
    <div className="study-model-stage" style={{position:'relative',touchAction:'none'}}
      onPointerDown={pointerDown} onWheelCapture={()=>{if(ready)pauseRotation()}}
      onDoubleClick={()=>{if(!ready)return;if(onOpenViewer)openViewer();else resetView()}}>
      {}
      {model&&mounted?<Suspense fallback={<ModelLoading text="Preparing model…"/>}><AtlasScene teachingMotion={{active}} onPresented={onPresented}/></Suspense>:progress?<ModelLoading text={progress}/>:notice||!modelError?<p role="status">{notice||'Open materials to view the model.'}</p>:null}
      {modelError?<div className="study-model-load-status" role="alert"><span>{preview?'Full model failed to load. Preview only. ':''}{modelError}</span>{onRetryModel&&<button type="button" onClick={onRetryModel}>Retry model</button>}</div>
        :model&&(preview||presented!==model)&&<div className="study-model-load-status"><ModelLoading text={progress||(preview?'Loading full model… 0%':'Preparing model… 100%')}/></div>}
      {ready&&!tipSeen&&<div className="study-model-tip" role="note"><Hand className="study-model-tip__hand" aria-hidden="true"/><strong>Drag to rotate</strong><span>Click a region for its name{onOpenViewer?' · Double click for full screen':''}</span></div>}
      {region&&<output style={{position:'absolute',bottom:12,left:12,zIndex:31,pointerEvents:'none',background:'#12151A',padding:'8px 12px'}}>{region.name}</output>}
      {ready&&<div className="study-model-actions" onPointerDown={event=>event.stopPropagation()} onDoubleClick={event=>event.stopPropagation()}>
        <button type="button" aria-pressed={labels} onClick={toggleLabels}>Labels</button>
        <button type="button" className="study-model-icon" aria-label="Reset view" title="Reset view (0)" onClick={resetView}><RotateCcw aria-hidden="true"/></button>
        {onOpenViewer&&<button type="button" className="study-model-icon study-open-viewer" aria-label="Full screen" title="Full screen (double click the model)" onClick={openViewer}><Maximize2 aria-hidden="true"/></button>}
      </div>}
    </div>
    <p className="study-model-hint">Space pauses or resumes rotation · ? for all shortcuts</p>
  </section>
}

const ModelLoading=LoadingMark
