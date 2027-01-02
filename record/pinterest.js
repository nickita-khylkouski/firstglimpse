import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { setTimeout as wait } from 'node:timers/promises'
import { chromium } from 'playwright'

const FFMPEG =
  process.env.FFMPEG ||
  '/Users/nickita/Library/Caches/ms-playwright/ffmpeg-1011/ffmpeg-mac'
const OUT = process.argv[2] || '../firstglimpse-pinterest-demo.mp4'
const WORK = '.work/pinterest'
fs.rmSync(WORK, { recursive: true, force: true })
fs.mkdirSync(WORK, { recursive: true })

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.fg': 'application/octet-stream',
  '.json': 'application/json',
  '.png': 'image/png',
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0]
  const filePath = path.join('docs', urlPath === '/' ? 'feed.html' : urlPath)
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    res.writeHead(404)
    return res.end('Not found')
  }
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Content-Type', MIME[path.extname(filePath)] || 'application/octet-stream')
  fs.createReadStream(filePath).pipe(res)
})

await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port

const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--disable-renderer-backgrounding',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
  ],
})

const frames = []
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 810 } })
  page.on('pageerror', console.error)
  await page.goto(`http://127.0.0.1:${port}/feed.html?speed=48`)
  // Wait for pins to cache in memory so the replay starts synchronously at 0.0s
  await wait(1200)

  const cdp = await page.context().newCDPSession(page)
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
    const f = path.join(WORK, `${String(frames.length).padStart(4, '0')}.png`)
    fs.writeFileSync(f, Buffer.from(data, 'base64'))
    frames.push([f, metadata.timestamp])
  })
  await cdp.send('Page.startScreencast', {
    format: 'png',
    maxWidth: 1440,
    maxHeight: 810,
    everyNthFrame: 1,
  })
  await wait(200)
  await page.click('#replay')
  await wait(9500)
  await cdp.send('Page.stopScreencast')
  await page.close()
} finally {
  await browser.close()
  server.closeAllConnections()
  server.close()
}

console.log('Captured', frames.length, 'screencast frames')

const manifest = path.join(WORK, 'manifest.json')
fs.writeFileSync(manifest, JSON.stringify({ frames, width: 1440, height: 810 }))
const enc = spawn(
  'uv',
  ['run', '--with', 'av', '--with', 'pillow', 'python3', 'record/encode_mp4.py', manifest, OUT, '30'],
  { stdio: 'inherit' },
)
const [code] = await once(enc, 'exit')
if (code !== 0) throw new Error('encode_mp4 exited ' + code)
console.log('Rendered', OUT)
