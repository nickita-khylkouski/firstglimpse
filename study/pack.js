import { pack } from '../pack.js'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'

const directory = process.argv[2]
const files = JSON.parse(await readFile(join(directory, 'set.json')))
sharp.concurrency(1)
async function worker() {
  for (let file; (file = files.shift());) {
    const dir = join(directory, file)
    const result = await pack(join(dir, 'base.jpg'), {
      details: 'bands',
      jpegtran: process.env.JPEGTRAN,
    })
    await writeFile(join(dir, 'packed.jpg'), result.data)
    console.log(
      file,
      result.first,
      result.steps.join(','),
      result.offsets.join(','),
    )
  }
}
await Promise.all(Array.from({ length: 3 }, worker))
