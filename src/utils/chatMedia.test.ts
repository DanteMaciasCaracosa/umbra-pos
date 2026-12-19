import assert from 'node:assert/strict'
import test from 'node:test'
import {
  CHAT_UPLOAD_LIMITS,
  CHAT_STATIC_STICKER_LIMIT,
  chatUploadKind,
  chooseVoiceRecordingMimeType,
  isAnimatedWebpBytes,
  validateChatUploadFile,
  voiceRecordingExtension,
} from './chatMedia.ts'

test('clasifica y valida los tipos de archivo y sus límites de WhatsApp', async () => {
  assert.equal(chatUploadKind('image/jpeg'), 'image')
  assert.equal(chatUploadKind('image/webp'), 'sticker')
  assert.equal(chatUploadKind('audio/webm;codecs=opus'), 'audio')
  assert.equal(chatUploadKind('application/pdf'), 'document')
  assert.equal(chatUploadKind('application/x-msdownload'), null)
  assert.equal(await validateChatUploadFile({ name: 'foto.png', size: 5, type: 'image/png' }), null)
  assert.match(
    await validateChatUploadFile({ name: 'video.mp4', size: CHAT_UPLOAD_LIMITS.video + 1, type: 'video/mp4' }) || '',
    /16 MB/,
  )
  assert.match(await validateChatUploadFile({ name: 'x.exe', size: 10, type: 'application/x-msdownload' }) || '', /no se puede enviar/)

  const fakeStatic = {
    name: 'sticker.webp',
    size: CHAT_STATIC_STICKER_LIMIT + 1,
    type: 'image/webp',
    async arrayBuffer() {
      const bytes = new Uint8Array(this.size)
      bytes.set(new TextEncoder().encode('ANIM'), 20)
      return bytes.buffer
    },
  }
  assert.match(await validateChatUploadFile(fakeStatic) || '', /estáticos.*100 KB/)

  const animation = new Uint8Array(200 * 1024)
  const view = new DataView(animation.buffer)
  animation.set(new TextEncoder().encode('RIFF'), 0)
  view.setUint32(4, animation.length - 8, true)
  animation.set(new TextEncoder().encode('WEBP'), 8)
  animation.set(new TextEncoder().encode('ANIM'), 12)
  view.setUint32(16, 6, true)
  animation.set(new TextEncoder().encode('ANMF'), 26)
  view.setUint32(30, 16, true)
  animation.set(new TextEncoder().encode('JUNK'), 50)
  view.setUint32(54, animation.length - 58, true)
  assert.equal(isAnimatedWebpBytes(animation), true)
  assert.equal(await validateChatUploadFile({
    name: 'sticker-animado.webp',
    size: animation.length,
    type: 'image/webp',
    async arrayBuffer() { return animation.buffer },
  }), null)
})

test('elige un formato de voz compatible y una extensión legible', () => {
  assert.equal(chooseVoiceRecordingMimeType((mime) => mime === 'audio/webm;codecs=opus'), 'audio/webm;codecs=opus')
  assert.equal(chooseVoiceRecordingMimeType(() => false), '')
  assert.equal(voiceRecordingExtension('audio/mp4'), 'm4a')
  assert.equal(voiceRecordingExtension('audio/ogg'), 'ogg')
  assert.equal(voiceRecordingExtension('audio/webm'), 'webm')
})
