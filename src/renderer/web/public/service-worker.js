const NOTIFICATION_DATABASE = 'pomora-push'
const NOTIFICATION_STORE = 'delivered'
const SESSION_MESSAGES = {
  focus: {
    title: 'Focus Complete',
    body: 'Your focus session is complete! Time for a break.',
  },
  short: {
    title: 'Short Break Complete',
    body: 'Your short break is over. Ready to focus again?',
  },
  long: {
    title: 'Long Break Complete',
    body: "Your long break is over. Let's get back to it!",
  },
}

function openNotificationDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NOTIFICATION_DATABASE, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(NOTIFICATION_STORE, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function rememberNotification(id) {
  const database = await openNotificationDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(NOTIFICATION_STORE, 'readwrite')
    const store = transaction.objectStore(NOTIFICATION_STORE)
    const lookup = store.get(id)
    let isNew = false

    lookup.onsuccess = () => {
      if (lookup.result) return
      isNew = true
      store.put({ id, seenAt: Date.now() })

      const cursorRequest = store.openCursor()
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result
        if (!cursor) return
        if (cursor.value.seenAt < Date.now() - 30 * 24 * 60 * 60 * 1000) {
          cursor.delete()
        }
        cursor.continue()
      }
    }

    transaction.oncomplete = () => {
      database.close()
      resolve(isNew)
    }
    transaction.onerror = () => {
      database.close()
      reject(transaction.error)
    }
    transaction.onabort = () => {
      database.close()
      reject(transaction.error)
    }
  })
}

self.addEventListener('push', (event) => {
  event.waitUntil((async () => {
    if (!event.data) return
    let payload
    try {
      payload = event.data.json()
    } catch {
      return
    }

    const message = SESSION_MESSAGES[payload.mode]
    if (
      !message ||
      typeof payload.notificationId !== 'string' ||
      !/^[0-9a-f-]{36}$/i.test(payload.notificationId)
    ) {
      return
    }

    if (!(await rememberNotification(payload.notificationId))) return
    await self.registration.showNotification(
      `Pomora · ${message.title}`,
      {
        body: message.body,
        icon: new URL('pomoplay-192.png', self.registration.scope).href,
        badge: new URL('pomoplay-192.png', self.registration.scope).href,
        tag: `pomora-${payload.notificationId}`,
        renotify: false,
        data: { notificationId: payload.notificationId },
      },
    )
  })())
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true,
    })
    for (const client of windows) {
      if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
        return client.focus()
      }
    }
    return self.clients.openWindow(self.registration.scope)
  })())
})
