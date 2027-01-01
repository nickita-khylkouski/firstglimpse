const active = new WeakMap()
const urls = new WeakMap()
const end = new Uint8Array([255, 217])

/** Release the last display URL when removing a streamed image. */
export function release(img) {
  active.get(img)?.abort()
  const url = urls.get(img)
  if (url) URL.revokeObjectURL(url)
  urls.delete(img)
}

/** Fetch one packed JPEG, coalescing intermediate decodes on fast links. */
export async function stream(
  img,
  src = img.dataset.glimpse,
  { signal, onFrame } = {},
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
    const response = await fetch(src, {
      signal: controller.signal,
      referrerPolicy: img.referrerPolicy,
      credentials:
        img.crossOrigin === 'use-credentials' ? 'include' : 'same-origin',
    })
    if (!response.ok)
      throw new Error('Image request failed (' + response.status + ')')
    if (!response.body) throw new TypeError('Empty image response')
    const reader = response.body.getReader()
    let size = 0,
      first = 0,
      cuts = null,
      next = 0,
      base,
      render,
      cursor,
      compact = false,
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
      if (!cuts && size >= 35) {
        if (
          view.getUint32(0) !== 0xffd8ffef ||
          ![0x46473031, 0x46473032, 0x46473033].includes(view.getUint32(6))
        )
          throw new TypeError('Expected a Firstglimpse packed JPEG')
        first = view.getUint16(4) + 4
        compact = view.getUint32(6) === 0x46473033
        const count = header[10] & 15
        detailCount = header[10] >> 4
        if (
          count > 6 ||
          detailCount > 4 ||
          (detailCount && (view.getUint32(6) !== 0x46473032 || first > 1024))
        )
          throw new TypeError('Invalid packed header')
        cuts = Array.from({ length: count }, (_, i) =>
          view.getUint32(11 + 4 * i),
        )
        if (
          !count ||
          first <= 11 + count * 4 + (compact ? 4 : 0) ||
          (compact && first > 1024) ||
          cuts.some((n, i) => n <= (cuts[i - 1] || first))
        )
          throw new TypeError('Invalid scan index')
      }
      if (!cuts || size < first) continue
      if (!base) {
        base = new Blob(parts).slice(
          11 + 4 * cuts.length + (compact ? 4 : 0),
          first,
          'image/webp',
        )
        cursor = first
        schedule(() => [base, 'preview', first])
      }
      while (patches.length < detailCount && size >= cursor + 16) {
        if (cursor + 16 > header.length)
          throw new TypeError('Invalid detail header')
        const start = cursor + (patches.length ? 16 : 20)
        const through = cursor + 2 + view.getUint16(cursor + 2)
        if (
          view.getUint16(cursor) !== 0xffef ||
          through > 4096 ||
          through <= start ||
          through >= cuts[0]
        )
          throw new TypeError('Invalid detail segment')
        if (size < through) break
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
      if (through === cuts[0] && render && header[first + 19]) {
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
    if (!cuts || size <= cuts.at(-1))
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
    finished = true
    observer.disconnect()
    signal?.removeEventListener('abort', abort)
    controller.abort()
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
