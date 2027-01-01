// Serve real image bytes in small timed writes. Read the displayed pixels back
// from the decoded image, so callback counts alone cannot pass this test.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { setTimeout as wait } from 'node:timers/promises'
import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { similarity } from '../score.js'
import sharp from 'sharp'

const images = [
  'golden',
  'eagle',
  'moon',
  'shuttle',
  'obama',
  'bison',
  'lincoln',
]
const module = await readFile('stream.js')
const requests = new Map()
const server = createServer(async (req, res) => {
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html')
    return res.end('<body><script type="module" src="/stream.js"></script>')
  }
  if (req.url === '/stream.js') {
    res.setHeader('Content-Type', 'text/javascript')
    return res.end(module)
  }
  const name = req.url.slice(1)
  if (!images.includes(name)) {
    res.writeHead(404)
    return res.end()
  }
  const data = await readFile('docs/images/' + name + '-packed.jpg')
  requests.set(name, (requests.get(name) || 0) + 1)
  res.writeHead(200, {
    'Content-Type': 'image/jpeg',
    'Content-Length': data.length,
    'Cache-Control': 'no-store',
  })
  // 4 KiB/s through the first 14 KiB, then speed up to exercise every scan.
  for (let i = 0; i < data.length && !res.destroyed;) {
    const step = i < 14336 ? 128 : 1024
    await wait(31.25)
    res.write(data.subarray(i, i + step))
    i += step
  }
  res.end()
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
try {
  for (const engine of [chromium, webkit]) {
    requests.clear()
    const browser = await engine.launch(
      engine === chromium && !existsSync(chromium.executablePath())
        ? { channel: 'chrome' }
        : {},
    )
    try {
      const page = await browser.newPage()
      await page.goto('http://127.0.0.1:' + server.address().port + '/')
      for (let j = 0; j < images.length; j += 2) {
        const results = await page.evaluate(
          async (names) => {
            const { stream, release } = await import('/stream.js')
            return Promise.all(
              names.map(async (name) => {
                const img = document.createElement('img')
                img.width = 320
                img.height = 256
                document.body.append(img)
                const c = document.createElement('canvas')
                c.width = 320
                c.height = 256
                const ctx = c.getContext('2d', { willReadFrequently: true })
                const frames = []
                const reads = []
                await stream(img, '/' + name, {
                  onFrame({ bytes, type }) {
                    const src = img.src
                    reads.push(
                      (async () => {
                        await img.decode()
                        if (img.src !== src) return
                        ctx.drawImage(img, 0, 0, 320, 256)
                        frames.push({
                          bytes,
                          type,
                          pixels: ctx.getImageData(0, 0, 320, 256),
                        })
                      })().catch(() => {}),
                    )
                  },
                })
                await Promise.all(reads)
                release(img)
                return {
                  name,
                  frames: frames.map(({ pixels, ...frame }) => {
                    ctx.putImageData(pixels, 0, 0)
                    return { ...frame, image: c.toDataURL().split(',')[1] }
                  }),
                }
              }),
            )
          },
          images.slice(j, j + 2),
        )
        for (const { name, frames } of results) {
          assert.equal(requests.get(name), 1)
          assert.equal(frames.at(-1).type, 'full')
          const gray = (f) =>
            sharp(Buffer.from(f.image, 'base64')).greyscale().raw().toBuffer()
          const truth = await gray(frames.at(-1))
          const scores = await Promise.all(
            frames.map(
              async (f) => similarity(truth, await gray(f), 320).whole,
            ),
          )
          console.log(
            engine.name(),
            name,
            frames
              .map((f, i) => f.bytes + '=' + scores[i].toFixed(3))
              .join(' '),
          )
          assert.equal(frames[0].type, 'preview')
          assert.ok(frames[0].bytes <= 1024)
          for (let i = 1; i <= 4; i++) {
            assert.equal(frames[i].type, 'detail')
            assert.ok(
              frames[i].bytes <= 4096 && scores[i] > scores[i - 1] + 0.001,
              name + ' step ' + i,
            )
          }
        }
      }
    } finally {
      await browser.close()
    }
  }
} finally {
  server.closeAllConnections()
  server.close()
}
