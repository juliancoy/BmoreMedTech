import test from 'node:test'
import assert from 'node:assert/strict'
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
