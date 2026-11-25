// Writes a synthetic content folder for the tests of the in-browser backend and for trying the site without the study
// content: images of ellipses drawn by formula, a test set of 30 targets with arbitrary reference labels, a short
// practice set, a teaching page and a formula-drawn 3D model (scripts/assets). Nothing here comes from a patient.
// It never writes into public/content unless told to. Usage: node scripts/gen-demo-content.mjs OUT_DIR
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { deflateSync } from 'node:zlib'

if (!process.argv[2]) { console.error('Give the output directory.'); process.exit(1) }
const out = resolve(process.argv[2])
const NAMING = 'axel.2026-11-03.scheme26.wallfirst.names.v2'
const registry = await readFile(new URL('../src/study/namingRegistry.generated.ts', import.meta.url), 'utf8')
const block = registry.slice(registry.indexOf(`"${NAMING}"`)); const table = block.slice(block.indexOf('{') + 1, block.indexOf('}'))
const choices = [...table.matchAll(/(\d+):\s*"([^"]+)"/g)].map(([, id, name]) => ({ id: Number(id), name })).sort((a, b) => a.id - b.id)
if (choices.length !== 26) throw new Error('Expected the 26 segment names of the naming table.')

function crc32(b) { let c = 0xffffffff; for (const n of b) { c ^= n; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ ((c & 1) ? 0xedb88320 : 0) } return (c ^ 0xffffffff) >>> 0 }
function chunk(type, data) { const b = Buffer.alloc(data.length + 12); b.writeUInt32BE(data.length); b.write(type, 4); data.copy(b, 8); b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4); return b }
// Two ellipses on a faint pattern. `tone` shifts the pattern so that the practice images differ from the test images.
function png(slice, lax, offsetMm = 0, tone = 0) {
  const width = 256, height = 256, raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const left = ((x - 140) / (lax ? 49 - Math.abs(offsetMm) / 2 : 49 - slice * 2)) ** 2 + ((y - 128) / (lax ? 98 : 52 - slice * 2)) ** 2
    const right = ((x - 86) / 43) ** 2 + ((y - 131) / (lax ? 85 : 46 - slice)) ** 2
    let gray = 14 + tone + Math.floor(7 * Math.sin(x * .1 + tone) * Math.cos(y * .07))
    if (right < 1.25) gray = right > .87 ? 116 : 43
    if (left < 1.25) gray = left > .87 ? 177 : 60
    if ((x < 28 && y < 28) && (x % 8 === 0 || y % 8 === 0)) gray = 100          // a grid corner marks the image as synthetic
    for (let c = 0; c < 3; c++) raw[y * (width * 3 + 1) + 1 + x * 3 + c] = gray
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))])
}
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const matrix = (u, v, o) => [u[0], v[0], 0, o[0], u[1], v[1], 0, o[1], u[2], v[2], 1, o[2], 0, 0, 0, 1]
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const laxPlanes = { '4CH': [[1, 0, 0], [0, 0, 1], [-128, 0, -128]], '2CH': [[0, 1, 0], [0, 0, 1], [0, -128, -128]], '3CH': [[Math.SQRT1_2, Math.SQRT1_2, 0], [0, 0, 1], [-128 * Math.SQRT1_2, -128 * Math.SQRT1_2, -128]] }

// One synthetic case: 8 short-axis images and three long-axis stacks of 7 slices 4 mm apart.
async function writeCase(root, caseId, tone) {
  const dir = `${root}/images/${caseId}`, images = []
  await mkdir(dir, { recursive: true })
  const image = (name, kind, stackId, stackOrder, bytes, t) => ({ imageId: `${caseId}/${name}`, viewKind: kind, stackId, stackOrder, widthPx: 256, heightPx: 256, assetId: `images/${caseId}/${name}.png`, sha256: sha(bytes),
    geometry: { frameId: `${caseId}-frame`, units: 'mm', coordinateSystem: 'RAS', pixelToPatient: t, geometryStatus: 'nominal', note: 'Synthetic analytic plane, no patient data' } })
  for (let i = 0; i < 8; i++) {
    const name = `SAX_${String(i).padStart(2, '0')}`, bytes = png(i, false, 0, tone)
    await writeFile(`${dir}/${name}.png`, bytes)
    images.push(image(name, 'SAX', `${caseId}/SAX`, i, bytes, matrix([1, 0, 0], [0, 1, 0], [-128, -128, i * 8 - 28])))
  }
  for (const [kind, [u, v, o]] of Object.entries(laxPlanes)) {
    const n = cross(u, v)
    for (let order = 0; order < 7; order++) {
      const offset = (order - 3) * 4, name = offset === 0 ? kind : `${kind}_${offset < 0 ? 'm' : 'p'}${String(Math.abs(offset)).padStart(2, '0')}`, bytes = png(0, true, offset, tone)
      await writeFile(`${dir}/${name}.png`, bytes)
      images.push(image(name, kind, `${caseId}/${kind}`, order, bytes, matrix(u, v, o.map((value, axis) => value + offset * n[axis]))))
    }
  }
  return images
}
const displayPolicy = { crossReferenceDefault: true, toggleAllowed: true, initialFocus: 'first_target', generalNameTableAllowed: true }
const keyOf = (set, targets, labels) => ({ schemaVersion: 'atlas26.study.reference-key.v1', setId: set.setId, setVersion: set.setVersion, namingVersion: NAMING, referenceVersion: set.resultPolicy.referenceVersion,
  targets: targets.map((t, i) => ({ targetId: t.targetId, referenceRegionId: labels[i], compilerRegionId: labels[i], referenceBasis: 'model_derived', reviewStatus: 'author_confirmed', reviewNote: 'Demo label, not an anatomical reference.', qc: { synthetic: true } })) })
const json = value => JSON.stringify(value, null, 2) + '\n'

await rm(out, { recursive: true, force: true })
await mkdir(`${out}/set/private`, { recursive: true })

// Test set
const testImages = await writeCase(`${out}/set`, 'DEMO-01', 0)
const testTargets = Array.from({ length: 30 }, (_, i) => ({ targetId: `DEMO-01-t${String(i + 1).padStart(2, '0')}`, displayNumber: i + 1, carryingImageId: testImages[i % 8].imageId, pointPx: [140 + Math.round(40 * Math.cos(i * 0.9)), 128 + Math.round(40 * Math.sin(i * 0.9))], prompt: 'Name the segment at the marker.' }))
const set = { schemaVersion: 'atlas26.study.reader-set.v1', studyId: 'atlas26-reader-pilot', setId: 'demo-synthetic', setVersion: '1', teachingVersion: 'demo-1', namingVersion: NAMING,
  instructions: 'Demo with synthetic images. The shapes are ellipses drawn by formula, not anatomy, and the labels are arbitrary. Scroll the short-axis slices, compare the long-axis views, and name the segment at each numbered marker.',
  segmentChoices: choices, cases: [{ caseId: 'DEMO-01', modality: 'CT', displayTitle: 'Synthetic demo case', status: 'ready', phaseStatus: 'unknown', images: testImages, targets: testTargets }], displayPolicy,
  resultPolicy: { purpose: 'internal_pilot', scoreEnabled: true, scoreTiming: 'after_session_submit', referenceVersion: 'demo-reference-1', perTargetDisclosure: 'after_session_submit' } }
await writeFile(`${out}/set/set.json`, json(set))
await writeFile(`${out}/set/private/reference_key.json`, json(keyOf(set, testTargets, testTargets.map((_, i) => choices[i % 26].id))))
// Review contours, one file per image as on the site: here one arc on every test image.
for (const im of testImages) {
  await mkdir(`${out}/set/overlay/DEMO-01`, { recursive: true })
  await writeFile(`${out}/set/overlay/${im.imageId}.json`, JSON.stringify({ imageId: im.imageId, widthPx: 256, heightPx: 256, regions: [{ regionId: choices[0].id, name: choices[0].name, color: '#FFD919', anchorPx: [189, 128], polylines: [[[189, 100], [189, 128], [189, 156]]] }] }))
}

// Practice set: its own case, images and target ids
const practiceImages = await writeCase(`${out}/practice`, 'DEMO-P1', 9)
const practiceTargets = Array.from({ length: 3 }, (_, i) => ({ targetId: `DEMO-P1-t${String(i + 1).padStart(2, '0')}`, displayNumber: i + 1, carryingImageId: practiceImages[i * 2 + 1].imageId, pointPx: [86 - 43 + 4 + i * 2, 131], prompt: 'Name the segment at the marker.' }))
const practiceSet = { ...set, setId: 'demo-synthetic-practice', instructions: 'Practice with synthetic images. Each answer is checked at once.', cases: [{ caseId: 'DEMO-P1', modality: 'CT', displayTitle: 'Synthetic practice case', status: 'ready', phaseStatus: 'unknown', images: practiceImages, targets: practiceTargets }],
  resultPolicy: { ...set.resultPolicy, referenceVersion: 'demo-practice-reference-1', perTargetDisclosure: 'none' } }
await writeFile(`${out}/practice/set.json`, json(practiceSet))
await writeFile(`${out}/practice/reference_key.json`, json(keyOf(practiceSet, practiceTargets, [choices[12].id, choices[15].id, choices[17].id])))

// Teaching page: text and three of the synthetic short-axis images as examples
await mkdir(`${out}/teaching/images`, { recursive: true })
const examples = []
for (const [order, slice] of [1, 4, 7].entries()) {
  const bytes = png(slice, false, 0, 4), assetId = `images/SAX_0${order + 1}.png`
  await writeFile(`${out}/teaching/${assetId}`, bytes)
  examples.push({ assetId, kind: 'sax_example', caption: `Synthetic short-axis image ${order + 1} of 3, not anatomy`, widthPx: 256, heightPx: 256, sha256: sha(bytes), stackId: 'SAX', stackOrder: order })
}
const teaching = { schemaVersion: 'atlas26.study.teaching.v1', teachingVersion: set.teachingVersion, namingVersion: NAMING, teachingCaseId: 'DEMO-TEACH', sections: [
  { id: 'components', title: 'Components', body: 'R = RV free wall (9 segments). S = septum (5). L = LV free wall (12).', assets: [] },
  { id: 'levels_sectors', title: 'Wall, level and sector', body: '- Wall first, uppercase: R, S or L.\n- Level next, uppercase: B basal, M mid, A apical.\n- Sector last, lowercase: a anterior, i inferior, l lateral, al anterolateral, il inferolateral.', assets: [] },
  { id: 'reading_a_name', title: 'Reading a name', body: 'RBi = R basal inferior. LBil = L basal inferolateral.', assets: [] },
  { id: 'sax_examples', title: 'Demo images', body: 'This site carries demo content. The images are synthetic ellipses and show no anatomy.', assets: examples },
], model: { note: 'The demo model is drawn by formula and shows no anatomy.' } }
await writeFile(`${out}/teaching/teaching.json`, json(teaching))
// The demo 3D model: three shells drawn by formula with the 26 segment labels, kept in scripts/assets.
await copyFile(new URL('assets/demo-model.a26p', import.meta.url), `${out}/teaching/model.a26p`)

await writeFile(`${out}/content.json`, json({ schemaVersion: 'atlas26.study.static-content.v1', release: 'synthetic-demo', teaching: 'single', teachingModel: true, overlay: true, practice: true, practiceOverlay: false }))
console.log(`Demo content written to ${out}: ${testImages.length} test images with 30 targets, ${practiceImages.length} practice images with 3 targets, 3 teaching images.`)
