import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { pack, scanEnds } from '../pack.js'
import { progressive } from '../progressive.js'
import { similarity } from '../score.js'

const base = await readFile('docs/images/golden.jpg')
const rgb = (b) => sharp(b).rotate().raw().toBuffer()

test('the first 1 KiB includes metadata, a WebP and a valid index of complete scans', async () => {
  const result = await pack(base)
  const { data, first, offsets } = result
  assert.ok(first <= 1024 && first >= 512)
  assert.equal(data[10], offsets.length)
  assert.ok(offsets.length > 1 && offsets.length <= 6)
  assert.equal(first, data.readUInt16BE(4) + 4)
  const thumb = data.subarray(11 + 4 * offsets.length, first)
  assert.equal((await sharp(thumb).metadata()).format, 'webp')
  assert.deepEqual(data.subarray(first), base.subarray(2))
  assert.deepEqual(await rgb(data), await rgb(base))
  for (const [i, n] of offsets.entries()) {
    assert.equal(data.readUInt32BE(11 + 4 * i), n)
    assert.equal(data[n], 255)
    const frame = Buffer.concat([data.subarray(0, n), Buffer.from([255, 217])])
    assert.equal((await rgb(frame)).length, 960 * 768 * 3)
  }
  await assert.rejects(pack(data), /already packed/)
})

test('skip markers in metadata, escaped bytes and restart markers', async () => {
  const app = Buffer.from([255, 225, 0, 8, 255, 218, 255, 217, 255, 196])
  const embedded = Buffer.concat([base.subarray(0, 2), app, base.subarray(2)])
  assert.deepEqual(
    scanEnds(embedded),
    scanEnds(base).map((n) => n + app.length),
  )
  const cut = scanEnds(base)[0]
  const restarts = Buffer.concat([
    base.subarray(0, cut),
    Buffer.from([255, 0, 255, 213]),
    base.subarray(cut),
  ])
  assert.deepEqual(
    scanEnds(restarts),
    scanEnds(base).map((n) => n + 4),
  )
  assert.throws(() => scanEnds(base.subarray(0, cut)), /Incomplete/)
  await assert.rejects(
    pack(await sharp(base).jpeg({ progressive: false }).toBuffer()),
    /progressive/,
  )
  await assert.rejects(pack(base, { bytes: 512 }), RangeError)
})

test('SSIM on a partial edge tile and constant pixels', () => {
  const a = Buffer.alloc(11 * 13, 128)
  assert.deepEqual(similarity(a, a, 11), { whole: 1, subject: 1 })
  assert.ok(similarity(a, Buffer.alloc(a.length, 0), 11).whole < 0.1)
})

test(
  'jpegtran preserves the final pixels while moving first detail earlier',
  { skip: !process.env.JPEGTRAN },
  async () => {
    const tuned = await progressive(base, { jpegtran: process.env.JPEGTRAN })
    assert.deepEqual(await rgb(tuned), await rgb(base))
    assert.ok(scanEnds(tuned)[1] + 1024 < scanEnds(base)[1])
  },
)
