import assert from 'node:assert/strict'
import { chromium, webkit } from 'playwright'
import { resolve } from 'node:path'
import { existsSync } from 'node:fs'

for (const engine of [chromium, webkit]) {
  const chrome = engine === chromium && !existsSync(chromium.executablePath())
  const browser = await engine.launch(chrome ? { channel: 'chrome' } : {})
  try {
    const page = await browser.newPage()
    const errors = [],
      images = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(5000)
    await page.route('https://demo.test/**', (route) => {
      const path = new URL(route.request().url()).pathname.slice(1)
      if (path.startsWith('docs/images/')) images.push(path)
      if (path === 'missing.jpg') return route.fulfill({ status: 404 })
      return route.fulfill({ path: resolve(path) })
    })
    const url = 'https://demo.test/docs/index.html'
    await page.goto(url)
    const ready = () =>
      page.waitForFunction(
        () =>
          document.querySelector('#left img') &&
          document.querySelector('#right img'),
      )
    await ready()
    assert.deepEqual(images.sort(), [
      'docs/images/obama-1024.jpg',
      'docs/images/obama-1024.webp',
    ])
    await page.click('#watch')
    await page.waitForFunction(
      () => document.querySelector('#movie').currentTime > 0,
    )
    await page.click('#tryLive')
    await page.waitForFunction(() =>
      document.querySelector('#caption').textContent.includes('Full photo'),
    )
    assert.equal(
      await page.locator('#livePhoto').evaluate(async (img) => {
        await img.decode()
        return img.naturalWidth
      }),
      960,
    )
    assert.equal(
      images.filter((path) => path.endsWith('-packed.jpg')).length,
      1,
    )
    await page.click('#tryLive')
    await page.click('#player form button')
    for (let i = 0; i < 7; ++i) {
      for (let step = 0; step < 6; ++step) {
        await page.evaluate((n) => changeLimit(n), step)
        await ready()
        assert.equal(
          await page.textContent('#leftSize'),
          await page.textContent('#rightSize'),
        )
      }
      await page.click('#next')
    }
    await page.selectOption('#baseline', 'uniform')
    await page.waitForSelector('#left img[src$="-uniform.webp"]')
    await page.click('#reveal')
    await page.waitForSelector('#right img[src="images/obama.jpg"]')
    await page.click('#reveal')
    await page.setViewportSize({ width: 360, height: 760 })
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    await page.goto(url + '#test')
    await page.reload()
    await page.waitForSelector('#start')
    await page.click('#start')
    for (let i = 1; i <= 6; i++) {
      await page.waitForSelector('img[alt="Mystery photo ' + i + '"]')
      await page.locator('.answers button').first().click()
    }
    await page.waitForSelector('.stats')
    const rows = await page
      .locator('a[download]')
      .evaluate((a) => JSON.parse(decodeURIComponent(a.href.split(',')[1])))
    assert.equal(new Set(rows.map((r) => r.name)).size, 6)
    assert.equal(rows.filter((r) => r.mode === 'focused').length, 3)
    assert.ok(rows.every((r) => r.ms >= 0 && !r.prior))
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    )
    const states = await page.evaluate(async () => {
      const { upgrade } = await import('/browser.js')
      const img = new Image()
      img.src = 'images/eagle-1024.webp'
      img.dataset.full = 'images/eagle.jpg'
      document.body.append(img)
      const original = img.src
      const broken = await upgrade(img, '/missing.jpg').then(
        () => false,
        () => img.src === original,
      )
      const cancelled = await upgrade(img, img.dataset.full, {
        signal: AbortSignal.abort(),
      })
      const stale = upgrade(img, 'images/golden.jpg')
      const success = upgrade(img)
      return [
        broken,
        cancelled,
        await stale,
        await success,
        img.src.endsWith('eagle.jpg'),
      ]
    })
    assert.deepEqual(states, [true, false, false, true, true])
    assert.deepEqual(errors, [])
    console.log(
      engine.name(),
      'passed 42 pairs, baseline switch, reveal, mobile quiz and loader',
    )
  } finally {
    await browser.close()
  }
}
