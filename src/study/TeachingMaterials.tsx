import { createElement, useContext, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { SliceDemandContext } from './sliceDemand'
import { LoadingMark } from '../components/LoadingScreen'
import { teachingCrossLines, type LoadedTeaching, type TeachingAsset } from './teaching'
import { examplesOf, exampleBlock, type Block, type Place, type Kind } from './teachingExamples'
import { StudyViewport, type ViewportImage } from './StudyViewport'
import { wheelGesture, wheelStep } from './wheelGesture'
import { useStudyStore } from './studyStore'
import { NameMap } from './NameMap'
import { SchemeFigure } from './SchemeFigure'
import { LEARN_SCHEME } from './learnScheme'

export function TeachingMarkdown({body}:{body:string}) {
  const lines=body.replaceAll('\r','').split('\n'),nodes:ReactNode[]=[]
  for(let i=0;i<lines.length;) {
    if(!lines[i].trim()){i++;continue}
    const heading=/^(#{1,6})\s+(.+)$/.exec(lines[i])
    if(heading){nodes.push(createElement(`h${Math.min(6,heading[1].length+2)}`,{key:i},heading[2]));i++;continue}
    const list=/^\s*(?:[-*+]\s+|\d+[.)]\s+)/
    if(list.test(lines[i])) {
      const start=i,ordered=/^\s*\d/.test(lines[i]),items:ReactNode[]=[]
      while(i<lines.length&&list.test(lines[i])&&/^\s*\d/.test(lines[i])===ordered) {items.push(<li key={i}>{lines[i].replace(list,'')}</li>);i++}
      nodes.push(createElement(ordered?'ol':'ul',{key:start},items));continue
    }
    const start=i,paragraph:string[]=[]
    while(i<lines.length&&lines[i].trim()&&!/^(#{1,6})\s/.test(lines[i])&&!list.test(lines[i])) paragraph.push(lines[i++])
    nodes.push(<p key={start}>{paragraph.join(' ')}</p>)
  }
  return <>{nodes}</>
}
function TeachingImage({asset,blob,error}:{asset:TeachingAsset;blob:Blob|undefined;error?:string}) {
  const [image,setImage]=useState<{blob:Blob;url:string}|null>(null)
  useEffect(()=>{if(!blob)return;const url=URL.createObjectURL(blob);setImage({blob,url});return()=>URL.revokeObjectURL(url)},[blob])
  return <figure className="relative">{!blob&&(error?<p role="alert">{error}</p>:<div className="relative h-40"><LoadingMark text="Loading image…"/></div>)}{blob&&image?.blob===blob&&<img src={image.url} alt={asset.caption} width={asset.widthPx} height={asset.heightPx} style={{maxWidth:'100%',height:'auto'}}/>}<figcaption>{asset.caption}</figcaption></figure>
}
const noop=()=>{}

function TeachingExamples({block,images,errors,other,lines,stepHint,onTab,onStep,onSlice}:{block:Block;images:Map<string,Blob>;errors?:Map<string,string>;other:ViewportImage|undefined;lines:boolean;stepHint:boolean;onTab:(tab:number)=>void;onStep:(direction:number)=>void;onSlice:(index:number)=>void}) {
  const {kind,tabs,current,view,stack,index,asset,image}=block
  const keyDown=(event:KeyboardEvent)=>{

    if(event.target instanceof HTMLInputElement&&event.target.type==='range')return
    if(stack.length<2||event.ctrlKey||event.metaKey||event.altKey||(event.key!=='ArrowUp'&&event.key!=='ArrowDown'))return
    event.preventDefault();onStep(event.key==='ArrowUp'?-1:1)
  }

  const all=tabs.flatMap(t=>t.stack),aspect={'--example-aspect':`${Math.max(...all.map(a=>a.widthPx))} / ${Math.max(...all.map(a=>a.heightPx))}`} as CSSProperties

  const crossing=lines&&image.geometry!==null&&Boolean(other?.geometry)
  const tabList=kind==='lax'?<div className="study-tabs" role="tablist" aria-label="Long-axis examples">{tabs.map((t,i)=><button key={t.view} type="button" role="tab" aria-selected={i===current} onClick={()=>onTab(i)}>{i===current&&t.stack.length>1?`${t.view} ${index+1} / ${t.stack.length}`:t.view}</button>)}</div>:undefined
  return <div className="study-examples" data-examples={kind} onKeyDown={keyDown} style={aspect}>
    {}
    {images.has(asset.assetId)?<StudyViewport key={kind} resetView={view} image={image} blob={images.get(asset.assetId)!}
      sliceLabel={kind==='sax'&&stack.length>1?`SAX ${index+1} / ${stack.length}`:undefined} stepHint={stepHint&&stack.length>1}
      tabs={tabList}
      focusImage={crossing?other:undefined} marker={null} crossReferenceOn={crossing} onFocus={noop} onStep={stack.length>1?onStep:undefined}/>:<PendingExample block={block} error={errors?.get(asset.assetId)} onStep={stack.length>1?onStep:undefined} tabs={tabList}/>}
    {}
    {stack.length>1&&<label className="study-slider study-example-slider">{view} slice {index+1} / {stack.length}<input type="range" min={0} max={stack.length-1} value={index} onChange={e=>onSlice(Number(e.target.value))}/></label>}
    {stack.length===1&&kind==='lax'&&<p className="study-slice-note" data-single-lax>This view has one slice. Use the tabs to change long-axis view.</p>}
  </div>
}
function PendingExample({block,error,onStep,tabs}:{block:Block;error?:string;onStep?:((direction:number)=>void);tabs?:ReactNode}) {
  const {view,kind,index,stack,asset}=block
  const element=useRef<SVGSVGElement>(null),gesture=useRef(wheelGesture()),step=useRef(onStep)
  step.current=onStep
  const demand=useContext(SliceDemandContext)
  useEffect(()=>{demand(asset.assetId)},[asset.assetId,demand])
  useEffect(()=>{
    const node=element.current
    const wheel=(event:WheelEvent)=>{
      if(!step.current||event.ctrlKey||event.metaKey||event.shiftKey)return
      event.preventDefault();event.stopPropagation()
      const direction=wheelStep(gesture.current,event.deltaY,event.deltaMode,event.timeStamp||Date.now())
      if(direction)step.current(direction)
    }
    node?.addEventListener('wheel',wheel,{passive:false})
    return()=>node?.removeEventListener('wheel',wheel)
  },[])
  const names={SAX:'Short-axis (SAX)','4CH':'Four-chamber (4CH)','2CH':'Two-chamber (2CH)','3CH':'Three-chamber (3CH)'}
  return <section className="study-image-panel relative" aria-label={`${view} viewport`} data-pending-image={asset.assetId}>
    <header>{tabs?<div className="study-panel-tabs">{tabs}</div>:<strong>{names[view]}</strong>}{kind==='sax'&&stack.length>1&&<span>SAX {index+1} / {stack.length}</span>}</header>
    <svg ref={element} className="study-image" tabIndex={0} role="img" aria-label={`${view} image ${index+1} pending`} viewBox="0 0 256 256">{error&&<text x="128" y="128" textAnchor="middle" fill="currentColor" fontSize="12">Image unavailable</text>}</svg>{!error&&<LoadingMark text="Loading image…"/>}
    <footer><div className="study-actions"><button disabled aria-label={`Zoom in ${view}`}>+</button><button disabled aria-label={`Zoom out ${view}`}>−</button><button disabled>Reset view</button></div><small role={error?'alert':'status'}>{error||'Loading image'}</small></footer>
  </section>
}

export const EXAMPLES_SIDE_BY_SIDE_PX=640

export const EXAMPLES_SIDE_BY_SIDE_FALLBACK_QUERY='(min-width: 1280px)'
function useSideBySide(element:RefObject<HTMLElement|null>,enabled:boolean) {
  const [side,setSide]=useState(false)
  useEffect(()=>{
    const node=element.current
    if(!enabled||!node){setSide(false);return}
    if(typeof ResizeObserver==='function'){
      const observer=new ResizeObserver(entries=>{const box=entries.at(-1)?.contentRect;if(box)setSide(box.width>=EXAMPLES_SIDE_BY_SIDE_PX)})
      observer.observe(node)
      return()=>observer.disconnect()
    }
    if(typeof window.matchMedia!=='function'){setSide(false);return}
    const media=window.matchMedia(EXAMPLES_SIDE_BY_SIDE_FALLBACK_QUERY),sync=()=>setSide(media.matches)
    sync()
    media.addEventListener('change',sync)
    return()=>media.removeEventListener('change',sync)
  },[element,enabled])
  return side
}
const EXAMPLE_SECTIONS=['sax_examples','lax_examples']

const NAMING_SECTIONS=['components','levels_sectors','rvot_body','reading_a_name']
const examplesRank=(id:string)=>{const rank=EXAMPLE_SECTIONS.indexOf(id);return rank<0?EXAMPLE_SECTIONS.length:rank}

export function TeachingMaterials({loaded,examplesFirst=false}:{loaded:LoadedTeaching;examplesFirst?:boolean}) {
  const root=useRef<HTMLDivElement>(null),side=useSideBySide(root,examplesFirst)

  const [places,setPlaces]=useState<Partial<Record<string,Place>>>({})
  const linesOn=useStudyStore(s=>s.learnCrossLinesOn),setLinesOn=useStudyStore(s=>s.setLearnCrossLinesOn)
  const sketches=loaded.manifest.sections.flatMap(section=>section.assets.filter(asset=>asset.kind==='schematic'))
  const sections=examplesFirst&&LEARN_SCHEME==='table'?loaded.manifest.sections.toSorted((a,b)=>examplesRank(a.id)-examplesRank(b.id)):loaded.manifest.sections
  const blocks=new Map<string,Block>()
  for(const section of sections) {
    const examples=examplesOf(section)
    for(const kind of ['sax','lax'] as const) {
      const key=`${section.id}/${kind}`,block=examples[kind].length?exampleBlock(key,examples[kind],kind,places[key]):null
      if(block)blocks.set(key,block)
    }
  }
  const first=(kind:Kind)=>[...blocks.values()].find(block=>block.kind===kind)
  const others={sax:first('lax')?.image,lax:first('sax')?.image}

  const toggleSection=teachingCrossLines(loaded.manifest)?[...blocks.values()][0]?.key.split('/')[0]:undefined

  const [sliceMoved,setSliceMoved]=useState(false)
  const update=(block:Block,change:(place:Place)=>Place)=>setPlaces(value=>({...value,[block.key]:change(value[block.key]??{tab:0,slices:{}})}))
  const step=(block:Block,direction:number)=>update(block,place=>({...place,slices:{...place.slices,[block.view]:Math.max(0,Math.min(block.stack.length-1,(place.slices[block.view]??block.opening)+direction))}}))
  const slice=(block:Block,index:number)=>update(block,place=>({...place,slices:{...place.slices,[block.view]:Math.max(0,Math.min(block.stack.length-1,Math.round(index)))}}))
  const renderExamples=(sectionId:string,kind:Kind)=>{
    const block=blocks.get(`${sectionId}/${kind}`)
    return block&&<TeachingExamples block={block} images={loaded.images} errors={loaded.errors} other={others[kind]} lines={linesOn} stepHint={!sliceMoved} onTab={tab=>update(block,place=>({...place,tab}))} onStep={direction=>{setSliceMoved(true);step(block,direction)}} onSlice={index=>{setSliceMoved(true);slice(block,index)}}/>
  }
  const renderSection=(section:typeof sections[number])=>{
    const {other}=examplesOf(section)
    return <section key={section.id} data-teaching-section={section.id}>
      {}
      {!(blocks.has(`${section.id}/sax`)||blocks.has(`${section.id}/lax`))&&<><h2>{section.title}</h2><TeachingMarkdown body={section.body}/></>}
      {section.id===toggleSection&&<label className="study-learn-lines"><input type="checkbox" checked={linesOn} onChange={()=>setLinesOn(!linesOn)}/>Cross-reference lines</label>}
      {renderExamples(section.id,'sax')}
      {renderExamples(section.id,'lax')}
      {other.map(asset=><TeachingImage key={asset.assetId} asset={asset} blob={loaded.images.get(asset.assetId)} error={loaded.errors?.get(asset.assetId)}/>)}
    </section>
  }
  const naming=sections.filter(section=>NAMING_SECTIONS.includes(section.id))

  const shape=(kind:Kind)=>{const b=first(kind);if(!b)return undefined;const all=b.tabs.flatMap(t=>t.stack);return (Math.max(...all.map(a=>a.widthPx))/Math.max(...all.map(a=>a.heightPx))).toFixed(4)+'fr'}
  const shares=shape('sax')&&shape('lax')?{'--sax-share':shape('sax'),'--lax-share':shape('lax')} as CSSProperties:undefined
  return <div ref={root} className="study-teaching" data-examples-layout={examplesFirst&&side?'side':'stacked'} style={shares}>{Boolean(loaded.errors?.size)&&<p role="alert">Some teaching images could not be loaded. {Array.from(new Set(loaded.errors?.values())).join(' ')}</p>}{sections.map(section=>{
    if(!NAMING_SECTIONS.includes(section.id))return renderSection(section)
    if(section!==naming[0])return null
    const scheme=LEARN_SCHEME==='figure'?<SchemeFigure namingVersion={loaded.manifest.namingVersion}/>:<NameMap namingVersion={loaded.manifest.namingVersion}/>
    return <div key="naming" className={`study-naming${LEARN_SCHEME==='figure'?' study-naming--figure':''}`}>{scheme}<div className="study-naming__text">{naming.map(renderSection)}</div></div>
  })}{LEARN_SCHEME==='table'&&sketches.length>0&&<section data-teaching-section="sketch"><h2>Scheme sketch</h2>{sketches.map(asset=><TeachingImage key={asset.assetId} asset={{...asset,caption:'Scheme sketch'}} blob={loaded.images.get(asset.assetId)} error={loaded.errors?.get(asset.assetId)}/>)}</section>}</div>
}
