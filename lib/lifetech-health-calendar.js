import { sectorsForTags } from '../../CodeCollective/calendar-next-app/src/data/sectors.ts'

const feed = 'https://codecollective.us/baltimore/upcoming_events.json'

export async function healthCalendarPreview() {
  try {
    const response = await fetch(feed, {
      signal: AbortSignal.timeout(4500),
      cf: { cacheEverything: true, cacheTtl: 300 },
    })
    if (!response.ok) throw new Error('Calendar feed unavailable')
    const rows = await response.json()
    const now = Date.now()
    const upcoming = []
    for (const row of rows) {
      if (String(row?.status).toUpperCase() === 'CANCELLED' || !row?.name) continue
      const start = Date.parse(row.startDate)
      if (!Number.isFinite(start) || start < now) continue
      if (!Array.isArray(row.tags) || !sectorsForTags(row.tags.filter(tag => typeof tag === 'string')).includes('health')) continue
      const url = URL.canParse(row.url) ? new URL(row.url) : null
      if (!url || url.protocol !== 'https:') continue
      const imageUrl = typeof row.imageUrl === 'string' && row.imageUrl.trim()
        ? URL.parse(row.imageUrl.trim(), new URL(feed).origin)
        : null
      upcoming.push({
        title: row.name,
        start,
        url: url.href,
        organizer: row.org_name || row.orgName || '',
        imageUrl: imageUrl?.protocol === 'https:' ? imageUrl.href : null,
      })
    }
    upcoming.sort((a, b) => a.start - b.start)
    const unique = new Map()
    for (const event of upcoming) {
      const key = `${event.start}:${event.url}`
      if (!unique.has(key)) unique.set(key, event)
    }
    return Response.json([...unique.values()], { headers: { 'cache-control': 'public, max-age=120' } })
  } catch {
    return Response.json({ error: 'Event preview unavailable' }, { status: 503 })
  }
}
