import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { prepare, preview } from '../encode.js'

const path = (name) => 'docs/images/' + name
const portrait = path('obama.jpg')

test('face takes priority and each preview is a complete WebP under its cap', async () => {
  const encode = await prepare(portrait)
  for (const bytes of [512, 1024, 4096, 65536]) {
    const result = await encode(bytes)
    assert.equal(result.focus.method, 'face')
    assert.ok(Math.abs(result.focus.x - 0.5) < 0.08 && result.focus.y < 0.4)
    assert.ok(result.data.length <= bytes)
    assert.equal(result.data.length, result.bytes)
    assert.equal((await sharp(result.data).metadata()).format, 'webp')
    await sharp(result.data).raw().toBuffer()
  }
  for (const n of [0, 511, 512.5, 65537, NaN])
    await assert.rejects(encode(n), RangeError)
})

test('contrast locates the bridge tower, explicit input overrides detection', async () => {
  const { focus } = await preview(path('golden.jpg'))
  assert.equal(focus.method, 'contrast')
  assert.ok(Math.abs(focus.x - 0.31) < 0.1)
  const manual = { x: 0.7, y: 0.3, width: 0.4, height: 0.3 }
  assert.deepEqual((await preview(portrait, { focus: manual })).focus, {
    ...manual,
    method: 'manual',
  })
  await assert.rejects(
    preview(portrait, { focus: { ...manual, x: -1 } }),
    RangeError,
  )
  assert.equal((await preview(portrait, { focus: null })).focus, null)
})

test('small, grayscale, transparent and rotated inputs work', async () => {
  const image = sharp({
    create: { width: 80, height: 40, channels: 4, background: '#98765477' },
  })
  for (const input of [
    await image.clone().png().toBuffer(),
    await image.clone().greyscale().jpeg().toBuffer(),
    await sharp({
      create: { width: 1, height: 1, channels: 3, background: 'black' },
    })
      .png()
      .toBuffer(),
  ]) {
    assert.ok((await preview(input)).bytes <= 1024)
  }
  const rotated = await image
    .clone()
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer()
  assert.equal((await preview(rotated)).height, 80)
})

test('every comparison uses the exact JPEG prefix and counts both WebPs', async () => {
  const photos = JSON.parse(
    (await readFile('docs/sizes.js', 'utf8')).split(' = ')[1],
  )
  for (const [name, { full, sizes }] of Object.entries(photos)) {
    const original = await readFile(path(name + '.jpg'))
    assert.equal(original.length, full)
    assert.equal((await sharp(original).metadata()).isProgressive, true)
    for (const { cap, focused, uniform } of sizes) {
      const base = path(name + '-' + cap)
      assert.ok(focused <= cap && uniform <= cap)
      assert.deepEqual(
        await readFile(base + '.jpg'),
        original.subarray(0, focused),
      )
      assert.equal((await readFile(base + '.webp')).length, focused)
      assert.equal((await readFile(base + '-uniform.webp')).length, uniform)
    }
  }
})

test('thumbnail mode produces the same capped, standalone WebP as the control', async (t) => {
  const { execFile } = await import('node:child_process')
  const { promisify } = await import('node:util')
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const dir = await mkdtemp(join(tmpdir(), 'firstglimpse-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'tiny.webp')
  const input = path('golden.jpg')
  await promisify(execFile)(process.execPath, [
    'cli.js',
    '--thumbnail',
    input,
    file,
  ])
  const bytes = await readFile(file)
  assert.ok(bytes.length <= 4096)
  assert.deepEqual(
    bytes,
    (await preview(input, { bytes: 4096, focus: null })).data,
  )
})
