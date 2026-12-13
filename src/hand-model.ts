import { FilesetResolver, GestureRecognizer } from '@mediapipe/tasks-vision'
import simdLoader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url'
import simdWasm from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url'
import plainLoader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url'
import plainWasm from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url'
import { HAND } from './hand-config'

export async function loadHandModel() {
  const simd = await FilesetResolver.isSimdSupported()
  return GestureRecognizer.createFromOptions({
    wasmLoaderPath: simd ? simdLoader : plainLoader,
    wasmBinaryPath: simd ? simdWasm : plainWasm,
  }, {
    baseOptions: {
      modelAssetPath: `${import.meta.env.BASE_URL}models/gesture-recognizer.task`,
      delegate: 'CPU',
    },
    runningMode: 'VIDEO',
    numHands: 1,
    minHandDetectionConfidence: HAND.detection,
    minHandPresenceConfidence: HAND.presence,
    minTrackingConfidence: HAND.tracking,
  })
}
