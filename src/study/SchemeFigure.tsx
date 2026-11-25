import { useId, useState } from 'react'
import { useAtlasStore } from '../store'
import { STUDY_NAMING_REGISTRY } from './namingRegistry.generated'
import { describeRegion, useRegionPicker } from './regionNames'
import { LEVELS, OUTLINES, SCHEME_CELLS, SCHEME_COLORS, SCHEME_VIEWBOX, SEAMS, TITLES, TITLE_Y, VALVES, labelInk, type Wall } from './schemeGeometry'
import type { NamingVersion } from './contract'

export function SchemeFigure({namingVersion}:{namingVersion:NamingVersion}) {
  const names=(STUDY_NAMING_REGISTRY as Record<string,Record<number,string>>)[namingVersion]
  const selection=useAtlasStore(s=>s.selection)
  const {used,hover,leave,pick}=useRegionPicker()
  const [focused,setFocused]=useState<number|null>(null)
  const uid=useId().replace(/[^A-Za-z0-9_-]/g,'')
  if(!names||!SCHEME_CELLS.every(c=>typeof names[c.id]==='string'&&SCHEME_COLORS.has(c.id)))return null
  const clip=(wall:Wall|null)=>wall?`url(#${uid}-clip-${wall})`:undefined
  const walls=Object.keys(OUTLINES) as Wall[]

  const marked=SCHEME_CELLS.filter(c=>(selection.kind==='region'&&selection.ids.has(c.id))||c.id===focused)
  return <div className="study-scheme">
    <svg viewBox={SCHEME_VIEWBOX} role="group" aria-label="Region names by wall, level and sector">
      <defs>{walls.map(wall=><clipPath key={wall} id={`${uid}-clip-${wall}`}><path d={OUTLINES[wall]}/></clipPath>)}</defs>
      {LEVELS.map(level=><text key={level.letter} className="study-scheme__level" x={0} y={level.y}><tspan className="study-scheme__initial">{level.letter}</tspan>{level.rest}</text>)}
      {VALVES.map(valve=><text key={valve.text} className="study-scheme__valve" x={valve.x} y={valve.y}>{valve.text}</text>)}
      {SCHEME_CELLS.map(c=>{
        const fill=SCHEME_COLORS.get(c.id)!,label=describeRegion(c.id,names[c.id]),pressed=selection.kind==='region'&&selection.ids.has(c.id)
        return <g key={c.id} className="study-scheme__region" data-region-id={c.id} role="button" tabIndex={0} aria-pressed={pressed} aria-label={label}
          onMouseEnter={()=>hover(c.id)} onMouseLeave={leave} onClick={()=>pick(c.id)} onFocus={()=>setFocused(c.id)} onBlur={()=>setFocused(null)}
          onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();pick(c.id)}}}>
          <title>{label}</title>
          <polygon className="study-scheme__cell" points={c.points} fill={fill} clipPath={clip(c.wall)}/>
          <text className="study-scheme__name" x={c.x} y={c.y} fill={labelInk(fill)}>{names[c.id]}</text>
        </g>
      })}
      <g className="study-scheme__lines" aria-hidden="true">
        {walls.map(wall=><g key={wall} clipPath={clip(wall)}>{SEAMS[wall].map(d=><path key={d} className="study-scheme__seam" d={d}/>)}</g>)}
        {walls.map(wall=><path key={wall} className="study-scheme__edge" d={OUTLINES[wall]}/>)}
        <polygon className="study-scheme__edge" points={SCHEME_CELLS.find(c=>c.id===214)!.points}/>
        {marked.map(c=><polygon key={c.id} className="study-scheme__mark" points={c.points} clipPath={clip(c.wall)}/>)}
      </g>
      {TITLES.map(title=><text key={title.letter} className="study-scheme__title" x={title.x} y={TITLE_Y}><tspan className="study-scheme__initial" fill={title.hue}>{title.letter}</tspan>{title.rest}</text>)}
    </svg>
    <p className="study-name-map__note" data-name-map-note aria-hidden={used||undefined} hidden={used}>Hover or tap a name to find it on the model and turn it to the front.</p>
  </div>
}
