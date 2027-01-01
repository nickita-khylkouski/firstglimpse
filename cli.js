#!/usr/bin/env node
import { writeFile } from 'node:fs/promises'
import { preview } from './encode.js'

const [input, output, budget = '1024', region, ...extra] = process.argv.slice(2)
try {
  if (
    !input ||
    !output ||
    extra.length ||
    (region && region.split(',').length !== 4)
  )
    throw new Error(
      'Usage: firstglimpse input.jpg preview.webp [bytes] [centerX,centerY,width,height]',
    )
  const [x, y, width, height] = region?.split(',').map(Number) ?? []
  const result = await preview(input, {
    bytes: Number(budget),
    focus: region === undefined ? 'auto' : { x, y, width, height },
  })
  await writeFile(output, result.data, { flag: 'wx' })
  console.log(
    result.bytes + ' bytes, ' + result.focus.method + ' focus → ' + output,
  )
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
