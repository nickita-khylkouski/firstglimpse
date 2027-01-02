import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { pack } from '../pack.js'
import { avifHeader, applyLuma } from '../stream.js'

test('the first 4096 bytes contain a preview and seamless AV1 detail segment', async () => {
  const original = await readFile('docs/images/golden.jpg')
  const { data, first, steps, offsets } = await pack(original, {
    details: 'bands',
    bytes: 4096,
  })
  assert.equal(data.subarray(6, 10).toString(), 'FG05')
  assert.equal(data[10] & 7, offsets.length)
  assert.ok(Boolean(data[10] & 8))
  assert.equal(first, data.readUInt16BE(4) + 4)
  assert.ok(first <= 1024)
  const seed = data.subarray(11 + 4 * offsets.length, first)
  const seedAvif = Buffer.concat([
    avifHeader(seed.readUInt16BE(0), seed.readUInt16BE(2), seed.length - 4),
    seed.subarray(4),
  ])
  await sharp(seedAvif).raw().toBuffer()
  assert.equal(steps.length, 1)
  const end = steps[0]
  assert.equal(data.readUInt16BE(first), 0xffef)
  assert.equal(end - first, data.readUInt16BE(first + 2) + 2)
  assert.ok(end <= 4096)
  const width = data.readUInt16BE(first + 4)
  const height = data.readUInt16BE(first + 6)
  assert.equal(width, 320)
  assert.equal(height, 256)
  const payload = data.subarray(first + 8, end)
  const avif = Buffer.concat([avifHeader(width, height, payload.length), payload])
  const { info } = await sharp(avif)
    .raw()
    .toBuffer({ resolveWithObject: true })
  assert.deepEqual([info.width, info.height], [width, height])
  assert.deepEqual(data.subarray(end), original.subarray(2))
  for (const n of offsets) assert.equal(data[n], 255)
  await assert.rejects(pack(data), /already packed/)
  await assert.rejects(
    pack(original, { details: 'bands', bytes: 2048 }),
    /fixed 4 KiB/,
  )
})
test('monochrome bands preserve color differences and alpha with bounded channels', () => {
  const color = new Uint8Array([30, 40, 50, 255, 100, 180, 200, 255])
  const output = new Uint8Array([80, 80, 80, 255, 255, 255, 255, 255])
  applyLuma(color, output, 4)
  assert.deepEqual([...output], [72, 82, 92, 255, 197, 255, 255, 255])
})

test('a narrow panorama keeps a single preview and valid final pixels', async () => {
  const source = await sharp('docs/images/golden.jpg')
    .extract({ left: 0, top: 350, width: 960, height: 100 })
    .jpeg({ progressive: true })
    .toBuffer()
  const result = await pack(source, { details: 'bands' })
  assert.ok(result.first <= 1024)
  assert.equal(result.steps.length, 0)
  assert.deepEqual(
    await sharp(result.data).raw().toBuffer(),
    await sharp(source).raw().toBuffer(),
  )
})
