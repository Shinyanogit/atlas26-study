import type { Attempt, ReaderSet, ScoreAggregate, StudyImage } from './contract'
import { checkAuthorGuide, checkImageOverlay, type ReferenceLabel } from './privateKey'
import { loadReaderSet, parseReaderSet } from './readerSet'
import { checkTeachingImage, parseTeaching, parseTeachingCases, type LoadedTeaching, type TeachingCases } from './teaching'
import { teachingAssetOrder } from './teachingExamples'
import { makeLoadQueue } from './loadQueue'
import { loadPractice, type LoadedPractice } from './practice'
import { readViewerFile } from '../viewerFile'
import type { ProposalPoint, TargetProposal } from './targetEditor'
import type { Receipt, Transport } from './transport'

export const PREVIEW_TIMEOUT_MS=30000

export class StudyRequestError extends Error {
  readonly status:number
  constructor(status:number,message:string) {super(message);this.status=status}
}
export async function detectStudyServer(forced=import.meta.env.VITE_STUDY_SERVER==='1',request:typeof fetch=(...args)=>fetch(...args)):Promise<boolean> {
  if(forced) return true
  try {
    const r=await request('/api/health',{credentials:'include',cache:'no-store',signal:AbortSignal.timeout(2500)})
    return r.ok&&(await r.json()).study===true
  } catch {return false}
}
export function makeServerTransport(request:typeof fetch=(...args)=>fetch(...args)) {
  let session:(Attempt & {revision:number;authorEligible?:boolean;referenceLabelsDefaultOn?:boolean})|null=null
  const pending=new Map<string,string>()
  const enqueue=makeLoadQueue()

  const sessionEnd=new Set<()=>void>()
  async function response(url:string,method='GET',body?:unknown,signIn=false,signal?:AbortSignal) {
    let r:globalThis.Response
    try {r=await request(url,{method,credentials:'include',cache:'no-store',signal,...(body===undefined?{}:{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})}
    catch {signal?.throwIfAborted();throw new Error('Connection lost. Try again.')}
    if(!r.ok) {
      let message='Unable to complete the request.'
      try {const data=await r.json();if(typeof data.error==='string')message=data.error}catch {  }
      if(r.status===401&&!signIn&&!signal?.aborted) for(const listener of [...sessionEnd]) listener()
      throw new StudyRequestError(r.status,message)
    }
    return r
  }
  const url=(id:string,op:string)=>`/api/attempt/${encodeURIComponent(id)}/${op}`
  const payload=(a:Attempt,revision:number)=>({revision,responses:a.responses,toggleUsage:a.toggleUsage})

  async function download(url:string,progress:(value:string)=>void,signal:AbortSignal|undefined,what:string) {
    progress(`Loading ${what}… 0%`)
    const r=await response(url,'GET',undefined,false,signal),total=Number(r.headers.get('content-length')),reader=r.body?.getReader(),chunks:Uint8Array<ArrayBuffer>[]=[]
    const maximum=512*1024*1024
    let received=0
    try {
      if(total>maximum)throw new Error('Teaching model exceeds 512 MB.')
      if(reader) for(;;) {
        const {done,value}=await reader.read();if(done)break
        received+=value.length
        if(received>maximum)throw new Error('Teaching model exceeds 512 MB.')
        chunks.push(new Uint8Array(value))
        progress(total?`Loading ${what}… ${Math.round(received/total*100)}%`:`Loading ${what}… ${Math.round(received/1048576)} MB`)
      }
      else {const bytes=await r.arrayBuffer();if(bytes.byteLength>maximum)throw new Error('Teaching model exceeds 512 MB.');chunks.push(new Uint8Array(bytes))}
    } catch(e){await reader?.cancel();throw e}
    progress(`Opening ${what}… 100%`)
    return readViewerFile(new File(chunks,'teaching.a26p'))
  }
  async function readerSet(signal?:AbortSignal,priority=9) {
    const text=await enqueue(0,async()=>(await response('/api/set','GET',undefined,false,signal)).text(),signal,'other'),set=parseReaderSet(text),files=new Map<string,Blob>()
    await Promise.all(set.cases.flatMap(c=>c.images).map(im=>enqueue(priority,async()=>{files.set(im.assetId,await (await response(`/api/asset/${encodeURIComponent(im.assetId)}`,'GET',undefined,false,signal)).blob())},signal,'test')))
    signal?.throwIfAborted()
    return loadReaderSet(text,files)
  }
  const api={
    onSessionEnd(listener:()=>void) {sessionEnd.add(listener);return()=>{sessionEnd.delete(listener)}},
    async authenticated() {try {await response('/api/teaching/session','GET',undefined,true);return true}catch(e){if(e instanceof StudyRequestError&&e.status===401)return false;throw e}},
    async authenticate(password:string) {await response('/api/teaching/session','POST',{password},true)},
    fetchReaderSet:readerSet,

    async fetchPractice(signal?:AbortSignal,progress?:(loaded:number,total:number)=>void):Promise<LoadedPractice|null> {
      let text:string
      try {text=await enqueue(0,async()=>(await response('/api/practice','GET',undefined,true,signal)).text(),signal,'other')}
      catch(e){if(e instanceof StudyRequestError&&(e.status===404||e.status===401))return null;throw e}
      const practice=await loadPractice(text,assetId=>enqueue(2,async()=>(await response(`/api/practice/asset/${encodeURIComponent(assetId)}`,'GET',undefined,false,signal)).blob(),signal,'practice'),progress)
      signal?.throwIfAborted()
      return practice
    },
    prioritizeLearn:enqueue.prioritize,

    focus:enqueue.focus,

    demandTeachingAsset:enqueue.demand,
    resetLearn:enqueue.reset,

    async fetchTeachingCases(onMissing?:()=>void):Promise<TeachingCases|null> {
      try {return parseTeachingCases(await (await response('/api/teaching/cases','GET',undefined,true)).text())}
      catch(e){if(e instanceof StudyRequestError&&e.status===404){onMissing?.();return null}if(e instanceof StudyRequestError&&e.status===401)return null;throw e}
    },
    async fetchTeaching(caseKey?:string,onUpdate?:(value:LoadedTeaching)=>void,onOpeningsQueued?:()=>void,signal?:AbortSignal,previous?:LoadedTeaching,onExamplesRequested?:()=>void,beforeImages?:Promise<unknown>) {
      const base=caseKey===undefined?'/api/teaching':`/api/teaching/case/${encodeURIComponent(caseKey)}`,assetBase=caseKey===undefined?'/api/teaching/asset/':`${base}/asset/`
      const manifest=previous?.manifest??parseTeaching(await enqueue(0,async()=>(await response(base,'GET',undefined,false,signal)).text(),signal))
      const images=new Map(previous?.images),errors=new Map(previous?.errors)
      const snapshot=():LoadedTeaching=>({manifest,images:new Map(images),errors:new Map(errors)})
      signal?.throwIfAborted();onUpdate?.(snapshot())
      const groups=teachingAssetOrder(manifest).map(assets=>assets.filter(asset=>!images.has(asset.assetId)))
      let examples=groups.slice(0,4).flat().length
      if(!examples)onExamplesRequested?.()
      const fetchAsset=(asset:typeof groups[number][number],priority:number)=>enqueue(priority,async()=>{
        try {
          const fetching=response(`${assetBase}${encodeURIComponent(asset.assetId)}`,'GET',undefined,false,signal)
          if(asset.kind!=='schematic'&&--examples===0)onExamplesRequested?.()
          const blob=await (await fetching).blob()
          await checkTeachingImage(asset,blob)
          signal?.throwIfAborted();images.set(asset.assetId,blob);errors.delete(asset.assetId)
        } catch(e) {
          if(signal?.aborted||e instanceof StudyRequestError&&e.status===401)throw e
          errors.set(asset.assetId,e instanceof Error?e.message:'Teaching image unavailable.')
        }
        onUpdate?.(snapshot())
      },signal,'learn',asset.assetId)

      await beforeImages
      signal?.throwIfAborted()
      const jobs=groups[0].map(asset=>fetchAsset(asset,1))
      onOpeningsQueued?.()
      groups.slice(1).forEach((assets,i)=>jobs.push(...assets.map(asset=>fetchAsset(asset,i+3))))
      await Promise.all(jobs)
      return snapshot()
    },

    async fetchModel(progress:(value:string)=>void,caseKey?:string,signal?:AbortSignal,preview?:Promise<boolean>) {
      return enqueue(2,async()=>{
        const detail=preview?await preview.catch(()=>false):false
        signal?.throwIfAborted()
        return download(caseKey===undefined?'/api/teaching/model':`/api/teaching/case/${encodeURIComponent(caseKey)}/model`,progress,signal,detail?'full model':'3D model')
      },signal)
    },

    async fetchModelPreview(progress:(value:string)=>void,caseKey:string,signal?:AbortSignal) {
      return enqueue(1,async()=>{

        const timeout=AbortSignal.timeout(PREVIEW_TIMEOUT_MS),previewSignal=signal?AbortSignal.any([signal,timeout]):timeout
        const model=await download(`/api/teaching/case/${encodeURIComponent(caseKey)}/model/preview`,progress,previewSignal,'3D model')
        if(previewSignal.aborted){model.partition?.dispose();previewSignal.throwIfAborted()}
        return model
      },signal,'learn')
    },
    async openSession(password:string,displayName:string,priorParticipationSelfReport:boolean|null) {
      session=await (await response('/api/session','POST',{...(password?{password}:{}),displayName,priorParticipationSelfReport},Boolean(password))).json()
      return readerSet(undefined,0)
    },
    async startSession(set:Parameters<Transport['startSession']>[0]) {
      if(!session||session.setId!==set.setId||session.setVersion!==set.setVersion) throw new Error('Sign in to continue.')
      const {revision,authorEligible,referenceLabelsDefaultOn,...attempt}=session
      return {attempt,revision,authorEligible:authorEligible===true,referenceLabelsDefaultOn:referenceLabelsDefaultOn===true}
    },
    async saveDraft(attempt:Attempt,revision:number) {
      const body=payload(attempt,revision)
      try {
        const stored=await (await response(url(attempt.attemptId,'draft'),'PUT',body)).json()
        if(stored?.revision>revision) throw new Error('Newer responses are saved. Reopen the test to continue.')
        if(stored?.revision!==revision) throw new Error('The server did not confirm saving these responses. Try again.')
      } catch(e) {

        if(e instanceof StudyRequestError&&e.status===409&&e.message==='Responses already submitted.'&&pending.get(attempt.attemptId)===JSON.stringify(body)) return 'submission_pending' as const
        throw e
      }
    },
    async submit(attempt:Attempt,revision:number,idempotencyKey:string) {
      pending.set(attempt.attemptId,JSON.stringify(payload(attempt,revision)))
      const receipt=await (await response(url(attempt.attemptId,'submit'),'POST',{idempotencyKey,expectedRevision:revision,responses:attempt.responses,toggleUsage:attempt.toggleUsage})).json() as {status:'submitted_to_server';receiptId:string;submittedAt:string}
      if(receipt.status!=='submitted_to_server'||!receipt.receiptId||!receipt.submittedAt) throw new Error('Submission was not confirmed. Try again.')
      return {...receipt,attemptId:attempt.attemptId,revision,idempotencyKey} satisfies Receipt
    },
    async fetchScore(id:string) {return await (await response(url(id,'score'))).json() as ScoreAggregate|null},
    async exportCsv(id:string) {return (await response(url(id,'csv'))).text()},
    async fetchTargetProposals() {return (await (await response('/api/target-editor')).json() as {proposals:TargetProposal[]}).proposals},
    async fetchAuthorGuide(set:ReaderSet) {const data=await (await response('/api/target-editor')).json() as {guide?:unknown};return data.guide===undefined?null:checkAuthorGuide(data.guide,set)},
    async saveTargetProposal(targetId:string,point:ProposalPoint) {return await (await response(`/api/target-editor/${encodeURIComponent(targetId)}`,'PUT',point)).json() as TargetProposal},
    async withdrawTargetProposal(targetId:string) {return await (await response(`/api/target-editor/${encodeURIComponent(targetId)}`,'DELETE',{})).json() as TargetProposal},
    async markAuthorReview(id:string) {await response(url(id,'author-review'),'POST',{})},
    async fetchReference(id:string) {
      const data=await (await response(url(id,'reference'))).json() as {targets?:unknown}
      if(!Array.isArray(data.targets)) throw new Error('Reference labels unavailable.')
      return data.targets as ReferenceLabel[]
    },

    async fetchReviewerNotes(id:string,set:ReaderSet) {
      try {return checkAuthorGuide(await (await response(url(id,'notes'))).json(),set)}
      catch(e){if(e instanceof StudyRequestError&&e.status===404)return null;throw e}
    },

    async fetchPracticeOverlay(image:StudyImage,set:Pick<ReaderSet,'segmentChoices'|'namingVersion'>) {
      return checkImageOverlay(await (await response(`/api/practice/overlay/${encodeURIComponent(image.imageId)}`,'GET',undefined,true)).json(),image,set)
    },

    async fetchReview(id:string) {
      const data=await (await response(url(id,'review'))).json() as {answers:Record<string,number|null>;overlay:boolean}
      if(!data||typeof data.answers!=='object'||data.answers===null||typeof data.overlay!=='boolean'||!Object.values(data.answers).every(v=>v===null||Number.isInteger(v)))throw new Error('Review unavailable.')
      return data
    },
    async fetchReferenceOverlay(id:string,image:StudyImage,set:Pick<ReaderSet,'segmentChoices'|'namingVersion'>) {
      const data=await (await response(url(id,`reference-overlay/${encodeURIComponent(image.imageId)}`))).json()
      return checkImageOverlay(data,image,set)
    },
  }
  return api
}
export const serverTransport=makeServerTransport()
