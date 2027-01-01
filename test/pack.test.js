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
  assert.equal(data[10] & 15, offsets.length)
  assert.equal(data[10] >> 4, 4)
  assert.equal(result.steps.length, 4)
  assert.ok(offsets.length > 1 && offsets.length <= 6)
  assert.equal(first, data.readUInt16BE(4) + 4)
  const thumb = data.subarray(11 + 4 * offsets.length, first)
  assert.equal((await sharp(thumb).metadata()).format, 'webp')
  let pos = first
  for (const [i, end] of result.steps.entries()) {
    assert.equal(data.readUInt16BE(pos), 0xffef)
    assert.equal(end, pos + 2 + data.readUInt16BE(pos + 2))
    assert.ok(end > 1024 && end <= 4096)
    if (i === 2) assert.ok(end <= 3072)
    assert.equal(
      (await sharp(data.subarray(pos + (i ? 16 : 20), end)).metadata()).format,
      'webp',
    )
    pos = end
  }
  assert.deepEqual(data.subarray(pos), base.subarray(2))
  const lean = await pack(base, { details: false })
  assert.deepEqual(lean.steps, [])
  assert.equal(lean.data.subarray(6, 10).toString(), 'FG01')
  assert.deepEqual(lean.data.subarray(lean.first), base.subarray(2))
  assert.deepEqual(
    lean.data.subarray(11 + 4 * offsets.length, lean.first),
    thumb,
  )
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

test('custom budgets and short first scans stay lean', async () => {
  const custom = await pack(base, { bytes: 2048 })
  assert.ok(custom.first <= 2048)
  assert.deepEqual(custom.steps, [])
  const small = await sharp(base)
    .resize(160)
    .jpeg({ progressive: true })
    .toBuffer()
  const packed = await pack(small)
  assert.deepEqual(packed.steps, [])
  assert.deepEqual(await rgb(small), await rgb(packed.data))
})

test('a compact frame uses four row limits and no extra WebP crops', async () => {
  const card = await sharp(base)
    .resize(460)
    .jpeg({ progressive: true, quality: 82 })
    .toBuffer()
  const result = await pack(card, { jpegtran: process.env.JPEGTRAN })
  const { data, first, steps, offsets } = result
  assert.equal(data.subarray(6, 10).toString(), 'FG03')
  assert.deepEqual(steps, [])
  assert.ok(first <= 1024)
  const start = 11 + 4 * offsets.length
  const limits = [...data.subarray(start, start + 4)].filter(Boolean)
  assert.ok(limits.length >= 2)
  assert.ok(limits.every((n, i) => n > (limits[i - 1] || 0)))
  assert.equal(
    (await sharp(data.subarray(start + 4, first)).metadata()).format,
    'webp',
  )
  assert.deepEqual(await rgb(data), await rgb(card))
  await assert.rejects(pack(data), /already packed/)
})
