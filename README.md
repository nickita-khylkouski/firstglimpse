# Firstglimpse

Show the face in a portrait while the rest of the photo is still loading. Firstglimpse turns a photograph into a small, ordinary WebP with more detail around the subject. Pick a byte cap, generate the file at build time, and serve it from any static host.

[Compare seven photos](https://nickita.org/firstglimpse/) · [Take the six-photo test](https://nickita.org/firstglimpse/#test) · [Photo credits](CREDITS.md)

| Whole-image WebP, 1,022 bytes | Firstglimpse, 1,020 bytes |
| --- | --- |
| <img src="docs/images/obama-1024-uniform.webp" width="400" alt="Portrait with detail spread across the frame"> | <img src="docs/images/obama-1024.webp" width="400" alt="Same portrait with a sharper face"> |

## Use it on a website

With Node 20.9 or newer, install the tagged release and make a preview. The CLI refuses to overwrite existing files.

```sh
npm install https://github.com/nickita-khylkouski/firstglimpse/releases/download/v0.1.0/firstglimpse-0.1.0.tgz
npx firstglimpse portrait.jpg portrait-small.webp 1024
```

Upload the two images. For a site without a bundler, copy `browser.js` from the package into your public folder. Use your original photo's width and height to reserve its space.

```html
<img id="portrait" width="960" height="768" alt="Sam at the park"
     style="max-width:100%;height:auto" src="/portrait-small.webp"
     data-full="/portrait.jpg">
<script type="module">
  import { upgrade } from '/browser.js'
  upgrade(document.querySelector('#portrait')).catch(console.error)
</script>
```

With a bundler, import `upgrade` from `firstglimpse`. It waits for the preview to decode, requests the original, then swaps it in after decoding. It tries the original even if the preview fails. A failed full download rejects the promise and leaves the preview in place. If you only want a fixed-size preview, omit the script. You can also call `upgrade` on a click.

`upgrade(img, url?, { signal }?)` accepts a plain image with a single source. It resolves to true after the swap, or false if superseded or aborted. Cancelling prevents the swap but may leave an in-flight image request running. A newer call on the same element wins. Keep responsive `picture` and `srcset` selection in your own code.

## Choose what stays sharp

```js
import { preview, prepare } from 'firstglimpse/encode'
import { writeFile } from 'node:fs/promises'

const result = await preview('city.jpg', {
  bytes: 1024,
  focus: { x: 0.31, y: 0.46, width: 0.22, height: 0.82 }
})
await writeFile('city-small.webp', result.data)
console.log(result.bytes, result.width, result.height, result.focus)

const encode = await prepare('portrait.jpg')
const tiny = await encode(512)
const larger = await encode(4096)
```

- Inputs can be file paths or buffers. The encoder auto-orients, composites transparency on white and handles a single still frame. Use it on photos.
- The default is 1,024 bytes. Pass an integer from 512 through 65,536. Every output is measured, including its WebP header. Files can come in under budget, especially on small or simple inputs.
- Automatic focus picks one prominent frontal face with a local [pico.js](https://github.com/nenadmarkus/picojs) cascade. Otherwise it looks for a cluster of contrast across two scales, with a slight bias toward the upper center. This can find an object or tower without knowing what it is. Check the result on busy backgrounds, groups and profiles.
- To override it, pass the center and size as fractions of the oriented image. The effect feathers outward. The CLI equivalent is `npx firstglimpse city.jpg city-small.webp 1024 0.31,0.46,0.22,0.82`. Set `focus: null` in JavaScript for the uniform baseline.
- The encoder smooths pixels away from the focus, reducing the detail WebP spends bits on there. It searches for a resolution that fits at fixed quality. The browser only decodes a standard WebP. All detection runs locally at build time.

## What the comparison measures

The JPEG frame receives the literal first N bytes of the original progressive JPEG. N is the exact file size of the paired Firstglimpse WebP. The browser decodes that truncated file itself. Some browsers show a strip, leave the frame empty or reject it until a scan completes. The demo uses static files so you can inspect the bytes. A live connection may paint differently.

Switch to whole-image WebP to isolate the effect of concentrating detail. Both encodes start from the same JPEG and use the same encoder settings, resolution search and limit. Their actual sizes can differ. A uniform preview can be better when the whole scene matters. The shuttle and bison use manual focus. The other five use automatic focus.

The budget covers image payloads only. Each slider position is an independent experiment. Loading the original later costs the full file **plus** the preview and another request. Measure this tradeoff before using it on a critical image. The idea came from [Google's progressive JPEG XL research](https://opensource.googleblog.com/2021/09/using-saliency-in-progressive-jpeg-xl-images.html). This library uses a separate preview and does not rearrange a JPEG XL stream.

For a clean test, send participants the [direct quiz link](https://nickita.org/firstglimpse/#test) before they see the gallery. The quiz assigns three photos to each method, randomizes order and asks a multiple-choice question per photo. Timing starts at the first animation frame after decode and includes reading and choosing an answer. Skips count as misses. Medians include only correct answers. Download the JSON locally to keep results. A single run cannot establish a speed advantage because each method gets different photos.

## Development

Open `docs/index.html` directly. To regenerate the previews and run the tests, use the following commands.

```sh
npm ci
npm run build:demo
npm test
npx playwright install chromium webkit
npm run test:browser
```

MIT license for the code. See [credits](CREDITS.md) for photo sources.
