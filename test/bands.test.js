import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { pack } from '../pack.js'
import { avifHeader, applyLuma } from '../stream.js'

test('the first 4096 bytes contain a preview and four complete disjoint AV1 bands', async () => {
  const original = await readFile('docs/images/golden.jpg')
  const { data, first, steps, offsets } = await pack(original, {
    details: 'bands',
    bytes: 4096,
  })
  assert.equal(data.subarray(6, 10).toString(), 'FG04')
  assert.equal(data[10] & ~8, 64 + offsets.length)
  assert.equal(first, data.readUInt16BE(4) + 4)
  assert.ok(first <= 1024)
  const seed = data.subarray(11 + 4 * offsets.length, first)
  if (data[10] & 8) {
    const avif = Buffer.concat([
      avifHeader(seed.readUInt16BE(0), seed.readUInt16BE(2), seed.length - 4),
      seed.subarray(4),
    ])
    await sharp(avif).raw().toBuffer()
  } else assert.equal((await sharp(seed).metadata()).format, 'webp')
  let pos = first
  const covered = new Set()
  assert.equal(steps.length, 4)
  for (const end of steps) {
    assert.equal(data.readUInt16BE(pos), 0xffef)
    assert.equal(end - pos, data.readUInt16BE(pos + 2) + 2)
    assert.ok(end <= 4096)
    const [width, height, mono, y, w, h] = [4, 6, 8, 10, 12, 14].map((n) =>
      data.readUInt16BE(pos + n),
    )
    assert.equal(width, 320)
    assert.equal(height, 256)
    assert.equal(w, width)
    assert.ok(mono <= 1)
    const payload = data.subarray(pos + 16, end)
    const avif = Buffer.concat([avifHeader(w, h, payload.length), payload])
    const { info } = await sharp(avif)
      .raw()
      .toBuffer({ resolveWithObject: true })
    assert.deepEqual([info.width, info.height], [w, h])
    for (let j = y; j < y + h; j++) {
      assert.ok(j < height && !covered.has(j))
      covered.add(j)
    }
    pos = end
  }
  assert.equal(covered.size, 256)
  assert.deepEqual(data.subarray(pos), original.subarray(2))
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
