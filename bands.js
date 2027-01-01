import sharp from 'sharp'
import { preview } from './encode.js'
import { similarity, reference as referenceScore } from './score.js'
import { avifHeader, applyLuma } from './stream.js'

// FG04 has a small color image and four non-overlapping bands. A band
// can replace all channels or only refine the luminance of the preview.
const luma = (p, i) => 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2]
function gray(rgb) {
  const a = Buffer.alloc(rgb.length / 3)
  for (let j = 0; j < a.length; j++) a[j] = Math.round(luma(rgb, j * 3))
  return a
}

function evaluate(truth, pixels, width, focus) {
  const score = similarity(truth.gray, gray(pixels), width, focus)
  // Penalize color errors too. A luma-only update is useful only if the
  // preview already captured the band's colors.
  let error = 0
  for (let i = 0; i < pixels.length; i++)
    error += (pixels[i] - truth.rgb[i]) ** 2
  return (
    score.whole +
    // Normalize across the full photo. Otherwise a distant band gets
    // the same subject weight as the band containing the face.
    (focus?.method === 'manual' ? 0.5 : 0.06) *
      score.subject *
      (focus && truth.meanWeight
        ? ((score.weight / pixels.length) * 3) / truth.meanWeight
        : 0) -
    (0.00028 * error) / pixels.length
  )
}

function crop(pixels, w, y, h) {
  return pixels.subarray(y * w * 3, (y + h) * w * 3)
}

function av1Payload(bytes, width, height) {
  const prefix = avifHeader(width, height, bytes.length - 250)
  if (!bytes.subarray(0, prefix.length).equals(prefix))
    throw new Error(
      'Unsupported AVIF header. Use the standard pack mode or Sharp 0.35.6.',
    )
  return bytes.subarray(prefix.length)
}

// At tiny budgets the AVIF container alone is a large fraction of the
// image. Reuse the same envelope as the refinements, including its checks.
async function seedImage(photo, focus) {
  const fallback = await preview(photo, { bytes: 768, focus })
  const measure = await referenceScore(sharp(photo).rotate(), fallback.focus)
  const score = async (bytes) => {
    const { whole, subject } = await measure(bytes)
    const bias = focus && typeof focus === 'object' ? 0.75 : 0.1
    return whole * (1 - bias) + subject * bias
  }
  let best = { ...fallback, source: fallback.data, av1: false }
  let high = await score(best.data)
  for (const size of [160, 224]) {
    const { data, info } = await sharp(photo)
      .rotate()
      .toColourspace('srgb')
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true })
    const src = sharp(data, { raw: info })
    let lo = 1,
      hi = 90,
      fit
    while (lo <= hi) {
      const quality = (lo + hi) >> 1
      const b = await src
        .clone()
        .avif({ quality, effort: 6, chromaSubsampling: '4:2:0' })
        .toBuffer()
      if (b.length - 250 + 4 <= 768) {
        fit = b
        lo = quality + 1
      } else hi = quality - 1
    }
    if (!fit) continue
    const value = await score(fit)
    if (value <= high) continue
    const payload = av1Payload(fit, info.width, info.height)
    const dims = Buffer.alloc(4)
    dims.writeUInt16BE(info.width)
    dims.writeUInt16BE(info.height, 2)
    const image = Buffer.concat([dims, payload])
    best = {
      data: image,
      source: fit,
      bytes: image.length,
      focus: fallback.focus,
      av1: true,
    }
    high = value
  }
  return best
}

async function option(band, q, mono) {
  const { width, height, source, base, truth, focus } = band
  const bytes = await source[+mono]
    .clone()
    .avif({ quality: q, effort: 7, chromaSubsampling: '4:2:0' })
    .toBuffer()
  const data = av1Payload(bytes, width, height)
  const decoded = await sharp(bytes).raw().toBuffer()
  if (mono) applyLuma(base, decoded, 3)
  const gain = height * (evaluate(truth, decoded, width, focus) - band.initial)
  return { data, mono, gain, decoded, band }
}

// Keep only the best combination at each cumulative size, then discard
// larger combinations with no gain. Reallocate spare bytes across bands.
function choose(bands, limit) {
  let frontier = [{ bytes: 0, score: 0, items: [] }]
  for (const band of bands) {
    const states = new Map()
    for (const state of frontier)
      for (const item of band.options) {
        const bytes = state.bytes + item.data.length
        const score = state.score + item.gain
        if (bytes <= limit && score > (states.get(bytes)?.score ?? -Infinity))
          states.set(bytes, { bytes, score, items: [...state.items, item] })
      }
    frontier = []
    for (const state of [...states.values()].sort(
      (a, b) => a.bytes - b.bytes,
    )) {
      if (!frontier.length || state.score > frontier.at(-1).score)
        frontier.push(state)
    }
  }
  return frontier.at(-1)?.items
}

export async function packBands(photo, ends, focus, size = 320) {
  const { data: rgb, info: raw } = await sharp(photo)
    .rotate()
    .toColourspace('srgb')
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width, height } = raw
  if (Math.min(width, height) < 64) return null
  const seed = await seedImage(photo, focus)
  const base = await sharp(seed.source)
    .resize(width, height, { fit: 'fill', kernel: 'linear' })
    .raw()
    .toBuffer()
  const soft = await sharp(rgb, { raw }).blur(0.85).raw().toBuffer()
  const boosted = Buffer.alloc(rgb.length)
  for (let i = 0; i < rgb.length; i++)
    boosted[i] = Math.max(
      0,
      Math.min(255, Math.round(rgb[i] + 0.4 * (rgb[i] - soft[i]))),
    )
  const reference = gray(rgb)
  const meanWeight = seed.focus
    ? similarity(reference, reference, width, seed.focus).weight /
      reference.length
    : 0
  const bands = []
  for (let i = 0; i < 4; i++) {
    const y = Math.round((i * height) / 32) * 8
    const h = (i === 3 ? height : Math.round(((i + 1) * height) / 32) * 8) - y
    const raw = { width, height: h, channels: 3 }
    const pixels = crop(boosted, width, y, h)
    const mono = Buffer.from(pixels)
    for (let k = 0; k < mono.length; k += 3)
      mono.fill(Math.round(luma(pixels, k)), k, k + 3)
    const band = {
      width,
      height: h,
      y,
      source: [sharp(pixels, { raw }), sharp(mono, { raw })],
      options: [],
      base: crop(base, width, y, h),
    }
    const region = seed.focus
    if (region)
      band.focus = {
        ...region,
        y: (region.y * height - y) / h,
        height: (region.height * height) / h,
      }
    const part = crop(rgb, width, y, h)
    band.truth = { rgb: part, gray: gray(part), meanWeight }
    band.initial = evaluate(band.truth, band.base, width, band.focus)
    bands.push(band)
  }
  // Reserve the largest index up front. Never borrow space from the JPEG.
  const limit = 4096 - 35 - seed.bytes - 4 * 16
  let lo = 1,
    hi = 95,
    quality = 1
  const tried = new Set()
  async function add(q, mono) {
    if (q < 1 || q > 98 || tried.has(q + ':' + mono)) return
    tried.add(q + ':' + mono)
    const items = await Promise.all(bands.map((b) => option(b, q, mono)))
    for (const item of items) item.band.options.push(item)
    return items.reduce((s, item) => s + item.data.length, 0)
  }
  while (lo <= hi) {
    const q = (lo + hi) >> 1
    if ((await add(q, false)) <= limit) {
      quality = q
      lo = q + 1
    } else hi = q - 1
  }
  for (const delta of [-6, -3, 0, 2, 4, 7, 10]) await add(quality + delta, true)
  for (const delta of [-6, -3, 3, 6]) await add(quality + delta, false)
  const items = choose(bands, limit)
  if (!items && size > 160) return packBands(photo, ends, focus, size - 32)
  if (!items) return null
  const result = Buffer.from(base)
  for (const { decoded, band } of items)
    decoded.copy(result, band.y * width * 3)
  // Do not replace a good preview with a blurrier DC scan.
  let last = similarity(reference, gray(result), width).whole
  const cuts = []
  for (const n of ends) {
    if (cuts.length === 6 || n >= photo.length * 0.9) break
    if (n < (cuts.at(-1) ?? 0) + 1200) continue
    const pixels = await sharp(
      Buffer.concat([photo.subarray(0, n), Buffer.from([255, 217])]),
      { failOn: 'none' },
    )
      .rotate()
      .toColourspace('srgb')
      .resize(width, height, { fit: 'fill' })
      .raw()
      .toBuffer()
    const score = similarity(reference, gray(pixels), width).whole
    if (score > last + 0.003) {
      cuts.push(n)
      last = score
    }
  }
  const header = Buffer.alloc(11 + 4 * cuts.length)
  const first = header.length + seed.bytes
  header.writeUInt32BE(0xffd8ffef)
  header.writeUInt16BE(first - 4, 4)
  header.write('FG04', 6)
  header[10] = 64 + (seed.av1 ? 8 : 0) + cuts.length
  const priority = (item) => {
    const { y, height: h } = item.band
    const f = seed.focus
    const distance = f ? Math.abs((y + h / 2) / height - f.y) : 1
    const weight = f?.method === 'manual' ? 10 : f?.method === 'face' ? 3 : 1
    return (
      (item.gain * (1 + weight * Math.exp(-18 * distance ** 2))) /
      item.data.length
    )
  }
  items.sort((a, b) => priority(b) - priority(a))
  const steps = []
  let pos = first
  const blocks = items.map(({ band, data, mono }) => {
    const marker = Buffer.alloc(16)
    const fields = [
      0xffef,
      data.length + 14,
      width,
      height,
      Number(mono),
      band.y,
      width,
      band.height,
    ]
    fields.forEach((v, j) => marker.writeUInt16BE(v, j * 2))
    pos += 16 + data.length
    steps.push(pos)
    return Buffer.concat([marker, data])
  })
  const offsets = cuts.map((n) => n + pos - 2)
  offsets.forEach((n, i) => header.writeUInt32BE(n, 11 + 4 * i))
  const data = Buffer.concat([header, seed.data, ...blocks, photo.subarray(2)])
  return { data, first, steps, offsets, bytes: data.length, focus: seed.focus }
}
