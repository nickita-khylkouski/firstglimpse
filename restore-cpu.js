import { WEIGHTS_B64 } from './restore.js'

let cachedLayers = null

function getLayers() {
  if (cachedLayers) return cachedLayers
  const bin = Buffer.from(WEIGHTS_B64, 'base64')
  const view = new DataView(bin.buffer, bin.byteOffset, bin.byteLength)
  let off = 0
  const shapes = [
    [16, 3],
    [16, 16],
    [16, 16],
    [3, 16],
  ]
  cachedLayers = shapes.map(([outCh, inCh]) => {
    const scales = new Float32Array(outCh)
    for (let i = 0; i < outCh; i++) {
      scales[i] = view.getFloat32(off, true)
      off += 4
    }
    const bias = new Float32Array(outCh)
    for (let i = 0; i < outCh; i++) {
      bias[i] = view.getFloat32(off, true)
      off += 4
    }
    const n = outCh * 9 * inCh
    const w = new Float32Array(n)
    for (let o = 0; o < outCh; o++) {
      const s = scales[o]
      const base = o * 9 * inCh
      for (let j = 0; j < 9 * inCh; j++) {
        w[base + j] = view.getInt8(off + base + j) * s
      }
    }
    off += n
    return { outCh, inCh, w, bias }
  })
  return cachedLayers
}

/**
 * Node-side CPU forward pass of FG-Net (exact match to restore.js WebGL2 shader).
 * Returns the 3-channel float32 residual [0..1 scale] for an RGB Uint8Array so
 * the encoder can score blend ∈ {0.0, 0.5, 1.0} in a single forward pass.
 */
export function fgNetResidual(rgb, width, height) {
  const layers = getLayers()
  const hw = width * height
  const inp = new Float32Array(hw * 3)
  for (let i = 0; i < inp.length; i++) inp[i] = rgb[i] / 255

  const conv = (src, inCh, layer, dil, relu) => {
    const { outCh, w, bias } = layer
    const dst = new Float32Array(hw * outCh)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pIdx = (y * width + x) * outCh
        for (let o = 0; o < outCh; o++) dst[pIdx + o] = bias[o]
      }
    }
    for (let dy = -1; dy <= 1; dy++) {
      const yMin = Math.max(0, -dy * dil)
      const yMax = Math.min(height, height - dy * dil)
      for (let dx = -1; dx <= 1; dx++) {
        const xMin = Math.max(0, -dx * dil)
        const xMax = Math.min(width, width - dx * dil)
        const k = (dy + 1) * 3 + (dx + 1)
        for (let y = yMin; y < yMax; y++) {
          const sy = y + dy * dil
          const dstRow = y * width
          const srcRow = sy * width
          for (let x = xMin; x < xMax; x++) {
            const sBase = (srcRow + x + dx * dil) * inCh
            const dBase = (dstRow + x) * outCh
            for (let o = 0; o < outCh; o++) {
              const wBase = (o * 9 + k) * inCh
              let acc = 0
              for (let i = 0; i < inCh; i++) acc += w[wBase + i] * src[sBase + i]
              dst[dBase + o] += acc
            }
          }
        }
      }
    }
    if (relu) {
      for (let i = 0; i < dst.length; i++) {
        if (dst[i] < 0) dst[i] *= 0.1
      }
    }
    return dst
  }

  let x = conv(inp, 3, layers[0], 1, true)
  x = conv(x, 16, layers[1], 2, true)
  x = conv(x, 16, layers[2], 2, true)
  return conv(x, 16, layers[3], 1, false)
}

export function applyResidual(rgb, res, blend) {
  if (!blend) return rgb
  const out = Buffer.allocUnsafe(rgb.length)
  const scale = blend * 255
  for (let i = 0; i < rgb.length; i++) {
    const v = Math.round(rgb[i] + res[i] * scale)
    out[i] = v < 0 ? 0 : v > 255 ? 255 : v
  }
  return out
}
