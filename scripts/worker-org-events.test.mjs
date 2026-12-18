import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import worker from '../worker.js'

test('LifeTech moves OrgPortal pages to the portal domain', async () => {
  const source = await readFile(new URL('../../OrgPortal/web/src/ui/router/createAppRouter.tsx', import.meta.url), 'utf8')
  const localPaths = new Set(['/', '/index.html', '/about', '/about.html', '/calendar', '/calendar.html', '/branding', '/branding.html', '/org-events', '/medtech-events', '/onboarding', '/availability', '/availability/:id'])
  const env = { SITE_BRAND: 'lifetech', ASSETS: { fetch: async () => { throw new Error('Portal pages must not use landing assets') } } }
  for (const [, pattern] of source.matchAll(/path:\s*'([^']+)'/g)) {
    if (pattern === '*' || localPaths.has(pattern)) continue
    const path = pattern.replace(/:[^/]+/g, 'example')
    const response = await worker.fetch(new Request('https://lifetech.fyi' + path + '?source=event', { headers: { accept: 'text/html' } }), env)
    assert.equal(response.status, 302, path)
    assert.equal(response.headers.get('location'), 'https://orgportal.cc' + path + '?source=event' + (path === '/users/login' ? '&next=%2Forgs%2Flifetech' : ''), path)
  }
  for (const path of ['/onboarding', '/availability', '/availability/existing']) {
    const response = await worker.fetch(new Request('https://lifetech.fyi' + path + '?source=old'), env)
    assert.equal(response.headers.get('location'), 'https://orgportal.cc/orgs/lifetech' + path + '?source=old')
  }
  for (const path of ['/org-events', '/medtech-events/']) {
    const response = await worker.fetch(new Request('https://lifetech.fyi' + path), env)
    assert.equal(response.headers.get('location'), 'https://orgportal.cc/orgs/lifetech?tab=events')
  }
})

test('LifeTech serves calendar and branding locally with canonical URLs', async () => {
  const env = {
    SITE_BRAND: 'lifetech',
    ASSETS: { fetch: async request => new Response(new URL(request.url).pathname) },
  }
  for (const path of ['/calendar', '/branding']) {
    const response = await worker.fetch(new Request('https://lifetech.fyi' + path), env)
    assert.equal(response.status, 200)
    assert.equal(await response.text(), path)
    for (const suffix of ['.html', '/']) {
      const alias = await worker.fetch(new Request('https://lifetech.fyi' + path + suffix + '?source=old'), env)
      assert.equal(alias.status, 301)
      assert.equal(alias.headers.get('location'), 'https://lifetech.fyi' + path + '?source=old')
    }
  }
})

test('LifeTech Worker proxies public OrgPortal event feeds through the same origin', async (t) => {
  t.mock.method(globalThis, 'fetch', async (request) => {
    const url = new URL(request.url)
    assert.equal(url.href, 'https://org.example/api/network/orgs/public/lifetech/events?upcoming_only=true&hosted_only=true&limit=120')
    assert.equal(request.headers.get('x-forwarded-host'), 'lifetech.fyi')
    return Response.json([{ title: 'LifeTech Formational Event' }], {
      headers: { 'cache-control': 'no-store' },
    })
  })

  const response = await worker.fetch(
    new Request('https://lifetech.fyi/api/org/api/network/orgs/public/lifetech/events?upcoming_only=true&hosted_only=true&limit=120'),
    { ORG_API_ORIGIN: 'https://org.example', ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } },
  )

  assert.equal(response.status, 200)
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
  assert.deepEqual(await response.json(), [{ title: 'LifeTech Formational Event' }])
})

test('LifeTech forwards MCP discovery and one-click unsubscribe to the existing organization API', async t => {
  const seen = []
  t.mock.method(globalThis, 'fetch', async request => {
    seen.push(request)
    return Response.json({ ok: true })
  })
  const env = { SITE_BRAND: 'lifetech', ORG_API_ORIGIN: 'https://org.example' }
  const mcpPath = '/.well-known/oauth-protected-resource/api/org/mcp'
  const discovery = await worker.fetch(new Request('https://lifetech.fyi' + mcpPath), env)
  assert.equal(discovery.status, 200)
  assert.equal(seen[0].url, 'https://org.example' + mcpPath)
  const unsubscribe = await worker.fetch(new Request('https://lifetech.fyi/api/org/api/email/unsubscribe?token=fixture', {
    method: 'POST', body: 'List-Unsubscribe=One-Click',
  }), env)
  assert.equal(unsubscribe.status, 200)
  assert.equal(seen[1].url, 'https://org.example/api/email/unsubscribe?token=fixture')
  assert.equal(seen[1].headers.get('x-forwarded-host'), 'lifetech.fyi')
  assert.equal(await seen[1].text(), 'List-Unsubscribe=One-Click')
})

test('LifeTech mounts shared governance pages and preserves authenticated API requests', async (t) => {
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
    const response = await worker.fetch(new Request(`https://lifetech.fyi${path}`), env)
    assert.equal(response.status, 200)
    assert.equal(seen.at(-1).url, 'https://portal.example/__portal_root/')
    assert.equal(seen.at(-1).headers.get('x-forwarded-host'), 'lifetech.fyi')
  }
  for (const path of ['/api/governance/motions/mot-123/vote', '/api/org/api/governance/motions/mot-123/vote']) {
    await worker.fetch(new Request(`https://lifetech.fyi${path}`, {
      method: 'POST',
      headers: { authorization: 'Bearer test-token', 'content-type': 'application/json' },
      body: JSON.stringify({ choice: 'yea' }),
    }), env)
    const upstream = seen.at(-1)
    assert.equal(upstream.url, 'https://org.example/api/governance/motions/mot-123/vote')
    assert.equal(upstream.method, 'POST')
    assert.equal(upstream.headers.get('authorization'), 'Bearer test-token')
    assert.equal(upstream.headers.get('x-forwarded-host'), 'lifetech.fyi')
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
  for (const host of ['lifetech.fyi', 'medtech.social']) {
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

test('PIdP avatar cache headers survive the tenant proxy while session responses remain uncached', async t => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async request => {
    const headers = new Headers({ 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable', etag: '"avatar-v1"' })
    if (request.url.includes('/session')) headers.append('set-cookie', 'session=fixture; Domain=id.example; Secure; HttpOnly')
    const conditional = request.headers.has('if-none-match')
    return new Response(conditional ? null : 'avatar-bytes', { status: conditional ? 304 : 200, headers })
  }
  t.after(() => { globalThis.fetch = originalFetch })
  const env = { SITE_BRAND: 'lifetech', PIDP_PROXY_ORIGIN: 'https://id.example' }
  const image = await worker.fetch(new Request('https://lifetech.fyi/pidp/avatars/member/photo.jpg'), env)
  assert.equal(image.headers.get('cache-control'), 'public, max-age=31536000, immutable')
  assert.equal(image.headers.get('etag'), '"avatar-v1"')
  const conditional = await worker.fetch(new Request('https://lifetech.fyi/pidp/avatars/member/photo.jpg', { headers: { 'if-none-match': '"avatar-v1"' } }), env)
  assert.equal(conditional.status, 304)
  assert.equal(conditional.headers.get('cache-control'), 'public, max-age=31536000, immutable')
  const session = await worker.fetch(new Request('https://lifetech.fyi/pidp/auth/session'), env)
  assert.equal(session.headers.get('cache-control'), 'no-store')
  assert.match(session.headers.get('set-cookie'), /session=fixture/)
  const withCookie = await worker.fetch(new Request('https://lifetech.fyi/pidp/avatars/member/session.jpg'), env)
  assert.equal(withCookie.headers.get('cache-control'), 'no-store')
})

test('LifeTech preserves the upstream chat WebSocket and its authentication protocol', async t => {
  const socket = { fixture: 'accepted-chat-socket' }
  const upstream = { status: 101, webSocket: socket, headers: new Headers({ 'sec-websocket-protocol': 'pidp.local-fixture' }) }
  t.mock.method(globalThis, 'fetch', async request => {
    assert.equal(request.url, 'https://chat.example/api/network/chat/conversations/local-room/socket')
    assert.equal(request.headers.get('upgrade'), 'websocket')
    assert.equal(request.headers.get('sec-websocket-protocol'), 'pidp.local-fixture')
    assert.equal(request.headers.get('x-forwarded-host'), 'lifetech.fyi')
    return upstream
  })
  const result = await worker.fetch(new Request('https://lifetech.fyi/api/chat/api/network/chat/conversations/local-room/socket', {
    headers: { upgrade: 'websocket', 'sec-websocket-protocol': 'pidp.local-fixture' },
  }), { CHAT_API_ORIGIN: 'https://chat.example' })
  assert.equal(result, upstream)
  assert.equal(result.webSocket, socket)
})


test('LifeTech slug homepage redirects signed-in and public navigation to the domain root', async () => {
  const env = { SITE_BRAND: 'lifetech', ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } };
  for (const cookie of ['', 'pidp_session=fixture']) {
    for (const method of ['GET', 'HEAD']) {
      const response = await worker.fetch(new Request('https://lifetech.fyi/portals/lifetech/?source=logo', { method, headers: { cookie } }), env);
      assert.equal(response.status, 301);
      assert.equal(response.headers.get('location'), 'https://lifetech.fyi/?source=logo');
    }
  }
  const post = await worker.fetch(new Request('https://lifetech.fyi/portals/lifetech', { method: 'POST' }), env);
  assert.equal(post.status, 405);
});


test('LifeTech event API imports the Eventbrite social preview image', async t => {
  t.mock.method(globalThis, 'fetch', async request => {
    const url = typeof request === 'string' ? request : request.url
    if (url === 'https://org.example/api/network/events/public/pitch') return Response.json({ title: 'Pitch', source_url: 'https://www.eventbrite.com/e/pitch-123', social_image_url: null })
    if (url === 'https://www.eventbrite.com/e/pitch-123') return new Response('<meta property="og:image" content="https://img.evbuc.com/pitch.jpg">', { headers: { 'content-type': 'text/html' } })
    throw new Error(`Unexpected fetch ${url}`)
  })
  const response = await worker.fetch(new Request('https://lifetech.fyi/api/org/api/network/events/public/pitch'), { ORG_API_ORIGIN: 'https://org.example' })
  assert.equal(response.status, 200)
  assert.equal((await response.json()).social_image_url, 'https://img.evbuc.com/pitch.jpg')
})

test('pitch event API uses the same original Amplify artwork', async t => {
  t.mock.method(globalThis, 'fetch', async request => Response.json({
    slug: 'medtech-startup-pitch-competition-eventbri', title: 'MedTech Startup Pitch Competition', image_url: null, social_image_url: null,
  }))
  const response = await worker.fetch(new Request('https://lifetech.fyi/api/org/api/network/events/public/medtech-startup-pitch-competition-eventbri'), { ORG_API_ORIGIN: 'https://org.example' })
  const event = await response.json()
  const expected = 'https://lifetech.fyi/event-preview/medtech-pitch-competition-20261008.jpg'
  assert.equal(event.image_url, expected)
  assert.equal(event.social_image_url, expected)
  assert.equal(response.headers.get('cache-control'), 'no-store')
})


test('the removed organization claim page returns not found', async()=>{
 const response=await worker.fetch(new Request('https://lifetech.fyi/orgs/lifetech/claim'),{SITE_BRAND:'lifetech',ASSETS:{fetch:async()=>new Response('missing',{status:404})},ORGPORTAL_WEB:{fetch:async()=>{throw new Error('Claim forms must not be served')}}});
 assert.equal(response.status,404);
});


test('LifeTech always serves published assets despite an old preview cookie', async () => {
  const forbidden = {fetch: () => {throw new Error('Development assets must not be served')}}
  const env = {SITE_BRAND: 'lifetech', DEV_ASSETS: forbidden, ASSETS: {fetch: async () => new Response('published asset')}}
  for (const method of ['GET', 'POST']) {
    const response = await worker.fetch(new Request('https://lifetech.fyi/__portal/deployment', {method}), env)
    assert.equal(response.status, 404)
  }
  const response = await worker.fetch(new Request('https://lifetech.fyi/assets/example.js', {headers: {cookie: '__Host-portal_deployment=development'}}), env)
  assert.equal(await response.text(), 'published asset')
  assert.equal(response.headers.get('x-portal-deployment'), null)
})
