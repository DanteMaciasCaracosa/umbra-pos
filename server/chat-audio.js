import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'

export function buildFfmpegAudioArgs(inputPath, outputPath) {
  return [
    '-y',
    '-i', inputPath,
    '-vn',
    '-map_metadata', '-1',
    '-c:a', 'libopus',
    '-b:a', '32k',
    '-ar', '48000',
    '-ac', '1',
    '-f', 'ogg',
    outputPath,
  ]
}

export function createChatAudioConverter({
  spawnImpl = spawn,
  mkdtempImpl = mkdtemp,
  writeFileImpl = writeFile,
  readFileImpl = readFile,
  rmImpl = rm,
  tempRoot = tmpdir(),
  ffmpegPath = 'ffmpeg',
  timeoutMs = 20_000,
  maxInputBytes = 16 * 1024 * 1024,
  maxOutputBytes = 16 * 1024 * 1024,
} = {}) {
  return async function convertWebmToOgg(data) {
    if (!Buffer.isBuffer(data) || data.length === 0 || data.length > maxInputBytes) {
      throw new Error('El audio supera el límite permitido o está vacío.')
    }
    const directory = await mkdtempImpl(join(tempRoot, 'umbra-chat-audio-'))
    const inputPath = join(directory, 'entrada.webm')
    const outputPath = join(directory, 'salida.ogg')
    try {
      await writeFileImpl(inputPath, data, { mode: 0o600 })
      await new Promise((resolve, reject) => {
        let settled = false
        const finish = (error) => {
          if (settled) return
          settled = true
          clearTimeout(timer)
          error ? reject(error) : resolve()
        }
        const child = spawnImpl(ffmpegPath, buildFfmpegAudioArgs(inputPath, outputPath), {
          stdio: ['ignore', 'ignore', 'ignore'],
          shell: false,
        })
        const timer = setTimeout(() => {
          child.kill?.('SIGKILL')
          finish(new Error('La conversión del audio tardó demasiado.'))
        }, timeoutMs)
        timer.unref?.()
        child.once('error', () => finish(new Error('No se pudo iniciar la conversión de audio.')))
        child.once('close', (code) => {
          finish(code === 0 ? null : new Error('No se pudo convertir el audio.'))
        })
      })
      const output = await readFileImpl(outputPath)
      if (!output.length || output.length > maxOutputBytes) {
        throw new Error('El audio convertido supera el límite permitido.')
      }
      return output
    } finally {
      await rmImpl(directory, { recursive: true, force: true }).catch(() => {})
    }
  }
}
