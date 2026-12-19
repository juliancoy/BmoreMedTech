const preview = document.querySelector('#health-preview')
const dateFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})

async function loadHealthPreview() {
  try {
    const response = await fetch('/health-calendar.json')
    if (!response.ok) throw new Error('Calendar preview unavailable')
    const events = await response.json()
    if (!events.length) {
      preview.textContent = 'No upcoming health events are listed.'
      return
    }
    const list = document.createElement('ul')
    list.className = 'event-list'
    for (const event of events) {
      const item = document.createElement('li')
      const date = document.createElement('time')
      const start = new Date(event.start)
      date.dateTime = start.toISOString()
      date.textContent = dateFormat.format(start)
      const thumbnail = document.createElement('div')
      thumbnail.className = 'event-thumbnail'
      if (event.imageUrl) {
        const image = document.createElement('img')
        image.alt = ''
        image.width = 56
        image.height = 56
        image.loading = 'lazy'
        image.decoding = 'async'
        image.fetchPriority = 'low'
        image.addEventListener('error', () => image.remove(), { once: true })
        image.src = event.imageUrl
        thumbnail.append(image)
      }
      const detail = document.createElement('div')
      const link = document.createElement('a')
      link.href = event.url
      link.textContent = event.title
      detail.append(link)
      if (event.organizer) {
        const organizer = document.createElement('span')
        organizer.textContent = event.organizer
        detail.append(organizer)
      }
      item.append(date, thumbnail, detail)
      list.append(item)
    }
    preview.replaceChildren(list)
  } catch {
    preview.textContent = 'The event list is temporarily unavailable.'
  }
}

void loadHealthPreview()
