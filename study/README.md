# What can a classifier identify while the photo loads?

The fixed WebP wins when the entire image budget is 4 KiB. The stream trades some of that quality for an earlier view and an eventual full-resolution JPEG. The 1 KiB WebP is a strong baseline. The small differences between it and the 4 KiB stream are inconclusive.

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

Each CSV contains the original filename, correct class index and predicted class indices. Run `node study/results.js` to check the counts. The columns after the label are the full photo, 1 and 4 KiB standalone WebPs, then pairs of streamed frames from 0.3 and 0.4 at 1, 4 and 8 KiB.

At 4 KiB the new stream corrected 27 mistakes and introduced six on MobileNet. On ResNet it corrected 21 and introduced eight. The WebP at the same budget still had a substantial advantage on both models.

## Protocol and limitations

- Source was the 320 px [Imagenette validation split](https://github.com/fastai/imagenette). Sort class directories and JPEG filenames. Shuffle each sorted list with Python 3.12 `random.Random(2701 + class_position)`, starting at zero. Reserve the first six photos per class for development. Evaluate the next 20 per class. The CSV filenames identify the exact sample.
- Re-encode each input with Sharp 0.35.6, auto-orientation, sRGB and progressive JPEG quality 82. Encode the same JPEG with 0.3.0 and 0.4.0 using default budgets and IJG jpegtran 9f. Verify final raw pixels against the source JPEG. Mean image sizes were 27,213 bytes originally, 28,420 bytes in 0.3 and 28,362 bytes in 0.4. All 200 had short first scans. This evaluates smaller web images separately from the seven large photos in the demo.
- Replay the bytes into the streaming reader in Chrome using a controlled ReadableStream. Stop at cumulative limits of 1, 2, 4, 8 and 12 KiB, allow 135 ms to settle, wait for image decode and draw the displayed frame to a canvas at the original dimensions. The reader supports the earlier format. The 0.3 files in this set use FG01. Render the WebP controls through the same browser canvas, also at original dimensions. The standalone files use quality 36 and the encoder's resolution search. They averaged 1,005 and 3,960 bytes.
- Score those frames with TorchVision 0.29.2 pretrained [MobileNet V3 Small](https://pytorch.org/vision/stable/models/generated/torchvision.models.mobilenet_v3_small.html) and [ResNet-18](https://pytorch.org/vision/stable/models/generated/torchvision.models.resnet18.html) using DEFAULT weights, their supplied transforms, evaluation mode and the highest-scoring class. Each file label is the ImageNet class index for its directory.
- These are model predictions on ten object categories. The sample was held out from encoder tuning. The models were trained on ImageNet and some images may be familiar to them. This does not measure human recognition, speed on real devices, or generalization to all photographs. Script and HTTP overhead are outside the image budgets. A cold page pays for the reader before the stream can help.
