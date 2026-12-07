import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import { clearDeviceLibrary, prepareDeviceLibrary } from '../src/accountData.ts'
import { openOutbox } from '../src/studyProgress.ts'

test('admin deletion requires explicit confirmation and a matching recently authenticated owner', async t => {
  const owner = crypto.randomUUID(), other = crypto.randomUUID()
  let handle, decision, adminStatus = 200
  const secrets = { SUPABASE_URL: 'https://test.invalid', SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'admin' }
  globalThis.Deno = { serve: fn => { handle = fn }, env: { get: key => secrets[key] } }
  t.after(() => { delete globalThis.Deno })
  await import('../supabase/functions/delete-account/index.ts')
  const checks = [], deletes = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url.endsWith('/rest/v1/rpc/authorize_account_deletion')) {
      checks.push(JSON.parse(init.body))
      assert.equal(init.headers.Authorization, 'Bearer caller')
      assert.equal(init.headers.apikey, 'anon')
      return decision instanceof Response ? decision : Response.json(decision)
    }
    assert.equal(init.method, 'DELETE')
    assert.equal(init.headers.Authorization, 'Bearer admin')
    assert.equal(url, secrets.SUPABASE_URL + '/auth/v1/admin/users/' + owner)
    deletes.push(url)
    return new Response(null, {status: adminStatus})
  })
  const request = (body, headers = {Authorization: 'Bearer caller'}) => handle(new Request('https://test.invalid', {
    method: 'POST', body: JSON.stringify(body), headers,
  }))
  const confirmation = {expectedOwner: owner, confirmed: true}
  assert.equal((await request(confirmation, {})).status, 401)
  assert.equal((await request(confirmation, {Origin: 'https://other.invalid'})).status, 403)
  assert.equal((await request({...confirmation, confirmed: false})).status, 400)
  assert.equal((await request({...confirmation, expectedOwner: 'invalid'})).status, 400)
  assert.equal(checks.length, 0)
  decision = new Response(null, {status: 403})
  assert.equal((await request(confirmation)).status, 403)
  decision = {status: 'reauthenticate'}
  assert.equal((await (await request(confirmation)).json()).code, 'reauthenticate')
  decision = {status: 'authorized', owner: other}
  assert.equal((await request(confirmation)).status, 403)
  assert.equal(deletes.length, 0)
  decision = {status: 'authorized', owner}
  adminStatus = 500
  assert.equal((await request(confirmation)).status, 502)
  adminStatus = 200
  assert.equal((await (await request(confirmation)).json()).deleted, true)
  decision = {status: 'deleted', owner}
  assert.equal((await (await request(confirmation)).json()).deleted, true)
  assert.equal(deletes.length, 2)
  assert.deepEqual(checks, Array(checks.length).fill({expected_owner: owner}))
})

test('device cleanup removes only the deleted workspace and switching account IDs starts fresh', async t => {
  const values = new Map([['recall-theme', 'dark'], ['recall-workspace-v1', 'legacy']])
  const store = {getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)}
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: store})
  globalThis.indexedDB = new IDBFactory()
  t.after(() => {
    delete globalThis.indexedDB
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
  await prepareDeviceLibrary('first')
  assert.equal(store.getItem('recall-workspace-v1'), 'legacy')
  store.setItem('recall-workspace-v2', 'cache')
  store.setItem('recall-library-imported', '1')
  const first = await openOutbox('first')
  const other = await openOutbox('other')
  t.after(() => { first.close(); other.close() })
  await prepareDeviceLibrary('other')
  assert.deepEqual((await indexedDB.databases()).map(d => d.name), ['recall-study-other'])
  assert.deepEqual([...values], [['recall-theme','dark'], ['recall-device-owner', 'other']])
  store.setItem('recall-workspace-v2', 'new cache')
  await clearDeviceLibrary('first')
  assert.equal(store.getItem('recall-workspace-v2'), 'new cache')
  await clearDeviceLibrary('other')
  await clearDeviceLibrary('other')
  assert.deepEqual(await indexedDB.databases(), [])
  assert.deepEqual([...values], [['recall-theme','dark']])
})
