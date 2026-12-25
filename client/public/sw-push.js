/* eslint-disable no-restricted-globals */
// Career Wings Service Worker Push Notification Handler
// Imported by VitePWA's generated service worker (sw.js)

self.addEventListener('push', function (event) {
  if (!event.data) return

  let payload = {}
  try {
    payload = event.data.json()
  } catch {
    payload = {
      title: 'New Job Alert | Career Wings',
      body: event.data.text(),
      url: '/jobs',
    }
  }

  const title = payload.title || 'New Job Alert | Career Wings'
  const options = {
    body: payload.body || 'Tap to view the latest job opening on Career Wings.',
    icon: payload.icon || '/icons/icon-192.png',
    badge: payload.badge || '/icons/icon-192.png',
    tag: payload.tag || 'careerwings-job-alert',
    renotify: true,
    requireInteraction: false,
    data: {
      url: payload.url || '/jobs',
      jobId: payload.jobId || null,
    },
  }

  event.waitUntil(self.registration.showNotification(title, options))
})

self.addEventListener('notificationclick', function (event) {
  event.notification.close()

  const rawUrl =
    (event.notification && event.notification.data && event.notification.data.url) || '/jobs'
  const targetUrl = new URL(rawUrl, self.location.origin).href

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clientList) {
        for (let i = 0; i < clientList.length; i++) {
          const client = clientList[i]
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            return client.focus().then(function (focusedClient) {
              if (focusedClient && 'navigate' in focusedClient) {
                return focusedClient.navigate(targetUrl)
              }
              return focusedClient
            })
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl)
        }
        return undefined
      })
  )
})
