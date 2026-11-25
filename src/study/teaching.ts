import { isSupportedNamingVersion } from './contract.ts'
import type { ImageGeometry, NamingVersion } from './contract.ts'
import { checkPng, decodeSize, guardString, ReaderSetError, validateGeometry } from './readerSet.ts'
import type { DecodeSize, ReaderErrorCode } from './readerSet.ts'
import { pickDirectory, type DirectoryHandle } from '../localFiles/catalog.ts'
export interface TeachingAsset {
  assetId:string
  kind:'schematic'|'sax_example'|'lax_example'
  caption:string
  widthPx:number
  heightPx:number
  sha256:string

  stackId?:string
  stackOrder?:number

  geometry?:ImageGeometry
}
export interface TeachingManifest {
  schemaVersion:'atlas26.study.teaching.v1'
  teachingVersion:string
  namingVersion:NamingVersion
  teachingCaseId:string
  sections:{id:string;title:string;body:string;assets:TeachingAsset[]}[]
  model:{note:string}
}
export interface LoadedTeaching {manifest:TeachingManifest;images:Map<string,Blob>;errors?:Map<string,string>}
export class TeachingError extends Error {
  readonly code:ReaderErrorCode|'TEACHING_CONTENT'
  constructor(code:ReaderErrorCode|'TEACHING_CONTENT',detail:string) {super(`${code}: ${detail}`);this.code=code;this.name='TeachingError'}
}
function fail(code:TeachingError['code'],detail:string):never {throw new TeachingError(code,detail)}
function content(value:unknown):void {
  if(typeof value==='string') {try{guardString(value)}catch{fail('LEAK_STRING','Forbidden teaching content')}}
  else if(Array.isArray(value)) value.forEach(content)
  else if(value&&typeof value==='object') for(const [key,v] of Object.entries(value)) {
    if(/^(targets?|pointpx|reference.*|truth.*|compiler.*)$/.test(key.replaceAll('_','').toLowerCase())) fail('TEACHING_CONTENT','Practice or reference fields are not teaching materials')
    content(v)
  }
}
function object(v:unknown,fields:string[],optional:string[]=[]):Record<string,unknown> {
  if(!v||typeof v!=='object'||Array.isArray(v)) fail('SHAPE','Expected object')
  const o=v as Record<string,unknown>
  if(fields.some(k=>!(k in o))||Object.keys(o).some(k=>!fields.includes(k)&&!optional.includes(k))) fail('SHAPE','Unexpected or missing teaching field')
  return o
}
function text(v:unknown,empty=false) {if(typeof v!=='string'||(!empty&&!v.trim())) fail('SHAPE','Expected text')}
function array(v:unknown):unknown[] {if(!Array.isArray(v)) fail('SHAPE','Expected array');return v}
export function parseTeaching(raw:string):TeachingManifest {
  let data:unknown
  try{data=JSON.parse(raw)}catch{fail('INVALID_JSON','Cannot parse teaching manifest')}
  content(data)
  if(!data||typeof data!=='object') fail('SHAPE','Expected manifest')
  const version=data as Record<string,unknown>
  if(version.schemaVersion!=='atlas26.study.teaching.v1') fail('SCHEMA_VERSION','Unsupported teaching schemaVersion')
  if(!isSupportedNamingVersion(version.namingVersion)) fail('NAMING_VERSION','Unsupported namingVersion')
  const m=object(data,['schemaVersion','teachingVersion','namingVersion','teachingCaseId','sections','model'])
  text(m.teachingVersion);text(m.teachingCaseId)
  const ids=new Set(),assets=new Set(),frames=new Set<string>(),sections=array(m.sections)
  if(!sections.length) fail('SHAPE','Empty teaching sections')
  for(const value of sections) {
    const s=object(value,['id','title','body','assets'])
    if(!['components','levels_sectors','rvot_body','reading_a_name','sax_examples','lax_examples'].includes(String(s.id))) fail('SHAPE','Unsupported section')
    if(ids.has(s.id)) fail('DUPLICATE_ID','Duplicate section');ids.add(s.id)
    text(s.title);text(s.body,true)
    for(const value of array(s.assets)) {
      const a=object(value,['assetId','kind','caption','widthPx','heightPx','sha256'],['stackId','stackOrder','geometry'])
      text(a.assetId);text(a.caption,true)
      if(('stackId' in a)!==('stackOrder' in a)) fail('SHAPE','stackId and stackOrder come together')
      if('stackId' in a&&(typeof a.stackId!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]*$/.test(a.stackId)||!Number.isSafeInteger(a.stackOrder)||Number(a.stackOrder)<0)) fail('SHAPE','Expected a stack name and a position from 0')
      if(!/^images\/[A-Za-z0-9][A-Za-z0-9_.-]*\.png$/.test(String(a.assetId))) fail('ASSET_PATH','Expected teaching images/file.png')
      if(assets.has(a.assetId)) fail('DUPLICATE_ID','Duplicate asset');assets.add(a.assetId)
      if(!['schematic','sax_example','lax_example'].includes(String(a.kind))) fail('SHAPE','Unsupported asset kind')
      if('geometry' in a) {
        if(a.kind==='schematic') fail('SHAPE','Only example images carry a plane')
        try{frames.add(validateGeometry(a.geometry).frameId)}catch(e){if(e instanceof ReaderSetError) fail(e.code,'Invalid teaching example plane');throw e}
      }
      if(![a.widthPx,a.heightPx].every(n=>Number.isSafeInteger(n)&&Number(n)>0)) fail('SHAPE','Expected positive dimensions')
      if(typeof a.sha256!=='string'||!/^[a-f0-9]{64}$/i.test(a.sha256)) fail('SHAPE','Expected SHA256')
    }
  }

  if(frames.size>1) fail('GEOMETRY','One frame across the teaching examples')
  text(object(m.model,['note']).note,true)
  return data as TeachingManifest
}

export const TEACHING_BUNDLE_SCHEMA='atlas26.study.teaching-bundle.v1'
export const TEACHING_CASES_SCHEMA='atlas26.study.teaching-cases.v1'
export interface TeachingBundleCase {key:string;label:string;teachingSha256:string;modelSha256:string;modelBytes:number;preview?:{modelSha256:string;modelBytes:number}}
export interface TeachingBundle {schemaVersion:typeof TEACHING_BUNDLE_SCHEMA;teachingVersion:string;namingVersion:NamingVersion;defaultCase:string;learnCases:TeachingBundleCase[]}

export interface TeachingCases {schemaVersion:typeof TEACHING_CASES_SCHEMA;teachingVersion:string;namingVersion:NamingVersion;defaultCase:string;learnCases:{key:string;label:string;preview?:boolean}[]}
const BUNDLE_KEY=/^[a-z][a-z0-9]{0,15}$/,BUNDLE_LABEL=/^[A-Za-z0-9][A-Za-z0-9 ]{0,23}$/
function learnCaseList(raw:string,schema:string,caseFields:string[],optional:string[]=[]) {
  let data:unknown
  try{data=JSON.parse(raw)}catch{fail('INVALID_JSON','Cannot parse the Learn case list')}
  content(data)
  if(!data||typeof data!=='object'||(data as Record<string,unknown>).schemaVersion!==schema) fail('SCHEMA_VERSION','Unsupported Learn case list')
  if(!isSupportedNamingVersion((data as Record<string,unknown>).namingVersion)) fail('NAMING_VERSION','Unsupported namingVersion')
  const m=object(data,['schemaVersion','teachingVersion','namingVersion','defaultCase','learnCases'])
  text(m.teachingVersion)
  const cases=array(m.learnCases).map(value=>object(value,caseFields,optional))
  if(!cases.length) fail('SHAPE','No Learn case')
  for(const c of cases) {
    if(typeof c.key!=='string'||!BUNDLE_KEY.test(c.key)) fail('SHAPE','Expected a short lowercase case key')
    if(typeof c.label!=='string'||!BUNDLE_LABEL.test(c.label)||c.label!==c.label.trim()) fail('SHAPE','Expected a short case label')
  }
  for(const field of ['key','label']) if(new Set(cases.map(c=>c[field])).size!==cases.length) fail('DUPLICATE_ID','Duplicate Learn case')
  if(!cases.some(c=>c.key===m.defaultCase)) fail('SHAPE','The default Learn case is not listed')
  return {m,cases}
}
export function parseTeachingBundle(raw:string):TeachingBundle {
  const {m,cases}=learnCaseList(raw,TEACHING_BUNDLE_SCHEMA,['key','label','teachingSha256','modelSha256','modelBytes'],['preview'])
  const sha=(h:unknown)=>typeof h==='string'&&/^[a-f0-9]{64}$/.test(h),size=(n:unknown)=>Number.isSafeInteger(n)&&Number(n)>0
  for(const c of cases) {
    if(![c.teachingSha256,c.modelSha256].every(sha)) fail('SHAPE','Expected SHA256')
    if(!size(c.modelBytes)) fail('SHAPE','Expected a model size')
    if('preview' in c) {
      const p=object(c.preview,['modelSha256','modelBytes'])
      if(!sha(p.modelSha256)) fail('SHAPE','Expected SHA256')
      if(!size(p.modelBytes)) fail('SHAPE','Expected a preview size')
    }
  }
  const models=new Set(cases.map(c=>c.modelSha256))
  if(models.size!==cases.length) fail('DUPLICATE_ID','One model per Learn case')
  if(cases.some(c=>'preview' in c&&models.has((c.preview as {modelSha256:string}).modelSha256))) fail('DUPLICATE_ID','A preview is not a model')
  return m as unknown as TeachingBundle
}

export function parseTeachingCases(raw:string):TeachingCases {
  const {m,cases}=learnCaseList(raw,TEACHING_CASES_SCHEMA,['key','label'],['preview'])
  if(cases.some(c=>'preview' in c&&typeof c.preview!=='boolean')) fail('SHAPE','Expected a preview flag')
  return m as unknown as TeachingCases
}

export function teachingCrossLines(manifest:TeachingManifest) {
  const assets=manifest.sections.flatMap(s=>s.assets)
  return assets.some(a=>a.kind==='sax_example'&&a.geometry)&&assets.some(a=>a.kind==='lax_example'&&a.geometry)
}
export async function checkTeachingImage(asset:TeachingAsset,blob:Blob,decode:DecodeSize=decodeSize) {
  const bytes=new Uint8Array(await blob.arrayBuffer())
  try{await checkPng(bytes)}catch(e){if(e instanceof ReaderSetError) fail(e.code,'Invalid teaching PNG');throw e}
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
  if(hash!==asset.sha256.toLowerCase()) fail('HASH_MISMATCH','Teaching image hash mismatch')
  let size:{width:number;height:number}
  try{size=await decode(blob)}catch{fail('PNG_INVALID','Teaching PNG decode failed')}
  if(size.width!==asset.widthPx||size.height!==asset.heightPx) fail('IMAGE_SIZE','Teaching image dimensions disagree')
}
export async function loadTeaching(raw:string,files:Map<string,Blob>,decode:DecodeSize=decodeSize):Promise<LoadedTeaching> {
  const manifest=parseTeaching(raw),images=new Map<string,Blob>()
  const assets=manifest.sections.flatMap(s=>s.assets)
  for(const [name,blob] of files) {
    content(name)
    const base=name.split('/').pop()??''
    if(base==='.DS_Store'||base==='Thumbs.db'||base==='desktop.ini'||base.startsWith('._')||name.includes('__MACOSX/')) continue
    if(name==='teaching.json') continue
    if(!assets.some(a=>a.assetId===name)) {
      if(name.endsWith('.json')) {let data:unknown;try{data=JSON.parse(await blob.text())}catch{fail('INVALID_JSON','Invalid extra JSON')};content(data)}
      fail('TEACHING_CONTENT','Unexpected file in teaching root')
    }
  }
  for(const asset of assets) {
    const blob=files.get(asset.assetId)
    if(!blob) fail('MISSING_IMAGE','Missing teaching image')
    await checkTeachingImage(asset,blob,decode)
    images.set(asset.assetId,blob)
  }
  return {manifest,images}
}
export async function teachingFiles(files:File[]) {
  files.forEach(f=>content(f.webkitRelativePath||f.name))
  const manifests=files.filter(f=>f.name==='teaching.json')
  if(manifests.length!==1) fail('SHAPE','Select one teaching.json and its images')
  const raw=await manifests[0].text(),manifest=parseTeaching(raw),mapped=new Map<string,Blob>()
  const root=(manifests[0].webkitRelativePath||'').replace(/teaching\.json$/,'')
  for(const file of files) {
    let name=file.webkitRelativePath
    if(name) {
      if(!name.startsWith(root)) fail('TEACHING_CONTENT','Select a single teaching root')
      name=name.slice(root.length)
    } else {
      const matches=manifest.sections.flatMap(s=>s.assets).filter(a=>a.assetId.split('/').at(-1)===file.name)
      if(matches.length>1) fail('DUPLICATE_ID','Ambiguous asset filenames')
      name=matches[0]?.assetId??file.name
    }
    if(mapped.has(name)) fail('DUPLICATE_ID','Duplicate selected file')
    mapped.set(name,file)
  }
  return loadTeaching(raw,mapped)
}
export async function teachingDirectory() {
  const root=await pickDirectory(),files=new Map<string,Blob>()
  async function walk(dir:DirectoryHandle,prefix='') {
    for await(const entry of dir.values()) {
      const path=prefix+entry.name
      if(entry.kind==='directory') await walk(entry,path+'/')
      else files.set(path,await entry.getFile())
    }
  }
  await walk(root)
  const manifest=files.get('teaching.json')
  if(!manifest) fail('SHAPE','Choose the folder containing teaching.json')
  return loadTeaching(await manifest.text(),files)
}
