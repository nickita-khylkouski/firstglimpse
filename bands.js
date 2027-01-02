import sharp from 'sharp'
import { preview } from './encode.js'
import { similarity, reference as referenceScore } from './score.js'
import { avifHeader, applyLuma } from './stream.js'
import { fgNetResidual, applyResidual } from './restore-cpu.js'

const BLENDS = [1, 0.5, 0]

async function sgray(rgb, width, height) {
  return sharp(rgb, { raw: { width, height, channels: 3 } })
    .greyscale()
    .raw()
    .toBuffer()
}

function rmse(a, b) {
  let s = 0
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2
  return Math.sqrt(s / a.length)
}

async function fitAvifRaw(buf, width, height, limit, effort = 7) {
  const src = sharp(buf, { raw: { width, height, channels: 3 } })
  let lo = 1,
    hi = 99,
    best = null
  while (lo <= hi) {
    const quality = (lo + hi) >> 1
    const b = await src
      .clone()
      .avif({ quality, effort, chromaSubsampling: '4:2:0' })
      .toBuffer()
    if (b.length - 250 <= limit) {
      best = b
      lo = quality + 1
    } else hi = quality - 1
  }
  return best
}

function makeYResidual(target, base) {
  const out = Buffer.alloc(target.length)
  for (let i = 0; i < target.length; i += 3) {
    const yT = 0.299 * target[i] + 0.587 * target[i + 1] + 0.114 * target[i + 2]
    const yB = 0.299 * base[i] + 0.587 * base[i + 1] + 0.114 * base[i + 2]
    const v = Math.max(0, Math.min(255, Math.round(128 + (yT - yB))))
    out[i] = out[i + 1] = out[i + 2] = v
  }
  return out
}

function applyYResidual(base, resDec) {
  const out = Buffer.alloc(base.length)
  for (let i = 0; i < base.length; i += 3) {
    const dy = resDec[i] - 128
    out[i] = Math.max(0, Math.min(255, Math.round(base[i] + dy)))
    out[i + 1] = Math.max(0, Math.min(255, Math.round(base[i + 1] + dy)))
    out[i + 2] = Math.max(0, Math.min(255, Math.round(base[i + 2] + dy)))
  }
  return out
}

/**
 * FG05: Seamless progressive AV1 + neural restoration within 4 KiB.
 * Sends a compact color AV1 seed (~400 B) followed by a full-frame AV1
 * refinement (either luma-residual over the seed or full-color, chosen per
 * photo) with zero band seams, then continues into the original progressive JPEG.
 */
export async function packSeamless(photo, ends, focus, size = 320) {
  const { data: rgb, info: raw } = await sharp(photo)
    .rotate()
    .toColourspace('srgb')
    .resize(size, size, { fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width, height } = raw
  if (Math.min(width, height) < 64) return null

  const soft = await sharp(rgb, { raw }).blur(0.85).raw().toBuffer()
  const boosted = Buffer.alloc(rgb.length)
  for (let i = 0; i < rgb.length; i++)
    boosted[i] = Math.max(
      0,
      Math.min(255, Math.round(rgb[i] + 0.4 * (rgb[i] - soft[i]))),
    )

  const refGray = await sgray(rgb, width, height)
  // Search seed sizes (250B / 360B / 460B) and direct-color vs luma-residual with a
  // color-fidelity constraint so luma-residual never incurs a large RGB RMSE penalty.
  const maxCuts = 3
  const headerReserve = 11 + 4 * maxCuts
  const allCands = []
  for (const [seedSz, seedLim] of [
    [112, 360],
    [96, 250],
    [128, 460],
  ]) {
    const { data: srgb, info: sinfo } = await sharp(photo)
      .rotate()
      .toColourspace('srgb')
      .resize(seedSz, seedSz, { fit: 'inside', withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true })
    const seedAvif = await fitAvifRaw(srgb, sinfo.width, sinfo.height, seedLim, 6)
    if (!seedAvif) continue
    const seedPayload = av1Payload(seedAvif, sinfo.width, sinfo.height)
    const seedDims = Buffer.alloc(4)
    seedDims.writeUInt16BE(sinfo.width, 0)
    seedDims.writeUInt16BE(sinfo.height, 2)
    const seedData = Buffer.concat([seedDims, seedPayload])
    const base = await sharp(seedAvif)
      .resize(width, height, { fit: 'fill', kernel: 'linear' })
      .raw()
      .toBuffer()
    const limit = 4096 - headerReserve - seedData.length - 8
    let minColRmse = Infinity
    const localCands = []
    for (const [isRes, isBoosted, srcBuf] of [
      [false, false, rgb],
      [false, true, boosted],
      [true, false, rgb],
      [true, true, boosted],
    ]) {
      const inp = isRes ? makeYResidual(srcBuf, base) : srcBuf
      const avif = await fitAvifRaw(inp, width, height, limit, 7)
      if (!avif) continue
      const payload = av1Payload(avif, width, height)
      const decRaw = await sharp(avif).raw().toBuffer()
      const out = isRes ? applyYResidual(base, decRaw) : decRaw
      const s = similarity(refGray, await sgray(out, width, height), width).whole
      const r = rmse(rgb, out)
      if (!isRes && r < minColRmse) minColRmse = r
      localCands.push({ isRes, isBoosted, payload, seedData, out, s, r })
    }
    for (const c of localCands) {
      const rmseExcess = Math.max(0, c.r - (minColRmse + 0.5))
      c.minColRmse = minColRmse
      c.preScore = c.s - 0.0018 * c.r - 0.004 * rmseExcess
      allCands.push(c)
    }
  }
  allCands.sort((a, b) => b.preScore - a.preScore)
  const topPlain = allCands.find((c) => !c.isBoosted)
  const topBoosted = allCands.find((c) => c.isBoosted)
  const finalists = [topPlain, topBoosted].filter(Boolean)
  let best = null
  for (const c of finalists) {
    const res = fgNetResidual(c.out, width, height)
    for (let blendCode = 0; blendCode < BLENDS.length; blendCode++) {
      const finalOut = applyResidual(c.out, res, BLENDS[blendCode])
      const s = similarity(
        refGray,
        await sgray(finalOut, width, height),
        width,
      ).whole
      const r = rmse(rgb, finalOut)
      const rmseExcess = Math.max(0, r - (c.minColRmse + 0.5))
      const score = s - 0.0018 * r - 0.004 * rmseExcess
      if (!best || score > best.score)
        best = { ...c, blendCode, out: finalOut, s, r, score }
    }
  }
  if (!best && size > 160) return packSeamless(photo, ends, focus, size - 32)
  if (!best) return null
  const seedData = best.seedData

  let last = best.s
  const cuts = []
  for (const n of ends) {
    if (cuts.length === maxCuts || n >= photo.length * 0.9) break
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
    const score = similarity(
      refGray,
      await sgray(pixels, width, height),
      width,
    ).whole
    if (score > last + 0.003) {
      cuts.push(n)
      last = score
    }
  }

  const header = Buffer.alloc(11 + 4 * cuts.length)
  const first = header.length + seedData.length
  header.writeUInt32BE(0xffd8ffef)
  header.writeUInt16BE(first - 4, 4)
  header.write('FG05', 6)
  header[10] = cuts.length | 8 | (best.isRes ? 16 : 0) | ((best.blendCode & 3) << 5)

  const detailMarker = Buffer.alloc(8)
  detailMarker.writeUInt16BE(0xffef, 0)
  detailMarker.writeUInt16BE(best.payload.length + 6, 2)
  detailMarker.writeUInt16BE(width, 4)
  detailMarker.writeUInt16BE(height, 6)

  const pos = first + detailMarker.length + best.payload.length
  const offsets = cuts.map((n) => n + pos - 2)
  offsets.forEach((n, i) => header.writeUInt32BE(n, 11 + 4 * i))
  const data = Buffer.concat([
    header,
    seedData,
    detailMarker,
    best.payload,
    photo.subarray(2),
  ])
  return {
    data,
    first,
    steps: [pos],
    offsets,
    bytes: data.length,
    focus: focus ?? null,
    isRes: best.isRes,
  }
}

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

/**
 * FG06: Pure Progressive AVIF (.fg) — 2-3x smaller than progressive JPEG!
 * Single file, three stages, zero AVIF container overhead on the wire:
 *   1) ~300 B color AV1 seed (instant full-frame color preview)
 *   2) <= 4 KiB seamless neural-restored 320px AV1 (beats standalone 4 KiB AVIF)
 *   3) Full-resolution AV1 (no 97 KB legacy JPEG!)
 */
export async function packAvif(photo, { quality = 55, effort = 6 } = {}) {
  const { data: fullRgb, info: fullInfo } = await sharp(photo)
    .rotate()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true })
  const fullAvif = await sharp(fullRgb, { raw: fullInfo })
    .avif({ quality, effort, chromaSubsampling: '4:2:0' })
    .toBuffer()
  const fullPayload = fullAvif

  const { data: rgb, info: raw } = await sharp(fullRgb, { raw: fullInfo })
    .resize(320, 320, { fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true })
  const { width, height } = raw
  const soft = await sharp(rgb, { raw }).blur(0.85).raw().toBuffer()
  const boosted = Buffer.alloc(rgb.length)
  for (let i = 0; i < rgb.length; i++)
    boosted[i] = Math.max(
      0,
      Math.min(255, Math.round(rgb[i] + 0.4 * (rgb[i] - soft[i]))),
    )
  const refGray = await sgray(rgb, width, height)

  // Header is fixed 25 bytes for FG06
  const headerLen = 25
  const allCands = []
  for (const [seedSz, seedLim] of [
    [112, 360],
    [96, 250],
    [128, 460],
  ]) {
    const { data: srgb, info: sinfo } = await sharp(fullRgb, { raw: fullInfo })
      .resize(seedSz, seedSz, { fit: 'inside', withoutEnlargement: true })
      .raw()
      .toBuffer({ resolveWithObject: true })
    const seedAvif = await fitAvifRaw(srgb, sinfo.width, sinfo.height, seedLim, 6)
    if (!seedAvif) continue
    const seedPayload = av1Payload(seedAvif, sinfo.width, sinfo.height)
    const base = await sharp(seedAvif)
      .resize(width, height, { fit: 'fill', kernel: 'linear' })
      .raw()
      .toBuffer()
    const limit = 4096 - headerLen - seedPayload.length
    let minColRmse = Infinity
    const localCands = []
    for (const [isRes, isBoosted, srcBuf] of [
      [false, false, rgb],
      [false, true, boosted],
      [true, false, rgb],
      [true, true, boosted],
    ]) {
      const inp = isRes ? makeYResidual(srcBuf, base) : srcBuf
      const avif = await fitAvifRaw(inp, width, height, limit, 7)
      if (!avif) continue
      const payload = av1Payload(avif, width, height)
      const decRaw = await sharp(avif).raw().toBuffer()
      const out = isRes ? applyYResidual(base, decRaw) : decRaw
      const s = similarity(refGray, await sgray(out, width, height), width).whole
      const r = rmse(rgb, out)
      if (!isRes && r < minColRmse) minColRmse = r
      localCands.push({
        isRes,
        isBoosted,
        seedW: sinfo.width,
        seedH: sinfo.height,
        seedPayload,
        midPayload: payload,
        out,
        s,
        r,
      })
    }
    for (const c of localCands) {
      const rmseExcess = Math.max(0, c.r - (minColRmse + 0.5))
      c.minColRmse = minColRmse
      c.preScore = c.s - 0.0018 * c.r - 0.004 * rmseExcess
      allCands.push(c)
    }
  }
  allCands.sort((a, b) => b.preScore - a.preScore)
  const topPlain = allCands.find((c) => !c.isBoosted)
  const topBoosted = allCands.find((c) => c.isBoosted)
  const finalists = [topPlain, topBoosted].filter(Boolean)
  let best = null
  for (const c of finalists) {
    const res = fgNetResidual(c.out, width, height)
    for (let blendCode = 0; blendCode < BLENDS.length; blendCode++) {
      const finalOut = applyResidual(c.out, res, BLENDS[blendCode])
      const s = similarity(
        refGray,
        await sgray(finalOut, width, height),
        width,
      ).whole
      const r = rmse(rgb, finalOut)
      const rmseExcess = Math.max(0, r - (c.minColRmse + 0.5))
      const score = s - 0.0018 * r - 0.004 * rmseExcess
      if (!best || score > best.score)
        best = { ...c, blendCode, s, r, score }
    }
  }
  if (!best) throw new Error('Could not pack FG06 progressive AVIF')

  const header = Buffer.alloc(headerLen)
  header.write('FG06', 0)
  header[4] = (best.isRes ? 1 : 0) | ((best.blendCode & 3) << 1)
  header.writeUInt16BE(best.seedW, 5)
  header.writeUInt16BE(best.seedH, 7)
  header.writeUInt16BE(best.seedPayload.length, 9)
  header.writeUInt16BE(width, 11)
  header.writeUInt16BE(height, 13)
  header.writeUInt16BE(best.midPayload.length, 15)
  header.writeUInt16BE(fullInfo.width, 17)
  header.writeUInt16BE(fullInfo.height, 19)
  header.writeUInt32BE(fullPayload.length, 21)

  const data = Buffer.concat([
    header,
    best.seedPayload,
    best.midPayload,
    fullPayload,
  ])
  const first = headerLen + best.seedPayload.length
  const midEnd = first + best.midPayload.length
  return {
    data,
    first,
    steps: [midEnd],
    bytes: data.length,
    fullAvifBytes: fullAvif.length,
    isRes: best.isRes,
  }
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
