import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { createStaticBackend, type KeyValueStore } from '../backend'
import { TEST_REVIEW_MIN_MATCHED } from '../../study/privateKey'

// A synthetic content folder written by the generator into a temporary directory, read from disk the way the browser
// reads the site's content over HTTP. The tests never touch public/content.
const fixture = mkdtempSync(join(tmpdir(), 'atlas26-study-fixture-'))
execFileSync(process.execPath, [fileURLToPath(new URL('../../../scripts/gen-demo-content.mjs', import.meta.url)), fixture])
const root = pathToFileURL(fixture + '/')
const load = async (path: string) => {
  try { return new Response(await readFile(new URL(path, root))) } catch { return new Response('', { status: 404 }) }
}
function memory(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>()
  return { data, getItem: key => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value) }, removeItem: key => { data.delete(key) } }
}
const key = JSON.parse(await readFile(new URL('set/private/reference_key.json', root), 'utf8')) as { targets: { targetId: string; referenceRegionId: number }[] }
function site(store = memory()) {
  let n = 0
  const handle = createStaticBackend(load, store, () => Date.UTC(2026, 10, 13), () => `id-${++n}`)
  // Files of the content folder come back as they are; JSON is parsed where the body is JSON.
  const call = async (path: string, method = 'GET', body?: unknown) => { const r = await handle(path, method, body), text = await r.text(); let parsed: unknown = text; try { parsed = JSON.parse(text) } catch { /* an image or CSV */ } return { status: r.status, body: parsed } }
  return { call, store }
}
async function start(s: ReturnType<typeof site>, name = 'Reader') {
  const { body } = await s.call('/api/session', 'POST', { displayName: name, priorParticipationSelfReport: null })
  return body as { attemptId: string; responses: { targetId: string; state: string; selectedRegionId: number | null; comment: string }[]; revision: number }
}
const answered = (attempt: Awaited<ReturnType<typeof start>>, correct: number) => attempt.responses.map((r, i) => {
  const reference = key.targets.find(t => t.targetId === r.targetId)!.referenceRegionId
  return { ...r, state: 'answered', selectedRegionId: i < correct ? reference : key.targets.find(t => t.referenceRegionId !== reference)!.referenceRegionId }
})

describe('static Study backend', () => {
  it('answers health and sign-in without a password', async () => {
    const s = site()
    expect((await s.call('/api/health')).body).toEqual({ study: true })
    expect((await s.call('/api/teaching/session')).body).toEqual({ authenticated: true })
    expect((await s.call('/api/teaching/session', 'POST', { password: 'anything' })).status).toBe(200)
  })
  it('serves the set, its images, the teaching page and the practice with answers', async () => {
    const s = site()
    const set = (await s.call('/api/set')).body as { setId: string; cases: { images: { assetId: string }[] }[] }
    expect(set.setId).toBe('demo-synthetic')
    expect((await s.call(`/api/asset/${encodeURIComponent(set.cases[0].images[0].assetId)}`)).status).toBe(200)
    expect((await s.call('/api/asset/images%2F..%2Fprivate%2Freference_key.json')).status).toBe(404)
    expect((await s.call('/api/asset/images/OTHER/none.png')).status).toBe(404)
    expect((await s.call('/api/teaching/cases')).status).toBe(404)
    expect(((await s.call('/api/teaching')).body as { teachingCaseId: string }).teachingCaseId).toBe('DEMO-TEACH')
    expect((await s.call('/api/teaching/asset/images%2FSAX_01.png')).status).toBe(200)
    expect((await s.call('/api/teaching/model')).status).toBe(200)
    expect((await s.call('/api/teaching/case/a/model')).status).toBe(404)
    const practice = (await s.call('/api/practice')).body as { set: { setId: string }; answers: Record<string, number> }
    expect(practice.set.setId).toBe('demo-synthetic-practice')
    expect(Object.keys(practice.answers)).toHaveLength(3)
  })
  it('refuses attempt routes before a test has started and author routes always', async () => {
    const s = site()
    expect((await s.call('/api/attempt/none/score')).status).toBe(401)
    const attempt = await start(s)
    for (const op of ['author-review', 'reference', 'notes']) expect((await s.call(`/api/attempt/${attempt.attemptId}/${op}`, op === 'author-review' ? 'POST' : 'GET', {})).status).toBe(403)
    expect((await s.call('/api/target-editor')).status).toBe(403)
    expect((await s.call('/api/attempt/another/score')).status).toBe(403)
  })
  it('keeps a draft in the browser store, resumes it under the same name and starts anew under another', async () => {
    const s = site(), attempt = await start(s)
    const responses = answered(attempt, 2)
    expect((await s.call(`/api/attempt/${attempt.attemptId}/draft`, 'PUT', { revision: 1, responses, toggleUsage: [] })).body).toEqual({ revision: 1 })
    expect((await s.call(`/api/attempt/${attempt.attemptId}/draft`, 'PUT', { revision: 1, responses: answered(attempt, 3), toggleUsage: [] })).status).toBe(409)
    // A reload: a new backend over the same store.
    const again = site(s.store), resumed = await start(again, ' reader ')
    expect(resumed.attemptId).toBe(attempt.attemptId)
    expect(resumed.revision).toBe(1)
    expect(resumed.responses).toEqual(responses)
    expect((await start(again, 'Somebody else')).attemptId).not.toBe(attempt.attemptId)
  })
  it('submits once, scores with the reference labels and keeps the review closed below the minimum', async () => {
    const s = site(), attempt = await start(s), url = `/api/attempt/${attempt.attemptId}`
    expect((await s.call(`${url}/score`)).status).toBe(403)
    const responses = answered(attempt, 5)
    await s.call(`${url}/draft`, 'PUT', { revision: 1, responses, toggleUsage: [] })
    expect((await s.call(`${url}/submit`, 'POST', { idempotencyKey: 'k1', expectedRevision: 0, responses, toggleUsage: [] })).status).toBe(409)
    const receipt = await s.call(`${url}/submit`, 'POST', { idempotencyKey: 'k1', expectedRevision: 1, responses, toggleUsage: [] })
    expect(receipt.status).toBe(200)
    expect((await s.call(`${url}/submit`, 'POST', { idempotencyKey: 'k1', expectedRevision: 1, responses, toggleUsage: [] })).body).toEqual(receipt.body)
    expect((await s.call(`${url}/submit`, 'POST', { idempotencyKey: 'k2', expectedRevision: 1, responses, toggleUsage: [] })).status).toBe(409)
    expect((await s.call(`${url}/draft`, 'PUT', { revision: 2, responses, toggleUsage: [] })).status).toBe(409)
    const score = (await s.call(`${url}/score`)).body as { matched: number; scorable: number; review: boolean }
    expect([score.matched, score.scorable]).toEqual([5, 30])
    expect(score.review).toBe(false)
    expect((await s.call(`${url}/review`)).status).toBe(403)
    expect((await s.call(`${url}/reference-overlay/${encodeURIComponent('DEMO-01/SAX_00')}`)).status).toBe(403)
    const csv = (await s.call(`${url}/csv`)).body as string
    expect(csv.split('\r\n')).toHaveLength(31)
    // After submission the same name starts a new attempt.
    expect((await start(s)).attemptId).not.toBe(attempt.attemptId)
  })
  it('opens the review and its contours only from the minimum number of matches', async () => {
    for (const [matched, open] of [[TEST_REVIEW_MIN_MATCHED - 1, false], [TEST_REVIEW_MIN_MATCHED, true]] as const) {
      const s = site(), attempt = await start(s), url = `/api/attempt/${attempt.attemptId}`, responses = answered(attempt, matched)
      await s.call(`${url}/draft`, 'PUT', { revision: 1, responses, toggleUsage: [] })
      await s.call(`${url}/submit`, 'POST', { idempotencyKey: 'k', expectedRevision: 1, responses, toggleUsage: [] })
      const score = (await s.call(`${url}/score`)).body as { matched: number; review: boolean }
      expect([score.matched, score.review]).toEqual([matched, open])
      const review = await s.call(`${url}/review`)
      expect(review.status).toBe(open ? 200 : 403)
      if (open) expect(Object.keys((review.body as { answers: Record<string, number>; overlay: boolean }).answers)).toHaveLength(30)
      const contours = await s.call(`${url}/reference-overlay/${encodeURIComponent('DEMO-01/SAX_00')}`)
      expect(contours.status).toBe(open ? 200 : 403)
      if (open) {
        expect((contours.body as { imageId: string }).imageId).toBe('DEMO-01/SAX_00')
        expect((await s.call(`${url}/reference-overlay/${encodeURIComponent('DEMO-01/NONE')}`)).status).toBe(404)
        expect((await s.call(`${url}/reference-overlay/${encodeURIComponent('../private/reference_key')}`)).status).toBe(404)
      }
    }
  })
  it('rejects malformed responses', async () => {
    const s = site(), attempt = await start(s), url = `/api/attempt/${attempt.attemptId}/draft`
    expect((await s.call(url, 'PUT', { revision: 1, responses: attempt.responses.slice(1) })).status).toBe(400)
    expect((await s.call(url, 'PUT', { revision: 1, responses: attempt.responses.map(r => ({ ...r, state: 'answered', selectedRegionId: 999 })) })).status).toBe(400)
    expect((await s.call(url, 'PUT', { revision: -1, responses: attempt.responses })).status).toBe(400)
  })
})
