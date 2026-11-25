import type { NamingVersion, ReaderSet, Response } from './contract'

export const WALL_FIRST_NAMING_VERSION:NamingVersion='axel.2026-10-21.scheme26.wallfirst.names.v1'

export const WALL_FIRST_NAMING_VERSION_V2:NamingVersion='axel.2026-11-03.scheme26.wallfirst.names.v2'
export type Wall='R'|'S'|'L'
export type Level='B'|'M'|'A'

export interface HierarchyEntry {readonly id:number;readonly wall:Wall;readonly level:Level|null;readonly sector:string|null}

export const WALL_FIRST_HIERARCHY:readonly HierarchyEntry[]=[
  {id:211,wall:'R',level:'B',sector:'i'},{id:212,wall:'R',level:'B',sector:'l'},{id:213,wall:'R',level:'B',sector:'a'},
  {id:221,wall:'R',level:'M',sector:'i'},{id:222,wall:'R',level:'M',sector:'l'},{id:223,wall:'R',level:'M',sector:'a'},
  {id:231,wall:'R',level:'A',sector:'i'},{id:232,wall:'R',level:'A',sector:'a'},
  {id:214,wall:'R',level:null,sector:'o'},
  {id:312,wall:'S',level:'B',sector:'i'},{id:311,wall:'S',level:'B',sector:'a'},
  {id:322,wall:'S',level:'M',sector:'i'},{id:321,wall:'S',level:'M',sector:'a'},
  {id:331,wall:'S',level:'A',sector:null},
  {id:114,wall:'L',level:'B',sector:'a'},{id:113,wall:'L',level:'B',sector:'al'},{id:112,wall:'L',level:'B',sector:'il'},{id:111,wall:'L',level:'B',sector:'i'},
  {id:124,wall:'L',level:'M',sector:'a'},{id:123,wall:'L',level:'M',sector:'al'},{id:122,wall:'L',level:'M',sector:'il'},{id:121,wall:'L',level:'M',sector:'i'},
  {id:133,wall:'L',level:'A',sector:'a'},{id:132,wall:'L',level:'A',sector:'l'},{id:131,wall:'L',level:'A',sector:'i'},
  {id:141,wall:'L',level:null,sector:'t'},
]

export const WALL_FIRST_HIERARCHY_V2:readonly HierarchyEntry[]=WALL_FIRST_HIERARCHY.map(entry=>entry.id===141?{id:141,wall:'L',level:'A',sector:'t'}:entry)
const WALL_FIRST_HIERARCHIES:ReadonlyMap<string,readonly HierarchyEntry[]>=new Map([[WALL_FIRST_NAMING_VERSION,WALL_FIRST_HIERARCHY],[WALL_FIRST_NAMING_VERSION_V2,WALL_FIRST_HIERARCHY_V2]])

export const WALL_WORDS:Readonly<Record<Wall,string>>={R:'RV free wall',S:'septum',L:'LV free wall'}
export const LEVEL_WORDS:Readonly<Record<Level,string>>={B:'basal',M:'mid',A:'apical'}
export const SECTOR_WORDS:Readonly<Record<string,string>>={a:'anterior',i:'inferior',l:'lateral',al:'anterolateral',il:'inferolateral',o:'outflow tract',t:'apical cap'}
export const hierarchyName=(entry:HierarchyEntry)=>`${entry.wall}${entry.level??''}${entry.sector??''}`

export const pathWords=(wall:Wall,level:Level|null,sector:string|null=null)=>[WALL_WORDS[wall],level&&LEVEL_WORDS[level],sector&&SECTOR_WORDS[sector]].filter(Boolean).join(', ')

export function pickerHierarchy(set:Pick<ReaderSet,'namingVersion'|'segmentChoices'>):readonly HierarchyEntry[]|null {
  const table=WALL_FIRST_HIERARCHIES.get(set.namingVersion)
  if(!table)return null
  const names=new Map(set.segmentChoices.map(choice=>[choice.id,choice.name]))
  const same=set.segmentChoices.length===table.length&&names.size===table.length&&table.every(entry=>names.get(entry.id)===hierarchyName(entry))
  return same?table:null
}
const unique=<T,>(values:T[])=>[...new Set(values)]
export const wallsOf=(table:readonly HierarchyEntry[])=>unique(table.map(entry=>entry.wall))

export function levelStep(table:readonly HierarchyEntry[],wall:Wall) {
  const own=table.filter(entry=>entry.wall===wall)
  return {levels:unique(own.flatMap(entry=>entry.level===null?[]:[entry.level])),whole:own.filter(entry=>entry.level===null)}
}
export const sectorStep=(table:readonly HierarchyEntry[],wall:Wall,level:Level)=>table.filter(entry=>entry.wall===wall&&entry.level===level)

export function completesAt(table:readonly HierarchyEntry[],wall:Wall,level:Level) {
  const at=sectorStep(table,wall,level)
  return at.length===1&&at[0].sector===null?at[0]:null
}

export const selectResponse=(response:Response,id:number|null):Response=>({...response,state:id===null?'unanswered':response.state==='uncertain'?'uncertain':'answered',selectedRegionId:id})
