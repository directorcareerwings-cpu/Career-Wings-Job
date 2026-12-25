import React, { useState, useEffect, useCallback } from 'react'
import { Link } from 'react-router-dom'
import { adminAPI } from '@/lib/api'
import AdminLayout from '@/components/layout/AdminLayout'
import { SEOMeta } from '@/components/seo/SEOMeta'
import { PushAlertCard } from '@/components/candidate/PushNotificationBanner'
import {
  Bell,
  Send,
  BellRing,
  Users,
  CheckCircle2,
  Briefcase,
  Sliders,
  Smartphone,
  RefreshCw,
  ExternalLink,
  Loader2,
} from 'lucide-react'
import toast from 'react-hot-toast'

interface PushStatsData {
  totalSubscribers: number
  candidateSubscribers: number
  employerSubscribers?: number
  adminSubscribers?: number
  settings?: {
    instantJobPushEnabled: boolean
    autoApproveJobs: boolean
  }
  recentBroadcasts: Array<{
    id: string
    jobId: string
    jobTitle?: string
    jobSlug?: string | null
    companyName?: string | null
    inAppSentCount: number
    pushSentCount: number
    pushFailedCount: number
    createdAt: string
  }>
  recentSubscribers?: Array<{
    id: string
    email: string
    role: string
    name: string
    userAgent: string
    updatedAt: string
  }>
  recentLiveJobs?: Array<{
    id: string
    title: string
    slug: string
    status: string
    companyName: string
    broadcastSent: boolean
  }>
}

function summarizeDevice(ua: string): string {
  if (!ua) return 'Browser / PWA'
  if (/Android/i.test(ua)) return 'Android Browser / PWA'
  if (/iPhone|iPad/i.test(ua)) return 'iOS Safari / PWA'
  if (/Edg/i.test(ua)) return 'Microsoft Edge'
  if (/Chrome/i.test(ua)) return 'Google Chrome'
  if (/Firefox/i.test(ua)) return 'Mozilla Firefox'
  if (/Safari/i.test(ua)) return 'Safari'
  return 'Web Browser'
}

export default function NotificationsAdmin() {
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [role, setRole] = useState('')
  const [link, setLink] = useState('')
  const [sending, setSending] = useState(false)

  const [pushStats, setPushStats] = useState<PushStatsData | null>(null)
  const [loadingStats, setLoadingStats] = useState(true)
  const [savingKey, setSavingKey] = useState<string | null>(null)

  const [selectedJobId, setSelectedJobId] = useState('')
  const [pushingJob, setPushingJob] = useState(false)

  const fetchPushStats = useCallback(async () => {
    try {
      const res = await adminAPI.getPushStats()
      const data: PushStatsData | null = res.data?.data || null
      setPushStats(data)
      if (data?.recentLiveJobs?.length && !selectedJobId) {
        const unpushed = data.recentLiveJobs.find((j) => !j.broadcastSent)
        setSelectedJobId(unpushed?.id || data.recentLiveJobs[0].id)
      }
    } catch {
      // Non-critical stats widget
    } finally {
      setLoadingStats(false)
    }
  }, [selectedJobId])

  useEffect(() => {
    fetchPushStats()
  }, [fetchPushStats])

  const handleToggleFeature = async (
    key: 'INSTANT_JOB_PUSH_ENABLED' | 'AUTO_APPROVE_JOBS',
    nextVal: boolean,
    label: string,
    group: string
  ) => {
    setSavingKey(key)
    try {
      await adminAPI.updateSetting(key, {
        value: String(nextVal),
        label,
        group,
        type: 'BOOLEAN',
      })
      toast.success(`${label} ${nextVal ? 'enabled' : 'disabled'}`)
      await fetchPushStats()
    } catch {
      toast.error('Failed to update setting')
    } finally {
      setSavingKey(null)
    }
  }

  const handlePushExistingJob = async () => {
    if (!selectedJobId) return
    setPushingJob(true)
    try {
      const res = await adminAPI.triggerJobPush(selectedJobId, true)
      const data = res.data?.data
      toast.success(
        `Sent ${data?.inAppSent || 0} in-app & ${data?.pushSent || 0} Web Push alerts for "${data?.jobTitle || 'Job'}"!`
      )
      await fetchPushStats()
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message ||
        'Failed to dispatch job alert'
      toast.error(msg)
    } finally {
      setPushingJob(false)
    }
  }

  const handleBroadcast = async (e: React.FormEvent) => {
    e.preventDefault()
    setSending(true)
    try {
      const res = await adminAPI.sendNotification({
        title,
        message,
        role: role || undefined,
        link: link || undefined,
      })
      const sent = Number(res.data?.data?.sent || 0)
      const pushSent = Number(res.data?.data?.pushSent || 0)
      toast.success(
        `Broadcast sent to ${sent} users (${pushSent} push alert${pushSent === 1 ? '' : 's'} delivered)!`
      )
      setTitle('')
      setMessage('')
      setLink('')
      fetchPushStats()
    } catch {
      toast.error('Failed to send notification')
    } finally {
      setSending(false)
    }
  }

  const instantEnabled = pushStats?.settings?.instantJobPushEnabled ?? true
  const autoApproveEnabled = pushStats?.settings?.autoApproveJobs ?? false
  const liveJobs = pushStats?.recentLiveJobs || []
  const subscribers = pushStats?.recentSubscribers || []
  const broadcasts = pushStats?.recentBroadcasts || []

  return (
    <AdminLayout>
      <SEOMeta title="Broadcast & Push Notifications (Admin) | Career Wings" />

      <div className="max-w-3xl space-y-6">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Push &amp; Broadcast Notifications
            </h1>
            <p className="text-slate-500 text-sm mt-0.5">
              Manage instant candidate Web Push alerts, test device notifications, push live jobs, and broadcast announcements.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchPushStats}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingStats ? 'animate-spin' : ''}`} />
            Refresh Stats
          </button>
        </div>

        {/* 1. Feature Switches */}
        <div className="bg-white rounded-3xl border border-slate-100 p-6 sm:p-7 shadow-sm space-y-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Sliders className="w-4 h-4 text-orange-500" /> Instant Job Push Feature Controls
          </h2>

          <div className="divide-y divide-slate-100">
            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  Instant New Job Alerts (Web Push + In-App)
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                      instantEnabled
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-600 border-slate-200'
                    }`}
                  >
                    {instantEnabled ? 'Enabled' : 'Paused'}
                  </span>
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  Automatically sends Web Push + in-app notifications to all registered candidates the moment a new job goes live.
                </p>
              </div>
              <input
                type="checkbox"
                checked={instantEnabled}
                disabled={savingKey === 'INSTANT_JOB_PUSH_ENABLED' || loadingStats}
                onChange={(e) =>
                  handleToggleFeature(
                    'INSTANT_JOB_PUSH_ENABLED',
                    e.target.checked,
                    'Instant job push alerts to candidates',
                    'PUSH'
                  )
                }
                className="w-5 h-5 accent-orange-500 rounded cursor-pointer shrink-0 disabled:opacity-50"
              />
            </div>

            <div className="py-3 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  Auto-Approve Verified Employers&apos; Jobs
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                      autoApproveEnabled
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-amber-50 text-amber-700 border-amber-200'
                    }`}
                  >
                    {autoApproveEnabled ? 'Instant Publish' : 'Manual Approval'}
                  </span>
                </p>
                <p className="text-xs text-slate-500 mt-0.5">
                  When enabled, jobs posted by verified employers publish immediately and fire candidate push notifications right away. When disabled, push triggers when you approve the job in Admin &rarr; Jobs.
                </p>
              </div>
              <input
                type="checkbox"
                checked={autoApproveEnabled}
                disabled={savingKey === 'AUTO_APPROVE_JOBS' || loadingStats}
                onChange={(e) =>
                  handleToggleFeature(
                    'AUTO_APPROVE_JOBS',
                    e.target.checked,
                    'Auto-approve new job postings',
                    'MODERATION'
                  )
                }
                className="w-5 h-5 accent-orange-500 rounded cursor-pointer shrink-0 disabled:opacity-50"
              />
            </div>
          </div>
        </div>

        {/* 2. Admin Device Web Push Test */}
        <PushAlertCard
          title="Test Web Push on This Browser"
          subtitle="Enable notifications on your current admin browser to send yourself a live Web Push test notification."
          onSubscriptionChange={fetchPushStats}
        />

        {/* 3. Trigger / Re-send Job Alert for Any Live Published Job */}
        <div className="bg-white rounded-3xl border border-slate-100 p-6 sm:p-7 shadow-sm space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Briefcase className="w-4 h-4 text-orange-500" /> Push Existing Live Job to All Candidates
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Select any published job on Career Wings to immediately send Web Push + in-app alerts to all active candidates.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3">
            <select
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
              className="flex-1 px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm bg-white focus:outline-none"
            >
              {liveJobs.length === 0 ? (
                <option value="">No published jobs found</option>
              ) : (
                liveJobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.title} — {j.companyName} {j.broadcastSent ? '(Already pushed)' : '(Not pushed yet)'}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={handlePushExistingJob}
              disabled={pushingJob || !selectedJobId}
              className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition flex items-center justify-center gap-2 shrink-0 disabled:opacity-50"
            >
              {pushingJob ? <Loader2 className="w-4 h-4 animate-spin" /> : <BellRing className="w-4 h-4" />}
              {pushingJob ? 'Pushing...' : 'Push Job Alert Now'}
            </button>
          </div>
        </div>

        {/* 4. Manual Platform-Wide Broadcast Form */}
        <div className="bg-white rounded-3xl border border-slate-100 p-6 sm:p-8 shadow-sm space-y-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-orange-500" /> Custom Broadcast Notification
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Send custom in-app + Web Push announcements to candidates, employers, or all registered users.
            </p>
          </div>

          <form onSubmit={handleBroadcast} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Notification Headline
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. New Guwahati Walk-In Drives Live Now"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  Target User Group
                </label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none"
                >
                  <option value="">All Registered Users</option>
                  <option value="CANDIDATE">Job Seekers Only</option>
                  <option value="EMPLOYER">Employers / Recruiters Only</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                  Target URL (Optional)
                </label>
                <input
                  type="text"
                  value={link}
                  onChange={(e) => setLink(e.target.value)}
                  placeholder="/jobs or /pricing"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Message Body
              </label>
              <textarea
                required
                rows={3}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Details of the announcement..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={sending}
              className="py-3 px-6 rounded-xl bg-orange-500 hover:bg-orange-600 text-white font-semibold text-sm shadow-md transition flex items-center gap-2 disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              {sending ? 'Sending...' : 'Send Broadcast Notification'}
            </button>
          </form>
        </div>

        {/* 5. Web Push Delivery Stats, Subscribers & Recent Dispatches */}
        <div className="bg-white rounded-3xl border border-slate-100 p-6 sm:p-8 shadow-sm space-y-6">
          <div>
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <BellRing className="w-4 h-4 text-orange-500" /> Instant Job Push Delivery Stats
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Live browser &amp; mobile PWA push subscriptions and recent job alert dispatch history.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-2xl bg-orange-50/70 border border-orange-100 flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">Candidate Devices</p>
                <p className="text-xl font-bold text-slate-900">
                  {pushStats ? pushStats.candidateSubscribers : '—'}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-100 flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
                <Smartphone className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">Admin / Employer Devices</p>
                <p className="text-xl font-bold text-slate-900">
                  {pushStats
                    ? (pushStats.adminSubscribers || 0) + (pushStats.employerSubscribers || 0)
                    : '—'}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-slate-800 text-white flex items-center justify-center shrink-0">
                <Bell className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">Total Subscribed Devices</p>
                <p className="text-xl font-bold text-slate-900">
                  {pushStats ? pushStats.totalSubscribers : '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Recent Job Dispatches */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
              Recent Job Alert Dispatches
            </p>
            {broadcasts.length > 0 ? (
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-100 overflow-hidden">
                {broadcasts.map((item) => (
                  <div
                    key={item.id}
                    className="px-4 py-3 flex items-center justify-between text-xs bg-white gap-3 flex-wrap"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      <div className="min-w-0">
                        {item.jobSlug ? (
                          <Link
                            to={`/jobs/${item.jobSlug}`}
                            target="_blank"
                            className="font-semibold text-slate-800 hover:text-orange-600 inline-flex items-center gap-1"
                          >
                            <span className="truncate">{item.jobTitle || item.jobId}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </Link>
                        ) : (
                          <span className="font-semibold text-slate-800 truncate">
                            {item.jobTitle || `Job #${item.jobId}`}
                          </span>
                        )}
                        {item.companyName && (
                          <span className="text-slate-400 ml-1.5">({item.companyName})</span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-slate-600 font-medium">
                      <span>{item.inAppSentCount} in-app</span>
                      <span className="text-emerald-700 font-semibold">{item.pushSentCount} push sent</span>
                      {item.pushFailedCount > 0 && (
                        <span className="text-amber-600">{item.pushFailedCount} failed</span>
                      )}
                      <span className="text-slate-400">
                        {new Date(item.createdAt).toLocaleDateString('en-IN', {
                          day: '2-digit',
                          month: 'short',
                        })}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 text-xs text-slate-500">
                No automatic job alerts have been dispatched yet since deployment. Publish/approve a job or click &ldquo;Push Job Alert Now&rdquo; above to trigger one immediately.
              </div>
            )}
          </div>

          {/* Subscribed Devices */}
          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
              Recently Subscribed Devices
            </p>
            {subscribers.length > 0 ? (
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-100 overflow-hidden">
                {subscribers.map((sub) => (
                  <div
                    key={sub.id}
                    className="px-4 py-2.5 flex items-center justify-between text-xs bg-white gap-3 flex-wrap"
                  >
                    <div className="min-w-0">
                      <span className="font-semibold text-slate-800">{sub.name}</span>
                      <span className="text-slate-400 ml-2">{sub.email}</span>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold text-[10px]">
                        {sub.role}
                      </span>
                      <span className="text-slate-500">{summarizeDevice(sub.userAgent)}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-100 text-xs text-slate-500">
                No devices subscribed yet. Registered candidates will see an &ldquo;Enable Job Alerts&rdquo; prompt as soon as they log in and browse Career Wings, or you can test this browser above.
              </div>
            )}
          </div>
        </div>
      </div>
    </AdminLayout>
  )
}
