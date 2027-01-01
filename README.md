# Firstglimpse

Show the subject of a photo in the first kilobyte, then sharpen the whole picture as the same JPEG downloads. Firstglimpse uses one image request. The finished file is a standard progressive JPEG.

[Watch the recording](https://nickita.org/firstglimpse/loading.mp4) · [Try it live](https://nickita.org/firstglimpse/) · [Take the recognition test](https://nickita.org/firstglimpse/#test) · [Credits](CREDITS.md)

## Make a streaming image

Install the tagged release on Node 20.9 or newer. Start with a progressive JPEG and choose a new output file.

```sh
npm install https://github.com/nickita-khylkouski/firstglimpse/releases/download/v0.2.0/firstglimpse-0.2.0.tgz
npx firstglimpse --pack photo.jpg photo.fg.jpg
```

For earlier detail, use the optional scan schedule tested in the demo. Install a build of `jpegtran` that supports `-scans` and set `JPEGTRAN` to its command or path. This also accepts baseline three-channel JPEGs. The encoder checks decoded pixel equality and keeps an existing progressive layout if the optimized JPEG would grow by over 3% before adding the preview.

```sh
JPEGTRAN=jpegtran npx firstglimpse --pack photo.jpg photo.fg.jpg
```

Upload the packed JPEG unchanged. Copy `stream.js` from the package into your site's public directory. With a bundler, import from `firstglimpse/stream` instead.

```html
<img id="photo" width="960" height="768" alt="A bald eagle on a stump"
     style="max-width:100%;height:auto" data-glimpse="/photo.fg.jpg">
<noscript><img src="/photo.fg.jpg" alt="A bald eagle on a stump"></noscript>
<script type="module">
  import { stream } from '/stream.js'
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
console.log(result.first, result.offsets, result.bytes)
```

- `pack(pathOrBuffer, options)` counts the JPEG header, index and WebP toward the first-frame budget. The default is 1,024 bytes. The minimum is 512 plus 15–35 header bytes. The maximum is 65,536. The original's first scan must include all components. The scan index records up to six complete intermediate frames.
- `stream(img, url?, {signal, onFrame}?)` uses the URL or `data-glimpse`. It resolves to true on the final swap, returns false on cancellation or reuse, and rejects on errors. The last decoded frame stays visible. The optional callback receives `{type, bytes}` for preview, scan and full swaps. These are cumulative file boundaries, not network timestamps. On a fast link the loader can skip intermediate frames.
- Call `release(img)` from the same module when removing the image to cancel pending work and free its last object URL. A later stream on the same image supersedes the previous one. For below-the-fold images, start the fetch when the image is near the viewport.
- Use a plain image without `srcset` or `picture`. The stream needs Fetch, readable response bodies and blob image URLs. Allow the origin in your site's fetch policy and allow `blob:` images. A separate CDN origin must permit CORS. Disable automatic recompression, metadata stripping and format negotiation for packed files.
- The loader buffers compressed bytes and can decode multiple snapshots. It is designed for web-sized photographs. Test CPU, memory and loading metrics on your own devices. Script download and page overhead are separate from the image budget.

### How it works

The encoder tries six combinations of WebP quality, peripheral blur and sharpening. It searches for a resolution under the cap, decodes each candidate and scores local luminance similarity at a common display size. A local [pico.js](https://github.com/nenadmarkus/picojs) cascade gives priority to a prominent frontal face. Otherwise the encoder scores contrast across two scales and gives more weight to the rest of the scene. This can miss subjects, especially groups and profiles. Override the center and size with normalized fractions of the oriented image.

A JPEG APP15 segment carries the preview and byte offsets. The browser reads the preview, then decodes only complete scans by adding an end marker to local copies of the received prefix. This avoids a seam between the first few sharp rows and a blurry background. The final swap uses the entire JPEG. Other JPEG readers skip the APP15 data. The optional scan script sends two low-frequency luminance coefficients early and progressively adds more detail without requantizing the photo. The inspiration was [Google's JPEG XL research](https://opensource.googleblog.com/2021/09/using-saliency-in-progressive-jpeg-xl-images.html).

### Standalone previews

```sh
npx firstglimpse photo.jpg small.webp 1024
npx firstglimpse city.jpg tower.webp 1024 0.31,0.46,0.22,0.82
```

`preview(input, { bytes, focus })` from `firstglimpse/encode` returns `{ data, width, height, bytes, focus }`. Use `const encode = await prepare(input, { focus })` then `await encode(1024)` to reuse detection. Standalone WebP limits range from 512 through 65,536 bytes. Set `focus: null` for the uniform quality-36 control. The original two-file `upgrade(img, url)` from `firstglimpse` remains available. It holds the preview until full decode.

## Reproduce the measurements

In the [demo](https://nickita.org/firstglimpse/), **Watch it load** opens a Chrome recording under a 4 KiB/s limit per image. **Try a live download** fetches the current packed photo at your actual speed. The slider and quiz are separate, fixed-budget experiments. They compare a standalone preview with an equal-length JPEG prefix or a uniform WebP under the same cap. Every slider position starts an independent comparison.

```sh
npm ci
node benchmark.js
npm test
npx playwright install chromium webkit
npm run test:browser
```

To rebuild the demo with the optimized scan layout, run `JPEGTRAN=jpegtran npm run build:demo`. The checked-in examples used IJG jpegtran 9f. Without that variable the builder keeps the existing progressive scans. Set the variable during testing to include the optional conversion test.

On the seven included 960 × 768 photos, the first frame took 991–1,023 bytes. Mean bytes through the first completed AC scan went from 23,520 to 13,874 including the preview. Total image payload grew by 1.85%. The benchmark checks final decoded pixels, counts bytes at complete scan boundaries and reports whole-frame luminance SSIM at 320 px. These are file measurements. A browser may paint part of a scan earlier or coalesce updates. The first frame can stay unchanged for several kilobytes, and background softness is especially visible around portraits. No human recognition speedup has been established.

MIT license for the code. See [credits](CREDITS.md) for photos.
