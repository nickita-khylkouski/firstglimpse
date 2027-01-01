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
