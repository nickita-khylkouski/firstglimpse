import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

for (const name of ['mobile', 'resnet']) {
  const csv = await readFile(new URL(name + '.csv', import.meta.url), 'utf8')
  const [header, ...rows] = csv
    .trim()
    .split('\n')
    .map((row) => row.split(','))
  assert.equal(rows.length, 200)
  assert.equal(new Set(rows.map((row) => row[0])).size, rows.length)
  assert.ok(rows.every((row) => row.length === header.length))
  const counts = Object.fromEntries(
    header
      .slice(2)
      .map((variant, i) => [
        variant,
        rows.filter((row) => row[i + 2] === row[1]).length,
      ]),
  )
  console.log(name, counts)
}

const scores = await readFile(
  new URL('similarity.csv', import.meta.url),
  'utf8',
)
const [labels, ...samples] = scores
  .trim()
  .split('\n')
  .map((row) => row.split(','))
assert.equal(new Set(samples.map((row) => row[0])).size, 200)
assert.equal(samples.length, 200)
const means = labels.map(
  (_, i) =>
    samples.reduce((sum, row) => sum + Number(row[i]), 0) / samples.length,
)
console.log('Mean WebP SSIM at 1 and 4 KiB', means.slice(1, 3))
for (let i = 3; i < labels.length; i += 2) {
  const gains = samples.map((row) => Number(row[i + 1]) - Number(row[i]))
  assert.ok(gains.every(Number.isFinite))
  console.log(labels[i + 1].split('_')[1] + ' KiB', {
    previous: means[i],
    current: means[i + 1],
    higher: gains.filter((n) => n > 0).length,
    lower: gains.filter((n) => n < 0).length,
    equal: gains.filter((n) => n === 0).length,
  })
}
