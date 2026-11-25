import type { TeachingAsset, TeachingManifest } from './teaching'
import type { ViewportImage } from './StudyViewport'
const LAX_KINDS=['4CH','2CH','3CH'] as const

const isPlainCompanion=(asset:TeachingAsset)=>/_plain\.png$/i.test(asset.assetId)
const laxKind=(asset:TeachingAsset)=>LAX_KINDS.find(kind=>asset.assetId.toUpperCase().includes(kind))
const viewportImage=(asset:TeachingAsset,viewKind:ViewportImage['viewKind'],index:number):ViewportImage=>({imageId:asset.assetId,viewKind,stackOrder:index,widthPx:asset.widthPx,heightPx:asset.heightPx,geometry:asset.geometry??null})
const inStack=(asset:TeachingAsset)=>typeof asset.stackId==='string'&&Number.isSafeInteger(asset.stackOrder)

const stackOrdered=(assets:TeachingAsset[])=>assets.length>0&&assets.every(inStack)?assets.toSorted((a,b)=>a.stackOrder!-b.stackOrder!):assets
export type Kind='sax'|'lax'
export const examplesOf=(section:TeachingManifest['sections'][number])=>{
  const examples=section.assets.filter(asset=>asset.kind==='sax_example'||asset.kind==='lax_example')
  const sax=examples.filter(asset=>asset.kind==='sax_example'),lax=examples.filter(asset=>asset.kind==='lax_example'&&laxKind(asset))
  return {sax,lax,other:examples.filter(asset=>!sax.includes(asset)&&!lax.includes(asset))}
}

export interface Place {tab:number;slices:Partial<Record<string,number>>}

export interface Block {key:string;kind:Kind;tabs:{view:ViewportImage['viewKind'];stack:TeachingAsset[]}[];current:number;view:ViewportImage['viewKind'];stack:TeachingAsset[];opening:number;index:number;asset:TeachingAsset;image:ViewportImage}
export function exampleBlock(key:string,assets:TeachingAsset[],kind:Kind,place:Place|undefined):Block|null {
  const overlays=assets.filter(asset=>!isPlainCompanion(asset)),shown=overlays.length?overlays:assets
  const tabs:Block['tabs']=kind==='sax'?[{view:'SAX',stack:stackOrdered(shown)}]:LAX_KINDS.flatMap(view=>{
    const first=shown.find(asset=>laxKind(asset)===view)
    if(!first)return []
    return [{view,stack:inStack(first)?stackOrdered(shown.filter(asset=>laxKind(asset)===view&&asset.stackId===first.stackId)):[first]}]
  })
  const current=Math.min(place?.tab??0,tabs.length-1),entry=tabs[current]
  if(!entry||!entry.stack.length)return null
  const {view,stack}=entry

  const opening=kind==='sax'?0:Math.floor(stack.length/2)
  const index=Math.max(0,Math.min(stack.length-1,place?.slices[view]??opening)),asset=stack[index]
  return {key,kind,tabs,current,view,stack,opening,index,asset,image:viewportImage(asset,view,index)}
}

export function teachingAssetOrder(manifest:TeachingManifest) {
  const openings:TeachingAsset[]=[],neighbours:TeachingAsset[]=[],otherTabs:TeachingAsset[]=[],other:TeachingAsset[]=[]
  const outward=(stack:TeachingAsset[],opening:number)=>stack.toSorted((a,b)=>Math.abs(stack.indexOf(a)-opening)-Math.abs(stack.indexOf(b)-opening))
  for(const section of manifest.sections) {
    const examples=examplesOf(section)
    for(const kind of ['sax','lax'] as const) {
      const block=exampleBlock(section.id,examples[kind],kind,undefined)
      if(!block)continue
      openings.push(block.asset)
      neighbours.push(...outward(block.stack,block.opening).filter(a=>a!==block.asset))
      for(const tab of block.tabs.slice(1))otherTabs.push(...outward(tab.stack,Math.floor(tab.stack.length/2)))
    }
    other.push(...examples.other)
  }
  return [openings,neighbours,otherTabs,other,manifest.sections.flatMap(s=>s.assets.filter(a=>a.kind==='schematic'))]
}
