// Evaluate the shipped files, including their headers, without a browser.
// Report complete scan boundaries, not when any individual browser paints.
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { scanEnds } from './pack.js'
import { reference } from './score.js'
import { avifHeader } from './stream.js'

const rows = []
const names = Object.keys(
  JSON.parse((await readFile('docs/sizes.js', 'utf8')).split(' = ')[1]),
)
for (const name of names) {
  const path = 'docs/images/' + name
  const original = await readFile(path + '.jpg')
  const packed = await readFile(path + '-packed.jpg')
  const pixels = (buf) => sharp(buf).rotate().raw().toBuffer()
  assert.deepEqual(await pixels(original), await pixels(packed))
  const first = packed.readUInt16BE(4) + 4
  const cuts = Array.from({ length: packed[10] & 7 }, (_, i) =>
    packed.readUInt32BE(11 + i * 4),
  )
  let end = first
  assert.equal(packed[10] >> 4, 4)
  for (let i = 0; i < 4; i++) end += 2 + packed.readUInt16BE(end + 2)
  assert.ok(end <= 4096)
  let seed = packed.subarray(11 + 4 * cuts.length, first)
  if (packed[10] & 8)
    seed = Buffer.concat([
      avifHeader(seed.readUInt16BE(0), seed.readUInt16BE(2), seed.length - 4),
      seed.subarray(4),
    ])
  const measure = await reference(sharp(original))
  // Intermediate canvas frames are measured by test/pace.js.
  const at = async (budget) => {
    const n = cuts.filter((n) => n <= budget).at(-1)
    if (budget > 1024 && !n) return null
    const frame = n
      ? Buffer.concat([packed.subarray(0, n), Buffer.from([255, 217])])
      : seed
    return Number((await measure(frame)).whole.toFixed(3))
  }
  assert.ok(first <= 1024)
  rows.push({
    name,
    original: original.length,
    packed: packed.length,
    first,
    fourthUpdate: end,
    originalDetail: scanEnds(original)[1],
    packedDetail: scanEnds(packed)[1],
    firstUpgrade: cuts[0] ?? packed.length,
    seed: await at(first),
    completeScanAt24K: await at(24576),
  })
}
console.table(rows)
const sum = (k) => rows.reduce((s, r) => s + r[k], 0)
console.log(
  'Image payload overhead',
  ((sum('packed') / sum('original') - 1) * 100).toFixed(2) + '%',
)
console.log(
  'Mean bytes to first AC scan',
  Math.round(sum('originalDetail') / rows.length),
  '→',
  Math.round(sum('packedDetail') / rows.length),
)
