import type { Attempt, ReaderSet, Response as StudyResponse } from '../study/contract'
import { referenceAnswer, referenceScore, TEST_REVIEW_MIN_MATCHED, type PrivateReferenceKey } from '../study/privateKey'
import { parseReaderSet } from '../study/readerSet'
import { parseTeachingBundle, TEACHING_CASES_SCHEMA, type TeachingBundle } from '../study/teaching'

/**
 * The Study server's reader API answered inside the browser, for a site made of static files only.
 *
 * The app talks to its server through fetch on /api/ paths. Here the same paths are answered from the files under
 * content/ and from this browser's localStorage: an attempt, its drafts and its submission never leave the browser.
 * Scoring uses the same functions as the server. Everything needed to score, the reference labels included, is part of
 * the site, so this backend is for content that is released for public use; it must not serve a study whose reference
 * labels are to stay hidden from readers. Routes for authors and administrators are not provided.
 */
export const CONTENT_SCHEMA = 'atlas26.study.static-content.v1'
export interface ContentIndex {
  schemaVersion: typeof CONTENT_SCHEMA
  /** What the content is, shown nowhere; a build check reads it. */
  release: string
  teaching: 'bundle' | 'single' | 'none'
  /** A single teaching root may come with one model (teaching/model.a26p). */
  teachingModel: boolean
  /** Segment contours for the review, one file per image: set/overlay/<imageId>.json */
  overlay: boolean
  practice: boolean
  /** practice/overlay/<imageId>.json */
  practiceOverlay: boolean
}
export interface KeyValueStore { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }
/** Fetches one file of the content folder by its path inside it. */
export type ContentLoader = (path: string, signal?: AbortSignal | null) => Promise<Response>
interface StoredAttempt { attempt: Attempt; revision: number; receipt?: { status: 'submitted_to_server'; receiptId: string; submittedAt: string }; idempotencyKey?: string; fingerprint?: string }
interface PracticeContent { set: ReaderSet; answers: Record<string, number>; overlay: boolean }

const CURRENT = 'atlas26.study.static.current'
const ATTEMPT = 'atlas26.study.static.attempt.'
const CSV_HEADER = ['reader_id', 'case', 'target', 'image', 'segment', 'uncertain', 'not_evaluable', 'comment', 'setId', 'setVersion', 'attemptId', 'teachingVersion', 'crossReferenceDefault', 'referenceVersion', 'agreementMatched', 'agreementScorable', 'agreementProvisional']

class Refusal extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
const fail = (status: number, message: string): never => { throw new Refusal(status, message) }
function check(ok: unknown, message = 'Invalid response.'): asserts ok { if (!ok) fail(400, message) }
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
const safeAsset = (id: string) => /^images\/[A-Za-z0-9_./-]+\.png$/.test(id) && !id.split('/').some(part => !part || part === '.' || part === '..')
const safeKey = (key: string) => /^[A-Za-z0-9_-]+$/.test(key)
const safeImageId = (id: string) => /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/.test(id)
export function csvCell(value: unknown) {
  const raw = String(value ?? '')
  const first = Array.from(raw).find(c => c.charCodeAt(0) > 32 && !/\s/.test(c))
  return `"${(first && '=+-@'.includes(first) ? "'" + raw : raw).replaceAll('"', '""')}"`
}
function validateKey(key: PrivateReferenceKey, set: ReaderSet) {
  const ok = key && key.schemaVersion === 'atlas26.study.reference-key.v1' && key.setId === set.setId && key.setVersion === set.setVersion && key.namingVersion === set.namingVersion
    && typeof key.referenceVersion === 'string' && key.referenceVersion.length > 0 && (set.resultPolicy.referenceVersion === null || key.referenceVersion === set.resultPolicy.referenceVersion) && Array.isArray(key.targets)
  if (!ok) throw new Error('The reference labels do not belong to this set.')
  const ids = new Set(set.cases.flatMap(c => c.targets.map(t => t.targetId))), seen = new Set<string>()
  for (const t of key.targets) {
    if (!t || !ids.has(t.targetId) || seen.has(t.targetId)) throw new Error('The reference labels name a target that the set does not have.')
    for (const id of [t.referenceRegionId, t.compilerRegionId]) if (id !== null && !set.segmentChoices.some(c => c.id === id)) throw new Error('The reference labels name a segment that the set does not have.')
    seen.add(t.targetId)
  }
}

export function createStaticBackend(load: ContentLoader, store: KeyValueStore, now: () => number = Date.now, uuid: () => string = () => crypto.randomUUID()) {
  const cache = new Map<string, Promise<unknown>>()
  const once = <T,>(name: string, make: () => Promise<T>): Promise<T> => {
    if (!cache.has(name)) cache.set(name, make().catch(error => { cache.delete(name); throw error }))
    return cache.get(name) as Promise<T>
  }
  async function text(path: string) {
    const r = await load(path)
    if (!r.ok) throw new Error(`The site content is incomplete: ${path} (${r.status}).`)
    return r.text()
  }
  const index = () => once('index', async () => {
    const value = JSON.parse(await text('content.json')) as ContentIndex
    if (value.schemaVersion !== CONTENT_SCHEMA || !['bundle', 'single', 'none'].includes(value.teaching)) throw new Error('content.json is not a static content index.')
    return value
  })
  const main = () => once('main', async () => {
    const set = parseReaderSet(await text('set/set.json')), key = JSON.parse(await text('set/private/reference_key.json')) as PrivateReferenceKey
    validateKey(key, set)
    return { set, key, overlay: (await index()).overlay }
  })
  const bundle = () => once('bundle', async (): Promise<TeachingBundle | null> => (await index()).teaching === 'bundle' ? parseTeachingBundle(await text('teaching/bundle.json')) : null)
  const practice = () => once('practice', async (): Promise<PracticeContent | null> => {
    const content = await index()
    if (!content.practice) return null
    const { set: test } = await main(), set = parseReaderSet(await text('practice/set.json')), key = JSON.parse(await text('practice/reference_key.json')) as PrivateReferenceKey
    validateKey(key, set)
    // As on the server: practice answers are public by design, so the practice may share nothing with the test.
    const testImages = new Set(test.cases.flatMap(c => c.images.map(im => im.sha256.toLowerCase()))), testTargets = new Set(test.cases.flatMap(c => c.targets.map(t => t.targetId)))
    if (set.setId === test.setId || set.cases.some(c => test.cases.some(other => other.caseId === c.caseId) || c.images.some(im => testImages.has(im.sha256.toLowerCase())) || c.targets.some(t => testTargets.has(t.targetId))))
      throw new Error('The practice set may not reuse a test set id, case, image or target id.')
    const answers = Object.fromEntries(key.targets.map(t => [t.targetId, t.reviewStatus === 'author_confirmed' && t.referenceRegionId !== null ? t.referenceRegionId : t.reviewStatus === 'unreviewed' ? t.compilerRegionId : null]))
    if (!set.cases.every(c => c.targets.every(t => Number.isInteger(answers[t.targetId])))) throw new Error('Every practice target needs an answer.')
    return { set, answers: answers as Record<string, number>, overlay: content.practiceOverlay }
  })
  async function file(path: string, signal: AbortSignal | null | undefined, missing: string) {
    const r = await load(path, signal)
    if (r.status === 404) fail(404, missing)
    if (!r.ok) fail(502, 'Unable to load the site content.')
    return r
  }

  const read = (id: string | null): StoredAttempt | null => {
    if (!id) return null
    try { const raw = store.getItem(ATTEMPT + id); return raw ? JSON.parse(raw) as StoredAttempt : null } catch { return null }
  }
  const write = (record: StoredAttempt) => { store.setItem(ATTEMPT + record.attempt.attemptId, JSON.stringify(record)); store.setItem(CURRENT, record.attempt.attemptId) }
  /** The attempt of this browser, if it belongs to the set the site carries now. */
  const current = (set: ReaderSet) => { const record = read(store.getItem(CURRENT)); return record && record.attempt.setId === set.setId && record.attempt.setVersion === set.setVersion ? record : null }
  const targetsOf = (set: ReaderSet, attempt: Attempt) => set.cases.filter(c => attempt.assignedCaseIds.includes(c.caseId)).flatMap(c => c.targets)
  function responsesFor(set: ReaderSet, attempt: Attempt, responses: unknown): StudyResponse[] {
    const targets = targetsOf(set, attempt)
    check(Array.isArray(responses) && responses.length === targets.length)
    const seen = new Set<string>()
    const result = (responses as StudyResponse[]).map(r => {
      check(r && typeof r === 'object' && Object.keys(r).length === 4 && ['targetId', 'state', 'selectedRegionId', 'comment'].every(k => k in r))
      check(targets.some(t => t.targetId === r.targetId) && !seen.has(r.targetId)); seen.add(r.targetId)
      check(['unanswered', 'answered', 'uncertain', 'not_evaluable'].includes(r.state))
      check(['answered', 'uncertain'].includes(r.state) ? set.segmentChoices.some(c => c.id === r.selectedRegionId) : r.selectedRegionId === null)
      check(typeof r.comment === 'string' && r.comment.length <= 10000)
      return { targetId: r.targetId, state: r.state, selectedRegionId: r.selectedRegionId, comment: r.comment }
    })
    return targets.map(t => result.find(r => r.targetId === t.targetId)!)
  }
  function toggleUsageFor(body: { toggleUsage?: unknown }, attempt: Attempt) {
    if (body.toggleUsage === undefined) return attempt.toggleUsage
    check(Array.isArray(body.toggleUsage) && body.toggleUsage.length <= 10000)
    return (body.toggleUsage as { at: string; on: boolean }[]).map(t => { check(t && typeof t.on === 'boolean' && typeof t.at === 'string' && Number.isFinite(Date.parse(t.at))); return { at: t.at, on: t.on } })
  }
  const scoreOf = (record: StoredAttempt, key: PrivateReferenceKey) => record.attempt.status === 'submitted' ? referenceScore(key, record.attempt.responses) : null
  // The Test review opens as on the server: a submitted attempt of a set that discloses, with at least the minimum matched.
  const reviewOpen = (record: StoredAttempt, set: ReaderSet, key: PrivateReferenceKey) => record.attempt.status === 'submitted' && set.resultPolicy.scoreEnabled
    && set.resultPolicy.perTargetDisclosure === 'after_session_submit' && (scoreOf(record, key)?.matched ?? -1) >= TEST_REVIEW_MIN_MATCHED

  async function route(pathname: string, method: string, body: unknown, signal?: AbortSignal | null): Promise<Response> {
    if (pathname.includes('..') || pathname.includes('\\') || pathname.includes('\0')) fail(404, 'Not found.')
    if (pathname === '/api/health' && method === 'GET') return json({ study: true })
    // There is no password on a public site: every visitor is signed in.
    if (pathname === '/api/teaching/session' && (method === 'GET' || method === 'POST')) return json({ authenticated: true })
    const { set, key, overlay } = await main()
    if (pathname === '/api/session' && method === 'POST') {
      const input = (body ?? {}) as { displayName?: unknown; priorParticipationSelfReport?: unknown }, old = current(set)
      // An unfinished attempt resumes for its own name or a call without a name; another name starts a new attempt.
      const sameName = typeof input.displayName !== 'string' || input.displayName.trim().toLowerCase() === old?.attempt.displayName.trim().toLowerCase()
      if (old?.attempt.status === 'editing' && sameName) return json({ ...old.attempt, revision: old.revision, authorEligible: false })
      check(typeof input.displayName === 'string' && input.displayName.trim().length > 0 && input.displayName.length <= 200, 'Enter a name.')
      check([true, false, null].includes(input.priorParticipationSelfReport as boolean | null))
      const ready = set.cases.filter(c => c.status === 'ready')
      const attempt: Attempt = {
        participantId: old?.attempt.participantId ?? uuid(), displayName: (input.displayName as string).trim(), priorParticipationSelfReport: input.priorParticipationSelfReport as boolean | null, attemptId: uuid(),
        assignedCaseIds: ready.map(c => c.caseId), setId: set.setId, setVersion: set.setVersion, teachingVersion: set.teachingVersion, namingVersion: set.namingVersion, appVersion: 'study-static-1',
        startedAt: new Date(now()).toISOString(), submittedAt: null, status: 'editing', crossReferenceDefault: set.displayPolicy.crossReferenceDefault, toggleUsage: [],
        responses: ready.flatMap(c => c.targets.map(t => ({ targetId: t.targetId, state: 'unanswered' as const, selectedRegionId: null, comment: '' }))), authorReview: false,
      }
      write({ attempt, revision: 0 })
      return json({ ...attempt, revision: 0, authorEligible: false })
    }

    if (pathname === '/api/teaching/cases' && method === 'GET') {
      const b = await bundle()
      if (!b) fail(404, 'Learn cases unavailable.')
      return json({ schemaVersion: TEACHING_CASES_SCHEMA, teachingVersion: b!.teachingVersion, namingVersion: b!.namingVersion, defaultCase: b!.defaultCase, learnCases: b!.learnCases.map(c => ({ key: c.key, label: c.label, preview: Boolean(c.preview) })) })
    }
    if (pathname.startsWith('/api/teaching/case/') && method === 'GET') {
      const match = /^\/api\/teaching\/case\/([^/]+)(?:\/(model(?:\/preview)?|asset\/(.+)))?$/.exec(pathname), b = await bundle()
      const entry = match && safeKey(match[1]) ? b?.learnCases.find(c => c.key === match[1]) : undefined
      if (!match || !entry) fail(404, 'Learn case not found.')
      const root = `teaching/cases/${entry!.key}`
      if (!match![2]) return file(`${root}/teaching.json`, signal, 'Learn case not found.')
      if (match![2] === 'model') return file(`teaching/models/${entry!.key}.a26p`, signal, 'Teaching model unavailable.')
      if (match![2] === 'model/preview') { if (!entry!.preview) fail(404, 'Preview unavailable.'); return file(`teaching/models/${entry!.key}.preview.a26p`, signal, 'Preview unavailable.') }
      const id = decodeURIComponent(match![3])
      if (!safeAsset(id)) fail(404, 'Image not found.')
      return file(`${root}/${id}`, signal, 'Image not found.')
    }
    if (pathname === '/api/teaching/model' && method === 'GET') {
      const content = await index(), b = await bundle()
      if (b) return file(`teaching/models/${b.defaultCase}.a26p`, signal, 'Teaching model unavailable.')
      if (content.teaching !== 'single' || !content.teachingModel) fail(404, 'Teaching model unavailable.')
      return file('teaching/model.a26p', signal, 'Teaching model unavailable.')
    }
    if (pathname === '/api/teaching' && method === 'GET') {
      const content = await index(), b = await bundle()
      if (b) return file(`teaching/cases/${b.defaultCase}/teaching.json`, signal, 'Teaching materials unavailable.')
      if (content.teaching !== 'single') fail(404, 'Teaching materials unavailable.')
      return file('teaching/teaching.json', signal, 'Teaching materials unavailable.')
    }
    if (pathname.startsWith('/api/teaching/asset/') && method === 'GET') {
      const id = decodeURIComponent(pathname.slice('/api/teaching/asset/'.length)), content = await index(), b = await bundle()
      if (!safeAsset(id) || content.teaching === 'none') fail(404, 'Image not found.')
      return file(b ? `teaching/cases/${b.defaultCase}/${id}` : `teaching/${id}`, signal, 'Image not found.')
    }

    if (pathname === '/api/practice' && method === 'GET') {
      const p = await practice()
      if (!p) fail(404, 'Practice unavailable.')
      return json({ set: p!.set, answers: p!.answers, ...(p!.overlay ? { overlay: true } : {}) })
    }
    if (pathname.startsWith('/api/practice/overlay/') && method === 'GET') {
      const p = await practice(), id = decodeURIComponent(pathname.slice('/api/practice/overlay/'.length))
      // Only an image of the practice set has an overlay file; the id is checked against the set before it becomes a path.
      if (!p?.overlay || !p.set.cases.some(c => c.images.some(im => im.imageId === id)) || !safeImageId(id)) fail(404, 'Image not found.')
      return file(`practice/overlay/${id}.json`, signal, 'Image not found.')
    }
    if (pathname.startsWith('/api/practice/asset/') && method === 'GET') {
      const id = decodeURIComponent(pathname.slice('/api/practice/asset/'.length)), p = await practice()
      if (!p || !safeAsset(id) || !p.set.cases.some(c => c.images.some(im => im.assetId === id))) fail(404, 'Image not found.')
      return file(`practice/${id}`, signal, 'Image not found.')
    }

    if (pathname === '/api/set' && method === 'GET') return json(set)
    if (pathname.startsWith('/api/asset/') && method === 'GET') {
      const id = decodeURIComponent(pathname.slice('/api/asset/'.length))
      if (!safeAsset(id) || !set.cases.some(c => c.images.some(im => im.assetId === id))) fail(404, 'Image not found.')
      return file(`set/${id}`, signal, 'Image not found.')
    }
    // Author tools (point editor, reference labels during the test, notes) belong to the study server only.
    if (pathname === '/api/target-editor' || pathname.startsWith('/api/target-editor/')) fail(403, 'Author review is required.')

    const r = current(set)
    if (!r) fail(401, 'Start the test to continue.')
    const record = r!
    const match = /^\/api\/attempt\/([^/]+)\/(?:(draft|submit|score|csv|author-review|reference|notes|review)|reference-overlay\/(.+))$/.exec(pathname)
    if (!match) fail(404, 'Not found.')
    if (decodeURIComponent(match![1]) !== record.attempt.attemptId) fail(403, 'Attempt not available.')
    const op = match![2] ?? 'reference-overlay'
    if ((op === 'draft' && method === 'PUT') || (op === 'submit' && method === 'POST')) {
      const input = (body ?? {}) as { revision?: unknown; expectedRevision?: unknown; responses?: unknown; toggleUsage?: unknown; idempotencyKey?: unknown }
      const responses = responsesFor(set, record.attempt, input.responses), toggleUsage = toggleUsageFor(input, record.attempt)
      const revision = (op === 'draft' ? input.revision : input.expectedRevision) as number
      check(Number.isSafeInteger(revision) && revision >= 0)
      const same = JSON.stringify(responses) === JSON.stringify(record.attempt.responses) && JSON.stringify(toggleUsage) === JSON.stringify(record.attempt.toggleUsage)
      if (op === 'draft') {
        if (record.attempt.status === 'submitted') fail(409, 'Responses already submitted.')
        if (revision === record.revision && !same) fail(409, 'Conflicting changes for this revision. Keep this tab open before continuing.')
        if (revision > record.revision) { record.attempt.responses = responses; record.attempt.toggleUsage = toggleUsage; record.revision = revision; write(record) }
        return json({ revision: record.revision })
      }
      check(typeof input.idempotencyKey === 'string' && input.idempotencyKey.length > 0 && input.idempotencyKey.length <= 200)
      const fingerprint = JSON.stringify({ revision, responses, toggleUsage })
      if (record.receipt) {
        if (record.idempotencyKey === input.idempotencyKey && record.fingerprint === fingerprint) return json(record.receipt)
        fail(409, 'Responses already submitted.')
      }
      if (revision !== record.revision || !same) fail(409, 'Save the latest responses before submitting.')
      record.attempt.status = 'submitted'; record.attempt.submittedAt = new Date(now()).toISOString()
      record.idempotencyKey = input.idempotencyKey as string; record.fingerprint = fingerprint
      // The receipt keeps the server's wording of its status; here it means stored in this browser.
      record.receipt = { status: 'submitted_to_server', receiptId: uuid(), submittedAt: record.attempt.submittedAt }
      write(record)
      return json(record.receipt)
    }
    if (op === 'author-review' || op === 'reference' || op === 'notes') fail(403, 'Reference labels unavailable.')
    const ids = targetsOf(set, record.attempt).map(t => t.targetId)
    if (op === 'review' && method === 'GET') {
      if (!reviewOpen(record, set, key)) fail(403, 'Review unavailable.')
      return json({ answers: Object.fromEntries(ids.map(id => [id, referenceAnswer(key.targets.find(t => t.targetId === id))])), overlay })
    }
    if (op === 'reference-overlay' && method === 'GET') {
      if (!reviewOpen(record, set, key)) fail(403, 'Reference labels unavailable.')
      if (!overlay) fail(404, 'Reference overlay unavailable.')
      const image = set.cases.filter(c => record.attempt.assignedCaseIds.includes(c.caseId)).flatMap(c => c.images).find(im => im.imageId === decodeURIComponent(match![3]))
      if (!image || !safeImageId(image.imageId)) fail(404, 'Image not found.')
      return file(`set/overlay/${image!.imageId}.json`, signal, 'Image not found.')
    }
    if (op === 'score' && method === 'GET') {
      if (record.attempt.status !== 'submitted' || !set.resultPolicy.scoreEnabled) fail(403, 'Score unavailable.')
      const score = scoreOf(record, key)
      return json(score && { ...score, ...(set.resultPolicy.perTargetDisclosure === 'after_session_submit' ? { review: reviewOpen(record, set, key) } : {}) })
    }
    if (op === 'csv' && method === 'GET') {
      if (record.attempt.status !== 'submitted') fail(403, 'Submit responses first.')
      const a = record.attempt, score = scoreOf(record, key)
      const rows = a.responses.map(response => {
        const c = set.cases.find(c => c.targets.some(t => t.targetId === response.targetId))!, t = c.targets.find(t => t.targetId === response.targetId)!
        return [a.participantId, c.caseId, response.targetId, t.carryingImageId, response.selectedRegionId, response.state === 'uncertain', response.state === 'not_evaluable', response.comment, a.setId, a.setVersion, a.attemptId, a.teachingVersion, a.crossReferenceDefault, score?.referenceVersion ?? set.resultPolicy.referenceVersion, score?.matched, score?.scorable, score ? score.basis === 'provisional' : '']
      })
      return new Response([CSV_HEADER, ...rows].map(row => row.map(csvCell).join(',')).join('\r\n'), { status: 200, headers: { 'Content-Type': 'text/csv; charset=utf-8' } })
    }
    return fail(405, 'Method not allowed.')
  }

  return async function handle(pathname: string, method: string, body?: unknown, signal?: AbortSignal | null): Promise<Response> {
    try { return await route(pathname, method.toUpperCase(), body, signal) }
    catch (error) {
      if (signal?.aborted) throw error
      if (error instanceof Refusal) return json({ error: error.message }, error.status)
      return json({ error: error instanceof Error ? error.message : 'Unable to complete the request.' }, 500)
    }
  }
}
