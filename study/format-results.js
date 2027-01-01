import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const path = process.argv[2] ?? new URL('formats.csv', import.meta.url)
const [header, ...data] = readFileSync(path, 'utf8').trim().split('\n')
const keys = header.split(',')
const rows = data.map((line) => {
  const values = line.split(',')
  assert.equal(values.length, keys.length)
  return Object.fromEntries(
    keys.map((key, i) => [key, i ? Number(values[i]) : values[i]]),
  )
})
assert.ok(rows.length)
assert.equal(new Set(rows.map((r) => r.file)).size, rows.length)
for (const r of rows) {
  const ends = [r.seed, r.band1, r.band2, r.band3, r.band4]
  assert.ok(ends.every((n, i) => n > (ends[i - 1] ?? 0)))
  assert.ok(r.seed <= 1024 && r.band4 === r.stream_bytes)
  for (const key of keys.filter(
    (k) =>
      k.endsWith('_bytes') && !['source_bytes', 'packed_bytes'].includes(k),
  ))
    assert.ok(r[key] > 0 && r[key] <= 4096)
}
const mean = (fn) => rows.reduce((total, r) => total + fn(r), 0) / rows.length
const groups = {
  'Original WebP': ['webp36'],
  WebP: ['webp36', 'webp', 'webp_sharp', 'webp256', 'webp224'],
  MozJPEG: ['mozjpeg', 'mozjpeg_sharp'],
  'JPEG XL': ['jxl', 'jxl_sharp'],
  AVIF: ['avif', 'avif_sharp'],
  Firstglimpse: ['stream'],
}
const report = {}
for (const [name, options] of Object.entries(groups)) {
  const best = (r, metric) =>
    options.reduce((a, b) => (r[b + metric] > r[a + metric] ? b : a))
  const wins = (metric) =>
    rows.filter((r) => r['stream' + metric] > r[best(r, metric) + metric])
      .length
  const average = (key) => mean((r) => r[best(r, '_ssim') + key])
  report[name] = {
    bytes: average('_bytes').toFixed(1),
    SSIM: average('_ssim').toFixed(5),
    'RGB RMSE': average('_rmse').toFixed(3),
    'Seam jump': average('_seam').toFixed(3),
    'stream wins': name === 'Firstglimpse' ? '-' : wins('_ssim'),
    'shifted wins': name === 'Firstglimpse' ? '-' : wins('_shifted'),
  }
}
console.table(report)
console.log(
  rows.length,
  'photos, mean stream SSIM at 1, 2, 3 and 4 KiB',
  ['ssim_1k', 'ssim_2k', 'ssim_3k', 'stream_ssim'].map((key) =>
    mean((r) => r[key]).toFixed(5),
  ),
)
console.log(
  'Full payload growth',
  (
    100 *
    (mean((r) => r.packed_bytes) / mean((r) => r.source_bytes) - 1)
  ).toFixed(2) + '%',
)
