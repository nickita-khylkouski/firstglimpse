import { control } from './control.js'
import { decode } from '@jsquash/jxl'
import sharp from 'sharp'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { preview } from '../encode.js'

const [root, directory] = process.argv.slice(2)
const files = JSON.parse(await readFile(join(directory, 'set.json')))
sharp.concurrency(1)

for (const filename of files) {
  const folder = join(directory, filename)
  await mkdir(folder, { recursive: true })
  const base = await sharp(join(root, filename))
    .rotate()
    .toColourspace('srgb')
    .jpeg({ quality: 82, progressive: true })
    .toBuffer()
  await writeFile(join(folder, 'base.jpg'), base)
  const fixed = await preview(base, { focus: null, bytes: 4096 })
  await writeFile(join(folder, 'q36.webp'), fixed.data)
  await Promise.all(
    ['webp', 'jpeg', 'avif', 'jxl'].map(async (format) => {
      const b = await control(base, format)
      await writeFile(join(folder, 'control.' + format), b)
      if (format === 'jxl') {
        const { data, width, height } = await decode(b)
        await sharp(data, { raw: { width, height, channels: 4 } })
          .png()
          .toFile(join(folder, 'decoded.png'))
      }
    }),
  )
  console.log(filename)
}
