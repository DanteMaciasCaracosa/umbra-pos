import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { readPinsFromEnv } from './env-pins.js'

test('lee ambos PIN del entorno sin valores por defecto', () => {
  const pins = readPinsFromEnv({ ADMIN_PIN: '111111', GERENTE_PIN: '222222' })
  assert.deepEqual(pins, { adminPin: '111111', gerentePin: '222222' })
})

test('ignora espacios sobrantes alrededor del PIN', () => {
  const pins = readPinsFromEnv({ ADMIN_PIN: ' 111111 ', GERENTE_PIN: '222222\n' })
  assert.deepEqual(pins, { adminPin: '111111', gerentePin: '222222' })
})

test('si falta ADMIN_PIN, GERENTE_PIN o ambos, el servidor no arranca', () => {
  assert.throws(() => readPinsFromEnv({ GERENTE_PIN: '222222' }), /ADMIN_PIN/)
  assert.throws(() => readPinsFromEnv({ ADMIN_PIN: '111111' }), /GERENTE_PIN/)
  assert.throws(() => readPinsFromEnv({}), /ADMIN_PIN y GERENTE_PIN/)
  assert.throws(() => readPinsFromEnv({ ADMIN_PIN: '   ', GERENTE_PIN: '' }), /ADMIN_PIN y GERENTE_PIN/)
})

test('el error nunca revela el valor del otro PIN', () => {
  assert.throws(
    () => readPinsFromEnv({ GERENTE_PIN: '222222' }),
    (error) => !String(error.message).includes('222222'),
  )
})

test('server/index.js no vuelve a traer PIN escritos en el código', () => {
  const source = readFileSync(new URL('./index.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /process\.env\.(ADMIN_PIN|GERENTE_PIN)\s*\|\|/)
  assert.doesNotMatch(source, /(ADMIN_PIN|GERENTE_PIN)\s*=\s*['"`]\d+['"`]/)
  assert.match(source, /readPinsFromEnv\(/)
})
