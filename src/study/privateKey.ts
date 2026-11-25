import { registryName } from './contract.ts'
import type { ReaderSet, Response, ScoreAggregate, StudyImage } from './contract.ts'
export interface PrivateReferenceKey {
  schemaVersion:'atlas26.study.reference-key.v1'
  setId:string
  setVersion:string
  namingVersion:string
  referenceVersion:string
  targets:{
    targetId:string
    referenceRegionId:number|null
    compilerRegionId:number|null
    referenceBasis:'model_derived'|'image_consensus'
    reviewStatus:'unreviewed'|'author_confirmed'|'ambiguous'|'not_evaluable'
    reviewNote:string
    qc:Record<string,unknown>
  }[]
}
export interface ReferenceLabel {
  targetId:string
  compilerRegionId:number|null
  referenceRegionId:number|null
  reviewStatus:PrivateReferenceKey['targets'][number]['reviewStatus']
  flags:string[]
  pointOrigin?:string
}

const flagCode=(value:unknown):value is string=>typeof value==='string'&&/^[A-Za-z0-9_]{1,64}$/.test(value)
export function referenceLabels(key:PrivateReferenceKey,targetIds:readonly string[]):ReferenceLabel[] {
  return targetIds.flatMap(id=>{
    const t=key.targets.find(t=>t.targetId===id)
    if(!t) return []
    const origin=t.qc.point_origin
    if(origin!==undefined&&(typeof origin!=='string'||origin.length>300))throw new Error('REFERENCE_POINT_ORIGIN')
    const reasons=Array.isArray(t.qc.flag_reasons)?t.qc.flag_reasons.filter(flagCode):[]
    const flags=reasons.length?reasons:flagCode(t.qc.flag)&&t.qc.flag!=='ok'?[t.qc.flag]:[]
    return [{targetId:t.targetId,compilerRegionId:t.compilerRegionId,referenceRegionId:t.referenceRegionId,reviewStatus:t.reviewStatus,flags,...(typeof origin==='string'?{pointOrigin:origin}:{})}]
  })
}

export function referenceAnswer(t:PrivateReferenceKey['targets'][number]|undefined):number|null {
  const authorLabel=t?.reviewStatus==='author_confirmed'&&t.referenceRegionId!==null?t.referenceRegionId:null
  return authorLabel??(t&&['unreviewed','author_confirmed'].includes(t.reviewStatus)?t.compilerRegionId??null:null)
}

export const TEST_REVIEW_MIN_MATCHED=27

export function referenceScore(key:PrivateReferenceKey,responses:readonly Pick<Response,'targetId'|'state'|'selectedRegionId'>[]):ScoreAggregate {
  const confirmed={matched:0,scorable:0},provisional={matched:0,scorable:0}
  let notEvaluable=0,unreviewedReference=0,excludedReference=0
  for(const r of responses) {
    if(r.state==='not_evaluable') notEvaluable++
    const t=key.targets.find(t=>t.targetId===r.targetId)
    const authorLabel=t?.reviewStatus==='author_confirmed'&&t.referenceRegionId!==null?t.referenceRegionId:null
    if(authorLabel===null) unreviewedReference++
    const reference=referenceAnswer(t)
    if(reference===null) {excludedReference++;continue}
    const group=authorLabel===null?provisional:confirmed
    group.scorable++
    if(['answered','uncertain'].includes(r.state)&&r.selectedRegionId===reference) group.matched++
  }
  return {matched:confirmed.matched+provisional.matched,scorable:confirmed.scorable+provisional.scorable,notEvaluable,unreviewedReference,referenceVersion:key.referenceVersion,
    basis:provisional.scorable>0?'provisional':'confirmed',confirmed,provisional,excludedReference}
}

export const REFERENCE_OVERLAY_SCHEMA='atlas26.study.reference-overlay.v1'
export type OverlayPoint=[number,number]
export interface OverlayRegion {regionId:number;name:string;color:string;anchorPx:OverlayPoint;polylines:OverlayPoint[][]}
export interface ImageOverlay {imageId:string;widthPx:number;heightPx:number;regions:OverlayRegion[]}
type OverlayImage=Pick<StudyImage,'imageId'|'widthPx'|'heightPx'>
function overlayFail(code:string):never {throw new Error(`REFERENCE_OVERLAY_${code}`)}
const record=(value:unknown)=>value!==null&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:overlayFail('SHAPE')
function point(value:unknown):OverlayPoint {
  if(!Array.isArray(value)||value.length!==2||!value.every(n=>typeof n==='number'&&Number.isFinite(n)&&Math.abs(n)<1e6)) overlayFail('SHAPE')
  return [value[0],value[1]]
}
export function checkImageOverlay(value:unknown,image:OverlayImage,set:Pick<ReaderSet,'segmentChoices'|'namingVersion'>):ImageOverlay {
  const v=record(value)
  if(v.imageId!==image.imageId||v.widthPx!==image.widthPx||v.heightPx!==image.heightPx||!Array.isArray(v.regions)) overlayFail('IDENTITY')
  const seen=new Set<number>()
  const regions=v.regions.map(item=>{

    const r=record(item),choice=set.segmentChoices.find(c=>c.id===r.regionId),name=choice&&registryName(set.namingVersion,choice.id)
    if(!choice||name===undefined||seen.has(choice.id)||r.name!==name||typeof r.color!=='string'||!/^#[0-9A-Fa-f]{6}$/.test(r.color)) overlayFail('REGION')
    if(!Array.isArray(r.polylines)||!r.polylines.length||r.polylines.some(line=>!Array.isArray(line)||line.length<2)) overlayFail('SHAPE')
    seen.add(choice.id)
    return {regionId:choice.id,name,color:r.color,anchorPx:point(r.anchorPx),polylines:(r.polylines as unknown[][]).map(line=>line.map(point))}
  })
  return {imageId:image.imageId,widthPx:image.widthPx,heightPx:image.heightPx,regions}
}

export const AUTHOR_GUIDE_SCHEMA='atlas26.study.author-guide.v1'
export interface GuideAxel {state:'answered'|'uncertain'|'not_evaluable';regionId:number|null;regionNameThen:string|null;comment:string}
export interface GuideEntry {targetId:string;shownPoint:'axel'|'new';axel:GuideAxel|null;axelPoint:{carryingImageId:string;pointPx:OverlayPoint}|null;todo:string;note:string}
function guideFail(code:string):never {throw new Error(`AUTHOR_GUIDE_${code}`)}
const exact=(value:unknown,keys:string[])=>{
  if(value===null||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==keys.length||!keys.every(k=>k in value))guideFail('SHAPE')
  return value as Record<string,unknown>
}
const guideText=(value:unknown,max:number,required=false)=>typeof value==='string'&&value.length<=max&&(!required||value.trim().length>0)?value:guideFail('TEXT')
export function checkAuthorGuide(value:unknown,set:ReaderSet):Record<string,GuideEntry> {
  const d=exact(value,['schemaVersion','setId','setVersion','targets'])
  if(d.schemaVersion!==AUTHOR_GUIDE_SCHEMA||d.setId!==set.setId||d.setVersion!==set.setVersion||!Array.isArray(d.targets))guideFail('IDENTITY')
  const result:Record<string,GuideEntry>={}
  for(const item of d.targets) {
    const e=exact(item,['targetId','shownPoint','axel','axelPoint','todo','note'])
    const c=set.cases.find(c=>c.status==='ready'&&c.targets.some(t=>t.targetId===e.targetId)),t=c?.targets.find(t=>t.targetId===e.targetId)
    if(!c||!t||Object.hasOwn(result,t.targetId))guideFail('TARGET')
    if(e.shownPoint!=='axel'&&e.shownPoint!=='new')guideFail('SHAPE')
    let axel:GuideAxel|null=null,axelPoint:GuideEntry['axelPoint']=null
    if(e.axel!==null) {
      const a=exact(e.axel,['state','regionId','regionNameThen','comment'])
      if(a.state!=='answered'&&a.state!=='uncertain'&&a.state!=='not_evaluable')guideFail('SHAPE')
      if(a.state==='not_evaluable'?a.regionId!==null:!set.segmentChoices.some(choice=>choice.id===a.regionId))guideFail('REGION')
      axel={state:a.state,regionId:a.regionId as number|null,regionNameThen:a.regionNameThen===null?null:guideText(a.regionNameThen,40,true),comment:guideText(a.comment,1000)}
    }
    if(e.axelPoint!==null) {

      const p=exact(e.axelPoint,['carryingImageId','pointPx']),im=c.images.find(im=>im.imageId===p.carryingImageId)
      const px=Array.isArray(p.pointPx)&&p.pointPx.length===2&&p.pointPx.every(n=>typeof n==='number'&&Number.isFinite(n))?[p.pointPx[0],p.pointPx[1]] as OverlayPoint:guideFail('POINT')
      if(!im||!im.geometry||im.geometry.geometryStatus==='unavailable'||!(px[0]>=0&&px[0]<im.widthPx&&px[1]>=0&&px[1]<im.heightPx))guideFail('POINT')
      axelPoint={carryingImageId:im.imageId,pointPx:px}
    }

    const same=axelPoint!==null&&axelPoint.carryingImageId===t.carryingImageId&&axelPoint.pointPx[0]===t.pointPx[0]&&axelPoint.pointPx[1]===t.pointPx[1]
    if((axel===null)!==(axelPoint===null)||(e.shownPoint==='axel')!==same)guideFail('POINT')
    result[t.targetId]={targetId:t.targetId,shownPoint:e.shownPoint,axel,axelPoint,todo:guideText(e.todo,200,true),note:guideText(e.note,300)}
  }
  return result
}
export function parseAuthorGuide(text:string,set:ReaderSet) {
  let data:unknown
  try {data=JSON.parse(text)} catch {guideFail('SHAPE')}
  checkAuthorGuide(data,set)
  return data
}
export function parseReferenceOverlay(text:string,set:ReaderSet):Map<string,ImageOverlay> {
  let data:unknown
  try {data=JSON.parse(text)} catch {overlayFail('SHAPE')}
  const d=record(data)
  if(d.schemaVersion!==REFERENCE_OVERLAY_SCHEMA||d.setId!==set.setId||d.setVersion!==set.setVersion||d.namingVersion!==set.namingVersion||!Array.isArray(d.images)) overlayFail('IDENTITY')
  const ready=set.cases.filter(c=>c.status==='ready')
  const images=new Map(ready.flatMap(c=>c.images).map(im=>[im.imageId,im]))
  const result=new Map<string,ImageOverlay>()
  for(const item of d.images) {
    const entry=record(item),image=typeof entry.imageId==='string'?images.get(entry.imageId):undefined

    if(!image||result.has(image.imageId)||entry.sha256!==image.sha256) overlayFail('IDENTITY')
    result.set(image.imageId,checkImageOverlay(entry,image,set))
  }

  if(!result.size||ready.some(c=>c.images.some(im=>result.has(im.imageId))&&!c.images.every(im=>result.has(im.imageId)))) overlayFail('IDENTITY')
  return result
}
