import type { Attempt, ReaderSet, ScoreAggregate } from './contract'
export interface Receipt {status:'submitted_locally'|'submitted_to_server';receiptId?:string;attemptId:string;idempotencyKey:string;revision:number;submittedAt:string}
export interface Transport {
  startSession(set:ReaderSet,attempt:Attempt):Promise<void|{attempt:Attempt;revision:number;authorEligible?:boolean;referenceLabelsDefaultOn?:boolean}>
  saveDraft(attempt:Attempt,revision:number):Promise<void|'submission_pending'>
  submit(attempt:Attempt,revision:number,idempotencyKey:string):Promise<Receipt>
  fetchScore(attemptId:string):Promise<ScoreAggregate|null>
  exportCsv(attemptId:string):Promise<string>
}
export type AggregateScorer=(set:ReaderSet,attempt:Attempt)=>ScoreAggregate
interface Saved {set:ReaderSet;attempt:Attempt;revision:number;receipt?:Receipt;submission?:string;score?:ScoreAggregate}
const clone=<T,>(value:T):T=>JSON.parse(JSON.stringify(value))
export function csvCell(value:unknown) {
  const raw=String(value??'')

  const leading=Array.from(raw).find(c=>c.charCodeAt(0)>32&&!/\s/.test(c))
  const safe=leading&&'=+-@'.includes(leading)?`'${raw}`:raw
  return `"${safe.replaceAll('"','""')}"`
}
export function makeLocalTransport(storage?:Pick<Storage,'getItem'|'setItem'>) {
  const sessions=new Map<string,Saved>()
  const prefix='atlas26.study.draft.'
  function read(id:string):Saved {
    let s=sessions.get(id)
    if(!s && storage) {const text=storage.getItem(prefix+id);if(text) s=JSON.parse(text) as Saved}
    if(!s) throw new Error('SESSION_MISSING')
    return s
  }
  function persist(id:string,s:Saved) {
    storage?.setItem(prefix+id,JSON.stringify(s))
    sessions.set(id,clone(s))
  }
  function bind(s:Saved,a:Attempt) {
    if(a.setId!==s.set.setId||a.setVersion!==s.set.setVersion||a.participantId!==s.attempt.participantId||JSON.stringify(a.assignedCaseIds)!==JSON.stringify(s.attempt.assignedCaseIds)) throw new Error('IDENTITY_MISMATCH')
    const targets=s.set.cases.filter(c=>a.assignedCaseIds.includes(c.caseId)).flatMap(c=>c.targets)
    if(a.responses.length!==targets.length||new Set(a.responses.map(r=>r.targetId)).size!==targets.length||a.responses.some(r=>!targets.some(t=>t.targetId===r.targetId))) throw new Error('RESPONSE_MISMATCH')
    for(const r of a.responses) {
      if(!['unanswered','answered','uncertain','not_evaluable'].includes(r.state)) throw new Error('RESPONSE_STATE')
      if(['answered','uncertain'].includes(r.state)?!s.set.segmentChoices.some(c=>c.id===r.selectedRegionId):r.selectedRegionId!==null) throw new Error('RESPONSE_REGION')
    }
  }
  const api:Transport & {loadAuthorScorer:(attemptId:string,scorer:AggregateScorer)=>Promise<void>;resumeDraft:(attemptId:string)=>Attempt}={
    async startSession(set,attempt) {
      if(sessions.has(attempt.attemptId)||storage?.getItem(prefix+attempt.attemptId)) throw new Error('SESSION_EXISTS')
      const s={set:clone(set),attempt:clone(attempt),revision:0}
      bind(s,attempt);persist(attempt.attemptId,s)
    },
    async saveDraft(attempt,revision) {
      const s=read(attempt.attemptId);bind(s,attempt)
      if(s.receipt) {
        if(s.revision===revision&&s.submission===JSON.stringify({...attempt,status:'editing',submittedAt:null})) return
        throw new Error('ALREADY_SUBMITTED')
      }
      if(revision<s.revision) throw new Error('STALE_REVISION')
      if(revision===s.revision&&JSON.stringify(attempt)!==JSON.stringify(s.attempt)) throw new Error('REVISION_CONFLICT')
      persist(attempt.attemptId,{...s,attempt:clone(attempt),revision})
    },
    async submit(attempt,revision,idempotencyKey) {
      const s=read(attempt.attemptId);bind(s,attempt)
      const submission=JSON.stringify({...attempt,status:'editing',submittedAt:null})
      if(s.receipt) {
        if(s.receipt.idempotencyKey!==idempotencyKey||s.submission!==submission||s.receipt.revision!==revision) throw new Error('SUBMISSION_CONFLICT')
        return clone(s.receipt)
      }
      if(revision!==s.revision) throw new Error('STALE_REVISION')
      const saved=JSON.stringify({...s.attempt,status:'editing',submittedAt:null})
      if(saved!==submission) throw new Error('REVISION_CONFLICT')
      const receipt:Receipt={status:'submitted_locally',attemptId:attempt.attemptId,idempotencyKey,revision,submittedAt:new Date().toISOString()}
      persist(attempt.attemptId,{...s,attempt:{...clone(attempt),status:'submitted',submittedAt:receipt.submittedAt},receipt,submission})
      return clone(receipt)
    },
    async fetchScore(id) {const s=read(id);return s.receipt&&s.set.resultPolicy.scoreEnabled?s.score??null:null},
    async loadAuthorScorer(id,scorer) {
      const s=read(id)
      if(!s.receipt||!s.set.resultPolicy.scoreEnabled) throw new Error('SCORE_UNAVAILABLE')
      if(s.score) throw new Error('REFERENCE_ALREADY_FIXED')
      const score=scorer(s.set,clone(s.attempt));persist(id,{...s,score})
    },
    resumeDraft(id) {return clone(read(id).attempt)},
    async exportCsv(id) {
      const s=read(id)
      if(!s.receipt) throw new Error('NOT_SUBMITTED')
      const header=['reader_id','case','target','image','segment','uncertain','not_evaluable','comment','setId','setVersion','attemptId','teachingVersion','crossReferenceDefault','referenceVersion','agreementMatched','agreementScorable','agreementProvisional']
      const rows=s.attempt.responses.map(r=>{
        const c=s.set.cases.find(c=>c.targets.some(t=>t.targetId===r.targetId))!
        const t=c.targets.find(t=>t.targetId===r.targetId)!
        return [s.attempt.participantId,c.caseId,r.targetId,t.carryingImageId,r.selectedRegionId,r.state==='uncertain',r.state==='not_evaluable',r.comment,s.set.setId,s.set.setVersion,id,s.attempt.teachingVersion,s.attempt.crossReferenceDefault,s.score?.referenceVersion??s.set.resultPolicy.referenceVersion,s.score?.matched,s.score?.scorable,s.score?s.score.basis==='provisional':'']
      })
      return [header,...rows].map(row=>row.map(csvCell).join(',')).join('\r\n')
    },
  }
  return api
}
export const localTransport=makeLocalTransport(typeof localStorage==='undefined'?undefined:localStorage)
