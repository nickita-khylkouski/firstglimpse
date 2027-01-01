import sharp from 'sharp'
import { similarity } from './score.js'
import { blend } from './stream.js'

function luma(rgba) {
  const pixels = Buffer.alloc(rgba.length / 4)
  for (let i = 0; i < pixels.length; i++) {
    const j = 4 * i
    pixels[i] = Math.round(
      0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2],
    )
  }
  return pixels
}

async function candidate(source, left, top, width, height, budget, size) {
  const crop = source
    .clone()
    .extract({ left, top, width, height })
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
  let lo = 3,
    hi = 95,
    best
  while (lo <= hi) {
    const quality = (lo + hi) >> 1
    const data = await crop.clone().webp({ quality }).toBuffer()
    if (data.length <= budget) {
      best = data
      lo = quality + 1
    } else hi = quality - 1
  }
  if (!best) return
  const pixels = await sharp(best)
    .resize(width, height, { fit: 'fill', kernel: 'linear' })
    .ensureAlpha()
    .raw()
    .toBuffer()
  return { left, top, width, height, data: best, pixels }
}

// Each additional APP15 is independently usable. Choose the next one by
// measuring its decoded contribution over the current composite, including
// any overlap with earlier updates.
export async function refine(photo, preview, firstScan) {
  // Three patches plus their 20 + 16 + 16 byte headers must fit between
  // the 1 KiB preview and 3 KiB. WebP payloads have even lengths.
  const budget = Math.min(664, Math.floor(photo.length * 0.01))
  if (budget < 160) return []
  const { data, info: raw } = await sharp(photo)
    .rotate()
    .toColourspace('srgb')
    .resize(320, 320, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width, height } = raw
  if (Math.min(width, height) < 64) return []
  const source = sharp(data, { raw })
  const truth = luma(data)
  const measure = (pixels) => {
    const gray = luma(pixels)
    const scores = similarity(truth, gray, width, preview.focus)
    scores.center = similarity(truth, gray, width, {
      x: 0.5,
      y: 0.5,
      width: 0.8,
      height: 0.8,
    }).subject
    return scores
  }
  let current = await sharp(preview.data)
    .resize(width, height, { fit: 'fill', kernel: 'linear' })
    .ensureAlpha()
    .raw()
    .toBuffer()
  const options = []
  for (const [scale, size, grid, aspect = scale] of [
    [0.34, 110, 5],
    [0.4, 80, 3],
    [0.27, 88, 4],
    [0.46, 136, 4],
    [0.56, 84, 2],
    [0.56, 104, 2],
    [0.56, 132, 2],
    [0.56, 164, 2],
    [0.65, 108, 3],
    [0.6, 136, 4, 0.25],
    [0.25, 110, 4, 0.6],
    [0.8, 164, 3, 0.25],
    [0.37, 92, 4, 0.54],
  ]) {
    const w = Math.round(width * scale),
      h = Math.round(height * aspect)
    for (let j = 0; j < grid; j++)
      for (let i = 0; i < grid; i++) {
        const x = Math.round((i * (width - w)) / (grid - 1)),
          y = Math.round((j * (height - h)) / (grid - 1))
        const patch = await candidate(source, x, y, w, h, budget, size)
        if (patch) options.push(patch)
      }
  }
  const steps = []
  let score = measure(current)
  for (let i = 0; i < 4; i++) {
    let best,
      high = 0
    for (const patch of options) {
      const pixels = Buffer.from(current)
      blend(
        pixels,
        width,
        patch.pixels,
        patch.width,
        patch.height,
        patch.left,
        patch.top,
      )
      const next = measure(pixels)
      const gain = next.whole - score.whole
      const value =
        gain +
        0.16 * (next.subject - score.subject) +
        0.18 * (next.center - score.center)
      if (gain > 0.002 && value > high) {
        high = value
        best = { pixels, patch, next }
      }
    }
    if (!best) break
    current = best.pixels
    score = best.next
    const { patch } = best
    options.splice(options.indexOf(patch), 1)
    const header = Buffer.alloc(i === 0 ? 20 : 16)
    if (!i) (await safeRows(photo, firstScan)).copy(header, 16)
    const fields = [
      0xffef,
      patch.data.length + header.length - 2,
      width,
      height,
      patch.left,
      patch.top,
      patch.width,
      patch.height,
    ]
    fields.forEach((n, j) => header.writeUInt16BE(n, j * 2))
    steps.push(Buffer.concat([header, patch.data]))
  }
  return steps
}

// A premature EOI may produce gray padding. Keep only the leading rows that
// match the complete first scan and leave a further margin for decoder variation.
// The four checkpoints cost one byte each. Skip rotated or oversized sources.
export async function safeRows(photo, firstScan) {
  const rows = Buffer.alloc(4)
  const meta = await sharp(photo).metadata()
  if ((meta.orientation ?? 1) !== 1 || meta.width * meta.height > 12000000)
    return rows
  const prefix = (n) =>
    sharp(Buffer.concat([photo.subarray(0, n), Buffer.from([255, 217])]), {
      failOn: 'none',
    })
      .resize(320, 320, { fit: 'inside' })
      .raw()
      .toBuffer({ resolveWithObject: true })
  const { data, info } = await prefix(firstScan)
  const stride = info.width * info.channels
  let last = 0
  for (let i = 0; i < 4; i++) {
    const n = 2 + Math.floor(((firstScan - 2) * (i + 1)) / 5)
    const partial = await prefix(n).catch(() => null)
    if (!partial) continue
    let j = 0
    while (j < data.length && data[j] === partial.data[j]) j++
    const safe = Math.floor(
      255 * (Math.floor(j / stride) / info.height - 32 / meta.height),
    )
    if (safe > last + 12) rows[i] = last = safe
  }
  return rows
}
