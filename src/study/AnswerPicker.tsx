import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import type { Response } from './contract'
import { completesAt, hierarchyName, LEVEL_WORDS, levelStep, pathWords, SECTOR_WORDS, sectorStep, selectResponse, WALL_WORDS, wallsOf, type HierarchyEntry, type Level, type Wall } from './answerHierarchy'
function Step({caption,children}:{caption:string;children:ReactNode}) {
  const id=useId()
  return <div className="study-picker-step" role="group" aria-labelledby={id}><span className="study-picker-caption" id={id}>{caption}</span>{children}</div>
}

export function AnswerPicker({table,response,disabled,onRespond,children,heading='Segment'}:{table:readonly HierarchyEntry[];response:Response;disabled:boolean;onRespond:(response:Response)=>void;children?:ReactNode;heading?:string|null}) {
  const labelId=useId()
  const [partial,setPartial]=useState<{wall:Wall;level:Level|null}|null>(null)

  const unanswered=response.selectedRegionId===null&&response.state==='unanswered'
  if(partial&&!unanswered)setPartial(null)
  const saved=response.selectedRegionId===null?null:table.find(entry=>entry.id===response.selectedRegionId)??null
  const open=unanswered?partial:null
  const wall=saved?.wall??open?.wall??null
  const level=saved?saved.level:open?.level??null

  const levelRow=useRef<HTMLDivElement>(null),sectorRow=useRef<HTMLDivElement>(null),advance=useRef<{step:'level'|'sector';focus:boolean}|null>(null)
  useEffect(()=>{
    const next=advance.current,row=next?.step==='level'?levelRow.current:next?.step==='sector'?sectorRow.current:null
    advance.current=null
    if(!row)return
    row.scrollIntoView?.({block:'nearest'})
    if(next?.focus)row.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  })
  const go=(event:MouseEvent,step:'level'|'sector')=>{advance.current={step,focus:event.detail===0}}

  const startPath=(path:{wall:Wall;level:Level|null})=>{
    if(!unanswered)onRespond(selectResponse(response,null))
    setPartial(path)
  }
  const choose=(id:number)=>{if(disabled||response.selectedRegionId===id)return;onRespond(selectResponse(response,id));setPartial(null)}
  const chooseWall=(event:MouseEvent,next:Wall)=>{if(disabled||next===wall)return;startPath({wall:next,level:null});go(event,'level')}
  const chooseLevel=(event:MouseEvent,next:Level)=>{
    if(disabled||wall===null||next===level)return
    const whole=completesAt(table,wall,next)
    if(whole){choose(whole.id);return}
    startPath({wall,level:next});go(event,'sector')
  }
  const clear=()=>{if(disabled)return;if(response.selectedRegionId!==null)onRespond(selectResponse(response,null));setPartial(null)}
  const levels=wall===null?null:levelStep(table,wall)
  const sectors=wall!==null&&level!==null?sectorStep(table,wall,level).filter(entry=>entry.sector!==null):[]
  const name=saved?`${hierarchyName(saved)}: ${pathWords(saved.wall,saved.level,saved.sector)}`
    :wall===null?'No segment selected':`${wall}${level??''} (${pathWords(wall,level)}): choose ${level===null?'a level':'a sector'}`
  const sectorHint=saved&&saved.level===null?`${hierarchyName(saved)} has no level or sector.`:saved&&saved.sector===null?`${hierarchyName(saved)} has no sector.`:'Choose a level first.'
  const segment=(entry:HierarchyEntry)=><button key={entry.id} type="button" aria-pressed={entry.id===saved?.id} aria-label={`${hierarchyName(entry)}, ${SECTOR_WORDS[entry.sector??'']}`} disabled={disabled} data-picker-segment={entry.id} onClick={()=>choose(entry.id)}><strong>{hierarchyName(entry)}</strong><small>{SECTOR_WORDS[entry.sector??'']}</small></button>
  return <div className="study-picker" role="group" aria-labelledby={labelId} data-answer-picker>
    <div className="study-picker-head"><span id={labelId} className={heading===null?'visually-hidden':undefined}>{heading??'Segment'}</span><button type="button" disabled={disabled||saved===null&&open===null} onClick={clear}>Clear</button></div>
    <p className="study-picker-name" aria-live="polite" data-picker-name>{name}</p>
    {children&&<div className="study-picker-flags">{children}</div>}
    <Step caption="Wall"><div className="study-picker-row">{wallsOf(table).map(w=><button key={w} type="button" aria-pressed={w===wall} aria-label={`${w}, ${WALL_WORDS[w]}`} disabled={disabled} data-picker-wall={w} onClick={e=>chooseWall(e,w)}><strong>{w}</strong><small>{WALL_WORDS[w]}</small></button>)}</div></Step>
    <Step caption="Level">{levels?<div className="study-picker-row" ref={levelRow}>{levels.levels.map(l=><button key={l} type="button" aria-pressed={l===level} aria-label={`${l}, ${LEVEL_WORDS[l]}`} disabled={disabled} data-picker-level={l} onClick={e=>chooseLevel(e,l)}><strong>{l}</strong><small>{LEVEL_WORDS[l]}</small></button>)}{levels.whole.map(segment)}</div>:<p className="study-picker-hint">Choose a wall first.</p>}</Step>
    <Step caption="Sector">{sectors.length?<div className="study-picker-list" ref={sectorRow}>{sectors.map(segment)}</div>:<p className="study-picker-hint">{sectorHint}</p>}</Step>
  </div>
}
