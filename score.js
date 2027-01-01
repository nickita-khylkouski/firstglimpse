// Local luminance SSIM. Use a fixed display size across candidates, not their
// encoded dimensions. Blend whole-frame and subject scores so an isolated
// patch on a featureless background cannot win on subject sharpness alone.
import sharp from 'sharp'

export async function reference(source, focus) {
  const { data, info } = await source
    .clone()
    .resize(320, 320, { fit: 'inside' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return async (encoded) => {
    const pixels = await sharp(encoded)
      .resize(info.width, info.height, { fit: 'fill', kernel: 'linear' })
      .greyscale()
      .raw()
      .toBuffer()
    return similarity(data, pixels, info.width, focus)
  }
}

export function similarity(a, b, width, focus) {
  const height = a.length / width
  let total = 0,
    area = 0,
    local = 0,
    weight = 0
  for (let y = 0; y < height; y += 8)
    for (let x = 0; x < width; x += 8) {
      const nx = Math.min(width - x, 8),
        ny = Math.min(height - y, 8),
        n = nx * ny
      let A = 0,
        B = 0,
        AA = 0,
        BB = 0,
        AB = 0
      for (let i = y; i < y + ny; i++)
        for (let j = i * width + x; j < i * width + x + nx; j++) {
          const p = a[j],
            q = b[j]
          A += p
          B += q
          AA += p * p
          BB += q * q
          AB += p * q
        }
      A /= n
      B /= n
      AA = AA / n - A * A
      BB = BB / n - B * B
      AB = AB / n - A * B
      const value =
        ((2 * A * B + 6.5025) * (2 * AB + 58.5225)) /
        ((A * A + B * B + 6.5025) * (AA + BB + 58.5225))
      total += n * value
      area += n
      if (focus) {
        const dx = ((x + nx / 2) / width - focus.x) / focus.width
        const dy = ((y + ny / 2) / height - focus.y) / focus.height
        const w = n * Math.exp(-7 * (dx * dx + dy * dy))
        local += value * w
        weight += w
      }
    }
  return {
    ...(focus ? { weight } : {}),
    whole: total / area,
    subject: weight ? local / weight : total / area,
  }
}
