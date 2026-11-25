import { ChevronsUpDown } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { isCoarsePointer } from './pointer'
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { Point, StudyImage, Target } from './contract'
import { crossLine, svgTransform } from './crossLine'
import { wheelGesture, wheelStep } from './wheelGesture'
import type { ImageOverlay } from './privateKey'
import { OVERLAY_FONT_PX, overlayLabelPosition, polylinePoints } from './referenceOverlay'
import { pointInside, screenToPixel } from './targetEditor'
import { distanceLabel } from './targetProjection'

export type ViewportImage=Pick<StudyImage,'imageId'|'viewKind'|'stackOrder'|'widthPx'|'heightPx'|'geometry'>
interface Props {
  editor?:{original:Target;reason:string|null;disabled:boolean;onMove:(point:Point)=>void}

  axelPoint?:Point

  resetView?:number|string
  sliceLabel?:string
  caption?:string

  gestureHint?:boolean

  stepHint?:boolean

  tabs?:ReactNode
  image:ViewportImage
  blob:Blob
  focusImage:ViewportImage|undefined

  lineImage?:ViewportImage|undefined
  marker:Target|null

  markerColor?:string

  projection?:{targetId:string;displayNumber:number;pointPx:Point;distanceMm:number}|null
  crossReferenceOn:boolean
  onFocus:()=>void

  onStep?:(direction:number)=>void

  referenceOverlay?:ImageOverlay|null
}
const CLICK_SLOP_PX=6,TAP_SLOP_PX=10,POINT_HIT_RADIUS_PX=24
const viewNames={SAX:'Short-axis (SAX)','4CH':'Four-chamber (4CH)','2CH':'Two-chamber (2CH)','3CH':'Three-chamber (3CH)'} as const
export function StudyViewport({editor,axelPoint,resetView,image,sliceLabel,caption,gestureHint=true,stepHint=false,tabs,blob,focusImage,lineImage=focusImage,marker,markerColor,projection,crossReferenceOn,onFocus,onStep,referenceOverlay}:Props) {
  const clipId=`study-clip-${useId().replace(/[^A-Za-z0-9_-]/g,'')}`
  const [asset,setAsset]=useState<{blob:Blob;url:string}|null>(null)
  const [zoom,setZoom]=useState(1),[pan,setPan]=useState<[number,number]>([0,0])
  const [decodedBlob,setDecodedBlob]=useState<Blob|null>(null),[failedBlob,setFailedBlob]=useState<Blob|null>(null)
  useEffect(()=>{setZoom(1);setPan([0,0])},[resetView])
  const currentBlob=useRef(blob)
  currentBlob.current=blob
  const decoded=decodedBlob===blob,failed=failedBlob===blob
  const press=useRef<{id:number;x:number;y:number;slop:number;moved:boolean;pan:Point;point?:{targetId:string;offset:Point}}|null>(null)
  const svg=useRef<SVGSVGElement>(null),imageGroup=useRef<SVGGElement>(null)
  const [hitRadius,setHitRadius]=useState(POINT_HIT_RADIUS_PX),[moveError,setMoveError]=useState('')
  const editorTarget=editor?.original.targetId
  useEffect(()=>{press.current=null;setMoveError('')},[image.imageId,editorTarget])
  const pixel=(x:number,y:number)=>{const matrix=imageGroup.current?.getScreenCTM();return matrix?screenToPixel(x,y,matrix):null}
  const move=(p:Point)=>{if(!editor||editor.disabled)return;if(!pointInside(p,image)){setMoveError('Outside the image');return}setMoveError('');editor.onMove(p)}
  const dpr=window.devicePixelRatio||1,editorActive=!!editor
  useLayoutEffect(()=>{
    if(!editorActive)return
    const update=()=>{const m=imageGroup.current?.getScreenCTM?.();if(m)setHitRadius(POINT_HIT_RADIUS_PX/Math.hypot(m.a,m.b))}
    update()
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(update)
    if(svg.current)observer?.observe(svg.current)
    return()=>observer?.disconnect()
  },[editorActive,zoom,dpr,image.widthPx,image.heightPx])
  useEffect(()=>{
    const url=URL.createObjectURL(blob)
    setAsset({blob,url})
    return ()=>URL.revokeObjectURL(url)
  },[blob])

  const gesture=useRef(wheelGesture()),onStepRef=useRef(onStep),onFocusRef=useRef(onFocus)
  onStepRef.current=onStep;onFocusRef.current=onFocus
  useEffect(()=>{
    const element=svg.current

    const wheel=(event:WheelEvent)=>{
      const zooming=event.ctrlKey||event.metaKey||event.shiftKey
      if(!zooming&&!onStepRef.current) return
      event.preventDefault();event.stopPropagation();onFocusRef.current()
      if(zooming) { setZoom(z=>Math.max(.5,Math.min(5,z*(event.deltaY>0?.9:1.1)))); return }
      const step=wheelStep(gesture.current,event.deltaY,event.deltaMode,event.timeStamp||Date.now())
      if(step)onStepRef.current?.(step)
    }
    element?.addEventListener('wheel',wheel,{passive:false})
    return ()=>element?.removeEventListener('wheel',wheel)
  },[])
  const line=crossReferenceOn&&lineImage?.imageId!==image.imageId?crossLine(lineImage?.geometry??null,image.geometry,image.widthPx,image.heightPx):null
  const adjust=(factor:number)=>setZoom(z=>Math.max(.5,Math.min(5,z*factor)))
  const message=failed?'Image could not be displayed':!decoded?'Loading image':line&&!line.ok?`Cross-line unavailable: ${line.reason}`:null
  const cue=message===null&&stepHint&&Boolean(onStep)
  const focused=focusImage?.imageId===image.imageId
  return <section className={`study-image-panel${focused?' is-focused':''}`} data-focused={focused||undefined} aria-label={`${image.viewKind} viewport`}>
    {}
    <header>{tabs?<div className="study-panel-tabs">{tabs}</div>:<strong>{viewNames[image.viewKind]}</strong>}
      {sliceLabel&&<span>{sliceLabel}</span>}
      {}</header>
    <svg ref={svg} className="study-image" role="img" aria-label={`${image.viewKind} image ${image.stackOrder+1}`} tabIndex={0}
      viewBox={`${-.5*dpr} ${-.5*dpr} ${image.widthPx*dpr} ${image.heightPx*dpr}`}
      onFocus={onFocus} onPointerDown={e=>{
        if(press.current){if(press.current.id!==e.pointerId)press.current.moved=true;return}
        if(e.button!==0||e.isPrimary===false)return
        onFocus();e.currentTarget.focus();e.preventDefault()
        const start={id:e.pointerId,x:e.clientX,y:e.clientY,slop:e.pointerType==='touch'?TAP_SLOP_PX:CLICK_SLOP_PX,moved:false,pan}
        const m=imageGroup.current?.getScreenCTM?.(),p=m?screenToPixel(e.clientX,e.clientY,m):null

        const anchor=marker??(projection?{targetId:projection.targetId,pointPx:projection.pointPx}:null)
        const hit=editor&&!editor.disabled&&decoded&&!editor.reason&&anchor&&m&&(Math.hypot(e.clientX-(m.a*anchor.pointPx[0]+m.c*anchor.pointPx[1]+m.e),e.clientY-(m.b*anchor.pointPx[0]+m.d*anchor.pointPx[1]+m.f))<=POINT_HIT_RADIUS_PX||e.target instanceof Element&&e.target.hasAttribute('data-editor-ring'))
        press.current=hit&&p?{...start,point:{targetId:anchor.targetId,offset:[anchor.pointPx[0]-p[0],anchor.pointPx[1]-p[1]]}}:start
        if(hit&&!marker)move(anchor.pointPx)
        e.currentTarget.setPointerCapture?.(e.pointerId)
      }}
      onPointerMove={e=>{
        const start=press.current
        if(!start||start.id!==e.pointerId)return
        if(Math.hypot(e.clientX-start.x,e.clientY-start.y)>=start.slop)start.moved=true
        if(start.point){if(!editor||editor.disabled||editor.reason||start.point.targetId!==marker?.targetId)return;const p=pixel(e.clientX,e.clientY);if(p)move([p[0]+start.point.offset[0],p[1]+start.point.offset[1]]);return}
        if(editor&&!start.moved)return
        const box=e.currentTarget.getBoundingClientRect(),scale=Math.min(box.width/image.widthPx,box.height/image.heightPx)
        setPan([start.pan[0]+(e.clientX-start.x)/scale,start.pan[1]+(e.clientY-start.y)/scale])
      }}
      onPointerUp={e=>{
        const start=press.current
        if(!start||start.id!==e.pointerId)return
        press.current=null
        if(!start.point&&!start.moved&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<start.slop&&editor&&!editor.disabled&&decoded&&!editor.reason){const p=pixel(e.clientX,e.clientY);if(p)move(p)}
        if(e.currentTarget.hasPointerCapture?.(e.pointerId))e.currentTarget.releasePointerCapture(e.pointerId)
      }} onPointerCancel={e=>{if(press.current?.id===e.pointerId)press.current=null}} onLostPointerCapture={e=>{if(press.current?.id===e.pointerId)press.current=null}}
>
      <g ref={imageGroup} data-study-transform transform={svgTransform({zoom,pan,dpr})}>
        {asset?.blob===blob&&<image href={asset.url} x={-.5} y={-.5} width={image.widthPx} height={image.heightPx}
          onLoad={()=>{if(currentBlob.current===blob)setDecodedBlob(blob)}} onError={()=>{if(currentBlob.current===blob)setFailedBlob(blob)}} />}
        {}
        {decoded&&referenceOverlay&&<><defs><clipPath id={clipId}><rect x={-.5} y={-.5} width={image.widthPx} height={image.heightPx}/></clipPath></defs>
          <g data-reference-overlay={image.imageId} clipPath={`url(#${clipId})`} pointerEvents="none">
            {referenceOverlay.regions.map(region=><g key={region.regionId} data-overlay-region={region.regionId} fill="none" stroke={region.color} strokeOpacity={.75} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round">
              {region.polylines.map((points,i)=><polyline key={i} points={polylinePoints(points)} vectorEffect="non-scaling-stroke"/>)}</g>)}
            {referenceOverlay.regions.map(region=>{const [x,y]=overlayLabelPosition(region.anchorPx,region.name,marker?.pointPx??null)
              return <text key={region.regionId} data-overlay-name={region.regionId} x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={OVERLAY_FONT_PX} fill="#ffffff" stroke="#080a0d" strokeWidth={2.4} strokeLinejoin="round" paintOrder="stroke">{region.name}</text>})}
          </g></>}
        {decoded&&line?.ok&&<line data-cross-line x1={line.segment[0][0]} y1={line.segment[0][1]} x2={line.segment[1][0]} y2={line.segment[1][1]} className="study-cross-line" />}
        {decoded&&editor&&editor.original.carryingImageId===image.imageId&&<g data-original-point={editor.original.targetId} className="study-original-point" pointerEvents="none"><circle cx={editor.original.pointPx[0]} cy={editor.original.pointPx[1]} r={3}/></g>}
        {decoded&&axelPoint&&<g data-axel-point className="study-axel-point" pointerEvents="none"><circle cx={axelPoint[0]} cy={axelPoint[1]} r={9}/></g>}
        {decoded&&marker&&<g data-target-marker={marker.targetId} className={`study-marker${editor?' study-editor-marker':''}`} style={markerColor?{'--marker-color':markerColor} as CSSProperties:undefined}>
          <circle data-editor-ring={editor&&!editor.disabled&&!editor.reason?marker.targetId:undefined} pointerEvents={editor?'stroke':undefined} cx={marker.pointPx[0]} cy={marker.pointPx[1]} r={5}/>
          <text x={marker.pointPx[0]+8} y={marker.pointPx[1]-8}>{marker.displayNumber}</text>
        </g>}
        {}
        {decoded&&projection&&<g data-target-projection={projection.targetId} data-projection-distance={projection.targetId} className={`study-marker study-marker--projected${editor?' study-editor-marker':''}`} style={markerColor?{'--marker-color':markerColor} as CSSProperties:undefined}>
          <title>{`Target ${projection.displayNumber}: ${distanceLabel(projection.distanceMm)}`}</title>
          <circle data-editor-ring={editor&&!editor.disabled&&!editor.reason?projection.targetId:undefined} pointerEvents={editor?'stroke':undefined} cx={projection.pointPx[0]} cy={projection.pointPx[1]} r={5}/>
          <text x={projection.pointPx[0]+8} y={projection.pointPx[1]-8}>{projection.displayNumber}</text>
        </g>}
        {decoded&&editor&&!editor.disabled&&!editor.reason&&(marker??projection)&&<circle data-editor-hit={(marker??projection)!.targetId} className="study-editor-hit" cx={(marker??projection)!.pointPx[0]} cy={(marker??projection)!.pointPx[1]} r={hitRadius}/>}
      </g>
    </svg>
    <footer>{caption&&<p className="study-caption">{caption}</p>}<div className="study-actions"><button onClick={()=>adjust(1.25)} aria-label={`Zoom in ${image.viewKind}`}>+</button><button onClick={()=>adjust(.8)} aria-label={`Zoom out ${image.viewKind}`}>−</button><button onClick={()=>{setZoom(1);setPan([0,0])}}>Reset view</button></div>
      {editor&&<>{editor.reason&&<small data-editor-placement-reason>{editor.reason}</small>}{moveError&&<small role="status">{moveError}</small>}</>}
      {referenceOverlay===null&&<small data-reference-overlay-status>No outline</small>}
      {}
      <small className={cue?'study-step-cue':undefined} role={cue?'note':undefined} data-step-hint={cue||undefined}>{cue&&<ChevronsUpDown className="study-step-cue__arrows" aria-hidden="true"/>}{message??(cue?cueText():gestureHint?gestureText():'')}</small></footer>
  </section>
}

function cueText() {
  return isCoarsePointer()?'Drag to pan. The slider below changes the slice.':'Drag to pan. Scroll for slices: wheel, ↑ ↓, or the slider.'
}
function gestureText() {
  return isCoarsePointer()?'Drag to pan. The + and − buttons zoom.':'Drag to pan. Ctrl, ⌘ or Shift + wheel to zoom.'
}
