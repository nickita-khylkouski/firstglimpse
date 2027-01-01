// Same colors as the three column headings. Time expands near the start
// so the first few hundred milliseconds stay visible in the complete trace.
const colors = ['#b7d5ff', '#8be6d0', '#f8c376']
export const graphHeight = 188

export function graph(samples, now) {
  const end = Math.max(24, Math.ceil(samples.at(-1)[0]))
  const time = Math.min(samples.at(-1)[0], Math.max(0, now))
  const x = (t) =>
    (164 + (1628 * Math.log1p(2 * t)) / Math.log1p(2 * end)).toFixed(2)
  // Both clips use the same fixed scale, independent of future frames.
  const floor = 0.65
  const y = (score) => (23 + ((1 - score) * 125) / (1 - floor)).toFixed(2)
  const head = x(time)
  const ticks = [0, 0.25, 0.5, 1, 2, 4, 8, 16, 24].filter((t) => t <= end)
  const grid = ticks
    .map(
      (t) => `
    <path d="M${x(t)} 22 V148" stroke="#293342"/>
    <text x="${x(t)}" y="178" text-anchor="middle">${t}s</text>`,
    )
    .join('')
  const lines = colors.map((color, i) => {
    let path = '',
      last = null
    for (const sample of samples) {
      if (sample[0] > time) break
      const score = sample[i + 1]
      if (score === last) continue
      if (last !== null) path += 'H' + x(sample[0])
      if (score !== null)
        path += (last === null ? 'M' + x(sample[0]) + ' ' : 'V') + y(score)
      last = score
    }
    if (!path) return ''
    if (last !== null) path += 'H' + head
    return `<path d="${path}" fill="none" stroke="${color}" stroke-width="${i === 0 ? 7 : 5}" stroke-linejoin="round"/>`
  })
  const latest = samples.findLast((row) => row[0] <= time)
  const dots = colors.map((color, i) =>
    !latest || latest[i + 1] === null
      ? ''
      : `<circle cx="${head}" cy="${y(latest[i + 1])}" r="${i === 0 ? 11 : 7}" fill="${color}" stroke="#10151e" stroke-width="2"/>`,
  )
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1824" height="${graphHeight}" font-family="Arial" font-size="23" fill="#abbacf">
    <rect width="100%" height="100%" fill="#10151e"/>
    ${grid}
    <path d="M164 23H1792 M164 148H1792" stroke="#415065" stroke-width="1.5"/>
    <path d="M164 85H1792" stroke="#354157" stroke-dasharray="5 7"/>
    <text x="16" y="31" fill="#e1e9f5">Full match</text>
    <text x="16" y="151">Less similar</text>
    <path d="M${head} 14V150" stroke="#8394a9" stroke-width="2" opacity=".68"/>
    ${lines.join('')}${dots.join('')}
  </svg>`)
}
