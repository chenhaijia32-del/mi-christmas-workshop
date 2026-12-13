import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'

const source = 'https://storage.googleapis.com/mediapipe-models/gesture_recognizer/gesture_recognizer/float16/1/gesture_recognizer.task'
const sha256 = '97952348cf6a6a4915c2ea1496b4b37ebabc50cbbf80571435643c455f2b0482'
const response = await fetch(source, { signal: AbortSignal.timeout(60000) })
if (!response.ok) throw new Error(`MediaPipe model: HTTP ${response.status}`)
const model = Buffer.from(await response.arrayBuffer())
if (createHash('sha256').update(model).digest('hex') !== sha256) throw new Error('MediaPipe model checksum mismatch')
await mkdir(new URL('../public/models/', import.meta.url), { recursive: true })
await writeFile(new URL('../public/models/gesture-recognizer.task', import.meta.url), model)
console.log('MediaPipe model verified and saved')
