import { useAtlasStore } from '../store'
import { draftKey, useAnnotationStore } from '../annotations/store'
import type { ViewerDocument } from '../viewerFile'

export function teachingViewState() {
  const {geometryLoadNonce,defaultViewNonce,fitNonce,faceRegionRequest,selection,hoveredRegionId,xray,xraySelection,isolation,hiddenRegionIds}=useAtlasStore.getState()
  return {geometryLoadNonce,defaultViewNonce,fitNonce,faceRegionRequest,selection,hoveredRegionId,xray,xraySelection,isolation,hiddenRegionIds}
}

export function mountTeachingModel(model:ViewerDocument,labels=true,preserve?:ReturnType<typeof teachingViewState>) {
  const atlas=useAtlasStore.getState(),annotations=useAnnotationStore.getState()

  useAtlasStore.setState({partition:null})
  useAtlasStore.getState().setGeometry(model.geometry,'Teaching model',null,model.partition,model.warnings)

  useAtlasStore.setState({projection:'perspective',editMode:false,overlays:{annuli:false,rails:false,landmarks:false,annotations:labels,cage:false,axes:false,atlas:false}})
  if(preserve)useAtlasStore.setState(preserve)
  useAnnotationStore.setState(useAnnotationStore.getInitialState(),true)
  return ()=>{
    useAtlasStore.setState(atlas,true)
    useAnnotationStore.setState(annotations,true)
  }
}

export function mountTeachingViewer(model:ViewerDocument) {
  const atlas=useAtlasStore.getState(),annotations=useAnnotationStore.getState()
  const key=draftKey(model.annotationBindings),storedDraft=key?readDraftMirror(key):null
  useAtlasStore.setState({partition:null})
  useAtlasStore.getState().setGeometry(model.geometry,'Teaching model',model.volume,model.partition,model.warnings,model.reviewFaces)
  useAnnotationStore.getState().openModel({bindings:model.annotationBindings,embedded:model.embeddedAnnotations,packageFile:null,packageHandle:null})
  const opened=useAnnotationStore.getState()
  if(opened.draftOffer)useAnnotationStore.setState({draftOffer:null,commentMode:!opened.compact&&Boolean(model.embeddedAnnotations?.error)})
  return ()=>{
    useAtlasStore.setState(atlas,true)
    useAnnotationStore.setState(annotations,true)
    if(key)writeDraftMirror(key,storedDraft)
  }
}

function readDraftMirror(key:string) {
  try{return globalThis.localStorage?.getItem(key)??null}catch{return null}
}
function writeDraftMirror(key:string,value:string|null) {
  try{if(value===null)globalThis.localStorage?.removeItem(key);else globalThis.localStorage?.setItem(key,value)}catch{}
}
