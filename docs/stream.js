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
          await paint(...job())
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
      previewSent = false
    const parts = []
    // SOI, APP15 marker and length, FG01, count, then up to six uint32 offsets.
    const header = new Uint8Array(11 + 6 * 4)
    const view = new DataView(header.buffer)
    for (;;) {
      const { value, done } = await reader.read()
      if (!current()) return false
      if (done) break
      if (size < header.length)
        header.set(value.subarray(0, header.length - size), size)
      size += value.length
      parts.push(value)
      if (!cuts && size >= header.length) {
        if (
          view.getUint32(0) !== 0xffd8ffef ||
          view.getUint32(6) !== 0x46473031 ||
          header[10] > 6
        )
          throw new TypeError('Expected a Firstglimpse packed JPEG')
        first = view.getUint16(4) + 4
        const count = header[10]
        cuts = Array.from({ length: count }, (_, i) =>
          view.getUint32(11 + 4 * i),
        )
        if (
          !count ||
          first <= 11 + count * 4 ||
          cuts.some((n, i) => n <= (cuts[i - 1] || first))
        )
          throw new TypeError('Invalid scan index')
      }
      if (!cuts || size < first) continue
      if (!previewSent) {
        previewSent = true
        schedule(() => [
          new Blob(parts).slice(11 + 4 * cuts.length, first, 'image/webp'),
          'preview',
          first,
        ])
      }
      let through
      while (next < cuts.length && size >= cuts[next]) through = cuts[next++]
      if (through)
        schedule(() => [
          new Blob([new Blob(parts).slice(0, through), end], {
            type: 'image/jpeg',
          }),
          'scan',
          through,
        ])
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
