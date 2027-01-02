import { restoreImageData } from './restore.js'

const active = new WeakMap()
const urls = new WeakMap()
const resumers = new WeakMap()
const end = new Uint8Array([255, 217])

/** Release the last display URL and any saved prefix when removing a streamed image. */
export function release(img) {
  active.get(img)?.abort()
  resumers.delete(img)
  const url = urls.get(img)
  if (url) URL.revokeObjectURL(url)
  urls.delete(img)
}

/**
 * Resume an FG06 image that stopped at 4 KiB via HTTP Range (`bytes=0-4095`),
 * downloading only `bytes=4096-` to assemble and paint the full-res AVIF.
 */
export async function upgrade(img, { signal, onFrame } = {}) {
  const resume = resumers.get(img)
  if (!resume) return false
  return resume({ signal, onFrame })
}

/** Fetch one packed image, coalescing intermediate decodes on fast links. */
export async function stream(
  img,
  src = img.dataset.glimpse,
  { signal, onFrame, stopAt, range } = {},
) {
  if (
    !src ||
    img.hasAttribute('srcset') ||
    img.parentElement?.localName === 'picture'
  )
    throw new TypeError('Expected a packed URL and a plain img without srcset')
  if (signal?.aborted) return false
  active.get(img)?.abort()
  const controller = new AbortController()
  active.set(img, controller)
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  let expected = img.src
  const current = () =>
    !controller.signal.aborted &&
    expected === img.src &&
    active.get(img) === controller
  let pending,
    painting,
    finished = false
  // Watch for virtualized lists reusing an element during a stalled fetch.
  const observer = new MutationObserver(() => {
    if (!current() || img.hasAttribute('srcset')) abort()
  })
  observer.observe(img, {
    attributes: true,
    attributeFilter: ['src', 'srcset'],
  })
  async function paint(blob, type, bytes) {
    const url = URL.createObjectURL(blob)
    try {
      const frame = new Image()
      frame.src = url
      await frame.decode()
      if (!current() || (finished && type !== 'full')) return false
      const previous = urls.get(img)
      img.src = expected = url
      urls.set(img, url)
      if (previous) URL.revokeObjectURL(previous)
      onFrame?.({ type, bytes })
      return true
    } finally {
      if (urls.get(img) !== url) URL.revokeObjectURL(url)
    }
  }
  function schedule(frame) {
    pending = frame
    if (painting) return
    painting = true
    void (async () => {
      while (pending && current() && !finished) {
        const job = pending
        pending = null
        try {
          await paint(...(await job()))
        } catch {
          /* The final JPEG can still decode. */
        }
      }
      painting = false
    })()
  }
  try {
    resumers.delete(img)
    const headers = range && stopAt === '4k' ? { Range: 'bytes=0-4095' } : undefined
    const response = await fetch(src, {
      signal: controller.signal,
      headers,
      referrerPolicy: img.referrerPolicy,
      credentials:
        img.crossOrigin === 'use-credentials' ? 'include' : 'same-origin',
    })
    if (![200, 206].includes(response.status))
      throw new Error('Image request failed (' + response.status + ')')
    if (!response.body) throw new TypeError('Empty image response')
    const etag = response.headers.get('ETag')
    const contentRange = response.headers.get('Content-Range')
    const savedPrefix = range && stopAt === '4k' ? response.clone().blob() : null
    const reader = response.body.getReader()
    let size = 0,
      first = 0,
      cuts = null,
      next = 0,
      base,
      render,
      cursor,
      compact = false,
      bands = false,
      seamless = false,
      seamlessRes = false,
      seamlessBlend = 1,
      fg06 = null,
      fg07 = null,
      detailCount = 0
    const patches = []
    let rowIndex = 0,
      lastRefresh = 0
    const parts = []
    function prefix(through) {
      return new Blob([new Blob(parts).slice(0, through), end], {
        type: 'image/jpeg',
      })
    }
    // AC coefficients arrive in row order. Keep the preview under the
    // block averages during the first 2 KiB of detail. Beyond that the
    // JPEG alone usually has more detail and avoids another canvas pass.
    function refresh(at, type) {
      if (compact && at < cuts[1] && at - cuts[0] < 2048) {
        const progress = (at - cuts[0]) / (cuts[1] - cuts[0])
        schedule(async () => [
          await fillRows(base, prefix(at), 255, progress),
          type,
          at,
        ])
      } else schedule(() => [prefix(at), type, at])
    }
    // The low nibble counts complete JPEG scans. FG02 uses the high
    // nibble for additional APP15 detail segments, all within 4 KiB.
    // FG04 uses bit 3 to signal an AV1 seed and has four AV1 bands.
    // FG03 adds four verified row limits to the index instead of crops.
    const header = new Uint8Array(4096)
    const view = new DataView(header.buffer)
    for (;;) {
      const { value, done } = await reader.read()
      if (!current()) return false
      if (done) break
      if (size < header.length)
        header.set(value.subarray(0, header.length - size), size)
      size += value.length
      parts.push(value)
      if (!cuts && !fg06 && !fg07 && size >= 14 && view.getUint32(0) === 0x46473037) {
        // FG07: True inter-predicted multi-stage progressive AV1 bitstream
        const nStages = header[4] & 7
        const useCnn = Boolean(header[4] & 8)
        const blend = [1, 0.5, 0][(header[4] >> 4) & 3] ?? 1
        const dataStart = 9 + nStages * 5
        if (nStages < 2 || dataStart > 64) throw new TypeError('Invalid FG07 header')
        if (size < dataStart) continue
        const w = view.getUint16(5),
          h = view.getUint16(7)
        const stages = []
        for (let i = 0; i < nStages; i++) {
          const end = view.getUint32(9 + i * 5)
          const slot = header[13 + i * 5]
          if (end <= (i ? stages[i - 1].end : dataStart))
            throw new TypeError('Invalid FG07 stage offset')
          stages.push({ end, slot })
        }
        fg07 = { w, h, dataStart, stages, stage: 0, useCnn, blend }
      }
      const registerUpgrade = (extractFull) => {
        if (!savedPrefix) return
        const status0 = response.status
        resumers.set(img, async ({ signal: upSig, onFrame: upFrame } = {}) => {
          const head = await savedPrefix
          let packed
          if (status0 === 200) {
            packed = head
          } else {
            const match = /^bytes 0-4095\/(\d+)$/.exec(contentRange || '')
            if (!match || head.size !== 4096)
              throw new Error('Invalid Range prefix')
            const total = Number(match[1])
            const reqHeaders = { Range: 'bytes=4096-' }
            if (etag && !etag.startsWith('W/')) reqHeaders['If-Range'] = etag
            const tail = await fetch(src, {
              signal: upSig,
              headers: reqHeaders,
              referrerPolicy: img.referrerPolicy,
              credentials:
                img.crossOrigin === 'use-credentials' ? 'include' : 'same-origin',
            })
            if (tail.status === 200) {
              packed = await tail.blob()
            } else {
              if (
                tail.status !== 206 ||
                tail.headers.get('Content-Range') !==
                  `bytes 4096-${total - 1}/${total}` ||
                (etag && tail.headers.get('ETag') !== etag)
              )
                throw new Error('Invalid Range resume')
              packed = new Blob([head, await tail.blob()])
            }
            if (packed.size !== total) throw new Error('Incomplete packed stream')
          }
          const url = URL.createObjectURL(extractFull(packed))
          try {
            const frame = new Image()
            frame.src = url
            await frame.decode()
            const previous = urls.get(img)
            img.src = url
            urls.set(img, url)
            if (previous) URL.revokeObjectURL(previous)
            upFrame?.({ type: 'full', bytes: packed.size })
            return true
          } finally {
            if (urls.get(img) !== url) URL.revokeObjectURL(url)
          }
        })
      }
      if (fg07) {
        const makeStageBlob = (st, srcBlob) => {
          const obuLen = st.end - fg07.dataStart
          if (st.slot !== 0xff) {
            const show = new Uint8Array([0x1a, 0x01, 0x80 | (st.slot << 4)])
            return new Blob(
              [
                avifHeader(fg07.w, fg07.h, obuLen + 3),
                srcBlob.slice(fg07.dataStart, st.end),
                show,
              ],
              { type: 'image/avif' },
            )
          }
          return new Blob(
            [avifHeader(fg07.w, fg07.h, obuLen), srcBlob.slice(fg07.dataStart, st.end)],
            { type: 'image/avif' },
          )
        }
        while (
          fg07.stage < fg07.stages.length - 1 &&
          size >= fg07.stages[fg07.stage].end
        ) {
          const idx = fg07.stage++
          const st = fg07.stages[idx]
          const type = idx === 0 ? 'preview' : idx === 1 ? 'detail' : 'scan'
          if (stopAt === '4k' && st.end <= 4096 && fg07.stages[idx + 1].end > 4096) {
            await reader.cancel().catch(() => {})
            const last = fg07.stages.at(-1)
            registerUpgrade((packed) => makeStageBlob(last, packed))
            const rawBlob = makeStageBlob(st, new Blob(parts))
            const outBlob =
              idx === 1 && fg07.useCnn && fg07.blend
                ? await renderSeamless(null, rawBlob, fg07.w, fg07.h, false, fg07.blend)
                : rawBlob
            const ok = await paint(outBlob, type, st.end)
            finished = true
            return ok
          }
          const snap = new Blob(parts)
          schedule(async () => {
            const rawBlob = makeStageBlob(st, snap)
            const outBlob =
              idx === 1 && fg07.useCnn && fg07.blend
                ? await renderSeamless(null, rawBlob, fg07.w, fg07.h, false, fg07.blend)
                : rawBlob
            return [outBlob, type, st.end]
          })
        }
        continue
      }
      if (!cuts && !fg06 && !fg07 && size >= 25 && view.getUint32(0) === 0x46473036) {
        // FG06: Pure progressive AVIF (seed -> 4 KiB neural-restored -> full-res AVIF)
        const isRes = Boolean(header[4] & 1)
        const blend = [1, 0.5, 0][(header[4] >> 1) & 3] ?? 1
        const seedW = view.getUint16(5),
          seedH = view.getUint16(7),
          seedLen = view.getUint16(9)
        const midW = view.getUint16(11),
          midH = view.getUint16(13),
          midLen = view.getUint16(15)
        const fullW = view.getUint16(17),
          fullH = view.getUint16(19),
          fullLen = view.getUint32(21)
        first = 25 + seedLen
        const midEnd = first + midLen
        const fullEnd = midEnd + fullLen
        if (!seedW || !seedH || !midW || !midH || !fullW || !fullH || midEnd > 4096)
          throw new TypeError('Invalid FG06 header')
        fg06 = {
          isRes,
          blend,
          seedW,
          seedH,
          seedLen,
          midW,
          midH,
          midLen,
          midEnd,
          fullW,
          fullH,
          fullLen,
          fullEnd,
          stage: 0,
        }
      }
      if (fg06) {
        if (fg06.stage === 0 && size >= first) {
          fg06.stage = 1
          base = new Blob(
            [
              avifHeader(fg06.seedW, fg06.seedH, fg06.seedLen),
              header.subarray(25, first),
            ],
            { type: 'image/avif' },
          )
          schedule(() => [base, 'preview', first])
        }
        if (fg06.stage === 1 && size >= fg06.midEnd) {
          fg06.stage = 2
          const midBlob = new Blob(
            [
              avifHeader(fg06.midW, fg06.midH, fg06.midLen),
              header.subarray(first, fg06.midEnd),
            ],
            { type: 'image/avif' },
          )
          if (stopAt === '4k') {
            await reader.cancel().catch(() => {})
            const fgMeta = { ...fg06 }
            registerUpgrade((packed) =>
              packed.slice(fgMeta.midEnd, fgMeta.fullEnd, 'image/avif'),
            )
            const ok = await paint(
              await renderSeamless(base, midBlob, fg06.midW, fg06.midH, fg06.isRes, fg06.blend),
              'detail',
              fg06.midEnd,
            )
            finished = true
            return ok
          }
          schedule(async () => [
            await renderSeamless(base, midBlob, fg06.midW, fg06.midH, fg06.isRes, fg06.blend),
            'detail',
            fg06.midEnd,
          ])
        }
        continue
      }
      if (!cuts && size >= 35) {
        const magic = view.getUint32(6)
        if (
          view.getUint32(0) !== 0xffd8ffef ||
          ![0x46473031, 0x46473032, 0x46473033, 0x46473034, 0x46473035].includes(
            magic,
          )
        )
          throw new TypeError('Expected a Firstglimpse packed JPEG')
        first = view.getUint16(4) + 4
        compact = magic === 0x46473033
        bands = magic === 0x46473034
        seamless = magic === 0x46473035
        seamlessRes = seamless && Boolean(header[10] & 16)
        seamlessBlend = seamless ? ([1, 0.5, 0][(header[10] >> 5) & 3] ?? 1) : 1
        const count = header[10] & (bands || seamless ? 7 : 15)
        detailCount = seamless ? 1 : header[10] >> 4
        if (
          count > 6 ||
          detailCount > 4 ||
          (bands && detailCount !== 4) ||
          (detailCount &&
            ((!bands && !seamless && magic !== 0x46473032) || first > 1024))
        )
          throw new TypeError('Invalid packed header')
        cuts = Array.from({ length: count }, (_, i) =>
          view.getUint32(11 + 4 * i),
        )
        if (
          (!count && !bands && !seamless) ||
          first <= 11 + count * 4 + (compact ? 4 : 0) ||
          (compact && first > 1024) ||
          cuts.some((n, i) => n <= (cuts[i - 1] || first))
        )
          throw new TypeError('Invalid scan index')
      }
      if (!cuts || size < first) continue
      if (!base) {
        const start = 11 + 4 * cuts.length + (compact ? 4 : 0)
        if ((bands || seamless) && header[10] & 8) {
          const w = view.getUint16(start),
            h = view.getUint16(start + 2)
          if (!w || !h || w > 320 || h > 320 || first <= start + 4)
            throw new TypeError('Invalid preview dimensions')
          base = new Blob(
            [
              avifHeader(w, h, first - start - 4),
              header.subarray(start + 4, first),
            ],
            { type: 'image/avif' },
          )
        } else base = new Blob(parts).slice(start, first, 'image/webp')
        cursor = first
        schedule(() => [base, 'preview', first])
      }
      while (
        patches.length < detailCount &&
        size >= cursor + (seamless ? 8 : 16)
      ) {
        if (cursor + (seamless ? 8 : 16) > header.length)
          throw new TypeError('Invalid detail header')
        const start = cursor + (seamless ? 8 : bands || patches.length ? 16 : 20)
        const through = cursor + 2 + view.getUint16(cursor + 2)
        if (
          view.getUint16(cursor) !== 0xffef ||
          through > 4096 ||
          through <= start ||
          (cuts.length && through >= cuts[0])
        )
          throw new TypeError('Invalid detail segment')
        if (size < through) break
        if (seamless) {
          const width = view.getUint16(cursor + 4),
            height = view.getUint16(cursor + 6)
          if (!width || !height || width > 320 || height > 320)
            throw new Error('Invalid seamless dimensions')
          const blob = new Blob(
            [
              avifHeader(width, height, through - start),
              header.subarray(start, through),
            ],
            { type: 'image/avif' },
          )
          patches.push({ blob, width, height })
          cursor = through
          schedule(async () => [
            await renderSeamless(base, blob, width, height, seamlessRes, seamlessBlend),
            'detail',
            through,
          ])
          continue
        }
        if (bands) {
          const width = view.getUint16(cursor + 4),
            height = view.getUint16(cursor + 6)
          const mono = view.getUint16(cursor + 8),
            y = view.getUint16(cursor + 10)
          const w = view.getUint16(cursor + 12),
            h = view.getUint16(cursor + 14)
          if (
            !w ||
            !h ||
            w !== width ||
            width > 320 ||
            height > 320 ||
            y + h > height ||
            mono > 1 ||
            patches.some(
              (p) =>
                p.width !== width ||
                p.height !== height ||
                (y < p.y + p.h && y + h > p.y),
            )
          )
            throw new Error('Invalid band dimensions')
          const blob = new Blob(
            [
              avifHeader(w, h, through - start),
              header.subarray(start, through),
            ],
            { type: 'image/avif' },
          )
          render ??= bandCompositor(base, width, height)
          const count = patches.push({ blob, width, height, y, h, mono })
          cursor = through
          schedule(async () => [
            await render(patches, count),
            'detail',
            through,
          ])
          continue
        }
        render ??= compositor(
          base,
          view.getUint16(cursor + 4),
          view.getUint16(cursor + 6),
        )
        const count = patches.push({
          blob: new Blob([header.subarray(start, through)], {
            type: 'image/webp',
          }),
          x: view.getUint16(cursor + 8),
          y: view.getUint16(cursor + 10),
          w: view.getUint16(cursor + 12),
          h: view.getUint16(cursor + 14),
        })
        cursor = through
        schedule(async () => [await render(patches, count), 'detail', through])
      }
      if (
        !bands &&
        !seamless &&
        (compact || detailCount) &&
        patches.length === detailCount &&
        size < cuts[0]
      ) {
        while (rowIndex < 4) {
          const through =
            cursor + Math.floor(((cuts[0] - cursor) * (rowIndex + 1)) / 5)
          if (size < through) break
          const rows =
            header[(compact ? 11 + 4 * cuts.length : first + 16) + rowIndex++]
          if (!rows) continue
          schedule(async () => {
            const jpeg = prefix(through)
            if (compact)
              return [await fillRows(base, jpeg, rows), 'rows', through]
            return [
              await render(patches, detailCount, jpeg, rows),
              'rows',
              through,
            ]
          })
        }
      }
      let through
      while (next < cuts.length && size >= cuts[next]) through = cuts[next++]
      // Once a complete DC image exists, an incomplete AC scan can
      // refine it directly. Limit extra decodes on fast connections.
      if (through) lastRefresh = through
      if (
        !bands &&
        !seamless &&
        (compact || detailCount) &&
        next > 0 &&
        next < cuts.length &&
        next <= 3
      ) {
        const step = Math.max(
          (compact ? 512 : 1024) * next,
          Math.ceil((cuts[next] - cuts[next - 1]) / 8),
        )
        const at = compact
          ? Math.floor(size / step) * step
          : cuts[next - 1] + Math.floor((size - cuts[next - 1]) / step) * step
        // Avoid replacing sharp patches until 2 KiB of JPEG detail
        // is available. The compact path has no patches to preserve.
        if (
          at > lastRefresh &&
          at - cuts[0] >= (compact ? 384 : 2048) &&
          cuts[next] - at > (compact ? 128 : 768)
        ) {
          lastRefresh = at
          refresh(at, 'rows')
          continue
        }
      }
      if (!bands && !seamless && through === cuts[0] && render && header[first + 19]) {
        schedule(async () => {
          const jpeg = prefix(through)
          return [
            await render(patches, detailCount, jpeg, 255),
            'scan',
            through,
          ]
        })
      } else if (through) refresh(through, 'scan')
    }
    finished = true
    if (fg07) {
      const last = fg07.stages.at(-1)
      if (size < last.end) throw new TypeError('Incomplete FG07 stream')
      const obuLen = last.end - fg07.dataStart
      const fullAvif = new Blob(
        [
          avifHeader(fg07.w, fg07.h, obuLen),
          new Blob(parts).slice(fg07.dataStart, last.end),
        ],
        { type: 'image/avif' },
      )
      return await paint(fullAvif, 'full', size)
    }
    if (fg06) {
      if (size < fg06.fullEnd) throw new TypeError('Incomplete FG06 stream')
      const fullAvif = new Blob(parts).slice(fg06.midEnd, fg06.fullEnd, 'image/avif')
      return await paint(fullAvif, 'full', size)
    }
    if (
      !cuts ||
      size <= (cuts.at(-1) ?? cursor) ||
      patches.length !== detailCount
    )
      throw new TypeError('Incomplete packed JPEG')
    const complete = new Blob(parts, { type: 'image/jpeg' })
    if (
      new DataView(await complete.slice(-2).arrayBuffer()).getUint16(0) !==
      0xffd9
    )
      throw new TypeError('Missing JPEG end marker')
    return await paint(complete, 'full', size)
  } catch (error) {
    if (controller.signal.aborted) return false
    throw error
  } finally {
    if (!finished) controller.abort()
    finished = true
    observer.disconnect()
    signal?.removeEventListener('abort', abort)
    if (active.get(img) === controller) active.delete(img)
  }
}
// Identical edge falloff for the offline scorer and the browser canvas.
export function blend(base, stride, pixels, w, h, x, y, mask) {
  const height = base.length / 4 / stride
  if (x + w > stride || y + h > height) throw new Error('Invalid detail bounds')
  const radius = Math.max(1, Math.min(w, h) * 0.25)
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const edge = Math.min(
        x ? i + 1 : w,
        x + w < stride ? w - i : w,
        y ? j + 1 : h,
        y + h < height ? h - j : h,
      )
      const t = Math.min(1, edge / radius)
      const alpha = t * t * (3 - 2 * t)
      const k = ((j + y) * stride + x + i) * 4,
        p = (j * w + i) * 4
      if (mask) mask[k / 4] = Math.max(mask[k / 4], alpha)
      for (let c = 0; c < 3; c++)
        base[k + c] += Math.round((pixels[p + c] - base[k + c]) * alpha)
    }
}

async function decode(blob) {
  if (typeof createImageBitmap === 'function') return createImageBitmap(blob)
  const image = new Image()
  image.src = URL.createObjectURL(blob)
  try {
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(image.src)
  }
}

function makeCanvas(width, height) {
  const canvas =
    typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(width, height)
      : document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function snapshot(canvas) {
  return canvas.convertToBlob
    ? canvas.convertToBlob()
    : new Promise((resolve) => canvas.toBlob(resolve))
}

// The image dimensions are known once the JPEG header has arrived.
// Reuse the preview beneath the verified rows and soften the joining edge.
async function fillRows(preview, jpeg, rows, progress) {
  const photo = await decode(jpeg)
  const scale = Math.min(1, 640 / Math.max(photo.width, photo.height))
  const width = Math.max(1, Math.round(photo.width * scale))
  const height = Math.max(1, Math.round(photo.height * scale))
  const canvas = makeCanvas(width, height)
  const ctx = canvas.getContext('2d')
  ctx.drawImage(photo, 0, 0, width, height)
  photo.close?.()
  const fade = ctx.createLinearGradient(0, 0, 0, height)
  const coarse = 'rgba(0,0,0,0.25)'
  if (progress === undefined) {
    const stop = rows / 255
    fade.addColorStop(Math.max(0, stop - 0.06), coarse)
    fade.addColorStop(stop, 'transparent')
  } else {
    // Byte fraction estimates vertical progress only approximately. Use
    // a soft transition. The entire DC frame is valid at this point.
    if (progress > 0) fade.addColorStop(Math.max(0, progress - 0.12), 'black')
    fade.addColorStop(Math.min(1, progress + 0.12), coarse)
  }
  ctx.globalCompositeOperation = 'destination-in'
  ctx.fillStyle = fade
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'destination-over'
  const bg = await decode(preview)
  ctx.drawImage(bg, 0, 0, width, height)
  bg.close?.()
  return snapshot(canvas)
}

function compositor(preview, width, height) {
  if (!width || !height || width > 320 || height > 320)
    throw new Error('Invalid preview size')
  const canvas = makeCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const mask = new Float32Array(width * height)
  let base,
    applied = 0
  return async function render(patches, count, partial, rows) {
    if (!base) {
      const initial = await decode(preview)
      ctx.drawImage(initial, 0, 0, width, height)
      initial.close?.()
      base = ctx.getImageData(0, 0, width, height)
    }
    while (applied < count) {
      const { blob, x, y, w, h } = patches[applied]
      if (!w || !h || w + x > width || h + y > height)
        throw new Error('Oversized detail')
      const img = await decode(blob)
      ctx.drawImage(img, 0, 0, w, h)
      blend(
        base.data,
        width,
        ctx.getImageData(0, 0, w, h).data,
        w,
        h,
        x,
        y,
        mask,
      )
      img.close?.()
      applied++
    }
    // Keep the sharper patch centers while decoded rows bring the rest
    // of the preview up to date. A complete AC scan replaces this canvas.
    if (partial) {
      const source = await decode(partial)
      ctx.drawImage(source, 0, 0, width, height)
      source.close?.()
      const frame = ctx.getImageData(0, 0, width, height)
      const limit = (height * rows) / 255
      for (let y = 0; y < height; y++) {
        const fade =
          rows === 255 ? 1 : Math.min(1, Math.max(0, (limit - y) / 18))
        for (let i = y * width; i < (y + 1) * width; i++) {
          const alpha = fade * (1 - 0.62 * mask[i])
          for (let c = i * 4; c < i * 4 + 3; c++)
            frame.data[c] =
              base.data[c] + (frame.data[c] - base.data[c]) * alpha
        }
      }
      ctx.putImageData(frame, 0, 0)
    } else ctx.putImageData(base, 0, 0)
    return snapshot(canvas)
  }
}

// Fixed single-image, 8-bit 4:2:0 AVIF container. Only AV1 samples travel
// in the bands. The encoder verifies byte-for-byte reconstruction.
export function avifHeader(width, height, bytes) {
  const header = Uint8Array.from(
    atob(
      'AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAAAAAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgQAMAAAAABRpc3BlAAAAAAAAAAAAAAAAAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAAbWRhdA==',
    ),
    (c) => c.charCodeAt(0),
  )
  const view = new DataView(header.buffer)
  view.setUint32(103, bytes) // iloc
  view.setUint32(196, width) // ispe
  view.setUint32(200, height)
  view.setUint32(242, bytes + 8) // mdat
  return header
}
export function applyLuma(base, pixels, stride) {
  for (let i = 0; i < pixels.length; i += stride) {
    const delta =
      pixels[i] - (0.299 * base[i] + 0.587 * base[i + 1] + 0.114 * base[i + 2])
    for (let j = i; j < i + 3; j++)
      pixels[j] = Math.round(Math.max(0, Math.min(255, base[j] + delta)))
  }
}

async function renderSeamless(preview, detail, width, height, isRes, blend = 1) {
  const canvas = makeCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const fg = await decode(detail)
  try {
    if (fg.width !== width || fg.height !== height)
      throw new Error('Unexpected AVIF dimensions')
    if (isRes) {
      const bg = await decode(preview)
      try {
        ctx.imageSmoothingEnabled = true
        ctx.imageSmoothingQuality = 'high'
        ctx.drawImage(bg, 0, 0, width, height)
      } finally {
        bg.close?.()
      }
      const base = ctx.getImageData(0, 0, width, height)
      ctx.drawImage(fg, 0, 0, width, height)
      const res = ctx.getImageData(0, 0, width, height)
      const b = base.data,
        r = res.data
      for (let i = 0; i < b.length; i += 4) {
        const dy = r[i] - 128
        r[i] = Math.max(0, Math.min(255, b[i] + dy))
        r[i + 1] = Math.max(0, Math.min(255, b[i + 1] + dy))
        r[i + 2] = Math.max(0, Math.min(255, b[i + 2] + dy))
        r[i + 3] = 255
      }
      restoreImageData(res, blend)
      ctx.putImageData(res, 0, 0)
    } else {
      ctx.drawImage(fg, 0, 0, width, height)
      const frame = ctx.getImageData(0, 0, width, height)
      restoreImageData(frame, blend)
      ctx.putImageData(frame, 0, 0)
    }
  } finally {
    fg.close?.()
  }
  return snapshot(canvas)
}

function bandCompositor(preview, width, height) {
  const canvas = makeCanvas(width, height)
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  let drawn = 0,
    ready = false
  return async function render(bands, count) {
    if (!ready) {
      const img = await decode(preview)
      ctx.drawImage(img, 0, 0, width, height)
      img.close?.()
      ready = true
    }
    while (drawn < count) {
      const { blob, y, h, mono } = bands[drawn]
      const band = await decode(blob)
      try {
        if (band.width !== width || band.height !== h)
          throw new Error('Unexpected AVIF dimensions')
        const base = mono && ctx.getImageData(0, y, width, h)
        ctx.drawImage(band, 0, y)
        if (mono) {
          const pixels = ctx.getImageData(0, y, width, h)
          applyLuma(base.data, pixels.data, 4)
          ctx.putImageData(pixels, 0, y)
        }
        drawn++
      } finally {
        band.close?.()
      }
    }
    return snapshot(canvas)
  }
}
