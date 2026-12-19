const preview = document.querySelector('#health-preview')
const imagePreview = document.querySelector('#event-image-preview')
const enlargedImage = imagePreview.querySelector('img')
let previewTrigger
let pinned = false
let closeTimer

function schedulePreviewClose() {
  if (!pinned) closeTimer = setTimeout(() => imagePreview.hidePopover(), 220)
}

imagePreview.addEventListener('pointerenter', () => clearTimeout(closeTimer))
imagePreview.addEventListener('pointerleave', schedulePreviewClose)
imagePreview.addEventListener('beforetoggle', event => {
  if (event.newState === 'closed') {
    clearTimeout(closeTimer)
    previewTrigger?.setAttribute('aria-expanded', 'false')
    previewTrigger = null
    pinned = false
  }
})
enlargedImage.addEventListener('error', () => imagePreview.hidePopover())

function showImagePreview(trigger, event) {
  clearTimeout(closeTimer)
  if (previewTrigger === trigger) return
  previewTrigger?.setAttribute('aria-expanded', 'false')
  previewTrigger = trigger
  trigger.setAttribute('aria-expanded', 'true')
  enlargedImage.alt = event.title
  enlargedImage.src = event.imageUrl
  if (!imagePreview.matches(':popover-open')) imagePreview.showPopover()
  const triggerRect = trigger.getBoundingClientRect()
  const { width, height } = imagePreview.getBoundingClientRect()
  const inset = 12
  const beside = triggerRect.right + inset
  const x = beside + width + inset <= innerWidth ? beside : triggerRect.left - width - inset
  imagePreview.style.left = `${Math.max(inset, x)}px`
  imagePreview.style.top = `${Math.max(inset, Math.min(triggerRect.top, innerHeight - height - inset))}px`
}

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
        const trigger = document.createElement('button')
        trigger.type = 'button'
        trigger.setAttribute('aria-label', `Preview event image for ${event.title}`)
        trigger.setAttribute('aria-controls', imagePreview.id)
        trigger.setAttribute('aria-expanded', 'false')
        const image = document.createElement('img')
        image.alt = ''
        image.width = 56
        image.height = 56
        image.loading = 'lazy'
        image.decoding = 'async'
        image.fetchPriority = 'low'
        image.addEventListener('error', () => {
          if (previewTrigger === trigger) imagePreview.hidePopover()
          trigger.remove()
        }, { once: true })
        image.src = event.imageUrl
        trigger.addEventListener('pointerenter', pointer => {
          if (pointer.pointerType === 'mouse' && !pinned) showImagePreview(trigger, event)
        })
        trigger.addEventListener('pointerleave', schedulePreviewClose)
        trigger.addEventListener('click', () => {
          if (pinned && previewTrigger === trigger) {
            imagePreview.hidePopover()
            return
          }
          showImagePreview(trigger, event)
          pinned = true
        })
        trigger.append(image)
        thumbnail.append(trigger)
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
