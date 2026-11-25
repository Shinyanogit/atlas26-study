import { useRef, useState } from 'react'
import { useAtlasStore, type Selection } from '../store'
import { useStudyStore } from './studyStore'
import type { LayerId } from '../types'

export const WALLS=[

  {wall:'R',title:'RV free wall',hue:'var(--rv)',start:2,width:6,rows:[[211,212,213],[221,222,223],[231,232]],spans:{232:4}},
  {wall:'S',title:'Septum',hue:'var(--ivs)',start:10,width:2,rows:[[312,311],[322,321],[331]]},

  {wall:'L',title:'LV free wall',hue:'var(--lv)',start:13,width:12,rows:[[114,113,112,111],[124,123,122,121],[133,132,131],[141]],spans:{132:6}},
] as const
const LEVEL_WORDS:Record<string,string>={B:'basal',M:'mid',A:'apical'}
const SECTOR_WORDS:Record<string,string>={i:'inferior',l:'lateral',a:'anterior',al:'anterolateral',il:'inferolateral',t:'apical cap (true apex)'}

const SPECIAL:Record<string,string>={'214':'RV outflow tract, no level','141:Lt':'LV apical cap (true apex), no level','331':'septum, apical, no sector'}

export function describeRegion(id:number,name:string) {
  const special=SPECIAL[`${id}:${name}`]??SPECIAL[String(id)]
  if(special)return `${name}: ${special}`
  const wall=WALLS.find(w=>w.rows.some(row=>(row as readonly number[]).includes(id)))
  const parts=/^[RSL]([BMA])([a-z]+)$/.exec(name)
  return parts&&wall?`${name}: ${wall.title}, ${LEVEL_WORDS[parts[1]]}, ${SECTOR_WORDS[parts[2]]??parts[2]}`:name
}

const SEPTUM=WALLS.find(w=>w.wall==='S')!.rows.flat() as readonly number[]

export function useRegionPicker() {

  const [used,setUsed]=useState(false)

  const xrayBefore=useRef<{xray:boolean;xraySelection:Selection|null}|null>(null)
  const septumXray=(id:number)=>{
    const atlas=useAtlasStore.getState()
    if(SEPTUM.includes(id)){if(!xrayBefore.current)xrayBefore.current={xray:atlas.xray,xraySelection:atlas.xraySelection};atlas.setXray(true,{kind:'layer',ids:new Set<LayerId>(['shell:lvfw','shell:rvfw'])})}
    else if(xrayBefore.current){atlas.setXray(xrayBefore.current.xray,xrayBefore.current.xraySelection);xrayBefore.current=null}
  }
  return {
    used,
    hover:(id:number)=>{setUsed(true);useAtlasStore.getState().setHoveredRegion(id)},
    leave:()=>useAtlasStore.getState().setHoveredRegion(null),
    pick:(id:number)=>{setUsed(true);useStudyStore.getState().setLearnRotationPaused(true);const atlas=useAtlasStore.getState();atlas.selectRegion(id,'replace');atlas.requestFaceRegion(id);septumXray(id)},
  }
}
