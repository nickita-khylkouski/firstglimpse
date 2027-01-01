import fs from 'node:fs'
import sharp from 'sharp'
import { similarity } from '../score.js'
import { spawn } from 'node:child_process'
import { once } from 'node:events'

import { graph, graphHeight } from './graph.js'

const columns = [0, 1, 2]
const photos = ['golden', 'eagle']
const fps = 30
const dir = '.work/record/'
const gray = (file, i) =>
  sharp(file)
    .extract({ left: 6 + 606 * i, top: 54, width: 600, height: 480 })
    .resize(320, 256)
    .greyscale()
    .raw()
    .toBuffer()
for (const name of photos) {
  const { frames, start } = JSON.parse(fs.readFileSync(dir + name + '.json'))
  // Use each full JPEG as rendered by its own loading path. For the
  // standalone WebP, use the source JPEG at the WebP's screen position.
  const reference = await Promise.all(
    columns.map((i) =>
      gray(i === 2 ? dir + name + '-reference.png' : frames.at(-1)[0], i),
    ),
  )
  for (const i of [0, 1]) {
    const original = await gray(dir + name + '-reference.png', i)
    if (similarity(reference[i], original, 320).whole < 0.995)
      throw Error('Incomplete JPEG')
  }
  const blank = await gray(frames[0][0], 0)
  if (!blank.every((x) => x === blank[0]))
    throw Error('Waiting frame must be empty')
  const scores = []
  const queue = frames.entries()
  async function score() {
    for (const [j, [file, time]] of queue) {
      const pixels = await sharp(file)
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      const row = await Promise.all(
        columns.map(async (i) => {
          const sample = await sharp(pixels.data, { raw: pixels.info })
            .extract({ left: 6 + 606 * i, top: 54, width: 600, height: 480 })
            .resize(320, 256)
            .greyscale()
            .raw()
            .toBuffer()
          return sample.equals(blank)
            ? null
            : similarity(reference[i], sample, 320).whole
        }),
      )
      scores[j] = [time - start, ...row]
    }
  }
  await Promise.all([score(), score(), score()])
  fs.writeFileSync(dir + name + '-scores.json', JSON.stringify(scores))
  console.log(name, scores.at(-1))
}
async function make(short) {
  const timeline = [],
    tags = []
  for (const name of photos) {
    const { frames, start } = JSON.parse(fs.readFileSync(dir + name + '.json'))
    const scores = JSON.parse(fs.readFileSync(dir + name + '-scores.json'))
    const end = frames.at(-1)[1] - start
    let cursor = 0
    function segment(a, b, speed) {
      const from = timeline.length
      for (let i = 0; i < Math.round(((b - a) * fps) / speed); i++) {
        const time = start + a + (speed * i) / fps
        while (cursor + 1 < frames.length && frames[cursor + 1][1] <= time)
          cursor++
        timeline.push({
          file: frames[cursor][0],
          scores,
          elapsed: time - start,
        })
      }
      if (speed !== 1) tags.push([from, timeline.length - 1, speed])
    }
    if (short) {
      segment(-0.02, 1.55, 0.25)
      segment(1.55, 3.85, 1)
      segment(3.85, end - 0.75, 10)
      segment(end - 0.75, end + 2.15, 1)
    } else segment(-0.3, end + 1.7, 1)
    console.log(name, end, timeline.length / fps)
  }
  const font =
    process.env.FONT || '/System/Library/Fonts/Supplemental/Arial Bold.ttf'
  const filter = tags
    .map(
      ([a, b, s]) =>
        "drawtext=fontfile='" +
        font +
        "':text='" +
        s +
        "×':fontcolor=0x8be6d0:fontsize=24:x=873:y=16:enable='between(n," +
        a +
        ',' +
        b +
        ")'",
    )
    .concat([
      'scale=in_range=full:out_range=tv:out_color_matrix=bt709',
      'format=yuv420p',
    ])
    .join(',')
  const file =
    dir + 'firstglimpse-graph-' + (short ? 'demo' : 'real-time') + '.mp4'
  const ff = spawn(
    process.env.FFMPEG || 'ffmpeg',
    [
      '-loglevel',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pixel_format',
      'rgb24',
      '-video_size',
      '1824x' + (534 + graphHeight),
      '-framerate',
      '30',
      '-i',
      'pipe:0',
      '-vf',
      filter,
      '-an',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '16',
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-movflags',
      '+faststart',
      file,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  const done = once(ff, 'close')
  // Keep the browser pixels until a new capture arrives. Advance the
  // graph at video frame rate even on a long stretch with no paints.
  let previous, photo
  for (const { file, scores, elapsed } of timeline) {
    if (file !== previous) {
      photo = await sharp(file).removeAlpha().raw().toBuffer()
      previous = file
    }
    const plot = await sharp(graph(scores, elapsed))
      .removeAlpha()
      .raw()
      .toBuffer()
    for (const buf of [photo, plot]) {
      if (!ff.stdin.write(buf)) await once(ff.stdin, 'drain')
    }
  }
  ff.stdin.end()
  if ((await done)[0] !== 0) throw new Error('encoder failed')
  console.log(file, fs.statSync(file).size)
}
await make(true)
await make(false)
