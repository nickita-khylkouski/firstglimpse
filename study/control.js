import { encode } from '@jsquash/jxl'
import sharp from 'sharp'
const limit = 4096

// Maximize quality at the comparison size. Only shrink the dimensions
// when even quality 1 fails to fit the cap.
export async function control(source, format, sharpen = false, maxSize = 320) {
  for (const size of [320, 288, 256, 224, 192, 160, 128, 96, 64]) {
    if (size > maxSize) continue
    const { data, info } = await sharp(source)
      .resize(size, size, { fit: 'inside', withoutEnlargement: true })
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true })
    if (sharpen) {
      const soft = await sharp(data, { raw: info }).blur(0.85).raw().toBuffer()
      for (let i = 0; i < data.length; i++)
        data[i] = Math.min(
          255,
          Math.max(0, Math.round(data[i] + 0.4 * (data[i] - soft[i]))),
        )
    }
    const pixels = {
      width: info.width,
      height: info.height,
      data: new Uint8ClampedArray(data),
    }
    let lo = 1,
      hi = 99,
      best
    while (lo <= hi) {
      const quality = (lo + hi) >> 1
      let bytes
      if (format === 'jxl')
        bytes = Buffer.from(await encode(pixels, { quality, effort: 5 }))
      else {
        const input = sharp(data, { raw: info }).removeAlpha()
        if (format === 'jpeg')
          bytes = await input.jpeg({ quality, mozjpeg: true }).toBuffer()
        if (format === 'avif')
          bytes = await input
            .avif({ quality, effort: 7, chromaSubsampling: '4:2:0' })
            .toBuffer()
        if (format === 'webp')
          bytes = await input.webp({ quality, effort: 5 }).toBuffer()
      }
      if (bytes.length <= limit) {
        best = bytes
        lo = quality + 1
      } else hi = quality - 1
    }
    if (best) return best
  }
  throw Error('Cannot fit ' + format)
}
