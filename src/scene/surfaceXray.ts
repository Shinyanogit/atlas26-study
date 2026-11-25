import type { Selection } from '../store'
import type { LayerId, RegionDictionaryEntry } from '../types'

export function surfaceXray(xray: boolean, xraySelection: Selection | null, layerId: LayerId) {
  const global = xray && xraySelection === null
  const scoped = xray && xraySelection?.kind === 'layer' && xraySelection.ids.has(layerId)
  return { transparent: global || scoped, depthTest: !global }
}

export function selectedOpaqueRegions(
  xray:boolean, xraySelection:Selection|null, layerId:LayerId, selection:Selection,
  faceRegionIds:Uint16Array|undefined, dictionary:readonly Pick<RegionDictionaryEntry,'id'|'wallGroup'|'shell'>[]=[],
): ReadonlySet<number> {
  if(!xray || xraySelection?.kind!=='layer' || !xraySelection.ids.has(layerId) || selection.kind!=='region' || !faceRegionIds)return new Set()
  const walls=new Set(dictionary.filter(entry=>selection.ids.has(entry.id)).map(entry=>entry.wallGroup))
  const carried=new Set(dictionary.filter(entry=>walls.has(entry.wallGroup)&&`shell:${entry.shell}`!==layerId).map(entry=>entry.id))
  const ids=new Set<number>()
  for(const id of faceRegionIds)if(carried.has(id))ids.add(id)
  return ids
}
