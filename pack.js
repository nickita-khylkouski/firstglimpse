import { readFile } from 'node:fs/promises'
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
// and complete scans without parsing arbitrary JPEG metadata in the browser.
export async function pack(input, { bytes = 1024, focus, jpegtran } = {}) {
  const source = typeof input === 'string' ? await readFile(input) : input
  if (
    source.subarray(6, 10).toString() === 'FG01' &&
    source.readUInt32BE(0) === 0xffd8ffef
  )
    throw new TypeError('This JPEG is already packed')
  const photo = jpegtran ? await progressive(source, { jpegtran }) : source
  const ends = scanEnds(photo)
  const cuts = []
  for (const n of ends) {
    const last = cuts.at(-1) || 0
    if (cuts.length >= 6 || n > photo.length * 0.87) break
    if (!last || n - last >= Math.max(1600, last * 0.36)) cuts.push(n)
  }
  if (!cuts.length) throw new TypeError('No usable intermediate JPEG scans')
  const header = Buffer.alloc(11 + 4 * cuts.length)
  if (!Number.isInteger(bytes) || bytes < header.length + 512 || bytes > 65536)
    throw new RangeError(
      'Preview budget must include 512 image bytes and the scan index',
    )
  const webp = await preview(source, { bytes: bytes - header.length, focus })
  const first = header.length + webp.bytes
  header.writeUInt32BE(0xffd8ffef)
  header.writeUInt16BE(first - 4, 4)
  header.write('FG01', 6)
  header[10] = cuts.length
  const offsets = cuts.map((n) => n + first - 2)
  offsets.forEach((n, i) => header.writeUInt32BE(n, 11 + 4 * i))
  const data = Buffer.concat([header, webp.data, photo.subarray(2)])
  return { data, bytes: data.length, first, offsets, focus: webp.focus }
}
