import { useId } from 'react'
import type { TeachingCases } from './teaching'

export function LearnCaseSelector({cases,selected,busy,onSelect}:{cases:TeachingCases;selected:string|null;busy:boolean;onSelect:(key:string)=>void}) {
  const label=useId()
  if(cases.learnCases.length<2)return null
  return <div className="study-learn-cases" role="group" aria-labelledby={label} aria-busy={busy}>
    <span id={label}>Teaching case</span>
    {cases.learnCases.map(c=><button key={c.key} type="button" aria-pressed={c.key===selected} aria-disabled={busy} onClick={()=>{if(!busy&&c.key!==selected)onSelect(c.key)}}>{c.label}</button>)}
  </div>
}
