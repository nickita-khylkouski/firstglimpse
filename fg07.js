const active = new WeakMap()
const urls = new WeakMap()
const resumers = new WeakMap()

/** Build the minimal 250-byte AVIF container header around raw AV1 OBU bytes. */
export function avifHeader(width, height, bytes) {
  const header = Uint8Array.from(
    atob(
      'AAAAHGZ0eXBhdmlmAAAAAG1pZjFhdmlmbWlhZgAAANZtZXRhAAAAAAAAACFoZGxyAAAAAAAAAABwaWN0AAAAAAAAAAAAAAAAAAAAACJpbG9jAAAAAERAAAEAAQAAAAAA+gABAAAAAAAAAAAAAAAjaWluZgAAAAAAAQAAABVpbmZlAgAAAAABAABhdjAxAAAAAA5waXRtAAAAAAABAAAAVmlwcnAAAAA4aXBjbwAAAAxhdjFDgQAMAAAAABRpc3BlAAAAAAAAAAAAAAAAAAAAEHBpeGkAAAAAAwgICAAAABZpcG1hAAAAAAAAAAEAAQOBAgMAAAAAbWRhdA==',
    ),
    (c) => c.charCodeAt(0),
  )
  const view = new DataView(header.buffer)
  view.setUint32(103, bytes)
  view.setUint32(196, width)
  view.setUint32(200, height)
  view.setUint32(242, bytes + 8)
  return header
}

function stageBlob(meta, st, srcBlob) {
  const obuLen = st.end - meta.dataStart
  if (st.slot !== 0xff) {
    const show = new Uint8Array([0x1a, 0x01, 0x80 | (st.slot << 4)])
    return new Blob(
      [
        avifHeader(meta.w, meta.h, obuLen + 3),
        srcBlob.slice(meta.dataStart, st.end),
        show,
      ],
      { type: 'image/avif' },
    )
  }
  return new Blob(
    [avifHeader(meta.w, meta.h, obuLen), srcBlob.slice(meta.dataStart, st.end)],
    { type: 'image/avif' },
  )
}

/** Release the last display URL and any saved Range prefix. */
export function release(img) {
  active.get(img)?.abort()
  resumers.delete(img)
  const url = urls.get(img)
  if (url) URL.revokeObjectURL(url)
  urls.delete(img)
}

/** Resume an FG07 image stopped at 4 KiB via HTTP Range (`bytes=4096-`). */
export async function upgrade(img, { signal, onFrame } = {}) {
  const resume = resumers.get(img)
  if (!resume) return false
  return resume({ signal, onFrame })
}

/**
 * Ultra-slim (~2 KB gzipped) progressive AV1 (FG07) reader.
 * Zero WebGL, zero canvas, zero legacy JPEG code — pure native Chrome/WebKit AV1.
 */
export async function stream(
  img,
  src = img.dataset.glimpse,
  { signal, onFrame, stopAt, range } = {},
) {
  if (!src) throw new TypeError('Expected an FG07 URL')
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

  async function paint(blob, type, bytes) {
    const url = URL.createObjectURL(blob)
    try {
      const frame = new Image()
      frame.src = url
      await frame.decode()
      if (!current() || (finished && type !== 'full')) return false
      const prev = urls.get(img)
      img.src = expected = url
      urls.set(img, url)
      if (prev) URL.revokeObjectURL(prev)
      onFrame?.({ type, bytes })
      return true
    } finally {
      if (urls.get(img) !== url) URL.revokeObjectURL(url)
    }
  }

  function schedule(job) {
    pending = job
    if (painting) return
    painting = true
    void (async () => {
      while (pending && current() && !finished) {
        const fn = pending
        pending = null
        try {
          await paint(...fn())
        } catch {
          /* Later stage can still decode. */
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
    const hdr = new Uint8Array(64)
    const view = new DataView(hdr.buffer)
    const parts = []
    let size = 0,
      meta = null

    for (;;) {
      const { value, done } = await reader.read()
      if (!current()) return false
      if (done) break
      if (size < hdr.length) hdr.set(value.subarray(0, hdr.length - size), size)
      size += value.length
      parts.push(value)
      if (!meta && size >= 14) {
        if (view.getUint32(0) !== 0x46473037)
          throw new TypeError('Expected an FG07 stream')
        const nStages = hdr[4] & 7
        const dataStart = 9 + nStages * 5
        if (nStages < 2 || dataStart > 64) throw new TypeError('Invalid FG07 header')
        if (size < dataStart) continue
        const w = view.getUint16(5),
          h = view.getUint16(7)
        const stages = []
        for (let i = 0; i < nStages; i++) {
          const end = view.getUint32(9 + i * 5)
          const slot = hdr[13 + i * 5]
          if (end <= (i ? stages[i - 1].end : dataStart))
            throw new TypeError('Invalid FG07 stage offset')
          stages.push({ end, slot })
        }
        meta = { w, h, dataStart, stages, stage: 0 }
      }
      if (!meta) continue
      while (meta.stage < meta.stages.length - 1 && size >= meta.stages[meta.stage].end) {
        const idx = meta.stage++
        const st = meta.stages[idx]
        const type = idx === 0 ? 'preview' : idx === 1 ? 'detail' : 'scan'
        if (stopAt === '4k' && st.end <= 4096 && meta.stages[idx + 1].end > 4096) {
          await reader.cancel().catch(() => {})
          if (savedPrefix) {
            const m = { ...meta }
            const status0 = response.status
            resumers.set(img, async ({ signal: upSig, onFrame: upFrame } = {}) => {
              const head = await savedPrefix
              let packed
              if (status0 === 200) {
                packed = head
              } else {
                const match = /^bytes 0-4095\/(\d+)$/.exec(contentRange || '')
                if (!match || head.size !== 4096) throw new Error('Invalid Range prefix')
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
                if (packed.size !== total) throw new Error('Incomplete FG07')
              }
              const url = URL.createObjectURL(stageBlob(m, m.stages.at(-1), packed))
              try {
                const frame = new Image()
                frame.src = url
                await frame.decode()
                const prev = urls.get(img)
                img.src = url
                urls.set(img, url)
                if (prev) URL.revokeObjectURL(prev)
                upFrame?.({ type: 'full', bytes: packed.size })
                return true
              } finally {
                if (urls.get(img) !== url) URL.revokeObjectURL(url)
              }
            })
          }
          const ok = await paint(stageBlob(meta, st, new Blob(parts)), type, st.end)
          finished = true
          return ok
        }
        const snap = new Blob(parts)
        schedule(() => [stageBlob(meta, st, snap), type, st.end])
      }
    }
    finished = true
    if (!meta || size < meta.stages.at(-1).end)
      throw new TypeError('Incomplete FG07 stream')
    return await paint(stageBlob(meta, meta.stages.at(-1), new Blob(parts)), 'full', size)
  } catch (error) {
    if (controller.signal.aborted) return false
    throw error
  } finally {
    if (!finished) controller.abort()
    finished = true
    signal?.removeEventListener('abort', abort)
    if (active.get(img) === controller) active.delete(img)
  }
}
