import { control } from './control.js'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { decode } from '@jsquash/jxl'
import sharp from 'sharp'
sharp.concurrency(1)
const dir = process.argv[2]
const queue = JSON.parse(await readFile(join(dir, 'set.json')))
async function worker() {
  for (let file; (file = queue.shift());) {
    const folder = join(dir, file)
    const source = join(folder, 'base.jpg')
    for (const format of ['webp', 'avif', 'jpeg', 'jxl']) {
      const bytes = await control(source, format, true)
      await writeFile(join(folder, 'sharp.' + format), bytes)
      if (format === 'jxl') {
        const { data, width, height } = await decode(bytes)
        await sharp(data, { raw: { width, height, channels: 4 } })
          .png()
          .toFile(join(folder, 'sharp.png'))
      }
    }
    for (const size of [256, 224])
      await writeFile(
        join(folder, size + '.webp'),
        await control(source, 'webp', false, size),
      )
    console.log(file)
  }
}
await Promise.all([worker(), worker(), worker()])
