import fs from 'node:fs'
import http from 'node:http'
import { chromium } from 'playwright'
import { setTimeout as wait } from 'node:timers/promises'
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
  ],
})
try {
  for (const name of ['golden', 'eagle']) {
    const folder = '.work/record/' + name
    const photo = fs.readFileSync('docs/images/' + name + '.jpg'),
      thumb = fs.readFileSync('docs/images/' + name + '-packed.jpg')
    const card = fs.readFileSync('docs/images/' + name + '-4096-uniform.webp')
    const session = {}
    let t0, updates, interval
    function send(key, bytes, buffer) {
      const s = session[key]
      if (!s || s.count === buffer.length) return
      const next = Math.min(bytes, buffer.length)
      if (next > s.count) {
        s.res.write(buffer.subarray(s.count, next))
        s.count = next
      }
      if (next === buffer.length) s.res.end()
    }
    function tick() {
      const now = performance.now(),
        a = Math.floor((now - t0) * 4.096)
      send('/ordinary.jpg', a, photo)
      send('/card.webp', a, card)
      send('/packed.jpg', a, thumb)
      updates.write(
        'data: ' +
          JSON.stringify([
            session['/ordinary.jpg'].count,
            session['/packed.jpg'].count,
            session['/card.webp'].count,
            now - t0,
          ]) +
          '\n\n',
      )
      if (a >= thumb.length) {
        clearInterval(interval)
        console.log(name, 'finished', now - t0)
      }
    }
    const server = http.createServer((req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const key = req.url
      if (key === '/') {
        res.setHeader('Content-Type', 'text/html')
        return res.end(fs.readFileSync('record/screen.html'))
      }
      if (key === '/stream.js') {
        res.setHeader('Content-Type', 'text/javascript')
        return res.end(fs.readFileSync('stream.js'))
      }
      if (key === '/progress') {
        updates = res
        res.setHeader('Content-Type', 'text/event-stream')
        res.write(': live\n\n')
        return
      }
      if (!['/ordinary.jpg', '/packed.jpg', '/card.webp'].includes(key)) {
        res.writeHead(404)
        return res.end()
      }
      const preview = key === '/packed.jpg'
      res.setHeader(
        'Content-Type',
        key === '/card.webp' ? 'image/webp' : 'image/jpeg',
      )
      res.setHeader(
        'Content-Length',
        preview
          ? thumb.length
          : key === '/card.webp'
            ? card.length
            : photo.length,
      )
      res.flushHeaders()
      session[key] = { res, count: 0 }
      if (
        session['/ordinary.jpg'] &&
        session['/packed.jpg'] &&
        session['/card.webp'] &&
        !t0
      ) {
        t0 = performance.now()
        interval = setInterval(tick, 1000 / 24)
      }
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const page = await browser.newPage({
      viewport: { width: 1824, height: 534 },
    })
    try {
      page.on('pageerror', console.error)
      page.on('console', (m) => console.log(m.text()))
      await page.goto('http://127.0.0.1:' + server.address().port)
      await page.waitForFunction(() => window.ready)
      const cdp = await page.context().newCDPSession(page)
      const frames = []
      fs.mkdirSync(folder, { recursive: true })
      cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
        cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
        const f = folder + '/' + String(frames.length).padStart(4, '0') + '.png'
        fs.writeFileSync(f, Buffer.from(data, 'base64'))
        frames.push([f, metadata.timestamp])
      })
      await cdp.send('Page.startScreencast', {
        format: 'png',
        maxWidth: 1824,
        maxHeight: 534,
        everyNthFrame: 1,
      })
      await wait(330)
      const start = Date.now() / 1000
      await page.evaluate(() => {
        window.start()
      })
      await page.waitForFunction(() => window.done, null, { timeout: 60000 })
      await wait(400)
      await cdp.send('Page.stopScreencast')
      // Render the same fully downloaded JPEG at all three positions. Chrome's
      // downsampling can differ slightly across compositor tile boundaries.
      await page.evaluate(async (base64) => {
        const url = URL.createObjectURL(
          new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], {
            type: 'image/jpeg',
          }),
        )
        await Promise.all(
          [...document.images].map((img) => {
            img.src = url
            return img.decode()
          }),
        )
      }, photo.toString('base64'))
      await page.screenshot({ path: folder + '-reference.png' })
      fs.writeFileSync(folder + '.json', JSON.stringify({ frames, start }))
      console.log(name, frames.length, frames[0], frames.at(-1), start)
    } finally {
      clearInterval(interval)
      await page.close()
      server.closeAllConnections()
      server.close()
    }
  }
} finally {
  await browser.close()
}
