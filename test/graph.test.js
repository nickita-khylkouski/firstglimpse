import test from 'node:test'
import assert from 'node:assert/strict'
import { graph } from '../record/graph.js'

test('each trace starts at first paint and holds until the next visible change', () => {
  const samples = [
    [-0.1, null, null, null],
    [0.3, null, 0.75, null],
    [0.7, null, 0.82, null],
    [1.1, 0.6, 0.82, 0.9],
  ]
  const plot = (t) => graph(samples, t).toString()
  assert.doesNotMatch(plot(0.1), /<circle/)
  assert.equal(plot(0.5).match(/<circle/g).length, 1)
  const future = [...samples.slice(0, 2), [1.1, 1, 1, 1]]
  assert.deepEqual(graph(samples, 0.5), graph(future, 0.5))
  assert.match(plot(0.8), /<path d="M[\d.]+ [\d.]+H[\d.]+V[\d.]+H[\d.]+"/)
  assert.equal(plot(1.1).match(/<circle/g).length, 3)
  assert.deepEqual(graph(samples, 2), graph(samples, 1.1))
  assert.doesNotMatch(plot(1.1), /SSIM|0\.82|behind|Highest/)
})
