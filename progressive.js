import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const script = fileURLToPath(new URL('./firstglimpse.scans', import.meta.url))

const compact = fileURLToPath(new URL('./compact.scans', import.meta.url))

// Optional build-time optimization. jpegtran copies quantized coefficients,
// preserving the source without another lossy encode.
export async function progressive(input, { jpegtran = 'jpegtran' } = {}) {
  const original = typeof input === 'string' ? await readFile(input) : input
  const info = await sharp(original).metadata()
  if (info.format !== 'jpeg' || info.channels !== 3)
    throw new TypeError('Expected a three-channel JPEG')
  const data = await new Promise((resolve, reject) => {
    const job = execFile(
      jpegtran,
      [
        '-copy',
        'all',
        '-optimize',
        '-scans',
        info.width * info.height < 320000 ? compact : script,
      ],
      {
        encoding: 'buffer',
        maxBuffer: Math.max(1024 * 1024, original.length * 2),
      },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    )
    job.stdin.on('error', (error) => {
      if (error.code !== 'EPIPE') reject(error)
    })
    job.stdin.end(original)
  })
  // Some photos gain too much overhead from additional scans. Keep the
  // original progression when the new schedule costs more than 3%.
  if (info.isProgressive && data.length > original.length * 1.03)
    return original
  const decode = (buf) => sharp(buf).rotate().raw().toBuffer()
  if (!(await decode(original)).equals(await decode(data)))
    throw new Error('JPEG scan conversion changed decoded pixels')
  return data
}
