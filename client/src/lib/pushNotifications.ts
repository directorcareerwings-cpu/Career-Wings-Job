import api, { candidateAPI } from './api'

export type PushPermissionState = NotificationPermission | 'unsupported'

export interface PushSubscribeResult {
  subscribed: boolean
  permission: PushPermissionState
  reason?: string
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  )
}

export function getNotificationPermission(): PushPermissionState {
  if (!isPushSupported()) return 'unsupported'
  return Notification.permission
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = window.atob(base64)
  const buffer = new ArrayBuffer(rawData.length)
  const outputArray = new Uint8Array(buffer)
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i)
  }
  return outputArray
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null | undefined): string {
  if (!buffer) return ''
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function getServiceWorkerRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null

  try {
    let registration =
      (await navigator.serviceWorker.getRegistration('/')) ||
      (await navigator.serviceWorker.getRegistration())

    if (!registration) {
      registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    }

    const readyPromise = navigator.serviceWorker.ready
    const timeoutPromise = new Promise<null>((resolve) =>
      window.setTimeout(() => resolve(null), 5000)
    )
    const readyReg = await Promise.race([readyPromise, timeoutPromise])
    return readyReg || registration || null
  } catch {
    return null
  }
}

async function fetchVapidPublicKey(): Promise<string> {
  try {
    const statusRes = await candidateAPI.getPushStatus()
    const key = statusRes.data?.data?.publicKey
    if (key) return key
  } catch {
    // Fallback to public endpoint
  }

  const publicRes = await api.get('/push/vapid-public-key')
  return publicRes.data?.data?.publicKey || ''
}

export async function subscribeBrowserToPush(
  askPermission = true
): Promise<PushSubscribeResult> {
  if (!isPushSupported()) {
    return {
      subscribed: false,
      permission: 'unsupported',
      reason: 'Push notifications are not supported on this browser or device.',
    }
  }

  let permission = Notification.permission
  if (permission === 'denied') {
    return {
      subscribed: false,
      permission: 'denied',
      reason: 'Notifications are blocked in your browser site settings.',
    }
  }

  if (permission === 'default') {
    if (!askPermission) {
      return { subscribed: false, permission: 'default' }
    }
    permission = await Notification.requestPermission()
    if (permission !== 'granted') {
      return {
        subscribed: false,
        permission,
        reason: 'Please allow notifications when prompted by your browser.',
      }
    }
  }

  const publicKey = await fetchVapidPublicKey()
  if (!publicKey) {
    return {
      subscribed: false,
      permission: 'granted',
      reason: 'Push service key is not available right now.',
    }
  }

  const registration = await getServiceWorkerRegistration()
  if (!registration || !registration.pushManager) {
    return {
      subscribed: false,
      permission: 'granted',
      reason: 'Service worker is not active. Push requires HTTPS or installed web app.',
    }
  }

  let subscription = await registration.pushManager.getSubscription()
  if (subscription) {
    const existingKey = arrayBufferToBase64Url(subscription.options?.applicationServerKey)
    if (existingKey && existingKey !== publicKey.replace(/=+$/, '')) {
      await subscription.unsubscribe().catch(() => false)
      subscription = null
    }
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    })
  }

  await candidateAPI.subscribePush(subscription.toJSON())
  return { subscribed: true, permission: 'granted' }
}

export async function syncExistingPushSubscription(): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted') {
    return false
  }
  try {
    const res = await subscribeBrowserToPush(false)
    return res.subscribed
  } catch {
    return false
  }
}

export async function unsubscribeBrowserFromPush(): Promise<boolean> {
  let endpoint: string | undefined
  if ('serviceWorker' in navigator) {
    const registration =
      (await navigator.serviceWorker.getRegistration('/')) ||
      (await navigator.serviceWorker.getRegistration())
    if (registration?.pushManager) {
      const subscription = await registration.pushManager.getSubscription()
      if (subscription) {
        endpoint = subscription.endpoint
        await subscription.unsubscribe().catch(() => false)
      }
    }
  }
  await candidateAPI.unsubscribePush(endpoint)
  return true
}

export async function sendTestPushNotification() {
  if (Notification.permission === 'granted') {
    await subscribeBrowserToPush(false).catch(() => null)
  }
  return candidateAPI.sendTestPush()
}
