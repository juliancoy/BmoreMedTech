import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker.js'

test('MedTech mounts shared governance pages and preserves authenticated API requests', async (t) => {
  const seen = []
  t.mock.method(globalThis, 'fetch', async (request) => {
    seen.push(request)
    return new Response('shared governance', { headers: { 'content-type': 'text/html' } })
  })
  const env = {
    PORTAL_SITE_ORIGIN: 'https://portal.example',
    ORG_API_ORIGIN: 'https://org.example',
    ASSETS: { fetch: async () => { throw new Error('Governance must not fall back to static assets') } },
  }
  for (const path of ['/governance', '/governance/roberts', '/governance/roberts/propose', '/governance/roberts/mot-123', '/governance/roberts/mot-123/amend']) {
    const response = await worker.fetch(new Request(`https://medtech.social${path}`), env)
    assert.equal(response.status, 200)
    assert.equal(seen.at(-1).url, 'https://portal.example/__portal_root/')
    assert.equal(seen.at(-1).headers.get('x-forwarded-host'), 'medtech.social')
  }
  for (const path of ['/api/governance/motions/mot-123/vote', '/api/org/api/governance/motions/mot-123/vote']) {
    await worker.fetch(new Request(`https://medtech.social${path}`, {
      method: 'POST',
      headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
      body: JSON.stringify({ choice: 'yea' }),
    }), env)
    const upstream = seen.at(-1)
    assert.equal(upstream.url, 'https://org.example/api/governance/motions/mot-123/vote')
    assert.equal(upstream.method, 'POST')
    assert.equal(upstream.headers.get('authorization'), 'Bearer test-token')
    assert.equal(upstream.headers.get('x-forwarded-host'), 'medtech.social')
    assert.deepEqual(await upstream.json(), { choice: 'yea' })
  }
})


test('organization pages stay on each tenant and keep authenticated requests intact', async (t) => {
  const seen = []
  t.mock.method(globalThis, 'fetch', async (request, options) => {
    if (typeof request === 'string') request = new Request(request, options)
    seen.push(request)
    if (new URL(request.url).pathname.startsWith('/api/network/orgs/public/')) return Response.json({ tenant_id: null, tenant_home_url: null })
    return new Response('<div id="root"></div>', { headers: { 'content-type': 'text/html' } })
  })
  const env = { ORG_API_ORIGIN: 'https://org.example', PORTAL_SITE_ORIGIN: 'https://portal.example', ASSETS: { fetch: async () => { throw new Error('Organization pages belong in OrgPortal') } } }
  for (const host of ['medtech.social']) {
    for (const path of ['/orgs/tedco', '/orgs/amplify-medtech', '/orgs/profile', '/orgs/register', '/create/non-profit']) {
      const response = await worker.fetch(new Request(`https://${host}${path}`, { headers: { cookie: 'session=fixture', authorization: 'Bearer fixture', accept: 'text/html' } }), env)
      assert.equal(response.status, 200)
      assert.equal(response.headers.has('location'), false)
      assert.equal(seen.at(-1).headers.get('x-forwarded-host'), host)
      assert.equal(seen.at(-1).headers.get('authorization'), 'Bearer fixture')
      assert.equal(seen.at(-1).headers.get('cookie'), 'session=fixture')
    }
  }
})

test('MedTech preserves the upstream chat WebSocket and its authentication protocol', async t => {
  const socket = { fixture: 'accepted-chat-socket' }
  const upstream = { status: 101, webSocket: socket, headers: new Headers({ 'sec-websocket-protocol': 'pidp.local-fixture' }) }
  t.mock.method(globalThis, 'fetch', async request => {
    assert.equal(request.url, 'https://chat.example/api/network/chat/conversations/local-room/socket')
    assert.equal(request.headers.get('upgrade'), 'websocket')
    assert.equal(request.headers.get('sec-websocket-protocol'), 'pidp.local-fixture')
    assert.equal(request.headers.get('x-forwarded-host'), 'medtech.social')
    return upstream
  })
  const result = await worker.fetch(new Request('https://medtech.social/api/chat/api/network/chat/conversations/local-room/socket', {
    headers: { upgrade: 'websocket', 'sec-websocket-protocol': 'pidp.local-fixture' },
  }), { CHAT_API_ORIGIN: 'https://chat.example' })
  assert.equal(result, upstream)
  assert.equal(result.webSocket, socket)
})


test('the removed organization claim page returns not found', async()=>{
 const response=await worker.fetch(new Request('https://medtech.social/orgs/lifetech/claim'),{ASSETS:{fetch:async()=>new Response('missing',{status:404})},ORGPORTAL_WEB:{fetch:async()=>{throw new Error('Claim forms must not be served')}}});
 assert.equal(response.status,404);
});
