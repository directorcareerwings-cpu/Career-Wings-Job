import React, { useState, useEffect, useCallback } from 'react'
import { adminAPI } from '@/lib/api'
import AdminLayout from '@/components/layout/AdminLayout'
import { SEOMeta } from '@/components/seo/SEOMeta'
import { Bell, Send, BellRing, Users, CheckCircle2 } from 'lucide-react'
import toast from 'react-hot-toast'

interface PushStatsData {
  totalSubscribers: number
  candidateSubscribers: number
  recentBroadcasts: Array<{
    id: string
    jobId: string
    inAppSentCount: number
    pushSentCount: number
    pushFailedCount: number
    createdAt: string
  }>
}

export default function NotificationsAdmin() {
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [role, setRole] = useState('')
  const [link, setLink] = useState('')
  const [sending, setSending] = useState(false)
  const [pushStats, setPushStats] = useState<PushStatsData | null>(null)

  const fetchPushStats = useCallback(async () => {
    try {
      const res = await adminAPI.getPushStats()
      setPushStats(res.data?.data || null)
    } catch {
      // Non-critical stats widget
    }
  }, [])

  useEffect(() => {
    fetchPushStats()
  }, [fetchPushStats])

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

  return (
    <AdminLayout>
      <SEOMeta title="Broadcast Notifications (Admin) | Career Wings" />

      <div className="max-w-2xl space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 tracking-tight">Broadcast Notification</h1>
          <p className="text-slate-500 text-sm mt-0.5">
            Send platform-wide notifications to candidates, employers, or all registered users.
          </p>
        </div>

        <div className="bg-white rounded-3xl border border-slate-100 p-6 sm:p-8 shadow-sm">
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
                placeholder="e.g. Special Discount on Recruiter Plans"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none"
              />
            </div>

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
                placeholder="/pricing or /jobs"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-sm focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Message Body
              </label>
              <textarea
                required
                rows={4}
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

        {/* Web Push Overview & Recent Auto Job Broadcasts */}
        <div className="bg-white rounded-3xl border border-slate-100 p-6 sm:p-8 shadow-sm space-y-5">
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                <BellRing className="w-4 h-4 text-orange-500" /> Instant Job Push Delivery Stats
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every newly posted live job automatically dispatches Web Push + in-app alerts to registered candidates.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-2xl bg-orange-50/70 border border-orange-100 flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs text-slate-500 font-medium">Active Candidate Push Devices</p>
                <p className="text-xl font-bold text-slate-900">
                  {pushStats ? pushStats.candidateSubscribers : '—'}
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

          {pushStats && pushStats.recentBroadcasts.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs font-semibold text-slate-600 uppercase tracking-wider">
                Recent Automatic Job Alert Dispatches
              </p>
              <div className="divide-y divide-slate-100 rounded-2xl border border-slate-100 overflow-hidden">
                {pushStats.recentBroadcasts.map((item) => (
                  <div
                    key={item.id}
                    className="px-4 py-3 flex items-center justify-between text-xs bg-white gap-3"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span className="font-mono text-slate-700 truncate">Job #{item.jobId}</span>
                    </div>
                    <div className="flex items-center gap-3 shrink-0 text-slate-600 font-medium">
                      <span>{item.inAppSentCount} in-app</span>
                      <span className="text-emerald-700 font-semibold">{item.pushSentCount} push sent</span>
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
            </div>
          )}
        </div>
      </div>
    </AdminLayout>
  )
}
