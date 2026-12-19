import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {
  matchesNoShowAppealSource,
  normalizeNoShowAppealInput,
  normalizeNoShowAppealStartInput,
  selectUniqueNoShowAppealSource,
} from './no-show-appeal.js'

const apiSource = readFileSync(fileURLToPath(new URL('./index.js', import.meta.url)), 'utf8')

test('el inicio acepta el teléfono con ID de plantilla opcional y valida IDs explícitos', () => {
  assert.deepEqual(normalizeNoShowAppealStartInput({
    telefono:'+52 (144) 3090-0016', providerMessageId:' wamid.appeal-1 ',
  }), {ok:true,value:{telefono:'5214430900016',providerMessageId:'wamid.appeal-1'}})
  assert.deepEqual(normalizeNoShowAppealStartInput({
    telefono:'+52 (144) 3090-0016',
  }), {ok:true,value:{telefono:'5214430900016',providerMessageId:''}})
  assert.equal(normalizeNoShowAppealStartInput({
    telefono:'5214430900016',providerMessageId:'x'.repeat(201),
  }).ok,false)
})

test('la resolución sin contexto solo selecciona una única notificación; nunca adivina', () => {
  const source={cita_id:'801',provider_message_id:'wamid.appeal-1'}
  assert.deepEqual(selectUniqueNoShowAppealSource([]),
    {ok:false,reason:'appeal_not_found'})
  assert.deepEqual(selectUniqueNoShowAppealSource([source]),{ok:true,source})
  assert.deepEqual(selectUniqueNoShowAppealSource([source,{...source,cita_id:'802'}]),
    {ok:false,reason:'appeal_ambiguous'})
})

test('appeal input trims fields, normalizes phone, and bounds the required justification', () => {
  assert.deepEqual(normalizeNoShowAppealInput({
    telefono:'+52 (144) 3090-0016', providerMessageId:' wamid.appeal-1 ',
    justificacion:'  Sí acudí y el gerente no registró mi visita.  ',
  }), {ok:true,value:{telefono:'5214430900016',providerMessageId:'wamid.appeal-1',
    justificacion:'Sí acudí y el gerente no registró mi visita.'}})
  for (const payload of [
    {telefono:'',providerMessageId:'wamid.1',justificacion:'Motivo válido para apelar'},
    {telefono:'+5214430900016',providerMessageId:'',justificacion:'Motivo válido para apelar'},
    {telefono:'+5214430900016',providerMessageId:'wamid.1',justificacion:'Muy breve'},
    {telefono:'+5214430900016',providerMessageId:'wamid.1',justificacion:'x'.repeat(1001)},
  ]) assert.equal(normalizeNoShowAppealInput(payload).ok,false)
})

test('an appeal is linked only to the matching provider notification, customer, citation, and no-show state', () => {
  const start='2026-10-01T18:00:00.000Z'
  const source={cita_id:'801',telefono:'+5214430900016',provider_message_id:'wamid.appeal-1',inicio:start}
  const cita={id:801,cliente_telefono:'5214430900016',status_cita:'inasistencia',inicio:start}
  const base={source,cita,telefono:'+5214430900016',providerMessageId:'wamid.appeal-1'}
  assert.equal(matchesNoShowAppealSource(base),true)
  assert.equal(matchesNoShowAppealSource({...base,source:{cita_id:'801',telefono:source.telefono,inicio:start}}),false,
    'sin el ID que debe devolver la consulta, no se puede validar la notificación')
  assert.equal(matchesNoShowAppealSource({...base,providerMessageId:'wamid.other'}),false)
  assert.equal(matchesNoShowAppealSource({...base,source:{...source,provider_message_id:null,legacy_unique:true}}),true,
    'legacy notifications are only accepted after the server proves the customer has one unlinked candidate')
  assert.equal(matchesNoShowAppealSource({...base,telefono:'+5215550000000'}),false)
  assert.equal(matchesNoShowAppealSource({...base,cita:{...cita,status_cita:'finalizada'}}),false)
  assert.equal(matchesNoShowAppealSource({...base,source:{...source,cita_id:'802'}}),false)
  assert.equal(matchesNoShowAppealSource({...base,cita:{...cita,inicio:'2026-10-02T18:00:00.000Z'}}),false,
    'el ID de notificación también debe corresponder a la fecha/hora de cita que se notificó')
})

test('la consulta de la apelación enviada recupera el ID de la notificación', () => {
  const routeStart=apiSource.indexOf("app.post('/internal/no-show-appeals', async")
  const routeEnd=apiSource.indexOf("app.post('/internal/no-show-appeals/:id/report-sent'",routeStart)
  assert.notEqual(routeStart,-1)
  assert.notEqual(routeEnd,-1)
  const routeSource=apiSource.slice(routeStart,routeEnd)
  const sourceQuery=routeSource.match(
    /`SELECT\s+([\s\S]*?)\s+FROM auto_inasistencia_notificaciones\s+WHERE provider_message_id=\$1 AND cancelled_at IS NULL/,
  )
  assert.ok(sourceQuery,'debe localizarse el SELECT no-legacy que busca la notificación por su ID')
  const columns=sourceQuery[1].split(',').map(column=>column.trim())
  assert.ok(columns.includes('provider_message_id'),
    'el SELECT debe devolver el ID que matchesNoShowAppealSource compara')
})

test('el backend valida el plazo al iniciar y permite terminar con el inicio previamente guardado', () => {
  assert.match(apiSource, /app\.post\('\/internal\/no-show-appeals\/start'/)
  assert.match(apiSource, /FROM auto_inasistencia_notificaciones[\s\S]{0,180}provider_message_id=\$1/)
  assert.match(apiSource, /inicio >= now\(\) - interval '24 hours'[\s\S]{0,60}AND inicio <= now\(\)/)
  assert.match(apiSource, /selectUniqueNoShowAppealSource/)
  assert.match(apiSource, /deadline:eligibility\.deadline, providerMessageId/)
  assert.match(apiSource, /now:existing\?\.initiated_at \|\| cita\.checked_at/)
  assert.match(apiSource, /INSERT INTO no_show_appeal_initiations/)
  assert.match(apiSource, /now:initiation\.initiated_at/)
  assert.match(apiSource, /error_code:'appeal_not_started_in_time'/)
  assert.match(apiSource, /FROM citas WHERE id=\$1 AND cliente_telefono=\$2 FOR SHARE/)
})
