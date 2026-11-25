import type { Attempt, ReaderSet } from './contract'
import { referenceLabels, referenceScore, type PrivateReferenceKey } from './privateKey'
import type { AggregateScorer } from './transport'

function parseKey(text:string) {
  if(!import.meta.env.DEV) throw new Error('AUTHOR_DEVELOPMENT_ONLY')
  const key=JSON.parse(text) as PrivateReferenceKey
  if(key.schemaVersion!=='atlas26.study.reference-key.v1'||!Array.isArray(key.targets)||typeof key.referenceVersion!=='string'||!key.referenceVersion) throw new Error('REFERENCE_SCHEMA')
  return key
}
function checkKey(key:PrivateReferenceKey,set:ReaderSet) {
  if(key.setId!==set.setId||key.setVersion!==set.setVersion||key.namingVersion!==set.namingVersion||(set.resultPolicy.referenceVersion!==null&&key.referenceVersion!==set.resultPolicy.referenceVersion)) throw new Error('REFERENCE_IDENTITY')
  const all=set.cases.flatMap(c=>c.targets.map(t=>t.targetId))
  const seen=new Set<string>()
  for(const t of key.targets) {
    if(!t||!all.includes(t.targetId)||seen.has(t.targetId)||!['unreviewed','author_confirmed','ambiguous','not_evaluable'].includes(t.reviewStatus)||!['model_derived','image_consensus'].includes(t.referenceBasis)||typeof t.reviewNote!=='string'||!t.qc||typeof t.qc!=='object'||Array.isArray(t.qc)) throw new Error('REFERENCE_TARGET')
    for(const id of [t.referenceRegionId,t.compilerRegionId]) if(id!==null&&!set.segmentChoices.some(c=>c.id===id)) throw new Error('REFERENCE_REGION')
    seen.add(t.targetId)
  }
}
export function authorKey(text:string,set:ReaderSet) {const key=parseKey(text);checkKey(key,set);return key}
export function authorLabels(key:PrivateReferenceKey,set:ReaderSet,attempt:Attempt) {
  checkKey(key,set)
  return referenceLabels(key,set.cases.filter(c=>attempt.assignedCaseIds.includes(c.caseId)).flatMap(c=>c.targets.map(t=>t.targetId)))
}
export function authorScorer(text:string):AggregateScorer {
  const key=parseKey(text)
  return (set,attempt)=>{
    if(attempt.status!=='submitted') throw new Error('NOT_SUBMITTED')
    checkKey(key,set)
    return referenceScore(key,attempt.responses)
  }
}
