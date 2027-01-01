// The cascade is CPU-bound and defines globals. Keep it off the caller's thread.
import { workerData, parentPort } from 'node:worker_threads'
import detector from 'face-detector-self-contained'

const { data, width, height } = workerData
const faces = detector
  .runFaceDetector(data, width, height)
  .filter(([, , , confidence]) => confidence >= 25)
  .sort((a, b) => b[2] * b[3] - a[2] * a[3])
parentPort.postMessage(faces[0])
