import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { buildFfmpegAudioArgs, createChatAudioConverter } from './chat-audio.js'

const ffmpegPath = process.env.FFMPEG_PATH || 'ffmpeg'
const hasFfmpeg = spawnSync(ffmpegPath, ['-version'], { stdio: 'ignore' }).status === 0

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { shell: false, stdio: ['ignore', 'pipe', 'ignore'] })
    const chunks = []
    child.stdout.on('data', (chunk) => chunks.push(Buffer.from(chunk)))
    child.once('error', reject)
    child.once('close', (code) => {
      if (code === 0) resolve(Buffer.concat(chunks))
      else reject(new Error('No se pudo generar audio sintético para la prueba.'))
    })
  })
}

test('construye argumentos de ffmpeg sin shell y normaliza a OGG/Opus', () => {
  const args = buildFfmpegAudioArgs('/tmp/entrada.webm', '/tmp/salida.ogg')
  assert.deepEqual(args, [
    '-y', '-i', '/tmp/entrada.webm', '-vn', '-map_metadata', '-1',
    '-c:a', 'libopus', '-b:a', '32k', '-ar', '48000', '-ac', '1',
    '-f', 'ogg', '/tmp/salida.ogg',
  ])
})

test('inyecta proceso y temporales, devuelve el audio convertido y siempre limpia', async () => {
  const calls = []
  const output = Buffer.from('ogg')
  const converter = createChatAudioConverter({
    tempRoot: '/tmp',
    ffmpegPath: 'ffmpeg-prueba',
    mkdtempImpl: async (path) => { calls.push(['mkdtemp', path]); return '/tmp/umbra-audio-prueba' },
    writeFileImpl: async (...args) => calls.push(['write', ...args]),
    readFileImpl: async (path) => { calls.push(['read', path]); return output },
    rmImpl: async (...args) => calls.push(['rm', ...args]),
    spawnImpl: (command, args, options) => {
      calls.push(['spawn', command, args, options])
      const child = new EventEmitter()
      child.kill = () => calls.push(['kill'])
      queueMicrotask(() => child.emit('close', 0))
      return child
    },
  })

  assert.deepEqual(await converter(Buffer.from('webm')), output)
  assert.equal(calls.find(([name]) => name === 'spawn')[1], 'ffmpeg-prueba')
  assert.equal(calls.find(([name]) => name === 'spawn')[3].shell, false)
  assert.ok(calls.some(([name]) => name === 'rm'))
})

test('convierte audio WebM real a OGG/Opus cuando ffmpeg está disponible', {
  skip: !hasFfmpeg,
}, async () => {
  const webm = await runFfmpeg([
    '-hide_banner', '-loglevel', 'error',
    '-f', 'lavfi', '-i', 'sine=frequency=1000:duration=0.1',
    '-c:a', 'libopus', '-f', 'webm', 'pipe:1',
  ])
  const converter = createChatAudioConverter({ tempRoot: tmpdir(), ffmpegPath })
  const ogg = await converter(webm)
  assert.equal(ogg.subarray(0, 4).toString('ascii'), 'OggS')
  assert.ok(ogg.length > 0)
})
