import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { chromium } from 'playwright'
import { similarity } from '../score.js'
// A hard horizontal edge can affect very few SSIM windows. Measure how
// much larger the RGB jump at each join is than the two adjacent jumps.
function seamError({ data, info }, joins) {
  const stride = 3 * info.width
  function jump(y) {
    let total = 0
    for (let j = y * stride; j < (y + 1) * stride; j++)
      total += Math.abs(data[j] - data[j - stride])
    return total / stride
  }
  return (
    joins.reduce(
      (total, y) => total + jump(y) - (jump(y - 1) + jump(y + 1)) / 2,
      0,
    ) / joins.length
  )
}

const dir = process.argv[2]
const files = JSON.parse(await readFile(join(dir, 'set.json')))
assert.equal(new Set(files).size, files.length)
const variants = [
  'base.jpg',
  'q36.webp',
  'control.webp',
  'control.avif',
  'control.jpeg',
  'decoded.png',
  'sharp.webp',
  'sharp.avif',
  'sharp.jpeg',
  'sharp.png',
  '256.webp',
  '224.webp',
  'packed.jpg',
]
const labels = [
  'source',
  'webp36',
  'webp',
  'avif',
  'mozjpeg',
  'jxl',
  'webp_sharp',
  'avif_sharp',
  'mozjpeg_sharp',
  'jxl_sharp',
  'webp256',
  'webp224',
  'stream',
]
const streamIndex = variants.length - 1
const rows = []
const browser = await chromium.launch({ channel: 'chrome' })
try {
  const page = await browser.newPage()
  await page.route('https://study.test/', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<body></body>' }),
  )
  await page.goto('https://study.test/')
  await page.evaluate(
    async (code) => {
      const { stream, release } = await import(
        URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
      )
      window.measure = async ({ images, width, height, steps }) => {
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        const snapshot = async (img) => {
          await img.decode()
          ctx.drawImage(img, 0, 0, width, height)
          return canvas.toDataURL().split(',')[1]
        }
        const packed = images.pop()
        const data = Uint8Array.from(atob(packed), (c) => c.charCodeAt(0))
        let controller
        window.fetch = async () =>
          new Response(
            new ReadableStream({
              start(c) {
                controller = c
              },
            }),
          )
        const img = document.createElement('img')
        document.body.append(img)
        let next
        const done = stream(img, 'photo', { onFrame: (frame) => next(frame) })
        const feed = async (from, to) => {
          const event = new Promise((resolve) => (next = resolve))
          controller.enqueue(data.slice(from, to))
          if (to === data.length) controller.close()
          let timeout
          const wait = new Promise((_, reject) => {
            timeout = setTimeout(
              () => reject(Error('Missing frame at ' + to)),
              5000,
            )
          })
          const frame = await Promise.race([event, wait])
          clearTimeout(timeout)
          if (frame.bytes !== to)
            throw Error('Wrong frame ' + frame.bytes + ' expected ' + to)
          return frame
        }
        let prev = 0,
          index = 0
        const budgets = []
        for (const cap of [1024, 2048, 3072, 4096]) {
          while (index < steps.length && steps[index] <= cap) {
            const end = steps[index++]
            await feed(prev, end)
            prev = end
          }
          budgets.push(await snapshot(img))
        }
        next = () => {}
        controller.enqueue(data.slice(prev))
        controller.close()
        await done
        const final = await snapshot(img)
        release(img)
        img.remove()
        const controls = []
        for (const src of images) {
          const image = new Image()
          image.src = src
          controls.push(await snapshot(image))
        }
        return [...controls, ...budgets.reverse(), final]
      }
    },
    await readFile('stream.js', 'utf8'),
  )
  for (const name of files) {
    const folder = join(dir, name)
    const buffers = await Promise.all(
      variants.map((file) => readFile(join(folder, file))),
    )
    const lengths = buffers.map((b) => b.length)
    lengths[5] = (await readFile(join(folder, 'control.jxl'))).length
    lengths[9] = (await readFile(join(folder, 'sharp.jxl'))).length
    const { width, height } = await sharp(buffers[0]).metadata()
    const packed = buffers.at(-1)
    assert.equal(packed.subarray(6, 10).toString(), 'FG04')
    const steps = [packed.readUInt16BE(4) + 4]
    for (let i = 0; i < 4; i++)
      steps.push(steps[i] + 2 + packed.readUInt16BE(steps[i] + 2))
    const full = packed.length
    lengths[streamIndex] = steps.at(-1)
    assert.ok(lengths.slice(1).every((n) => n <= 4096))
    assert.ok(steps[0] <= 1024)
    assert.deepEqual(
      await sharp(packed).raw().toBuffer(),
      await sharp(buffers[0]).raw().toBuffer(),
    )
    const images = buffers.map(
      (b, i) =>
        (i === streamIndex
          ? ''
          : 'data:image/' +
            [
              'jpeg',
              'webp',
              'webp',
              'avif',
              'jpeg',
              'png',
              'webp',
              'avif',
              'jpeg',
              'png',
              'webp',
              'webp',
            ][i] +
            ';base64,') + b.toString('base64'),
    )
    const frames = await page.evaluate((o) => window.measure(o), {
      images,
      width,
      height,
      steps,
    })
    const pixels = await Promise.all(
      frames.map((src) =>
        sharp(Buffer.from(src, 'base64'))
          .resize(320, 320, { fit: 'inside' })
          .removeAlpha()
          .raw()
          .toBuffer({ resolveWithObject: true }),
      ),
    )
    const final = pixels.pop()
    assert.deepEqual(final.data, pixels[0].data)
    const grays = await Promise.all(
      pixels.map(({ data, info }) =>
        sharp(data, {
          raw: { width: info.width, height: info.height, channels: 3 },
        })
          .greyscale()
          .raw()
          .toBuffer(),
      ),
    )
    const scores = grays.map(
      (g) => similarity(grays[0], g, pixels[0].info.width).whole,
    )
    const rgb = pixels.map(({ data }) =>
      Math.sqrt(
        data.reduce((sum, v, i) => sum + (v - pixels[0].data[i]) ** 2, 0) /
          data.length,
      ),
    )
    const progress = scores.splice(variants.length).reverse()
    // A second grid straddles horizontal band boundaries.
    const w = pixels[0].info.width
    const shifted = grays
      .slice(0, variants.length)
      .map(
        (g) => similarity(grays[0].subarray(4 * w), g.subarray(4 * w), w).whole,
      )
    rgb.length = variants.length
    const markers = steps.slice(0, 4)
    const seedAV1 = Number(Boolean(packed[10] & 8))
    const mono = markers.reduce((n, m) => n + packed.readUInt16BE(m + 8), 0)
    const joins = markers
      .map((m) =>
        Math.round(
          (packed.readUInt16BE(m + 10) * pixels[0].info.height) /
            packed.readUInt16BE(m + 6),
        ),
      )
      .filter(Boolean)
    assert.equal(joins.length, 3)
    const seams = pixels
      .slice(0, variants.length)
      .map((p) => seamError(p, joins))
    rows.push({
      name,
      full,
      lengths,
      scores,
      rgb,
      shifted,
      steps,
      progress,
      seams,
      mono,
      seedAV1,
    })
    console.log(
      name,
      scores
        .slice(1)
        .map((v) => v.toFixed(4))
        .join(' '),
    )
  }
} finally {
  await browser.close()
}
const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length
for (const [i, label] of labels.entries())
  console.log(
    label,
    ...['lengths', 'scores', 'rgb'].map((key) =>
      mean(rows.map((r) => r[key][i])).toFixed(5),
    ),
    rows.filter((r) => r.scores[streamIndex] > r.scores[i]).length,
  )
console.log('complete', mean(rows.map((r) => r.full)))
await writeFile(join(dir, 'results.json'), JSON.stringify(rows))

const headings = [
  'file',
  'packed_bytes',
  ...labels.map((k) => k + '_bytes'),
  ...labels.map((k) => k + '_ssim'),
  ...labels.map((k) => k + '_rmse'),
  ...labels.map((k) => k + '_shifted'),
  'ssim_1k',
  'ssim_2k',
  'ssim_3k',
  'seed',
  'band1',
  'band2',
  'band3',
  'band4',
  'av1_seed',
  'monochrome_bands',
  ...labels.map((k) => k + '_seam'),
]
const csv = rows.map(
  ({
    name,
    full,
    lengths,
    scores,
    rgb,
    shifted,
    steps,
    progress,
    seams,
    mono,
    seedAV1,
  }) => [
    name,
    full,
    ...lengths,
    ...[...scores, ...rgb, ...shifted, ...progress].map((n) => n.toFixed(8)),
    ...steps,
    seedAV1,
    mono,
    ...seams.map((n) => n.toFixed(8)),
  ],
)
await writeFile(
  join(dir, 'formats.csv'),
  [headings, ...csv].map((row) => row.join(',') + '\n').join(''),
)
