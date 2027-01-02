import { packBands, packSeamless, packAvif } from './bands.js'
import { readFile } from 'node:fs/promises'
import { refine, safeRows } from './refine.js'
import { preview } from './encode.js'
import { progressive } from './progressive.js'

// Parse real marker boundaries, skipping APP segments (including thumbnails),
// escaped FF bytes and restart markers. Only the build step parses JPEG data.
export function scanEnds(jpeg) {
  if (jpeg.readUInt16BE(0) !== 0xffd8) throw new TypeError('Expected a JPEG')
  let i = 2,
    components = 0,
    scan = false
  const ends = []
  while (i < jpeg.length) {
    const start = jpeg.indexOf(0xff, i)
    if (start < 0) break
    i = start + 1
    while (jpeg[i] === 0xff) i++
    const code = jpeg[i++]
    if (code === 0 || (code >= 0xd0 && code <= 0xd7)) continue
    if (code === 0xd9) return ends
    if (scan) {
      ends.push(start)
      scan = false
    }
    const len = jpeg.readUInt16BE(i)
    if (len < 2 || i + len > jpeg.length) break
    if (code === 0xc2) components = jpeg[i + 7]
    if (code === 0xda) {
      if (!components || (!ends.length && jpeg[i + 2] !== components))
        throw new TypeError(
          'Expected a progressive JPEG with an interleaved first scan',
        )
      scan = true
    }
    i += len
  }
  throw new TypeError('Incomplete JPEG')
}

// A normal JPEG decoder skips APP15. The stream reader can paint the preview
// and refinements without parsing arbitrary JPEG metadata in the browser.
export async function pack(
  input,
  {
    details = true,
    bytes = details === 'bands' ? 4096 : 1024,
    focus,
    jpegtran,
    format = 'jpeg',
    quality = 55,
  } = {},
) {
  const source = typeof input === 'string' ? await readFile(input) : input
  if (format === 'avif' || format === 'fg06') return packAvif(source, { quality })
  if (
    ['FG01', 'FG02', 'FG03', 'FG04', 'FG05'].includes(
      source.subarray(6, 10).toString(),
    ) &&
    source.readUInt32BE(0) === 0xffd8ffef
  )
    throw new TypeError('This JPEG is already packed')
  const photo = jpegtran ? await progressive(source, { jpegtran }) : source
  const ends = scanEnds(photo)
  if (details === 'bands') {
    if (bytes !== 4096)
      throw new RangeError('Band mode uses a fixed 4 KiB budget')
    const packed = await packSeamless(photo, ends, focus)
    if (packed) return packed
    // Panoramas and very small photos have no room for the 4 KiB refinement.
    bytes = 1024
    details = false
  }
  const cuts = []
  for (const n of ends) {
    const last = cuts.at(-1) || 0
    if (cuts.length >= 6 || n > photo.length * 0.87) break
    if (!last || n - last >= Math.max(1600, last * 0.36)) cuts.push(n)
  }
  if (!cuts.length) throw new TypeError('No usable intermediate JPEG scans')
  // Short scans need only a four-byte map of valid JPEG row heights.
  // Store it ahead of the thumbnail so the entire first frame stays in budget.
  const compact =
    details && bytes === 1024 && cuts[0] >= 1200 && cuts[0] <= 4096
  const header = Buffer.alloc(11 + 4 * cuts.length + (compact ? 4 : 0))
  if (compact) (await safeRows(photo, cuts[0])).copy(header, header.length - 4)
  if (!Number.isInteger(bytes) || bytes < header.length + 512 || bytes > 65536)
    throw new RangeError(
      'Preview budget must include 512 image bytes and the scan index',
    )
  const webp = await preview(source, { bytes: bytes - header.length, focus })
  const first = header.length + webp.bytes
  header.writeUInt32BE(0xffd8ffef)
  header.writeUInt16BE(first - 4, 4)
  const patches =
    details && bytes === 1024 && cuts[0] > 4096
      ? await refine(photo, webp, cuts[0])
      : []
  let end = first
  const steps = patches.map((patch) => {
    end += patch.length
    return end
  })
  header.write(compact ? 'FG03' : steps.length ? 'FG02' : 'FG01', 6)
  header[10] = cuts.length | (steps.length << 4)
  const offsets = cuts.map((n) => n + end - 2)
  offsets.forEach((n, i) => header.writeUInt32BE(n, 11 + 4 * i))
  const data = Buffer.concat([header, webp.data, ...patches, photo.subarray(2)])
  return { data, bytes: data.length, first, steps, offsets, focus: webp.focus }
}
