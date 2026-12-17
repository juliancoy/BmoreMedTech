import { readFile } from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import worker from '../worker.js'
import { importantPages, sitePageSeo } from '../lib/site-seo.js'
import { siteBrand } from '../lib/site-brand.js'
import { canonicalPath } from '../../OrgPortal/web/seo.mjs'

const brand = siteBrand('lifetech')
test('important LifeTech pages have unique metadata and consistent schema URLs', () => {
  const titles = new Set(), descriptions = new Set()
  for (const path of Object.keys(importantPages)) {
    const seo = sitePageSeo(path, brand)
    titles.add(seo.title); descriptions.add(seo.description)
    assert.equal(seo.canonicalUrl, `${brand.origin}${path}`)
    const graph = seo.jsonLd[0]['@graph']
    assert.equal(graph.find(entry => entry['@id'] === `${seo.canonicalUrl}#webpage`).url, seo.canonicalUrl)
    assert.equal(graph.find(entry => entry['@type'] === 'Organization').name, 'LifeTech')
  }
  assert.equal(titles.size, Object.keys(importantPages).length)
  assert.equal(descriptions.size, titles.size)
  assert.equal(canonicalPath('/ecosystem/index.html'), '/ecosystem')
  assert.equal(canonicalPath('/ecosystem/network.html'), '/ecosystem/network')
  assert.equal(canonicalPath('/index.html'), '/')
  assert.equal(sitePageSeo('/', siteBrand('medtech')), null)
})

test('missing navigation pages return 404 and cannot be indexed as the homepage', async () => {
  const env = { SITE_BRAND: 'lifetech', ASSETS: { fetch: async request => new URL(request.url).pathname === '/index.html' ? new Response('<html><head></head><body>LifeTech</body></html>') : new Response('Missing', { status: 404 }) } }
  const response = await worker.fetch(new Request(`${brand.origin}/not-a-real-page`, { headers: { accept: 'text/html' } }), env)
  assert.equal(response.status, 404)
  assert.equal(response.headers.get('x-robots-tag'), 'noindex')
})

test('LifeTech identity assets cannot fall back to Code Collective', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw new Error('Shared fallback must not run') })
  const env = { SITE_BRAND: 'lifetech', ASSETS: { fetch: async request => {
    assert.equal(new URL(request.url).pathname, brand.logo)
    return new Response('lifetech-image', { headers: { 'content-type': 'image/png' } })
  } } }
  const icon = await worker.fetch(new Request(`${brand.origin}/favicon.ico`), env)
  assert.equal(await icon.text(), 'lifetech-image')
  assert.equal(icon.headers.get('content-type'), 'image/png')
  const legacy = await worker.fetch(new Request(`${brand.origin}/codecollective_logo.png`), env)
  assert.equal(await legacy.text(), 'lifetech-image')
  for (const path of ['/manifest.webmanifest', '/orgportal.webmanifest']) {
    const manifest = await worker.fetch(new Request(`${brand.origin}${path}`), env)
    const body = await manifest.json()
    assert.equal(body.name, 'LifeTech')
    assert.equal(body.icons[0].src, brand.logo)
    assert.doesNotMatch(JSON.stringify(body), /Code Collective|codecollective/)
  }
  const missing = await worker.fetch(new Request(`${brand.origin}/favicon.ico`), { ...env, ASSETS: { fetch: async () => new Response(null, { status: 404 }) } })
  assert.equal(missing.status, 404)
})


test('the static landing page points search and social previews at the public homepage', async () => {
  const html = await readFile(new URL('../landing/index.html', import.meta.url), 'utf8')
  const sitemap = await readFile(new URL('../landing/sitemap.xml', import.meta.url), 'utf8')
  assert.match(html, /rel="canonical" href="https:\/\/lifetech.fyi\/"/)
  assert.match(html, /property="og:image" content="https:\/\/lifetech.fyi\/assets\/images\/medtech-community-poster.jpg"/)
  assert.match(sitemap, /<loc>https:\/\/lifetech.fyi\/<\/loc>/)
})
