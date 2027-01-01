const active = new WeakMap()

/**
 * Upgrade a preview <img> in place after the full image decodes.
 * Returns false if the caller reused the image or cancelled the upgrade.
 */
export async function upgrade(img, src = img.dataset.full, { signal } = {}) {
  if (
    !src ||
    img.hasAttribute('srcset') ||
    img.parentElement?.localName === 'picture'
  )
    throw new TypeError(
      'Expected a single full URL and a plain img without srcset',
    )
  const request = {}
  const initial = img.src
  active.set(img, request)
  const current = () =>
    !signal?.aborted && active.get(img) === request && img.src === initial
  try {
    // Respect native lazy loading. A broken preview should still get the full image.
    if (initial) await img.decode().catch(() => {})
    if (!current()) return false
    const full = new Image()
    if (img.crossOrigin !== null) full.crossOrigin = img.crossOrigin
    full.referrerPolicy = img.referrerPolicy
    full.src = src
    await full.decode()
    if (!current()) return false
    img.src = full.src
    return true
  } finally {
    if (active.get(img) === request) active.delete(img)
  }
}
