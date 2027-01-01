#!/usr/bin/env node
import { writeFile } from 'node:fs/promises'
import { preview } from './encode.js'
import { pack } from './pack.js'

const args = process.argv.slice(2)
const packed = args[0] === '--pack'
const thumbnail = args[0] === '--thumbnail'
if (packed || thumbnail) args.shift()
const [input, output, budget = thumbnail ? '4096' : '1024', region, ...extra] =
  args
try {
  if (
    !input ||
    !output ||
    extra.length ||
    (thumbnail && region !== undefined) ||
    (region !== undefined && region.split(',').length !== 4)
  )
    throw new Error(
      'Usage: firstglimpse [--pack | --thumbnail] input.jpg output [bytes] [centerX,centerY,width,height]',
    )
  const [x, y, width, height] = region?.split(',').map(Number) ?? []
  const options = {
    bytes: Number(budget),
    focus: thumbnail
      ? null
      : region === undefined
        ? 'auto'
        : { x, y, width, height },
  }
  const result = packed
    ? await pack(input, { ...options, jpegtran: process.env.JPEGTRAN })
    : await preview(input, options)
  await writeFile(output, result.data, { flag: 'wx' })
  const detail = packed
    ? result.first +
      ' bytes to preview, ' +
      result.steps.length +
      ' region updates, ' +
      result.offsets.length +
      ' intermediate scans'
    : thumbnail
      ? 'standalone WebP'
      : result.focus.method + ' focus'
  console.log(result.bytes + ' bytes, ' + detail + ' → ' + output)
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
