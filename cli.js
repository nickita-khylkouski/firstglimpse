#!/usr/bin/env node
import sharp from 'sharp'
import { writeFile } from 'node:fs/promises'
import { preview } from './encode.js'
import { pack } from './pack.js'

const args = process.argv.slice(2)
const bands = args[0] === '--pack-4k'
const avif = args[0] === '--pack-avif'
const packed = bands || avif || args[0] === '--pack'
const thumbnail = args[0] === '--thumbnail'
if (packed || thumbnail) args.shift()
const [input, output, ...optionsArgs] = args
const budget = bands || avif
  ? '4096'
  : (optionsArgs.shift() ?? (thumbnail ? '4096' : '1024'))
const [region, ...extra] = optionsArgs
try {
  if (
    !input ||
    !output ||
    extra.length ||
    (thumbnail && region !== undefined) ||
    (region !== undefined && region.split(',').length !== 4)
  )
    throw new Error(
      'Usage: firstglimpse [--pack-4k | --pack-avif | --pack | --thumbnail] input.jpg output [bytes] [centerX,centerY,width,height]',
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
  // AV1 can choose different encodings with different worker counts.
  if (bands || avif) sharp.concurrency(1)
  const result = packed
    ? await pack(input, {
        ...options,
        format: avif ? 'avif' : 'jpeg',
        details: bands ? 'bands' : true,
        jpegtran: process.env.JPEGTRAN,
      })
    : await preview(input, options)
  await writeFile(output, result.data, { flag: 'wx' })
  const detail = avif
    ? result.first + ' bytes to preview, 4 KiB neural detail, full AVIF'
    : packed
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
