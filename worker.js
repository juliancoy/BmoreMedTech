import { brandAssetResponse } from './lib/public-discovery.js'
import { withEventSourcePreview } from '../OrgPortal/web/eventSourcePreview.mjs'
import { mobileHeaderCss, eventHeadGuard } from './lib/portal-display-compat.js'
import { pitchPosterBase64 } from './lib/pitch-original-preview.js'
import { eventListingPreview } from '../OrgPortal/web/eventListingPreview.mjs'
import { sitePageSeo } from './lib/site-seo.js'
import { isPortalPagePath, notFoundResponse, missingPortalResource } from '../OrgPortal/web/portalRoutes.mjs'
import { applySeo, canonicalPath } from '../OrgPortal/web/seo.mjs'
import { handleDatasetApi } from './worker/datasets.js'
import { siteBrand } from './lib/site-brand.js'
import { healthCalendarPreview } from './lib/lifetech-health-calendar.js'

const ALLOWED_CORS_ORIGINS = new Set([
  'https://baltimore-medtech.jcloiacon.workers.dev',
  'https://lifetech.fyi',
  'https://medtech.social',
  'https://baltimoremedtech.org',
  'https://www.baltimoremedtech.org',
  'https://bmoremedtech.org',
  'https://www.bmoremedtech.org',
  'https://codecollective.us',
])

const DEFAULT_ORG_API_ORIGIN = 'https://org-codecollective.jcloiacon.workers.dev'
const DEFAULT_CHAT_API_ORIGIN = 'https://chat-codecollective.jcloiacon.workers.dev'
const DEFAULT_PIDP_API_ORIGIN = 'https://pidp-codecollective.jcloiacon.workers.dev'
const DEFAULT_PORTAL_SITE_ORIGIN = 'https://codecollective.us'


function allowedCorsOrigin(request) {
  const origin = request.headers.get('origin')
  if (!origin) return null
  if (ALLOWED_CORS_ORIGINS.has(origin)) return origin
  try {
    const url = new URL(origin)
    if (['localhost', '127.0.0.1', 'host.docker.internal'].includes(url.hostname)) return origin
  } catch {
    return null
  }
  return null
}

function applyCorsHeaders(request, headers) {
  const origin = allowedCorsOrigin(request)
  if (!origin) return headers
  headers.set('access-control-allow-origin', origin)
  headers.set('access-control-allow-methods', 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS')
  headers.set('access-control-allow-headers', request.headers.get('access-control-request-headers') || 'authorization,content-type,x-requested-with')
  headers.set('access-control-max-age', '86400')
  headers.append('vary', 'Origin')
  return headers
}

function preflightResponse(request) {
  if (request.headers.has('origin') && !allowedCorsOrigin(request)) {
    return new Response(null, { status: 403 })
  }
  const headers = applyCorsHeaders(request, new Headers({ allow: 'GET, HEAD, OPTIONS' }))
  return new Response(null, { status: 204, headers })
}

function trimTrailingSlash(value) {
  return String(value || '').replace(/\/+$/, '')
}

function splitSetCookieHeader(value) {
  if (!value) return []
  return value
    .split(/,(?=\s*[^;,\s]+=)/g)
    .map((cookie) => cookie.trim())
    .filter(Boolean)
}

function responseSetCookies(headers) {
  if (typeof headers.getSetCookie === 'function') {
    const cookies = headers.getSetCookie()
    if (cookies.length) return cookies
  }
  return splitSetCookieHeader(headers.get('set-cookie'))
}

function stripCookieDomains(responseHeaders, cookies) {
  responseHeaders.delete('set-cookie')
  for (const cookie of cookies) {
    responseHeaders.append('set-cookie', cookie.replace(/;\s*Domain=[^;]+/gi, ''))
  }
}

function prefixProxyLocation(location, prefix) {
  if (!prefix || !location || !location.startsWith('/')) return location
  if (location === prefix || location.startsWith(`${prefix}/`)) return location
  return `${prefix}${location}`
}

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

// Eventbrite page image optimizers are not stable crawler image endpoints.
// Unwrap only the known provider URL; keep SVG flyers out of raster social cards.
function rasterSocialImage(value, origin) {
  if (!value) return null
  try {
    let image = new URL(value, origin)
    if (['eventbrite.com', 'www.eventbrite.com'].includes(image.hostname) && image.pathname.endsWith('/_next/image')) {
      const original = new URL(image.searchParams.get('url'))
      if (original.protocol === 'https:' && ['img.evbuc.com', 'cdn.evbuc.com'].includes(original.hostname)) image = original
      else return null
    }
    if (!['https:', 'http:'].includes(image.protocol) || /\.svg$/i.test(image.pathname)) return null
    return image.href
  } catch { return null }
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

function proxyResponse(request, targetOriginValue, url, { stripPrefix = '', rewriteCookieDomain = false, forwardedPrefix = '' } = {}) {
  const targetUrl = new URL(url)
  const targetOrigin = new URL(trimTrailingSlash(targetOriginValue))
  targetUrl.protocol = targetOrigin.protocol
  targetUrl.hostname = targetOrigin.hostname
  targetUrl.port = targetOrigin.port
  if (stripPrefix && (url.pathname === stripPrefix || url.pathname.startsWith(`${stripPrefix}/`))) {
    targetUrl.pathname = url.pathname.slice(stripPrefix.length) || '/'
  }

  const headers = new Headers(request.headers)
  headers.set('x-forwarded-host', url.host)
  headers.set('x-forwarded-proto', url.protocol.replace(':', ''))
  if (forwardedPrefix) headers.set('x-forwarded-prefix', forwardedPrefix)
  headers.delete('host')

  const proxiedInit = {
    method: request.method,
    headers,
    body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
    redirect: 'manual',
  }
  if (proxiedInit.body) proxiedInit.duplex = 'half'

  return fetch(new Request(targetUrl.toString(), proxiedInit)).then((response) => {
    if (response.status === 101) return response
    const responseHeaders = new Headers(response.headers)
    if (forwardedPrefix && responseHeaders.has('location')) {
      responseHeaders.set('location', prefixProxyLocation(responseHeaders.get('location') || '', forwardedPrefix))
    }
    if (rewriteCookieDomain) {
      const cookies = responseSetCookies(response.headers)
      if (cookies.length) {
        stripCookieDomains(responseHeaders, cookies)
      }
      const publicAvatar = /^\/avatars\//.test(targetUrl.pathname)
        && ['GET', 'HEAD'].includes(request.method)
        && [200, 304].includes(response.status)
        && !cookies.length
      if (!publicAvatar) responseHeaders.set('cache-control', 'no-store')
      responseHeaders.set('referrer-policy', 'no-referrer')
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers: responseHeaders,
    })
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

function applyApiHeaders(request, response) {
  if (response.status === 101) return response
  const headers = applyCorsHeaders(request, new Headers(response.headers))
  headers.set('x-content-type-options', 'nosniff')
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function applyStaticHeaders(request, path, response) {
  const headers = new Headers(response.headers)

  if (/\b(?:no-store|private)\b/i.test(headers.get('cache-control') || '')) {
    // Dynamic homepage HTML must retain its stricter freshness policy.
  } else if (path.startsWith('/assets/')) {
    headers.set('cache-control', 'public, max-age=31536000, immutable')
  } else if (path === '/' || path.endsWith('.html')) {
    headers.set('cache-control', 'public, max-age=0, must-revalidate')
  } else {
    headers.set('cache-control', 'public, max-age=300, must-revalidate')
  }
  applyCorsHeaders(request, headers)

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}

function isHtmlNavigation(request) {
  if (request.method !== 'GET') return false
  const accept = request.headers.get('accept') || ''
  return accept.includes('text/html')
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
    if (url.pathname === '/event-preview/medtech-pitch-competition-20261008.jpg') {
      if (!['GET','HEAD'].includes(request.method)) return new Response(null, {status:405})
      const bytes = request.method === 'HEAD' ? null : Uint8Array.from(atob(pitchPosterBase64), c => c.charCodeAt(0))
      return new Response(bytes, {headers:{'content-type':'image/jpeg','cache-control':'public, max-age=31536000, immutable'}})
    }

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

    if (url.pathname === '/.well-known/oauth-protected-resource/api/org/mcp' || url.pathname.startsWith('/.well-known/oauth-protected-resource/api/org/mcp/')) {
      const response = await proxyResponse(request, env.ORG_API_ORIGIN || DEFAULT_ORG_API_ORIGIN, url)
      return applyApiHeaders(request, response)
    }

    if (url.pathname === '/api/governance' || url.pathname.startsWith('/api/governance/')) {
      const response = await proxyResponse(request, env.ORG_API_ORIGIN || DEFAULT_ORG_API_ORIGIN, url)
      return applyApiHeaders(request, response)
    }

    if (url.pathname === '/api/org' || url.pathname.startsWith('/api/org/')) {
      const response = await proxyResponse(request, env.ORG_API_ORIGIN || DEFAULT_ORG_API_ORIGIN, url, { stripPrefix: '/api/org' })
      if (request.method === 'GET' && /^\/api\/org\/api\/network\/events\/public\/[^/]+$/.test(url.pathname) && response.ok) {
        try {
          const event = await response.clone().json()
          let enriched = await withEventSourcePreview(event)
          if (url.pathname.endsWith('/medtech-startup-pitch-competition-eventbri')) {
            const poster = new URL('/event-preview/medtech-pitch-competition-20261008.jpg', url.origin).href
            enriched = { ...enriched, social_image_url: poster, image_url: event.image_url || poster }
          } else if (enriched !== event) {
            const image = rasterSocialImage(enriched.social_image_url, url.origin)
            enriched = image ? { ...enriched, social_image_url: image, image_url: enriched.image_url || image } : event
          }
          if (enriched !== event) {
            const headers = new Headers(response.headers)
            for (const name of ['content-length', 'content-encoding', 'etag']) headers.delete(name)
            headers.set('cache-control', 'no-store')
            return applyApiHeaders(request, Response.json(enriched, { status: response.status, headers }))
          }
        } catch { /* Preserve the API response when preview lookup fails. */ }
      }
      return applyApiHeaders(request, response)
    }

    if (url.pathname === '/api/network' || url.pathname.startsWith('/api/network/')) {
      const response = await proxyResponse(request, env.ORG_API_ORIGIN || DEFAULT_ORG_API_ORIGIN, url)
      return applyApiHeaders(request, response)
    }

    if (url.pathname === '/api/chat' || url.pathname.startsWith('/api/chat/')) {
      const response = await proxyResponse(request, env.CHAT_API_ORIGIN || DEFAULT_CHAT_API_ORIGIN, url, { stripPrefix: '/api/chat' })
      return applyApiHeaders(request, response)
    }

    if (url.pathname === '/pidp' || url.pathname.startsWith('/pidp/')) {
      const response = await proxyResponse(request, env.PIDP_PROXY_ORIGIN || env.PIDP_API_ORIGIN || DEFAULT_PIDP_API_ORIGIN, url, {
        stripPrefix: '/pidp',
        forwardedPrefix: '/pidp',
        rewriteCookieDomain: true,
      })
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

// These service URLs are used by OrgPortal data, MCP clients and issued email links.
const lifeTechServicePath = /^(?:\/api\/(?:org|network)|\/event-preview\/medtech-pitch-competition-20261008\.jpg|\/pidp|\/\.well-known\/oauth-protected-resource\/api\/org\/mcp)(?:\/|$)/

async function lifeTechNavigation(request, url, env) {
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
  }
  const path = url.pathname.replace(/\/+$/, '') || '/'
  if (path === '/health-calendar.json') return request.method === 'GET'
    ? healthCalendarPreview() : new Response(null, { headers: { 'content-type': 'application/json' } })
  if (['/index.html', '/portals/lifetech'].includes(path)) {
    const homepage = new URL('/', url)
    homepage.search = url.search
    return Response.redirect(homepage, 301)
  }

  const destination = new URL('https://orgportal.cc')
  destination.pathname = url.pathname
  destination.search = url.search
  if (['/org-events', '/medtech-events'].includes(path)) {
    destination.pathname = '/orgs/lifetech'
    destination.searchParams.set('tab', 'events')
    return Response.redirect(destination, 302)
  }
  if (path === '/branding' || path === '/branding.html') {
    destination.pathname = '/orgs/lifetech/branding'
    return Response.redirect(destination, 302)
  }
  if (path === '/onboarding' || /^\/availability(?:\/[^/]+)?$/.test(path)) {
    destination.pathname = '/orgs/lifetech' + path
    return Response.redirect(destination, 302)
  }
  if (path === '/ecosystem' || path.startsWith('/ecosystem-data/')) {
    destination.pathname = path === '/ecosystem' ? '/ecosystem/network' : url.pathname
    return Response.redirect(destination, 302)
  }
  if (path === '/users/login' && !destination.searchParams.has('next')) {
    destination.searchParams.set('next', '/orgs/lifetech')
  }
  if (path === '/about.html' || (path === '/about' && url.pathname !== path)) {
    return Response.redirect(new URL('/about' + url.search, url), 301)
  }
  if (/^\/(?:datasets?|taxonomy|map|need-availability-distortions)(?:[./]|$)/.test(path)) {
    destination.hostname = 'medtech.social'
    return Response.redirect(destination, 302)
  }
  if (path !== '/' && path !== '/about' && isPortalPagePath(url.pathname)) return Response.redirect(destination, 302)

  const icon = await brandAssetResponse(request, env, siteBrand('lifetech'))
  if (icon) return icon
  const response = await env.ASSETS.fetch(request)
  return response.status === 404 && isHtmlNavigation(request)
    ? notFoundResponse(request)
    : applyStaticHeaders(request, url.pathname, response)
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)
    if (url.pathname === '/__portal/deployment') return notFoundResponse(request)
    if (env.SITE_BRAND === 'lifetech' && !lifeTechServicePath.test(url.pathname)) {
      return lifeTechNavigation(request, url, env)
    }
    const missing = await missingPortalResource(request, url.pathname, env.ORG_API_ORIGIN || DEFAULT_ORG_API_ORIGIN)
    if (missing) return missing
    const response = await productionWorker.fetch(request, env)
    return response
  },
}
