# Firstglimpse

Choose a standalone WebP for a thumbnail or a progressive stream when the visitor needs the full photo. Both use a single image request.

[Watch all three methods](https://nickita.org/firstglimpse/loading.mp4) · [Try the demo](https://nickita.org/firstglimpse/) · [Take the recognition test](https://nickita.org/firstglimpse/#test) · [200-photo results](study/README.md) · [Credits](CREDITS.md)

## Choose the right budget

Install the tagged release on Node 20.9 or newer.

```sh
npm install https://github.com/nickita-khylkouski/firstglimpse/releases/download/v0.4.0/firstglimpse-0.4.0.tgz
```

**For galleries and feeds**, try a 4 KiB thumbnail. It works in an ordinary `<img>` with no client script. The command searches for a resolution that fits the cap. Use a second link to the original if someone opens the photo.

```sh
npx firstglimpse --thumbnail photo.jpg tile.webp
```

**For a large photo on a slow connection**, the stream shows an initial preview within 1 KiB and uses subsequent bytes to sharpen it. The file finishes as a regular progressive JPEG. This can cost extra bytes and CPU. If you already have a progressive JPEG, run the following command with a new output path.

```sh
npx firstglimpse --pack photo.jpg photo.fg.jpg
```

For earlier detail, use the optional scan schedule tested in the demo. Install a build of `jpegtran` that supports `-scans` and set `JPEGTRAN` to its command or path. This also accepts baseline three-channel JPEGs. The encoder checks decoded pixel equality and keeps an existing progressive layout if the optimized JPEG would grow by over 3% before adding the preview.

```sh
JPEGTRAN=jpegtran npx firstglimpse --pack photo.jpg photo.fg.jpg
```

Upload the packed JPEG unchanged. Copy the prebuilt `stream.min.js` from the package into your site's public directory. It is about 2.9 kB gzipped, shared across images. With a bundler, import from `firstglimpse/stream` instead.

```html
<img id="photo" width="960" height="768" alt="A bald eagle on a stump"
     style="max-width:100%;height:auto" data-glimpse="/photo.fg.jpg">
<noscript><img src="/photo.fg.jpg" alt="A bald eagle on a stump"></noscript>
<script type="module">
  import { stream } from '/stream.min.js'
  const photo = document.querySelector('#photo')
  stream(photo).catch(() => { photo.src = photo.dataset.glimpse })
</script>
```

Use the actual photo's dimensions and alt text. Without JavaScript the browser can display the packed file as a regular JPEG. The error handler above may make another request if streaming fails. The library itself never retries.

### Build and browser APIs

```js
import { pack } from 'firstglimpse/pack'
import { writeFile } from 'node:fs/promises'

const result = await pack('bridge.jpg', {
  bytes: 1024,
  jpegtran: 'jpegtran', // optional for an existing progressive JPEG
  focus: { x: 0.31, y: 0.46, width: 0.22, height: 0.82 } // optional
})
await writeFile('bridge.fg.jpg', result.data)
console.log(result.first, result.steps, result.offsets, result.bytes)
```

- `pack(pathOrBuffer, options)` counts the JPEG header, index and WebP toward the first-frame budget. The default is 1,024 bytes. The minimum is 512 plus 15–35 header bytes. The maximum is 65,536. The original's first scan must include all components. The scan index records up to six complete intermediate frames.
- At the default budget, the encoder tries up to four region updates when the JPEG's first scan ends after 4 KiB. The cumulative byte offsets are in `result.steps`. Simple images can use fewer updates if the score stops improving. Pass `details: false` to retain the smaller 0.2 layout. Custom budgets also use that layout. Deploy the new reader before replacing your images. It accepts 0.2 and 0.3 files. For short first scans of 1,200 to 4,096 bytes, the new compact format uses a four-byte row index in the first frame and skips extra crops.
- `stream(img, url?, {signal, onFrame}?)` uses the URL or `data-glimpse`. It resolves to true on the final swap, returns false on cancellation or reuse, and rejects on errors. The last decoded frame stays visible. The optional callback receives `{type, bytes}` for `preview`, `detail`, `rows`, `scan` and `full` swaps. Each byte count identifies the file prefix used for that render. Network buffering and decode time can delay display. On a fast link the loader can skip intermediate frames.
- Call `release(img)` from the same module when removing the image to cancel pending work and free its last object URL. A later stream on the same image supersedes the previous one. For below-the-fold images, start the fetch when the image is near the viewport.
- Use a plain image without `srcset` or `picture`. The stream needs Fetch, readable response bodies and blob image URLs. Region updates also use a 2D canvas. Allow the origin in your site's fetch policy and allow `blob:` images. A separate CDN origin must permit CORS. Disable automatic recompression, metadata stripping and format negotiation for packed files.
- The loader buffers compressed bytes and can decode multiple snapshots. It is designed for web-sized photographs. Test CPU, memory and loading metrics on your own devices. Script download and page overhead are separate from the image budget.

### How it works

The encoder tries multiple combinations of WebP quality, peripheral blur and sharpening for faces and manual regions. At 1 KiB or less a contrast-only detection keeps the entire scene in focus. It searches for a resolution under the cap, decodes each candidate and scores local luminance similarity at a common display size. A local [pico.js](https://github.com/nenadmarkus/picojs) cascade gives priority to a prominent frontal face. Otherwise the encoder scores contrast across two scales and gives more weight to the rest of the scene. This can miss subjects, especially groups and profiles. Override the center and size with normalized fractions of the oriented image.

The preview and offsets sit in a JPEG APP15 segment. Each extra segment holds one small WebP crop. The encoder tries several crop sizes and resolutions. It decodes each option, feathers it onto the current picture, and scores the change across the entire frame, the subject and the center. It repeats the search after every selection so overlapping regions must add new information.

While the first JPEG scan arrives, four bytes in the first crop identify how many rows matched a complete decode at each checkpoint, with a margin for decoder differences. The browser blends those rows into softer areas. Once a complete first scan exists, it can also decode partial detail scans by ending local copies of the received bytes. Failed intermediate decodes are skipped. The last swap uses the complete file. Ordinary JPEG readers skip the APP15 data.

The optional scan schedule uses coarser initial detail below 320,000 pixels. It sends two low-frequency luminance coefficients early and progressively adds more detail without requantizing the photo. The inspiration was [Google's JPEG XL research](https://opensource.googleblog.com/2021/09/using-saliency-in-progressive-jpeg-xl-images.html).

### Standalone previews

```sh
npx firstglimpse photo.jpg small.webp 1024
npx firstglimpse city.jpg tower.webp 1024 0.31,0.46,0.22,0.82
```

`preview(input, { bytes, focus })` from `firstglimpse/encode` returns `{ data, width, height, bytes, focus }`. Use `const encode = await prepare(input, { focus })` then `await encode(1024)` to reuse detection. Standalone WebP limits range from 512 through 65,536 bytes. Set `focus: null` for the uniform quality-36 control. The original two-file `upgrade(img, url)` from `firstglimpse` remains available. It holds the preview until full decode.

## Reproduce the measurements

In the [demo](https://nickita.org/firstglimpse/), **Watch it load** compares native progressive JPEG, streaming and a 4 KiB WebP thumbnail in Chrome under a 4 KiB/s limit per image. **Try a live download** fetches the current packed photo at your actual speed. The slider and quiz are separate, fixed-budget experiments. They compare a standalone preview with an equal-length JPEG prefix or a uniform WebP under the same cap. Every slider position starts an independent comparison.

```sh
npm ci
node benchmark.js
npm test
npx playwright install chromium webkit
npm run test:browser
npm run test:pace
```

To rebuild the demo with the optimized scan layout, run `JPEGTRAN=jpegtran npm run build:demo`. The checked-in examples used IJG jpegtran 9f. Without that variable the builder keeps the existing progressive scans. Set the variable during testing to include the optional conversion test.

On the seven 960 × 768 demo photos, all four region updates arrived by 3,763 bytes after an initial preview of 973–1,023 bytes. The paced test sends 128-byte chunks at about 4 KiB/s for the first 14 KiB and then accelerates. Chromium and WebKit each showed four increases in whole-frame luminance SSIM at 320 px on every photo. Each used one image request. The benchmark checks identical final decoded pixels.

The seven packed files grew 3.65% over their source JPEGs, down from 4.44% in 0.3. The first complete AC scan took 18,980 bytes on average, later than 0.3 at 16,617 and earlier than the original JPEGs at 23,520. Some areas may sharpen sooner than others.

On [200 smaller photos](study/README.md), two classifiers recognized more subjects from the 0.4 stream at 4 KiB than from 0.3. A standalone 4 KiB WebP won by a wide margin at that budget. The stream makes sense when the first kilobyte matters and you need the complete photo anyway. These tests do not establish a human recognition speedup.

MIT license for the code. See [credits](CREDITS.md) for photos.
