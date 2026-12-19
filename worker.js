import { withEventSourcePreview } from '../OrgPortal/web/eventSourcePreview.mjs'
import { mobileHeaderCss, eventHeadGuard } from './lib/portal-display-compat.js'
import { eventListingPreview } from '../OrgPortal/web/eventListingPreview.mjs'
import { sitePageSeo } from './lib/site-seo.js'
import { isPortalPagePath, notFoundResponse, missingPortalResource } from '../OrgPortal/web/portalRoutes.mjs'
import { applySeo, canonicalPath } from '../OrgPortal/web/seo.mjs'
import { handleDatasetApi } from './worker/datasets.js'
import { siteBrand } from './lib/site-brand.js'

import {
  DEFAULT_ORG_API_ORIGIN,
  applyApiHeaders,
  applyStaticHeaders,
  isHtmlNavigation,
  portalServiceResponse,
  preflightResponse,
  proxyResponse,
  rasterSocialImage,
} from '../OrgPortal/web/tenant-edge.mjs'

const DEFAULT_PORTAL_SITE_ORIGIN = 'https://codecollective.us'

function tenantPortalPageTitle(pathname, brand) {
  if (pathname === '/branding') return `Brand Guide | ${brand.name}`
  if (pathname === '/org-events' || pathname.startsWith('/org-events/')) return `Events | ${brand.name}`
  if (pathname === '/resources' || pathname.startsWith('/resources/')) return `Resources | ${brand.name}`
  if (pathname === '/search') return `Search | ${brand.name}`
  if (pathname === '/users/login') return `Login | ${brand.name}`
  if (pathname === '/users/register') return `Register | ${brand.name}`
  return `${brand.name} Portal`
}

function tenantPortalMetadata(url, brand) {
  const image = new URL(brand.social, url.origin).toString()
  const canonical = new URL(canonicalPath(url.pathname), url.origin).toString()
  const title = tenantPortalPageTitle(url.pathname, brand)
  return {
    title,
    description: brand.home.description,
    canonicalUrl: canonical,
    imageUrl: image,
    imageWidth: brand.socialWidth,
    imageHeight: brand.socialHeight,
    imageType: 'image/png',
    iconUrl: new URL(brand.name === 'LifeTech' ? '/favicon.ico' : brand.logo, url.origin).toString(),
    themeColor: '#061a26',
    robots: /^(?:\/(?:users|chat|onboarding|availability|auth|admin|email|create|people|search|profile|settings|tools))(?:\/|$)/.test(url.pathname) ? 'noindex,follow' : 'index,follow,max-image-preview:large',
    imageAlt: `${brand.name} — Health × Medicine × Biotech`,
    siteName: brand.name,
    ...(sitePageSeo(url.pathname, brand) || {}),
  }
}

async function applyTenantPortalMetadata(request, response, url, env) {
  const brand = siteBrand(env.SITE_BRAND)
  if (!response.ok || request.method === 'HEAD') return response
  const contentType = response.headers.get('content-type') || ''
  if (!contentType.includes('text/html')) return response

  const metadata = tenantPortalMetadata(url, brand)
  const eventMatch = /^\/events\/([^/]+)\/?$/.exec(url.pathname)
  if (eventMatch) {
    try {
      const eventResponse = await fetch(new Request(`${env.ORG_API_ORIGIN || DEFAULT_ORG_API_ORIGIN}/api/network/events/public/${encodeURIComponent(decodeURIComponent(eventMatch[1]))}`, {
        headers: { 'x-forwarded-host': url.host, 'x-forwarded-proto': url.protocol.slice(0, -1) },
        signal: AbortSignal.timeout(5000),
      }))
      if (eventResponse.ok) {
        const event = await withEventSourcePreview(await eventResponse.json())
        const preview = eventListingPreview(event, url.origin)
        if (event.social_title || event.title) metadata.title = `${event.social_title || event.title} on ${url.hostname}`
        if (preview.description) metadata.description = preview.description
        const image = rasterSocialImage(preview.image, url.origin)
        if (image) {
          metadata.imageUrl = image
          metadata.imageAlt = event.social_title || event.title || metadata.title
          delete metadata.imageWidth
          delete metadata.imageHeight
          delete metadata.imageType
        }
      }
    } catch { /* Preserve tenant metadata if the authoritative event API is unavailable. */ }
  }
  if (eventMatch?.[1] === 'medtech-startup-pitch-competition-eventbri') {
    metadata.imageUrl = new URL('/event-preview/medtech-pitch-competition-20261008.jpg', url.origin).href
    metadata.imageWidth = 940
    metadata.imageHeight = 470
    metadata.imageType = 'image/jpeg'
    metadata.imageAlt = 'Amplify MedTech — MedTech Pitch Competition at 4MLK'
  }
  const html = applySeo(await response.text(), metadata).replace('</head>', `${brand.name === 'LifeTech' ? '<link rel="manifest" href="/manifest.webmanifest">' : ''}</head>`).replace('</head>', `<style>${mobileHeaderCss}</style></head>`)
    .replace('</body>', `${eventMatch ? eventHeadGuard(url.pathname, metadata) : ''}</body>`)

  const headers = new Headers(response.headers)
  headers.set('content-type', 'text/html; charset=utf-8')
  headers.set('cache-control', 'no-store')
  headers.set('referrer-policy', 'no-referrer')
  headers.delete('content-length')
  return new Response(html, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function portalRootAssetProxyResponse(request, env, url) {
  if (env.ORGPORTAL_WEB) return env.ORGPORTAL_WEB.fetch(new Request(url, request))
  const targetUrl = new URL(url)
  targetUrl.pathname = `/__portal_root${targetUrl.pathname}`
  return proxyResponse(request, env.PORTAL_SITE_ORIGIN || DEFAULT_PORTAL_SITE_ORIGIN, targetUrl, { rewriteCookieDomain: true })
}

function portalRootNavigationProxyResponse(request, env, url) {
  if (env.ORGPORTAL_WEB) return env.ORGPORTAL_WEB.fetch(new Request(url, request))
    .then(response => applyTenantPortalMetadata(request, response, url, env))
  const targetUrl = new URL(url)
  targetUrl.pathname = '/__portal_root/'
  return proxyResponse(request, env.PORTAL_SITE_ORIGIN || DEFAULT_PORTAL_SITE_ORIGIN, targetUrl, { rewriteCookieDomain: true })
    .then((response) => applyTenantPortalMetadata(request, response, url, env))
}

function isRootPortalAssetPath(pathname) {
  return pathname === '/assets' || pathname.startsWith('/assets/')
    || pathname === '/ecosystem-data' || pathname.startsWith('/ecosystem-data/')
    || pathname === '/images' || pathname.startsWith('/images/')
    || pathname === '/css' || pathname.startsWith('/css/')
    || pathname === '/fonts' || pathname.startsWith('/fonts/')
    || pathname === '/data' || pathname.startsWith('/data/')
    || pathname === '/test-status.json'
    || pathname === '/mobile-update.json'
    || /^\/[^/]+\.(?:png|jpe?g|webp|gif|svg|ico|css|js|wasm|webmanifest)$/.test(pathname)
}

async function localAssetResponse(request, env, path) {
  const response = await env.ASSETS.fetch(request)
  if (response.status === 404) return null
  return applyStaticHeaders(request, path, response)
}

function isPortalDevAssetPath(pathname) {
  return pathname === '/@vite' || pathname.startsWith('/@vite/')
    || pathname === '/@react-refresh'
    || pathname === '/src' || pathname.startsWith('/src/')
    || pathname === '/node_modules' || pathname.startsWith('/node_modules/')
}


const productionWorker = {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (request.method === 'OPTIONS') return preflightResponse(request)
    const service = await portalServiceResponse(request, env, url)
    if (service) return service
    if (url.pathname === '/community' || url.pathname.startsWith('/community/')) {
      return Response.redirect(`${url.origin}/`, 301)
    }

    if (url.pathname === '/medtech-events' || url.pathname.startsWith('/medtech-events/')) {
      url.pathname = url.pathname.replace(/^\/medtech-events/, '/org-events')
      return Response.redirect(url.toString(), 301)
    }

    if (url.pathname === '/branding.html') {
      url.pathname = '/branding'
      return Response.redirect(url.toString(), 301)
    }

    if (isPortalDevAssetPath(url.pathname)) {
      return proxyResponse(request, env.PORTAL_SITE_ORIGIN || DEFAULT_PORTAL_SITE_ORIGIN, url, { rewriteCookieDomain: true })
    }

    if (url.pathname === '/llms.txt') return portalRootAssetProxyResponse(request, env, url)

    if (url.pathname.startsWith('/api/ecosystem/')) {
      if (env.ORGPORTAL_WEB) return env.ORGPORTAL_WEB.fetch(new Request(url, request))
      return proxyResponse(request, env.PORTAL_SITE_ORIGIN || 'https://orgportal.cc', url, { rewriteCookieDomain: true })
    }

    if (url.pathname.startsWith('/ecosystem-data/')) return portalRootAssetProxyResponse(request, env, url)

    if (url.pathname === '/specialty' || url.pathname.startsWith('/specialty/')) {
      return portalRootAssetProxyResponse(request, env, url)
    }

    if (isRootPortalAssetPath(url.pathname)) {
      const response = await localAssetResponse(request, env, url.pathname)
      if (response) return response
      return portalRootAssetProxyResponse(request, env, url)
    }

    if (url.pathname === '/api/datasets' || url.pathname.startsWith('/api/datasets/')) {
      const response = await handleDatasetApi(request, env, url)
      return applyApiHeaders(request, response)
    }

    // LifeTech-owned static routes; never route these through the shared portal.
    const ecosystemAssets = { '/ecosystem': '/ecosystem/', '/ecosystem/': '/ecosystem/' }
    if (ecosystemAssets[url.pathname]) {
      if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
      const assetUrl = new URL(request.url)
      assetUrl.pathname = ecosystemAssets[url.pathname]
      const response = await env.ASSETS.fetch(new Request(assetUrl, request))
      return applyStaticHeaders(request, '/ecosystem.html', response)
    }

    // These shared route names belong to this site's static presentation.
    if (isPortalPagePath(url.pathname) && !['/', '/about', '/calendar'].includes(canonicalPath(url.pathname))) {
      return portalRootNavigationProxyResponse(request, env, url)
    }

    const response = await env.ASSETS.fetch(request)
    if (response.status !== 404) return applyStaticHeaders(request, url.pathname, response)


    if (isHtmlNavigation(request)) {
      return notFoundResponse(request)
    }

    return response
  },
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/__portal/deployment') return notFoundResponse(request)
    const missing = await missingPortalResource(request, url.pathname, env.ORG_API_ORIGIN || DEFAULT_ORG_API_ORIGIN)
    if (missing) return missing
    const response = await productionWorker.fetch(request, env)
    return response
  },
}
