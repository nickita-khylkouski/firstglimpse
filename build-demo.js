import sharp from 'sharp'
import { prepare } from './encode.js'
import { pack } from './pack.js'
import { copyFile, readFile, writeFile } from 'node:fs/promises'

sharp.concurrency(1)
const caps = [512, 1024, 2048, 4096, 8192, 16384]
const photos = {}
for (const name of [
  'obama',
  'eagle',
  'golden',
  'moon',
  'shuttle',
  'bison',
  'lincoln',
]) {
  const path = 'docs/images/' + name
  const original = await readFile(path + '.jpg')
  const auto = await prepare(original)
  const packed = await pack(original, {
    details: 'bands',
    jpegtran: process.env.JPEGTRAN,
  })
  await writeFile(path + '-packed.jpg', packed.data)
  const uniform = await prepare(original, { focus: null })
  const entry = (photos[name] = { full: original.length, sizes: [] })
  for (const cap of caps) {
    const [focused, plain] = await Promise.all([auto(cap), uniform(cap)])
    const base = path + '-' + cap
    await Promise.all([
      writeFile(base + '.webp', focused.data),
      writeFile(base + '-uniform.webp', plain.data),
      // Save the literal prefix so even a static host without HTTP Range support
      // sends exactly the same number of bytes as the focused preview.
      writeFile(base + '.jpg', original.subarray(0, focused.bytes)),
    ])
    entry.method = focused.focus.method
    entry.sizes.push({ cap, focused: focused.bytes, uniform: plain.bytes })
  }
  console.log(
    name,
    entry.method,
    entry.sizes.map((s) => s.focused),
  )
}
await writeFile(
  'docs/sizes.js',
  'const photos = ' + JSON.stringify(photos, null, 2) + '\n',
)

await copyFile('stream.js', 'docs/stream.js')
await copyFile('restore.js', 'docs/restore.js')
