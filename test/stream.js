import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { chromium, webkit } from 'playwright'
import sharp from 'sharp'
import { pack } from '../pack.js'

const { data, first, steps, offsets } = await pack('docs/images/eagle.jpg', {
  jpegtran: process.env.JPEGTRAN,
})
const legacy = await pack('docs/images/eagle.jpg', { details: false })
const compact = await pack(
  await sharp('docs/images/golden.jpg')
    .resize(460)
    .jpeg({ progressive: true, quality: 82 })
    .toBuffer(),
  { jpegtran: process.env.JPEGTRAN },
)
const broken = Buffer.from(data)
broken.writeUInt16BE(4096, first + 2)
const module = await readFile('stream.js')
const restoreMod = await readFile('restore.js')
const live = []
const server = createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  if (req.url === '/') {
    res.setHeader('Content-Type', 'text/html')
    return res.end(
      '<img id="subject" data-glimpse="/live" width="480" height="384">',
    )
  }
  if (req.url === '/stream.js') {
    res.setHeader('Content-Type', 'text/javascript')
    return res.end(module)
  }
  if (req.url === '/restore.js') {
    res.setHeader('Content-Type', 'text/javascript')
    return res.end(restoreMod)
  }
  res.setHeader('Content-Type', 'image/jpeg')
  if (req.url === '/live') {
    live.push(res)
    res.flushHeaders()
    return
  }
  if (req.url === '/broken') return res.end(broken)
  if (req.url === '/legacy') return res.end(legacy.data)
  if (req.url === '/fast') return res.end(data)
  if (req.url === '/truncated') return res.end(data.subarray(0, -7))
  if (req.url === '/invalid') return res.end(Buffer.alloc(87))
  res.writeHead(404)
  res.end()
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
try {
  for (const engine of [chromium, webkit]) {
    const b = await engine.launch(
      engine === chromium && !existsSync(chromium.executablePath())
        ? { channel: 'chrome' }
        : {},
    )
    try {
      const page = await b.newPage()
      page.setDefaultTimeout(6000)
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.goto('http://127.0.0.1:' + server.address().port + '/')
      await page.evaluate(async () => {
        const { stream, release } = await import('/stream.js')
        Object.assign(window, {
          stream,
          release,
          img: document.querySelector('img'),
          framesSeen: [],
        })
        window.start = () => {
          window.result = stream(img, undefined, {
            onFrame: (f) => framesSeen.push(f),
          })
        }
        start()
      })
      const current = async () => {
        for (let i = 0; i < 250 && !live.length; i++)
          await new Promise((r) => setTimeout(r, 10))
        assert.equal(live.length, 1)
        return live.shift()
      }
      const conn = await current()
      for (let j = 0; j < 36; j++) conn.write(data.subarray(j, j + 1))
      conn.write(data.subarray(36, first))
      await page.waitForFunction(() => framesSeen.length === 1)
      assert.equal(await page.evaluate(() => framesSeen[0].type), 'preview')
      let prev = first
      for (const n of steps) {
        conn.write(data.subarray(prev, n - 1))
        conn.write(data.subarray(n - 1, n))
        await page.waitForFunction((n) => framesSeen.at(-1).bytes === n, n)
        assert.equal(
          await page.evaluate(() => framesSeen.at(-1).type),
          'detail',
        )
        prev = n
      }
      for (const n of offsets) {
        conn.write(data.subarray(prev, n))
        await page.waitForFunction((n) => framesSeen.at(-1).bytes === n, n)
        assert.equal(await page.evaluate(() => framesSeen.at(-1).type), 'scan')
        prev = n
      }
      conn.end(data.subarray(prev))
      assert.ok(await page.evaluate(() => result))
      assert.equal(
        await page.evaluate(async () => {
          await img.decode()
          return img.naturalWidth
        }),
        960,
      )
      assert.equal(await page.evaluate(() => framesSeen.at(-1).type), 'full')
      await page.evaluate(() => {
        framesSeen.length = 0
        start()
      })
      const second = await current()
      second.write(compact.data.subarray(0, compact.first))
      await page.waitForFunction(() => framesSeen[0]?.type === 'preview')
      const checkpoint =
        compact.first +
        Math.floor(((compact.offsets[0] - compact.first) * 4) / 5)
      second.write(compact.data.subarray(compact.first, checkpoint))
      await page.waitForFunction(
        (n) =>
          framesSeen.at(-1)?.type === 'rows' && framesSeen.at(-1).bytes === n,
        checkpoint,
      )
      const dc = compact.offsets[0]
      second.write(compact.data.subarray(checkpoint, dc))
      await page.waitForFunction(
        (n) =>
          framesSeen.at(-1)?.type === 'scan' && framesSeen.at(-1).bytes === n,
        dc,
      )
      // The first compact scan still includes detail from the WebP.
      const type = await page.evaluate(async () =>
        (await fetch(img.src)).headers.get('content-type'),
      )
      assert.equal(type, 'image/png')
      second.end(compact.data.subarray(dc))
      assert.ok(await page.evaluate(() => result))
      assert.equal(
        await page.evaluate(async () => {
          await img.decode()
          return img.naturalWidth
        }),
        460,
      )
      // A good 4 KiB preview can beat every intermediate JPEG scan.
      // Remove the optional scan index without changing the actual image.
      const full = await readFile('docs/images/eagle-packed.jpg')
      const skip = 4 * (full[10] & 7)
      const noScans = Buffer.concat([
        full.subarray(0, 11),
        full.subarray(11 + skip),
      ])
      noScans[10] &= 0xf8
      noScans.writeUInt16BE(full.readUInt16BE(4) - skip, 4)
      let last = noScans.readUInt16BE(4) + 4
      const segs = noScans.subarray(6, 10).toString() === 'FG05' ? 1 : 4
      for (let i = 0; i < segs; i++) last += 2 + noScans.readUInt16BE(last + 2)
      assert.ok(last <= 4096)
      await page.evaluate(() => {
        framesSeen.length = 0
        start()
      })
      const third = await current()
      third.write(noScans.subarray(0, last))
      await page.waitForFunction((n) => framesSeen.at(-1)?.bytes === n, last)
      assert.equal(await page.evaluate(() => framesSeen.at(-1).type), 'detail')
      third.end(noScans.subarray(last))
      assert.ok(await page.evaluate(() => result))
      assert.equal(await page.evaluate(() => framesSeen.at(-1).type), 'full')
      assert.ok(await page.evaluate(() => stream(img, '/legacy')))
      for (const url of ['/invalid', '/truncated', '/nothing', '/broken']) {
        assert.ok(
          await page.evaluate(async (url) => {
            const before = img.src
            try {
              await stream(img, url)
              return false
            } catch {
              return img.src === before
            }
          }, url),
        )
      }
      await page.evaluate(() => start())
      await current()
      assert.deepEqual(
        await page.evaluate(async () =>
          Promise.all([result, stream(img, '/fast')]),
        ),
        [false, true],
      )
      await page.evaluate(() => start())
      await current()
      assert.equal(
        await page.evaluate(async () => {
          release(img)
          return result
        }),
        false,
      )
      await page.evaluate(() => start())
      await current()
      assert.equal(
        await page.evaluate(async () => {
          img.removeAttribute('src')
          return result
        }),
        false,
      )
      assert.equal(live.length, 0)
      assert.deepEqual(errors, [])
      console.log(
        engine.name(),
        offsets.length,
        'intermediate frames, truncation, replacement and release passed',
      )
    } finally {
      await b.close()
    }
  }
} finally {
  server.closeAllConnections()
  server.close()
}
