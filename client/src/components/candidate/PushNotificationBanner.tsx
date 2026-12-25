import React, { useEffect, useState, useCallback } from 'react'
import { BellRing, BellOff, CheckCircle2, Loader2, Send, X, Smartphone } from 'lucide-react'
import toast from 'react-hot-toast'
import { pushAPI } from '@/lib/api'
import { useAuthStore } from '@/stores/auth.store'
import {
  getNotificationPermission,
  isPushSupported,
  sendTestPushNotification,
  subscribeBrowserToPush,
  syncExistingPushSubscription,
  unsubscribeBrowserFromPush,
  type PushPermissionState,
} from '@/lib/pushNotifications'

const DISMISS_STORAGE_KEY = 'cw_push_banner_dismissed_at'
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000
const PUSH_EVENT_NAME = 'cw-push-status-changed'

let candidateLayoutBannerMounts = 0

function emitPushStatusChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(PUSH_EVENT_NAME))
  }
}

function isBannerRecentlyDismissed(): boolean {
  try {
    const raw = localStorage.getItem(DISMISS_STORAGE_KEY)
    if (!raw) return false
    const ts = Number(raw)
    return Number.isFinite(ts) && Date.now() - ts < DISMISS_TTL_MS
  } catch {
    return false
  }
}

/**
 * Top dismissible banner in CandidateLayout:
 * - Automatically syncs an already-granted browser push subscription with the backend.
 * - Prompts candidates with default browser permission to opt in with 1 click.
 */
export function PushNotificationBanner() {
  const [visible, setVisible] = useState(false)
  const [enabling, setEnabling] = useState(false)

  useEffect(() => {
    candidateLayoutBannerMounts += 1
    emitPushStatusChanged()

    let active = true
    const init = async () => {
      if (!isPushSupported()) return

      const perm = getNotificationPermission()
      if (perm === 'granted') {
        await syncExistingPushSubscription()
        if (active) setVisible(false)
        return
      }

      if (perm === 'default' && !isBannerRecentlyDismissed()) {
        if (active) setVisible(true)
      }
    }

    init()

    const handleSyncEvent = () => {
      if (getNotificationPermission() === 'granted') {
        setVisible(false)
      }
    }
    window.addEventListener(PUSH_EVENT_NAME, handleSyncEvent)

    return () => {
      active = false
      candidateLayoutBannerMounts = Math.max(0, candidateLayoutBannerMounts - 1)
      window.removeEventListener(PUSH_EVENT_NAME, handleSyncEvent)
      emitPushStatusChanged()
    }
  }, [])

  const handleEnable = async () => {
    setEnabling(true)
    try {
      const result = await subscribeBrowserToPush(true)
      if (result.subscribed) {
        toast.success('Instant job alerts enabled! You will be notified as soon as new jobs are posted.')
        setVisible(false)
        emitPushStatusChanged()
      } else if (result.permission === 'denied') {
        toast.error('Notifications blocked in browser settings. Enable site notifications to receive instant alerts.')
        setVisible(false)
        emitPushStatusChanged()
      } else {
        toast(result.reason || 'Push notifications could not be enabled right now.')
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Could not enable push notifications'
      toast.error(msg)
    } finally {
      setEnabling(false)
    }
  }

  const handleDismiss = () => {
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()))
    } catch {
      // ignore storage errors
    }
    setVisible(false)
    emitPushStatusChanged()
  }

  if (!visible) return null

  return (
    <div
      data-candidate-push-banner="true"
      className="mb-5 rounded-2xl border border-orange-200 bg-gradient-to-r from-orange-50 via-amber-50/70 to-white px-4 py-3.5 shadow-sm flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
    >
      <div className="flex items-start sm:items-center gap-3">
        <div className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0 shadow-sm">
          <BellRing className="w-4 h-4" />
        </div>
        <div>
          <p className="text-sm font-bold text-slate-900">
            Get instant push alerts when new jobs are posted
          </p>
          <p className="text-xs text-slate-600 mt-0.5">
            Never miss fresh Guwahati &amp; Northeast openings — receive alerts even when this tab is closed.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        <button
          type="button"
          onClick={handleEnable}
          disabled={enabling}
          className="px-4 py-2 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold transition flex items-center gap-1.5 shadow-sm disabled:opacity-60"
        >
          {enabling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellRing className="w-3.5 h-3.5" />}
          {enabling ? 'Enabling...' : 'Enable Job Alerts'}
        </button>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dismiss notification prompt"
          className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}

/**
 * App-wide prompt/auto-sync for logged-in candidates browsing Home, Jobs, Company pages, etc.
 * Automatically steps aside on pages wrapped with CandidateLayout.
 */
export function GlobalCandidatePushPrompt() {
  const { user, isAuthenticated } = useAuthStore()
  const [visible, setVisible] = useState(false)
  const [enabling, setEnabling] = useState(false)

  const isCandidate = Boolean(isAuthenticated && user?.role?.toUpperCase() === 'CANDIDATE')

  useEffect(() => {
    if (!isCandidate || !isPushSupported()) {
      setVisible(false)
      return
    }

    let active = true
    const evaluate = async () => {
      const perm = getNotificationPermission()
      if (perm === 'granted') {
        await syncExistingPushSubscription()
        if (active) setVisible(false)
        return
      }

      if (
        perm === 'default' &&
        !isBannerRecentlyDismissed() &&
        candidateLayoutBannerMounts === 0
      ) {
        if (active) setVisible(true)
      } else if (active) {
        setVisible(false)
      }
    }

    evaluate()
    window.addEventListener(PUSH_EVENT_NAME, evaluate)
    return () => {
      active = false
      window.removeEventListener(PUSH_EVENT_NAME, evaluate)
    }
  }, [isCandidate, user?.id])

  const handleEnable = async () => {
    setEnabling(true)
    try {
      const result = await subscribeBrowserToPush(true)
      if (result.subscribed) {
        toast.success('Instant job alerts enabled on this device!')
        setVisible(false)
        emitPushStatusChanged()
      } else if (result.permission === 'denied') {
        toast.error('Notifications are blocked in your browser settings.')
        setVisible(false)
        emitPushStatusChanged()
      } else {
        toast(result.reason || 'Could not enable push notifications right now.')
      }
    } catch {
      toast.error('Could not enable push notifications')
    } finally {
      setEnabling(false)
    }
  }

  const handleDismiss = () => {
    try {
      localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now()))
    } catch {
      // ignore storage errors
    }
    setVisible(false)
    emitPushStatusChanged()
  }

  if (!isCandidate || !visible) return null

  return (
    <div className="fixed bottom-20 sm:bottom-5 right-4 sm:right-5 z-40 max-w-sm rounded-2xl border border-orange-200 bg-white/95 backdrop-blur-md p-4 shadow-xl">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0">
          <BellRing className="w-4 h-4" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-slate-900">Get Instant Job Alerts</p>
          <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
            Receive a notification the moment a new matching job goes live on Career Wings.
          </p>
          <div className="flex items-center gap-2 mt-3">
            <button
              type="button"
              onClick={handleEnable}
              disabled={enabling}
              className="px-3.5 py-1.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-60"
            >
              {enabling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <BellRing className="w-3.5 h-3.5" />}
              {enabling ? 'Enabling...' : 'Allow Alerts'}
            </button>
            <button
              type="button"
              onClick={handleDismiss}
              className="px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-500 hover:bg-slate-100 transition"
            >
              Not Now
            </button>
          </div>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close job alert prompt"
          className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  )
}

interface PushAlertCardProps {
  title?: string
  subtitle?: string
  onSubscriptionChange?: () => void
}

/**
 * Interactive card used in Candidate Settings/Notifications and Admin Notifications
 * to subscribe the current browser, send a test push, or unsubscribe.
 */
export function PushAlertCard({
  title = 'Instant New Job Push Alerts',
  subtitle,
  onSubscriptionChange,
}: PushAlertCardProps = {}) {
  const [supported] = useState(() => isPushSupported())
  const [permission, setPermission] = useState<PushPermissionState>(() => getNotificationPermission())
  const [subscribed, setSubscribed] = useState(false)
  const [subscriptionCount, setSubscriptionCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busyAction, setBusyAction] = useState<'enable' | 'test' | 'disable' | null>(null)

  const refreshStatus = useCallback(async () => {
    setPermission(getNotificationPermission())
    try {
      const res = await pushAPI.getStatus()
      const data = res.data?.data
      setSubscribed(Boolean(data?.subscribed))
      setSubscriptionCount(Number(data?.subscriptionCount || 0))
    } catch {
      // Keep default state on fetch failure
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refreshStatus()
    window.addEventListener(PUSH_EVENT_NAME, refreshStatus)
    return () => window.removeEventListener(PUSH_EVENT_NAME, refreshStatus)
  }, [refreshStatus])

  const handleEnable = async () => {
    setBusyAction('enable')
    try {
      const result = await subscribeBrowserToPush(true)
      setPermission(result.permission)
      if (result.subscribed) {
        toast.success('Push notifications enabled on this browser!')
        await refreshStatus()
        emitPushStatusChanged()
        onSubscriptionChange?.()
      } else {
        toast.error(result.reason || 'Could not enable push notifications')
      }
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Failed to subscribe to push notifications'
      toast.error(msg)
    } finally {
      setBusyAction(null)
    }
  }

  const handleTest = async () => {
    setBusyAction('test')
    try {
      const res = await sendTestPushNotification()
      const sent = Number(res.data?.data?.sent || 0)
      if (sent > 0) {
        toast.success(`Test push notification delivered to ${sent} device(s)!`)
      } else {
        toast(res.data?.message || 'Test request completed, check device notification settings.')
      }
      onSubscriptionChange?.()
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Failed to send test notification'
      toast.error(msg)
    } finally {
      setBusyAction(null)
    }
  }

  const handleDisable = async () => {
    setBusyAction('disable')
    try {
      await unsubscribeBrowserFromPush()
      toast.success('Push notifications turned off for this browser')
      await refreshStatus()
      emitPushStatusChanged()
      onSubscriptionChange?.()
    } catch {
      toast.error('Failed to turn off push notifications')
    } finally {
      setBusyAction(null)
    }
  }

  const isActive = permission === 'granted' && subscribed

  return (
    <div className="bg-white rounded-2xl border border-slate-100 p-5 sm:p-6 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${
              isActive
                ? 'bg-emerald-100 text-emerald-600'
                : permission === 'denied'
                  ? 'bg-amber-100 text-amber-600'
                  : 'bg-orange-100 text-orange-600'
            }`}
          >
            {permission === 'denied' ? (
              <BellOff className="w-5 h-5" />
            ) : isActive ? (
              <CheckCircle2 className="w-5 h-5" />
            ) : (
              <BellRing className="w-5 h-5" />
            )}
          </div>

          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900">{title}</h3>
              {!loading && isActive && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                  <Smartphone className="w-3 h-3" />
                  Active ({subscriptionCount} {subscriptionCount === 1 ? 'device' : 'devices'})
                </span>
              )}
              {!loading && permission === 'denied' && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">
                  Blocked in Browser
                </span>
              )}
            </div>

            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              {!supported
                ? 'Your current browser does not support Web Push. Try Chrome/Edge on desktop/Android, or install this app to your Home Screen on iOS.'
                : permission === 'denied'
                  ? 'Site notifications are blocked in your browser. Click the lock/site-info icon in the address bar and set Notifications to Allow, then reload.'
                  : subtitle ||
                    (isActive
                      ? 'You will receive an instant browser/device notification whenever a new job is posted live on Career Wings.'
                      : 'Get instant device alerts the moment a new job goes live on Career Wings — even when your browser tab is closed.')}
            </p>
          </div>
        </div>

        {supported && permission !== 'denied' && (
          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {isActive ? (
              <>
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={busyAction !== null}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold transition flex items-center gap-1.5 disabled:opacity-50"
                >
                  {busyAction === 'test' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5 text-orange-500" />
                  )}
                  Send Test Push
                </button>
                <button
                  type="button"
                  onClick={handleDisable}
                  disabled={busyAction !== null}
                  className="px-3.5 py-2 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-semibold transition disabled:opacity-50"
                >
                  {busyAction === 'disable' ? 'Turning off...' : 'Turn Off'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={handleEnable}
                disabled={busyAction !== null || loading}
                className="px-4 py-2.5 rounded-xl bg-orange-500 hover:bg-orange-600 text-white text-xs font-semibold shadow-sm transition flex items-center gap-1.5 disabled:opacity-50"
              >
                {busyAction === 'enable' ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <BellRing className="w-3.5 h-3.5" />
                )}
                {permission === 'granted' ? 'Sync This Device' : 'Enable Push Alerts'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
