import { Worker } from 'node:worker_threads'
import sharp from 'sharp'
import { reference } from './score.js'

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))

function detect(workerData) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./detector.js', import.meta.url), {
      workerData,
      execArgv: [],
    })
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', (code) => {
      if (code) reject(new Error('Detector exited with code ' + code))
    })
  })
}

// Find a compact cluster of detail and color contrast. Blur the response to
// reward coherent regions over individual high-contrast pixels.
async function saliency(input, width, height) {
  const raw = { width, height, channels: 4 }
  const unit = Math.min(width, height)
  const center = await sharp(input, { raw })
    .blur(Math.max(1, unit / 55))
    .raw()
    .toBuffer()
  const surround = await sharp(input, { raw })
    .blur(Math.max(1, unit / 8))
    .raw()
    .toBuffer()
  const map = Buffer.alloc(width * height)
  for (let i = 0; i < map.length; ++i) {
    let energy = 0
    for (let c = 0; c < 3; ++c) {
      const j = i * 4 + c
      energy += (center[j] - surround[j]) ** 2
    }
    map[i] = Math.min(255, Math.round(Math.sqrt(energy)))
  }
  const scores = await sharp(map, { raw: { width, height, channels: 1 } })
    .blur(Math.max(1, unit / 11))
    .greyscale()
    .raw()
    .toBuffer()
  let best = 0,
    x = 0.5,
    y = 0.5
  for (let i = 0; i < scores.length; ++i) {
    const u = ((i % width) + 0.5) / width,
      v = (Math.floor(i / width) + 0.5) / height
    const score =
      scores[i] * Math.exp(-2 * (u - 0.5) ** 2 - 4 * (v - 0.38) ** 2)
    if (score > best) {
      best = score
      x = u
      y = v
    }
  }
  return {
    x,
    y,
    width: (0.5 * unit) / width,
    height: (0.56 * unit) / height,
    method: 'contrast',
  }
}

async function locate(source) {
  const {
    data,
    info: { width, height },
  } = await source
    .clone()
    .resize(360, 360, { fit: 'inside' })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const face = await detect({ data, width, height })
  if (!face) return saliency(data, width, height)
  const [row, col, size] = face
  return {
    x: col / width,
    y: row / height,
    width: Math.min(1, (size * 1.18) / width),
    height: Math.min(1, (size * 1.42) / height),
    method: 'face',
  }
}

function manual({ x, y, width, height }) {
  if (
    ![x, y, width, height].every(
      (n) => Number.isFinite(n) && n >= 0 && n <= 1,
    ) ||
    !width ||
    !height
  )
    throw new RangeError(
      'Focus needs normalized center x, y and positive width, height up to 1',
    )
  return { x, y, width, height, method: 'manual' }
}

// Smooth the periphery BEFORE encoding. At larger budgets gradually restore
// context. The WebP bitstream itself contains everything needed to display it.
async function concentrate(data, raw, focus, bytes, radius) {
  const { width, height } = raw
  const strength = Math.min(1, (1024 / bytes) ** 0.85)
  const sigma = Math.max(0.3, Math.min(width, height) * radius * strength)
  const blurred = await sharp(data, { raw }).blur(sigma).raw().toBuffer()
  const spread = 1 + Math.log2(1 / strength) * 0.22
  for (let row = 0; row < height; row++) {
    const dy = ((row + 0.5) / height - focus.y) / focus.height
    for (let col = 0; col < width; col++) {
      const dx = ((col + 0.5) / width - focus.x) / focus.width
      const t = clamp((Math.sqrt(dx * dx + dy * dy) / spread - 0.36) * 3, 0, 1)
      const mix = t * t * (3 - 2 * t)
      const i = 3 * (row * width + col)
      for (let j = i; j < i + 3; j++)
        data[j] += Math.round((blurred[j] - data[j]) * mix)
    }
  }
}

// Compression isn't monotonic. Keep a measured fit, never an estimate.
async function fit(source, longest, focus, bytes, [radius, quality, boost]) {
  let lo = 1,
    hi = Math.min(longest, Math.ceil(11 * Math.sqrt(bytes))),
    best
  while (lo <= hi) {
    const size = Math.floor((lo + hi) / 2)
    const { data, info: raw } = await source
      .clone()
      .resize(size, size, { fit: 'inside' })
      .raw()
      .toBuffer({ resolveWithObject: true })
    if (focus && radius) await concentrate(data, raw, focus, bytes, radius)
    const pipeline = sharp(data, { raw })
    if (boost) pipeline.sharpen(boost)
    const encoded = await pipeline.webp({ quality, effort: 5 }).toBuffer()
    if (encoded.length <= bytes) {
      best = {
        data: encoded,
        width: raw.width,
        height: raw.height,
        bytes: encoded.length,
        focus,
      }
      lo = size + 1
    } else hi = size - 1
  }
  if (!best) throw new Error('Could not fit preview within byte limit')
  return best
}

/** Prepare a photograph once, then encode independent previews at any supported budget. */
export async function prepare(input, { focus = 'auto' } = {}) {
  const { data, info: raw } = await sharp(input)
    .rotate()
    .flatten({ background: 'white' })
    .toColourspace('srgb')
    .resize(1280, 1280, { fit: 'inside', withoutEnlargement: true })
    .raw()
    .toBuffer({ resolveWithObject: true })
  const source = sharp(data, { raw })
  const region =
    focus === 'auto'
      ? await locate(source)
      : focus === null
        ? null
        : manual(focus)
  const longest = Math.max(raw.width, raw.height)
  const measure = await reference(source, region)
  return async function encode(bytes = 1024) {
    if (!Number.isInteger(bytes) || bytes < 512 || bytes > 65536)
      throw new RangeError('Expected an integer byte budget from 512 to 65536')
    // Search a small frontier of softening, quality and sharpening settings.
    // Keep a fixed baseline available for the demo and controlled studies.
    if (!region) return fit(source, longest, null, bytes, [0, 36, false])
    // Try spending the same bytes on a larger, more compressed WebP.
    // Score the decoded result, including the effect of pre-sharpening.
    const mild = { sigma: 0.85, m1: 0.35, m2: 0.8 }
    const strong = { sigma: 1, m1: 1.2, m2: 2 }
    const candidates = [
      [0, 40, false],
      [0, 25, false],
      [0, 10, false],
      [0, 30, mild],
      [0, 18, mild],
      [0, 8, strong],
      [0.008, 36, false],
      [0.008, 20, mild],
    ]
    if (region.method !== 'contrast')
      candidates.push([0.016, 28, mild], [0.03, 36, false], [0.055, 36, false])
    const importance =
      region.method === 'manual' ? 0.96 : region.method === 'face' ? 0.25 : 0.1
    let best,
      max = -Infinity
    for (const spec of candidates) {
      const result = await fit(source, longest, region, bytes, spec)
      const { whole, subject } = await measure(result.data)
      const score = whole * (1 - importance) + subject * importance
      if (score > max) {
        best = result
        max = score
      }
    }
    return best
  }
}

export async function preview(input, { bytes = 1024, focus } = {}) {
  return (await prepare(input, { focus }))(bytes)
}
