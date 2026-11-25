import { isSupportedNamingVersion, registryName, SCHEMA_VERSION } from './contract.ts'
import type { ImageGeometry, ReaderSet } from './contract.ts'
export type ReaderErrorCode = 'INVALID_JSON'|'SHAPE'|'SCHEMA_VERSION'|'NAMING_VERSION'|'CHOICE_NAME'|'DUPLICATE_ID'|'MISSING_IMAGE'|'POINT_OUTSIDE'|'IMAGE_SIZE'|'GEOMETRY'|'AWAITING_DATA'|'LEAK_KEY'|'LEAK_STRING'|'PNG_INVALID'|'HASH_MISMATCH'|'ASSET_PATH'
export class ReaderSetError extends Error {
  readonly code:ReaderErrorCode
  constructor(code:ReaderErrorCode, detail:string) {super(`${code}: ${detail}`);this.code=code;this.name='ReaderSetError'}
}
function fail(code:ReaderErrorCode,detail:string):never {throw new ReaderSetError(code,detail)}
export const FORBIDDEN_KEYS = ['referenceRegionId','referenceBasis','reviewStatus','reviewNote','wall','wallGroup','shell','level','hu','flag','flags','flagReasons','boundaryDistanceMm','boundaryDistanceMethod','shellDistanceMm','regionId','drawnRegionId','samplingStratum','realCaseId','seed','seedEntropy','packageSha256','inputHashes','pointRasMm','placement','sourcePath','drawAudit'] as const
const normalize=(s:string)=>s.replaceAll('_','').toLowerCase()
const forbidden=new Set(FORBIDDEN_KEYS.map(normalize))
export const FORBIDDEN_CONTENT = /case8|IC150|ImageCAS|Axel_NYU|\/Users\/|\.nii|\.a26p/i
export function guardString(value:string) {if (FORBIDDEN_CONTENT.test(value)) fail('LEAK_STRING','Forbidden reader content')}
export function leakGuard(value:unknown,path=''):void {
  if (typeof value==='string') guardString(value)
  else if (Array.isArray(value)) value.forEach((v,i)=>leakGuard(v,`${path}[${i}]`))
  else if (value && typeof value==='object') for (const [key,v] of Object.entries(value)) {
    const next=path?`${path}.${key}`:key, normalized=normalize(key)
    const allowed=next==='resultPolicy.referenceVersion'||next==='displayPolicy.crossReferenceDefault'
    if (!allowed && (/^(truth|compiler)/.test(normalized)||forbidden.has(normalized))) fail('LEAK_KEY','Forbidden reader field')
    leakGuard(v,next)
  }
}
type Obj=Record<string,unknown>
function obj(v:unknown):Obj {if (!v || typeof v!=='object' || Array.isArray(v)) fail('SHAPE','Expected object');return v as Obj}
function keys(o:Obj, required:string[],optional:string[]=[]) {
  if (required.some(k=>!(k in o)) || Object.keys(o).some(k=>![...required,...optional].includes(k))) fail('SHAPE','Unexpected or missing field')
}
function str(v:unknown,empty=false):asserts v is string {if (typeof v!=='string'||(!empty&&!v.trim())) fail('SHAPE','Expected text')}
function arr(v:unknown):unknown[] {if (!Array.isArray(v)) fail('SHAPE','Expected array');return v as unknown[]}
function one(v:unknown,values:unknown[]) {if (!values.includes(v)) fail('SHAPE','Unsupported value')}
function integer(v:unknown,min=0) {if (!Number.isSafeInteger(v)||Number(v)<min) fail('SHAPE','Expected integer')}
function unique(v:unknown,seen:Set<unknown>) {if (seen.has(v)) fail('DUPLICATE_ID','Duplicate identity');seen.add(v)}
const ids=[111,112,113,114,121,122,123,124,131,132,133,141,211,212,213,214,221,222,223,231,232,311,312,321,322,331]

export function validateGeometry(value:unknown):ImageGeometry {
  const g=obj(value);keys(g,['frameId','units','coordinateSystem','pixelToPatient','geometryStatus','note']);str(g.frameId);one(g.units,['mm']);one(g.coordinateSystem,['RAS']);one(g.geometryStatus,['verified','nominal','unavailable']);str(g.note,true)
  if(!Array.isArray(g.pixelToPatient)||g.pixelToPatient.length!==16||!g.pixelToPatient.every(n=>typeof n==='number'&&Number.isFinite(n))) fail('GEOMETRY','Expected 16 finite matrix values')

  const m=g.pixelToPatient as number[]
  if(![0,0,0,1].every((n,i)=>Math.abs(m[12+i]-n)<=1e-12)) fail('GEOMETRY','Expected bottom row 0 0 0 1')
  const c=[m[4]*m[9]-m[8]*m[5],m[8]*m[1]-m[0]*m[9],m[0]*m[5]-m[4]*m[1]]
  if(!(Math.hypot(...c)>1e-12)) fail('GEOMETRY','Degenerate in-plane basis')
  return g as unknown as ImageGeometry
}
export function parseReaderSet(text:string):ReaderSet {
  let data:unknown
  try {data=JSON.parse(text)} catch {fail('INVALID_JSON','Cannot parse manifest')}
  return validateReaderSet(data)
}
export function validateReaderSet(data:unknown):ReaderSet {
  leakGuard(data)
  const s=obj(data)
  if (s.schemaVersion!==SCHEMA_VERSION) fail('SCHEMA_VERSION','Unsupported schemaVersion')
  const naming=s.namingVersion
  if (!isSupportedNamingVersion(naming)) fail('NAMING_VERSION','Unsupported namingVersion')
  keys(s,['schemaVersion','studyId','setId','setVersion','teachingVersion','namingVersion','instructions','segmentChoices','cases','displayPolicy','resultPolicy'])
  one(s.studyId,['atlas26-reader-pilot']);['setId','setVersion','teachingVersion','instructions'].forEach(k=>str(s[k]))
  const choices=arr(s.segmentChoices), choiceIds=new Set<unknown>()
  choices.forEach(v=>{const c=obj(v);keys(c,['id','name']);integer(c.id,1);str(c.name);unique(c.id,choiceIds)})
  if (choices.length!==26 || ids.some(id=>!choiceIds.has(id))) fail('SHAPE','Expected the 26 stable region IDs')

  if (choices.some(v=>{const c=v as {id:number;name:string};return c.name!==registryName(naming,c.id)})) fail('CHOICE_NAME','Choice name differs from the naming version')
  const dp=obj(s.displayPolicy)

  keys(dp,['crossReferenceDefault','toggleAllowed','initialFocus','generalNameTableAllowed'],['crossReference','targetProjection','targetProjectionMaxMm','laxStepControl'])
  one(dp.crossReferenceDefault,[true]);one(dp.toggleAllowed,[true]);one(dp.initialFocus,['first_target']);one(dp.generalNameTableAllowed,[true])
  if('crossReference' in dp) one(dp.crossReference,['mutual'])
  if('targetProjection' in dp) one(dp.targetProjection,['nearest-slice-v1'])
  if('targetProjectionMaxMm' in dp&&(!('targetProjection' in dp)||typeof dp.targetProjectionMaxMm!=='number'||!Number.isFinite(dp.targetProjectionMaxMm)||dp.targetProjectionMaxMm<=0)) fail('SHAPE','Expected a positive distance with targetProjection')
  if('laxStepControl' in dp) one(dp.laxStepControl,['slider'])
  const rp=obj(s.resultPolicy)
  keys(rp,['purpose','scoreEnabled','scoreTiming','referenceVersion','perTargetDisclosure'])
  one(rp.purpose,['internal_pilot','formal']);one(rp.scoreEnabled,[true,false]);one(rp.scoreTiming,['after_session_submit']);one(rp.perTargetDisclosure,['none','after_session_submit']);if(rp.referenceVersion!==null) str(rp.referenceVersion)
  const caseIds=new Set<unknown>(), imageIds=new Set<unknown>(), targetIds=new Set<unknown>(), assets=new Set<unknown>()
  for (const value of arr(s.cases)) {
    const c=obj(value);keys(c,['caseId','modality','displayTitle','status','phaseStatus','images','targets'])
    str(c.caseId);unique(c.caseId,caseIds);str(c.displayTitle);one(c.modality,['CT','CMR']);one(c.status,['ready','awaiting_data']);one(c.phaseStatus,['ED_LIKELY','ED_UNKNOWN','unknown'])
    const images=arr(c.images),targets=arr(c.targets)
    if (c.status==='awaiting_data' && (images.length||targets.length)) fail('AWAITING_DATA','Waiting cases must have no images or targets')
    if (c.status==='ready' && (!images.length||!targets.length)) fail('SHAPE','Ready case requires images and targets')
    const localImages=new Map<unknown,Obj>(), stackOrders=new Set<unknown>()
    for(const value of images) {
      const im=obj(value);keys(im,['imageId','viewKind','stackId','stackOrder','widthPx','heightPx','assetId','sha256','geometry'],['geometryUnavailableReason'])
      str(im.imageId);unique(im.imageId,imageIds);str(im.stackId);integer(im.stackOrder);unique(`${im.stackId}:${im.stackOrder}`,stackOrders)
      one(im.viewKind,['SAX','4CH','2CH','3CH']);integer(im.widthPx,1);integer(im.heightPx,1);str(im.assetId);str(im.sha256)
      if(!/^[a-f0-9]{64}$/i.test(im.sha256)) fail('SHAPE','Invalid sha256')
      if(!/^images\/.+\.png$/i.test(im.assetId)||im.assetId.split('/').some(p=>p==='..'||p==='.'||!p)||im.assetId.includes('\\')) fail('ASSET_PATH','Expected relative PNG path')
      unique(im.assetId,assets)
      if(im.geometryUnavailableReason!==undefined) str(im.geometryUnavailableReason)
      if(im.geometry===null) str(im.geometryUnavailableReason)
      else validateGeometry(im.geometry)
      localImages.set(im.imageId,im)
    }
    const numbers=new Set<unknown>()
    for(const value of targets) {
      const t=obj(value);keys(t,['targetId','displayNumber','carryingImageId','pointPx','prompt']);str(t.targetId);unique(t.targetId,targetIds);integer(t.displayNumber,1);unique(t.displayNumber,numbers);str(t.carryingImageId);str(t.prompt)
      const im=localImages.get(t.carryingImageId)
      if(!im) fail('MISSING_IMAGE','Target image must belong to its case')
      const p=t.pointPx
      if(!Array.isArray(p)||p.length!==2||!p.every(n=>typeof n==='number'&&Number.isFinite(n))||p[0]<0||p[1]<0||p[0]>Number(im.widthPx)-1||p[1]>Number(im.heightPx)-1) fail('POINT_OUTSIDE','Target outside pixel centres')
    }
  }
  return data as ReaderSet
}
export interface LoadedReaderSet {set:ReaderSet;images:Map<string,Blob>}
export type DecodeSize=(blob:Blob)=>Promise<{width:number;height:number}>
export const decodeSize:DecodeSize=async blob=>{
  if(typeof createImageBitmap==='function') {const im=await createImageBitmap(blob);const size={width:im.width,height:im.height};im.close();return size}
  const url=URL.createObjectURL(blob)
  try {const im=new Image();im.src=url;await im.decode();return {width:im.naturalWidth,height:im.naturalHeight}} finally {URL.revokeObjectURL(url)}
}
async function inflate(bytes:Uint8Array) {
  return new Uint8Array(await new globalThis.Response(new Blob([Uint8Array.from(bytes)]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
}
export async function checkPng(bytes:Uint8Array) {
  if(bytes.length<33||!([137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n))) fail('PNG_INVALID','PNG signature')
  const dv=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength), decoder=new TextDecoder()
  let end=false
  for(let offset=8;offset<bytes.length;) {
    if(offset+12>bytes.length) fail('PNG_INVALID','Truncated chunk')
    const length=dv.getUint32(offset),kind=decoder.decode(bytes.slice(offset+4,offset+8))
    if(offset+12+length>bytes.length) fail('PNG_INVALID','Truncated data')
    const data=bytes.slice(offset+8,offset+8+length)
    if(['tEXt','zTXt','iTXt'].includes(kind)) {
      guardString(decoder.decode(data))
      try {
        if(kind==='zTXt') {const k=data.indexOf(0);if(k<0||data[k+1]!==0) fail('PNG_INVALID','Invalid compressed text');guardString(decoder.decode(await inflate(data.slice(k+2))))}
        if(kind==='iTXt') {
          const k=data.indexOf(0),lang=data.indexOf(0,k+3),translated=data.indexOf(0,lang+1)
          if(k<0||lang<0||translated<0) fail('PNG_INVALID','Invalid international text')
          const body=data.slice(translated+1)
          guardString(decoder.decode(data[k+1]===1?await inflate(body):body))
        }
      } catch(e) {if(e instanceof ReaderSetError) throw e;fail('PNG_INVALID','Cannot decode text')}
    }
    offset+=12+length
    if(kind==='IEND') {if(offset!==bytes.length) fail('PNG_INVALID','Trailing data');end=true;break}
  }
  if(!end) fail('PNG_INVALID','Missing end chunk')
}
export async function loadReaderSet(manifest:string,files:Map<string,Blob>,decode:DecodeSize=decodeSize):Promise<LoadedReaderSet> {
  const set=parseReaderSet(manifest),images=new Map<string,Blob>()
  for(const name of files.keys()) guardString(name)
  for(const c of set.cases) for(const im of c.images) {
    const blob=files.get(im.assetId)
    if(!blob) fail('MISSING_IMAGE','Missing PNG asset')
    const bytes=new Uint8Array(await blob.arrayBuffer());await checkPng(bytes)
    const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
    if(digest!==im.sha256.toLowerCase()) fail('HASH_MISMATCH','PNG hash mismatch')
    let size:{width:number;height:number}
    try{size=await decode(blob)}catch{fail('PNG_INVALID','PNG decode failed')}
    if(size.width!==im.widthPx||size.height!==im.heightPx) fail('IMAGE_SIZE','Decoded PNG dimensions disagree')
    images.set(im.imageId,blob)
  }
  return {set,images}
}
