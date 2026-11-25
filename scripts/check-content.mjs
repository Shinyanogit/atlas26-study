// Build check of the content folder: the index is present and names what the site carries, the expected files exist, and
// the folder holds nothing but images, JSON and model packages. Usage: node scripts/check-content.mjs public/content
import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'

const root = resolve(process.argv[2] ?? 'public/content')
const fail = message => { console.error(`content check: ${message}`); process.exit(1) }
const read = async path => JSON.parse(await readFile(join(root, path), 'utf8').catch(() => fail(`missing ${path}`)))
const index = await read('content.json')
if (index.schemaVersion !== 'atlas26.study.static-content.v1') fail('content.json has another schemaVersion')
if (typeof index.release !== 'string' || !index.release.trim()) fail('content.json must say what the content is in "release"')
const files = []
async function walk(dir) { for (const entry of await readdir(dir, { withFileTypes: true })) { const path = join(dir, entry.name); if (entry.isDirectory()) await walk(path); else files.push(relative(root, path)) } }
await walk(root)
const odd = files.filter(f => !/\.(json|png|a26p)$/.test(f) || f.split('/').some(part => part.startsWith('.')))
if (odd.length) fail(`unexpected files: ${odd.join(', ')}`)
const set = await read('set/set.json'); await read('set/private/reference_key.json')
const expect = new Set(set.cases.flatMap(c => c.images.map(im => `set/${im.assetId}`)))
if (index.overlay && !files.some(f => f.startsWith('set/overlay/'))) fail('content.json says overlay but set/overlay is empty')
if (index.practice) { const practice = await read('practice/set.json'); await read('practice/reference_key.json'); for (const c of practice.cases) for (const im of c.images) expect.add(`practice/${im.assetId}`)
  if (index.practiceOverlay && !files.some(f => f.startsWith('practice/overlay/'))) fail('content.json says practiceOverlay but practice/overlay is empty') }
if (index.teaching === 'single') await read('teaching/teaching.json')
if (index.teaching === 'bundle') await read('teaching/bundle.json')
const missing = [...expect].filter(f => !files.includes(f))
if (missing.length) fail(`missing images: ${missing.slice(0, 5).join(', ')}`)
for (const f of files.filter(f => f.endsWith('.json'))) if (/\/Users\/|\/home\/|[A-Za-z]:\\\\/.test(await readFile(join(root, f), 'utf8'))) fail(`${f} contains a local file path`)
const bytes = (await Promise.all(files.map(f => stat(join(root, f))))).reduce((sum, s) => sum + s.size, 0)
console.log(`content check: release "${index.release}", set ${set.setId}/${set.setVersion}, ${files.length} files, ${(bytes / 1048576).toFixed(1)} MB`)
