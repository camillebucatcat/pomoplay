import type {
  WebPushApi,
  WebPushStatus,
  WebPushTimerSchedule,
  WebPushUser,
} from '../../../shared/types'

interface AuthStatusResponse {
  configured: boolean
  user: WebPushUser | null
}

interface PushConfigResponse {
  configured: boolean
  publicKey: string | null
}

interface PushServerStatusResponse {
  configured: boolean
  subscriptionCount: number
}

interface SubscriptionCheckResponse {
  registered: boolean
}

interface TimerScheduleResponse {
  scheduled: boolean
}

interface ApiErrorResponse {
  error?: string
}

const SESSION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

async function apiRequest<T>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const response = await fetch(path, {
    ...init,
    headers,
    credentials: 'same-origin',
  })
  if (!response.ok) {
    let message = `Push service request failed (${response.status}).`
    try {
      const body = await response.json() as ApiErrorResponse
      if (typeof body.error === 'string') message = body.error
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error
    }
    throw new Error(message)
  }
  if (response.status === 204) return undefined as T
  return await response.json() as T
}

function getPermission(): WebPushStatus['permission'] {
  if (
    !window.isSecureContext ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    typeof Notification === 'undefined'
  ) {
    return 'unsupported'
  }
  return Notification.permission
}

function decodeApplicationServerKey(value: string): Uint8Array<ArrayBuffer> {
  const normalized = value.replace(/-/g, '+').replace(/_/g, '/')
  const binary = atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '='))
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

export class WebPushClient implements WebPushApi {
  private readonly scheduledSessions = new Set<string>()
  private readonly timerOperations = new Map<string, Promise<void>>()

  async getStatus(): Promise<WebPushStatus> {
    const supported = getPermission() !== 'unsupported'
    const permission = getPermission()
    const registrationPromise = supported
      ? this.registerServiceWorker()
      : Promise.resolve(undefined)
    const [auth, pushConfig, registration] = await Promise.all([
      apiRequest<AuthStatusResponse>('/api/auth/status'),
      apiRequest<PushConfigResponse>('/api/push/config'),
      registrationPromise,
    ])

    let subscribed = false
    let subscriptionCount = 0
    if (auth.user) {
      const serverStatus = await apiRequest<PushServerStatusResponse>(
        '/api/push/status',
      )
      subscriptionCount = serverStatus.subscriptionCount
      if (registration) {
        const subscription = await registration.pushManager.getSubscription()
        if (subscription) {
          const check = await apiRequest<SubscriptionCheckResponse>(
            '/api/push/subscriptions/check',
            { method: 'POST', body: JSON.stringify(subscription.toJSON()) },
          )
          subscribed = check.registered
        }
      }
    }

    return {
      supported,
      permission,
      authConfigured: auth.configured,
      pushConfigured: pushConfig.configured,
      subscribed,
      subscriptionCount,
      user: auth.user,
    }
  }

  signIn(): void {
    window.location.assign('/api/auth/login')
  }

  async signOut(): Promise<WebPushStatus> {
    await this.setEnabled(false)
    await apiRequest<void>('/api/auth/logout', { method: 'POST' })
    return this.getStatus()
  }

  async setEnabled(enabled: boolean): Promise<WebPushStatus> {
    if (enabled) return this.subscribe()
    return this.unsubscribe()
  }

  async scheduleTimer(schedule: WebPushTimerSchedule): Promise<boolean> {
    if (!SESSION_ID_PATTERN.test(schedule.sessionId)) {
      throw new Error('Invalid timer session identifier.')
    }
    if (!Number.isSafeInteger(schedule.dueAt)) {
      throw new Error('Invalid timer completion time.')
    }

    return this.runTimerOperation(schedule.sessionId, async () => {
      const status = await this.getStatus()
      if (!status.user || !status.subscribed || !status.pushConfigured) return false
      this.scheduledSessions.add(schedule.sessionId)
      const result = await apiRequest<TimerScheduleResponse>('/api/timers', {
        method: 'POST',
        body: JSON.stringify(schedule),
      })
      if (!result.scheduled) this.scheduledSessions.delete(schedule.sessionId)
      return result.scheduled
    })
  }

  async cancelTimer(sessionId: string): Promise<void> {
    if (!SESSION_ID_PATTERN.test(sessionId)) {
      throw new Error('Invalid timer session identifier.')
    }
    await this.runTimerOperation(sessionId, async () => {
      if (!this.scheduledSessions.has(sessionId)) return
      await apiRequest<void>(`/api/timers/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      })
      this.scheduledSessions.delete(sessionId)
    })
  }

  async completeTimer(sessionId: string): Promise<void> {
    if (!SESSION_ID_PATTERN.test(sessionId)) {
      throw new Error('Invalid timer session identifier.')
    }
    await this.runTimerOperation(sessionId, async () => {
      if (!this.scheduledSessions.has(sessionId)) return
      await apiRequest<void>(
        `/api/timers/${encodeURIComponent(sessionId)}/complete`,
        { method: 'POST' },
      )
      this.scheduledSessions.delete(sessionId)
    })
  }

  private async subscribe(): Promise<WebPushStatus> {
    const permission = getPermission()
    if (permission === 'unsupported') {
      throw new Error('Web Push is not supported in this browser or page context.')
    }
    const auth = await apiRequest<AuthStatusResponse>('/api/auth/status')
    if (!auth.configured) {
      throw new Error('SSO is not configured on this server yet.')
    }
    if (!auth.user) throw new Error('Sign in with SSO before enabling push notifications.')

    const pushConfig = await apiRequest<PushConfigResponse>('/api/push/config')
    if (!pushConfig.configured || !pushConfig.publicKey) {
      throw new Error('Push delivery is not configured on this server yet.')
    }

    let grantedPermission = permission
    if (grantedPermission === 'default') {
      grantedPermission = await Notification.requestPermission()
    }
    if (grantedPermission !== 'granted') {
      throw new Error(
        'Notifications are blocked. Allow notifications for this site in your browser settings, then try again.',
      )
    }

    const registration = await this.registerServiceWorker()
    let subscription = await registration.pushManager.getSubscription()
    let createdSubscription = false
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: decodeApplicationServerKey(pushConfig.publicKey),
      })
      createdSubscription = true
    }
    try {
      await apiRequest<void>('/api/push/subscriptions', {
        method: 'POST',
        body: JSON.stringify(subscription.toJSON()),
      })
    } catch (error) {
      if (createdSubscription) await subscription.unsubscribe()
      throw error
    }
    return this.getStatus()
  }

  private async unsubscribe(): Promise<WebPushStatus> {
    const appBaseUrl = new URL(import.meta.env.BASE_URL, window.location.origin)
    const registration =
      'serviceWorker' in navigator
        ? await navigator.serviceWorker.getRegistration(appBaseUrl.pathname)
        : undefined
    const pushManager = registration?.pushManager
    const subscription =
      pushManager && typeof pushManager.getSubscription === 'function'
        ? await pushManager.getSubscription()
        : undefined
    let remoteError: unknown
    try {
      const auth = await apiRequest<AuthStatusResponse>('/api/auth/status')
      if (subscription && auth.user) {
        await apiRequest<void>('/api/push/subscriptions', {
          method: 'DELETE',
          body: JSON.stringify(subscription.toJSON()),
        })
      }
    } catch (error) {
      remoteError = error
    }
    if (subscription) await subscription.unsubscribe()
    if (remoteError) throw remoteError
    return this.getStatus()
  }

  private async registerServiceWorker(): Promise<ServiceWorkerRegistration> {
    if (getPermission() === 'unsupported') {
      throw new Error('Service workers and Push API require a supported secure browser context.')
    }
    const appBaseUrl = new URL(import.meta.env.BASE_URL, window.location.origin)
    const workerUrl = new URL('service-worker.js', appBaseUrl)
    const registration = await navigator.serviceWorker.register(workerUrl, {
      scope: appBaseUrl.pathname,
    })
    return navigator.serviceWorker.ready.then(() => registration)
  }

  private runTimerOperation<T>(
    sessionId: string,
    operation: () => Promise<T>,
  ): Promise<T> {
    const previous = this.timerOperations.get(sessionId) ?? Promise.resolve()
    const current = previous.then(operation, operation)
    const settled = current.then(() => undefined, () => undefined)
    this.timerOperations.set(sessionId, settled)
    return current.finally(() => {
      if (this.timerOperations.get(sessionId) === settled) {
        this.timerOperations.delete(sessionId)
      }
    })
  }
}
