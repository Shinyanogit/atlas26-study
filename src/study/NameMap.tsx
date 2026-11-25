import type { CSSProperties } from 'react'
import { useAtlasStore } from '../store'
import { STUDY_NAMING_REGISTRY } from './namingRegistry.generated'
import { WALLS, describeRegion, useRegionPicker } from './regionNames'
import type { NamingVersion } from './contract'

const RO={id:214,column:8}
const LEVELS=['B','M','A']
const LEVEL_LABELS:Record<string,string>={B:'asal',M:'id',A:'pical'}
const NAME_MAP_IDS:number[]=[...WALLS.flatMap(w=>w.rows.flat()),RO.id]

export function NameMap({namingVersion}:{namingVersion:NamingVersion}) {
  const names=(STUDY_NAMING_REGISTRY as Record<string,Record<number,string>>)[namingVersion]
  const selection=useAtlasStore(s=>s.selection)
  const {used,hover,leave,pick}=useRegionPicker()
  if(!names||!NAME_MAP_IDS.every(id=>typeof names[id]==='string'))return null
  const cell=(id:number,row:number,column:number,span:number)=>{
    const pressed=selection.kind==='region'&&selection.ids.has(id)
    return <button key={id} type="button" className="study-name-map__cell" data-region-id={id} aria-pressed={pressed} title={describeRegion(id,names[id])}
      style={{gridRow:row,gridColumn:`${column} / span ${span}`}}
      onMouseEnter={()=>hover(id)} onMouseLeave={leave} onClick={()=>pick(id)}>{names[id]}</button>
  }
  return <div className="study-name-map">
    <div className="study-name-map__grid" role="group" aria-label="Region names by wall, level and sector">
      {WALLS.map(w=><div key={w.wall} className="study-name-map__wall" style={{gridRow:1,gridColumn:`${w.start} / span ${w.width+(w.wall==='R'?1:0)}`,'--wall-hue':w.hue} as CSSProperties}>
        <strong>{w.wall}</strong> {w.title}</div>)}
      {LEVELS.map((level,i)=><span key={level} className="study-name-map__level" style={{gridRow:i+2,gridColumn:1}}><b>{level}</b>{LEVEL_LABELS[level]}</span>)}
      {WALLS.flatMap(w=>w.rows.flatMap((row,r)=>{

        const spans:Record<number,number>='spans' in w?w.spans:{},fixed=row.filter(id=>spans[id]).reduce((n,id)=>n+spans[id],0)
        const share=(w.width-fixed)/Math.max(1,row.filter(id=>!spans[id]).length)
        let column=w.start
        return row.map(id=>{const span=spans[id]??share,node=cell(id,r+2,column,span);column+=span;return node})
      }))}
      {cell(RO.id,2,RO.column,1)}
    </div>
    <p className="study-name-map__note" data-name-map-note aria-hidden={used||undefined} hidden={used}>Hover or tap a name to find it on the model and turn it to the front.</p>
  </div>
}
