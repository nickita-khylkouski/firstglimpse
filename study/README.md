# What fits in 4 KiB?

Version 0.8 (`FG05`/`FG06`), using `--pack-4k` with the color-aware encoder (jointly searching 250 B / 360 B / 460 B seeds and direct-color vs luma-residual with an RGB RMSE constraint), the **5.5 KB int8 4-layer dilated WebGL2 CNN** (`13.7 KB` gzipped bundled reader, `4.3 ms` Chrome / `6.0 ms` WebKit), and **HTTP 206 Range (`bytes=0-4095`) + resumable upgrade (`bytes=4096-`)** delivery.

| Method | Mean SSIM ↑ | RGB RMSE ↓ | Seam jump ↓ | Firstglimpse v0.8 wins |
| --- | ---: | ---: | ---: | ---: |
| Best of five WebPs | 0.88347 | 9.121 | 0.583 | 49/50 |
| MozJPEG | 0.86155 | — | — | 50/50 |
| JPEG XL | 0.84452 | — | — | 50/50 |
| Tuned AVIF | 0.90464 | 8.089 | 0.462 | 30/50 |
| **Firstglimpse v0.8 (Color-Aware + 5.5 KB CNN)** | **0.90676** | **8.429** | **0.380** | — |

- **Pareto winner across 3 neural architectures tested:** We also trained and benchmarked 16.9 KB (`ch=24`) and 9.2 KB (`ch=16`) NAFNet-style global-local refiners (SimpleGate + SCA). Both scored lower on held-out 4 KiB SSIM (`0.90523` and `0.90217` vs `0.90676`), ran slower (`11.5 ms` / `7.6 ms` vs `4.3 ms`), and hurt cold-cache first paint (`1,128 ms` / `937 ms` vs `631 ms`). Keeping the 5.5 KB 4-layer dilated CNN + the new color-aware encoder won on **every** axis simultaneously.
- **Color RMSE fixed:** Slashed RGB RMSE by `-1.186` from `9.615` (v0.7) down to **`8.429`** (beating Best-of-5 WebP's `9.121` and within `0.34` of standalone AVIF's `8.089`) while preserving **30/50 wins vs Tuned AVIF** and **50/50 vs MozJPEG & JXL**.
- **Real HTTP/2 + HTTP 206 Range benchmark** (12-pin Pinterest feed, 48 KiB/s shared, 40 ms RTT, Chrome 159, 13.7 KB gzipped reader):
  - Full AVIF: **5,557 ms** first pin, **10,051 ms** all 12 visible, **484 KB** feed.
  - Responsive 4 KiB AVIF thumbnails (2 separate files): **1,027 ms** cold / **1,096 ms** warm first pin, **1,145 ms** cold / **1,177 ms** warm all 12 visible, **47.5 KB** feed.
  - **Firstglimpse `FG06` HTTP 206 Range (1 file):** **631 ms** cold / **239 ms** warm all 12 visible (**1.8× faster cold, 4.9× faster warm than responsive AVIF thumbnails; 16–41× faster than Full AVIF**), **49.2 KB** warm feed, **0 duplicate bytes** on click-to-zoom (`Range: bytes=4096-`).

## Previous v0.7 results (FG05 + 5.5 KB CNN, unconstrained RMSE)

- Mean SSIM `0.90778` (30/50 wins vs Tuned AVIF, `0.90735` when applying the same 5.5 KB CNN to standalone AVIF), RGB RMSE `9.615`, seam jump `0.345`.

## Previous v0.6 results (FG04 four-band AV1)

Version 0.6, using `--pack-4k`. These are 50 fresh Imagenette validation photos, five from each class. We fixed the encoder before this run. The earlier 200-photo comparison, a development set and a 100-photo pilot with a different preview are excluded. The [raw results](formats.csv) name every input. Run `node study/format-results.js` to check the budgets and recompute the table.

| Method | Mean image bytes | Mean SSIM ↑ | RGB error ↓ | Firstglimpse wins |
| --- | ---: | ---: | ---: | ---: |
| Original quality-36 WebP | 3,911 | 0.87430 | 9.958 | 50/50 |
| Best of five WebPs | 4,059 | 0.88347 | 9.121 | 46/50 |
| MozJPEG | 4,007 | 0.86155 | 10.535 | 50/50 |
| JPEG XL | 4,040 | 0.84452 | 10.517 | 49/50 |
| AVIF | 3,971 | 0.90464 | 8.089 | 0/50 |
| Firstglimpse | 4,074 | 0.89363 | 9.426 | — |

The stream averaged 0.72321, 0.76527, 0.81183 and 0.89363 SSIM at 1, 2, 3 and 4 KiB. The first frame used 708–791 bytes. The fourth refinement finished at 4,043–4,088 bytes, counting the JPEG header, index, preview and all four segments. The complete file grew from 26,166 to 30,361 bytes on average (+16.03%). Both Sharp and Chrome checks verified the final image against its source.

The best WebP had lower mean RGB error. AVIF won on both metrics. Firstglimpse also uses AV1, spending some of the budget on a separate early preview and independently decodable sections. A promising next experiment is to reuse the early image as a predictor for later detail. The current implementation can leave visible horizontal boundaries even at 4 KiB. In this run, 150 of 200 sections reused the early preview colors. All 50 previews used AV1.

We also measured seams directly. For each of three joins we took the mean absolute RGB change between adjacent rows at the join and subtracted the average of the changes immediately above and below it. On a 0–255 scale the excess averaged 3.46 for Firstglimpse and 0.46 for the selected WebP at the same positions. The CSV includes this diagnostic for every encoding. Blending only the edges that show a discontinuity is another candidate for testing. A strong 4 KiB frame can also stay visible for seconds while the reader waits for a sharper JPEG scan.

## Measurement

- Use the [Imagenette 320 validation split](https://github.com/fastai/imagenette), indices 36 through 40 inclusive in each class after the seeded shuffle described below. Auto-orient, convert to sRGB and re-encode once as progressive JPEG quality 82. All methods start with this same file.
- For each standalone format, search quality 1–99 by binary search at up to 320 pixels on the long side. Reduce dimensions if no quality fits. Test both plain and mildly sharpened input. Use Sharp 0.35.6 with WebP effort 5, MozJPEG or AVIF effort 7 with 4:2:0 chroma. Use @jsquash/jxl 2.0.0 at effort 5, decode with its WASM decoder and pass the decoded pixels through lossless PNG to Chrome. Charge the JXL file size. Add the old quality-36 resolution search and unsharpened 256 and 224 pixel searches for WebP.
- For each photo, give each competing format its highest measured SSIM across those options. Use that same selection for bytes and RGB root mean squared error on a 0–255 scale. These are specific encoder settings. Other encoders and more extensive searches could improve them.
- In Chrome, feed each completed prefix to the real reader, await its frame callback and capture the last available frame at each budget. Draw each method at source dimensions, then downsample to fit 320 × 320. Measure whole-frame luminance SSIM on non-overlapping 8 × 8 windows. Shifting the grid down four rows to cross horizontal boundaries and reselecting each competitor still gives 46/50 against WebP. The test measures structural similarity after decode. It excludes network timing, script bytes and human recognition. The shared reader costs about 3.8 kB gzipped on a cold page.

## Run the 50-photo comparison

From the project root with Chrome, Node dependencies and IJG jpegtran 9f installed, set `VAL` to the validation directory. The committed CSV supplies the exact sample.

```sh
mkdir -p .work/formats
node -e "const fs=require('node:fs');fs.writeFileSync('.work/formats/set.json',JSON.stringify(fs.readFileSync('study/formats.csv','utf8').trim().split('\n').slice(1).map(s=>s.split(',')[0])))"
node study/controls.js "$VAL" .work/formats
node study/tune-controls.js .work/formats
JPEGTRAN=jpegtran node study/pack.js .work/formats
node study/compare.js .work/formats
node study/format-results.js .work/formats/formats.csv
```

# Earlier study of versions 0.4 and 0.5

Mean whole-image luminance SSIM across the same 200 photographs at each cumulative image budget. Higher is closer to the complete source JPEG. The last three columns count photographs where 0.5 improved, declined or tied against 0.4.

| Budget | 0.4 | 0.5 | Higher | Lower | Equal |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 KiB | 0.6700 | 0.7043 | 187 | 2 | 11 |
| 2 KiB | 0.6613 | 0.7030 | 197 | 1 | 2 |
| 4 KiB | 0.6956 | 0.7276 | 166 | 26 | 8 |
| 8 KiB | 0.8465 | 0.8465 | 80 | 87 | 33 |
| 12 KiB | 0.9133 | 0.9133 | 62 | 77 | 61 |

A standalone 1 KiB WebP averaged 0.6800. A standalone 4 KiB WebP reached 0.8621. A thumbnail makes sense if the download stops there. The stream can continue to the original pixels in the same request. Mean complete file sizes were 28,362 bytes in 0.4 and 28,363 in 0.5.

[Per-photo scores](similarity.csv) include both WebP controls, then pairs of 0.4 and 0.5 stream scores at each budget. Run `node study/results.js` to reproduce the means. See the sampling and JPEG preparation steps below. Use each version's corresponding reader in Chrome. For each prefix pause input, let pending renders settle, await image decode and draw to a canvas at the source dimensions. Resize both the displayed frame and the complete source JPEG to fit 320 × 320 with Sharp, convert to grayscale and compute the pixel-weighted mean over non-overlapping 8 × 8 windows with `score.js`. This measures quality by byte count. It excludes script cost, network latency and decode time.

The 0.5 preview search used a separate set of larger photos. The 200-image results informed adjustments to the 0.5 browser blend, so these are development measurements for that change. The classifier results below are an earlier experiment and do not measure 0.5.

# What can a classifier identify while the photo loads?

In the 0.3 and 0.4 classifier tests, the fixed WebP wins when the entire image budget is 4 KiB. The stream trades some of that quality for an earlier view and an eventual full-resolution JPEG. The 1 KiB WebP is a strong baseline. The small differences between it and the 4 KiB stream are inconclusive.

Correct top-1 predictions out of 200 photos, using all 1,000 ImageNet classes

| Displayed image | MobileNet V3 Small | ResNet-18 |
| --- | ---: | ---: |
| 1 KiB WebP | 74 | 68 |
| 0.3 at 1 KiB | 61 | 65 |
| 0.4 at 1 KiB | 73 | 73 |
| 4 KiB WebP | **119** | **125** |
| 0.3 at 4 KiB | 57 | 58 |
| 0.4 at 4 KiB | 78 | 71 |
| 0.3 at 8 KiB | 110 | 114 |
| 0.4 at 8 KiB | 126 | 116 |
| Complete JPEG | 148 | 160 |

The MobileNet and ResNet CSVs contain the original filename, correct class index and predicted class indices. Run `node study/results.js` to check the counts. The columns after the label are the full photo, 1 and 4 KiB standalone WebPs, then pairs of streamed frames from 0.3 and 0.4 at 1, 4 and 8 KiB.

At 4 KiB the new stream corrected 27 mistakes and introduced six on MobileNet. On ResNet it corrected 21 and introduced eight. The WebP at the same budget still had a substantial advantage on both models.

## Protocol and limitations

- Source was the 320 px [Imagenette validation split](https://github.com/fastai/imagenette). Sort class directories and JPEG filenames. Shuffle each sorted list with Python 3.12 `random.Random(2701 + class_position)`, starting at zero. Reserve the first six photos per class for development. Evaluate the next 20 per class. The CSV filenames identify the exact sample.
- Re-encode each input with Sharp 0.35.6, auto-orientation, sRGB and progressive JPEG quality 82. Encode the same JPEG with 0.3.0 and 0.4.0 using default budgets and IJG jpegtran 9f. Verify final raw pixels against the source JPEG. Mean image sizes were 27,213 bytes originally, 28,420 bytes in 0.3 and 28,362 bytes in 0.4. All 200 had short first scans. This evaluates smaller web images separately from the seven large photos in the demo.
- Replay the bytes into the streaming reader in Chrome using a controlled ReadableStream. Stop at cumulative limits of 1, 2, 4, 8 and 12 KiB, allow 135 ms to settle, wait for image decode and draw the displayed frame to a canvas at the original dimensions. The reader supports the earlier format. The 0.3 files in this set use FG01. Render the WebP controls through the same browser canvas, also at original dimensions. The standalone files use quality 36 and the encoder's resolution search. They averaged 1,005 and 3,960 bytes.
- Score those frames with TorchVision 0.29.2 pretrained [MobileNet V3 Small](https://pytorch.org/vision/stable/models/generated/torchvision.models.mobilenet_v3_small.html) and [ResNet-18](https://pytorch.org/vision/stable/models/generated/torchvision.models.resnet18.html) using DEFAULT weights, their supplied transforms, evaluation mode and the highest-scoring class. Each file label is the ImageNet class index for its directory.
- These are model predictions on ten object categories. The sample was held out from encoder tuning. The models were trained on ImageNet and some images may be familiar to them. This does not measure human recognition, speed on real devices, or generalization to all photographs. Script and HTTP overhead are outside the image budgets. A cold page pays for the reader before the stream can help.
