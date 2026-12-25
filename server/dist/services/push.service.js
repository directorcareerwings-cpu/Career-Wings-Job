"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.hashPushEndpoint = hashPushEndpoint;
exports.ensurePushTables = ensurePushTables;
exports.getVapidKeys = getVapidKeys;
exports.subscribeUserPush = subscribeUserPush;
exports.unsubscribeUserPush = unsubscribeUserPush;
exports.getUserPushStatus = getUserPushStatus;
exports.sendPushToSubscriptions = sendPushToSubscriptions;
exports.sendPushToUser = sendPushToUser;
exports.sendPushToRole = sendPushToRole;
exports.isInstantJobPushEnabled = isInstantJobPushEnabled;
exports.notifyRegisteredCandidatesOfNewJob = notifyRegisteredCandidatesOfNewJob;
exports.getPushBroadcastStats = getPushBroadcastStats;
const crypto_1 = __importDefault(require("crypto"));
const web_push_1 = __importDefault(require("web-push"));
const prisma_1 = require("../lib/prisma");
const VAPID_PUBLIC_SETTING_KEY = 'WEB_PUSH_VAPID_PUBLIC_KEY';
const VAPID_PRIVATE_SETTING_KEY = 'WEB_PUSH_VAPID_PRIVATE_KEY';
let pushTablesPromise = null;
let pushTablesVerified = false;
let cachedVapidKeys = null;
let vapidInitPromise = null;
function getPushSubDelegate() {
    return prisma_1.prisma.pushSubscription;
}
function getJobPushBroadcastDelegate() {
    return prisma_1.prisma.jobPushBroadcast;
}
function hashPushEndpoint(endpoint) {
    return crypto_1.default.createHash('sha256').update(endpoint.trim()).digest('hex');
}
async function ensurePushTables() {
    if (pushTablesVerified)
        return;
    if (pushTablesPromise)
        return pushTablesPromise;
    pushTablesPromise = (async () => {
        try {
            if ((0, prisma_1.isMysqlConfigured)()) {
                await prisma_1.prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS \`PushSubscription\` (
            \`id\` VARCHAR(191) NOT NULL,
            \`userId\` VARCHAR(191) NOT NULL,
            \`endpointHash\` VARCHAR(191) NOT NULL,
            \`endpoint\` TEXT NOT NULL,
            \`p256dh\` TEXT NOT NULL,
            \`auth\` VARCHAR(191) NOT NULL,
            \`userAgent\` TEXT NULL,
            \`isActive\` BOOLEAN NOT NULL DEFAULT true,
            \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            UNIQUE INDEX \`PushSubscription_endpointHash_key\`(\`endpointHash\`),
            INDEX \`PushSubscription_userId_idx\`(\`userId\`),
            INDEX \`PushSubscription_isActive_idx\`(\`isActive\`),
            PRIMARY KEY (\`id\`)
          ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
        `);
                await prisma_1.prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS \`JobPushBroadcast\` (
            \`id\` VARCHAR(191) NOT NULL,
            \`jobId\` VARCHAR(191) NOT NULL,
            \`inAppSentCount\` INTEGER NOT NULL DEFAULT 0,
            \`pushSentCount\` INTEGER NOT NULL DEFAULT 0,
            \`pushFailedCount\` INTEGER NOT NULL DEFAULT 0,
            \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            UNIQUE INDEX \`JobPushBroadcast_jobId_key\`(\`jobId\`),
            PRIMARY KEY (\`id\`)
          ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
        `);
            }
            else {
                await prisma_1.prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "PushSubscription" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "userId" TEXT NOT NULL,
            "endpointHash" TEXT NOT NULL UNIQUE,
            "endpoint" TEXT NOT NULL,
            "p256dh" TEXT NOT NULL,
            "auth" TEXT NOT NULL,
            "userAgent" TEXT,
            "isActive" BOOLEAN NOT NULL DEFAULT 1,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
        `);
                await prisma_1.prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "PushSubscription_endpointHash_key" ON "PushSubscription"("endpointHash");`);
                await prisma_1.prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PushSubscription_userId_idx" ON "PushSubscription"("userId");`);
                await prisma_1.prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "PushSubscription_isActive_idx" ON "PushSubscription"("isActive");`);
                await prisma_1.prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "JobPushBroadcast" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "jobId" TEXT NOT NULL UNIQUE,
            "inAppSentCount" INTEGER NOT NULL DEFAULT 0,
            "pushSentCount" INTEGER NOT NULL DEFAULT 0,
            "pushFailedCount" INTEGER NOT NULL DEFAULT 0,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
        `);
                await prisma_1.prisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "JobPushBroadcast_jobId_key" ON "JobPushBroadcast"("jobId");`);
            }
            pushTablesVerified = true;
        }
        catch (err) {
            pushTablesPromise = null;
            console.warn('[WebPush] Table initialization notice:', err);
        }
    })();
    return pushTablesPromise;
}
async function getVapidKeys() {
    if (cachedVapidKeys)
        return cachedVapidKeys;
    if (vapidInitPromise)
        return vapidInitPromise;
    vapidInitPromise = (async () => {
        const envPublic = (process.env.VAPID_PUBLIC_KEY || '').trim();
        const envPrivate = (process.env.VAPID_PRIVATE_KEY || '').trim();
        let publicKey = envPublic;
        let privateKey = envPrivate;
        if (!publicKey || !privateKey) {
            const [pubSetting, privSetting] = await Promise.all([
                prisma_1.prisma.adminSetting.findUnique({ where: { key: VAPID_PUBLIC_SETTING_KEY } }).catch(() => null),
                prisma_1.prisma.adminSetting.findUnique({ where: { key: VAPID_PRIVATE_SETTING_KEY } }).catch(() => null),
            ]);
            if (pubSetting?.value && privSetting?.value) {
                publicKey = pubSetting.value.trim();
                privateKey = privSetting.value.trim();
            }
            else {
                const generated = web_push_1.default.generateVAPIDKeys();
                publicKey = generated.publicKey;
                privateKey = generated.privateKey;
                await Promise.all([
                    prisma_1.prisma.adminSetting.upsert({
                        where: { key: VAPID_PUBLIC_SETTING_KEY },
                        create: {
                            key: VAPID_PUBLIC_SETTING_KEY,
                            value: publicKey,
                            type: 'TEXT',
                            group: 'PUSH',
                            label: 'Web Push VAPID Public Key',
                        },
                        update: { value: publicKey },
                    }),
                    prisma_1.prisma.adminSetting.upsert({
                        where: { key: VAPID_PRIVATE_SETTING_KEY },
                        create: {
                            key: VAPID_PRIVATE_SETTING_KEY,
                            value: privateKey,
                            type: 'TEXT',
                            group: 'PUSH',
                            label: 'Web Push VAPID Private Key',
                        },
                        update: { value: privateKey },
                    }),
                ]).catch((err) => console.warn('[WebPush] Failed persisting VAPID keys:', err));
            }
        }
        const subject = (process.env.VAPID_SUBJECT || 'mailto:info@careerwings.in').trim();
        web_push_1.default.setVapidDetails(subject, publicKey, privateKey);
        cachedVapidKeys = { publicKey, privateKey };
        return cachedVapidKeys;
    })();
    try {
        return await vapidInitPromise;
    }
    finally {
        vapidInitPromise = null;
    }
}
async function subscribeUserPush(userId, sub, userAgent) {
    await ensurePushTables();
    const endpoint = String(sub?.endpoint || '').trim();
    const p256dh = String(sub?.keys?.p256dh || '').trim();
    const auth = String(sub?.keys?.auth || '').trim();
    if (!endpoint || !p256dh || !auth) {
        throw new Error('Invalid push subscription payload');
    }
    const endpointHash = hashPushEndpoint(endpoint);
    const delegate = getPushSubDelegate();
    const saved = await delegate.upsert({
        where: { endpointHash },
        create: {
            userId,
            endpointHash,
            endpoint,
            p256dh,
            auth: auth.slice(0, 191),
            userAgent: userAgent ? String(userAgent).slice(0, 500) : null,
            isActive: true,
        },
        update: {
            userId,
            endpoint,
            p256dh,
            auth: auth.slice(0, 191),
            userAgent: userAgent ? String(userAgent).slice(0, 500) : null,
            isActive: true,
        },
        select: { id: true },
    });
    return saved;
}
async function unsubscribeUserPush(userId, endpoint) {
    await ensurePushTables();
    const delegate = getPushSubDelegate();
    if (endpoint && endpoint.trim()) {
        const endpointHash = hashPushEndpoint(endpoint.trim());
        await delegate.deleteMany({ where: { userId, endpointHash } });
    }
    else {
        await delegate.deleteMany({ where: { userId } });
    }
}
async function getUserPushStatus(userId) {
    await ensurePushTables();
    const [{ publicKey }, subscriptionCount] = await Promise.all([
        getVapidKeys(),
        getPushSubDelegate().count({ where: { userId, isActive: true } }),
    ]);
    return {
        subscribed: subscriptionCount > 0,
        subscriptionCount,
        publicKey,
    };
}
async function sendPushToSubscriptions(subscriptions, payload) {
    if (subscriptions.length === 0) {
        return { sent: 0, failed: 0, removed: 0 };
    }
    await getVapidKeys();
    const serializedPayload = JSON.stringify({
        title: payload.title,
        body: payload.body,
        icon: payload.icon || '/icons/icon-192.png',
        badge: payload.badge || '/icons/icon-192.png',
        url: payload.url || '/jobs',
        tag: payload.tag || `cw-${Date.now()}`,
        data: {
            url: payload.url || '/jobs',
            ...(payload.data || {}),
        },
    });
    let sent = 0;
    let failed = 0;
    const expiredIds = [];
    const BATCH_SIZE = 25;
    for (let i = 0; i < subscriptions.length; i += BATCH_SIZE) {
        const batch = subscriptions.slice(i, i + BATCH_SIZE);
        const results = await Promise.allSettled(batch.map((sub) => web_push_1.default.sendNotification({
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
        }, serializedPayload, { TTL: 60 * 60 * 12 } // 12 hours
        )));
        results.forEach((res, idx) => {
            if (res.status === 'fulfilled') {
                sent++;
            }
            else {
                failed++;
                const statusCode = res.reason?.statusCode;
                if (statusCode === 404 || statusCode === 410) {
                    expiredIds.push(batch[idx].id);
                }
            }
        });
    }
    if (expiredIds.length > 0) {
        await getPushSubDelegate()
            .deleteMany({ where: { id: { in: expiredIds } } })
            .catch(() => { });
    }
    return { sent, failed, removed: expiredIds.length };
}
async function sendPushToUser(userId, payload) {
    await ensurePushTables();
    const subs = await getPushSubDelegate().findMany({
        where: { userId, isActive: true },
        select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    return sendPushToSubscriptions(subs, payload);
}
async function sendPushToRole(role, payload) {
    await ensurePushTables();
    const subs = await getPushSubDelegate().findMany({
        where: {
            isActive: true,
            user: {
                isActive: true,
                ...(role ? { role } : {}),
            },
        },
        select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    return sendPushToSubscriptions(subs, payload);
}
function formatSalaryBrief(job) {
    if (job.showSalary === false)
        return '';
    const min = job.salaryMin || 0;
    const max = job.salaryMax || 0;
    if (!min && !max)
        return '';
    const period = (job.salaryPeriod || '').toLowerCase() === 'yearly' ? '/yr' : '/mo';
    if (min && max)
        return `₹${min.toLocaleString('en-IN')}–₹${max.toLocaleString('en-IN')}${period}`;
    if (min)
        return `From ₹${min.toLocaleString('en-IN')}${period}`;
    return `Up to ₹${max.toLocaleString('en-IN')}${period}`;
}
async function isInstantJobPushEnabled() {
    const setting = await prisma_1.prisma.adminSetting
        .findUnique({ where: { key: 'INSTANT_JOB_PUSH_ENABLED' } })
        .catch(() => null);
    return setting?.value !== 'false';
}
/**
 * Notify all registered active candidates (both in-app Notification records and Web Push)
 * immediately when a new job becomes live (PUBLISHED / FEATURED).
 * Idempotent per jobId so re-approvals or featuring toggles never duplicate alerts,
 * unless options.force === true (manual admin re-broadcast).
 */
async function notifyRegisteredCandidatesOfNewJob(jobId, options = {}) {
    try {
        await ensurePushTables();
        if (!options.force) {
            const enabled = await isInstantJobPushEnabled();
            if (!enabled) {
                return { skipped: true, reason: 'INSTANT_JOB_PUSH_ENABLED is disabled', inAppSent: 0, pushSent: 0, pushFailed: 0 };
            }
        }
        const broadcastDelegate = getJobPushBroadcastDelegate();
        const existingBroadcast = await broadcastDelegate.findUnique({ where: { jobId } }).catch(() => null);
        if (existingBroadcast && !options.force) {
            return { skipped: true, reason: 'Already broadcasted for this job', inAppSent: 0, pushSent: 0, pushFailed: 0 };
        }
        const job = await prisma_1.prisma.job.findUnique({
            where: { id: jobId },
            select: {
                id: true,
                slug: true,
                title: true,
                status: true,
                deletedAt: true,
                city: true,
                state: true,
                locationText: true,
                showSalary: true,
                salaryMin: true,
                salaryMax: true,
                salaryPeriod: true,
                company: { select: { name: true } },
                location: { select: { city: true, state: true } },
            },
        });
        if (!job || job.deletedAt || (job.status !== 'PUBLISHED' && job.status !== 'FEATURED')) {
            return { skipped: true, reason: 'Job is not live', inAppSent: 0, pushSent: 0, pushFailed: 0 };
        }
        const companyName = job.company?.name || 'Career Wings Employer';
        const city = job.location?.city || job.city || 'Guwahati';
        const state = job.location?.state || job.state || 'Assam';
        const locationLabel = job.locationText || `${city}, ${state}`;
        const salaryBrief = formatSalaryBrief(job);
        const notifTitle = `New Job: ${job.title}`;
        const notifMessage = `${companyName} is hiring in ${locationLabel}${salaryBrief ? ` • ${salaryBrief}` : ''}. Apply now!`;
        const jobLink = `/jobs/${job.slug}`;
        let inAppSent = 0;
        if (!existingBroadcast) {
            // Claim idempotent broadcast lock before dispatching in-app notifications
            try {
                await broadcastDelegate.create({
                    data: { jobId: job.id, inAppSentCount: 0, pushSentCount: 0, pushFailedCount: 0 },
                });
            }
            catch {
                return { skipped: true, reason: 'Broadcast lock already claimed', inAppSent: 0, pushSent: 0, pushFailed: 0 };
            }
            // 1. In-app Notification records for all active registered candidates (chunked for safety)
            const candidateUsers = await prisma_1.prisma.user.findMany({
                where: {
                    role: 'CANDIDATE',
                    isActive: true,
                    OR: [
                        { candidate: { is: null } },
                        { candidate: { is: { deletedAt: null } } },
                    ],
                },
                select: { id: true },
            });
            const CHUNK_SIZE = 500;
            for (let i = 0; i < candidateUsers.length; i += CHUNK_SIZE) {
                const chunk = candidateUsers.slice(i, i + CHUNK_SIZE);
                const res = await prisma_1.prisma.notification.createMany({
                    data: chunk.map((u) => ({
                        userId: u.id,
                        type: 'JOB_ALERT',
                        title: notifTitle,
                        message: notifMessage,
                        link: jobLink,
                    })),
                });
                inAppSent += res.count;
            }
        }
        // 2. Web Push notifications to all subscribed candidate browsers/PWAs
        const pushResult = await sendPushToRole('CANDIDATE', {
            title: notifTitle,
            body: notifMessage,
            url: jobLink,
            tag: options.force ? `new-job-${job.id}-${Date.now()}` : `new-job-${job.id}`,
            data: {
                jobId: job.id,
                slug: job.slug,
                type: 'JOB_ALERT',
            },
        });
        await broadcastDelegate
            .update({
            where: { jobId: job.id },
            data: {
                ...(existingBroadcast
                    ? {
                        pushSentCount: (existingBroadcast.pushSentCount || 0) + pushResult.sent,
                        pushFailedCount: (existingBroadcast.pushFailedCount || 0) + pushResult.failed,
                    }
                    : {
                        inAppSentCount: inAppSent,
                        pushSentCount: pushResult.sent,
                        pushFailedCount: pushResult.failed,
                    }),
            },
        })
            .catch(() => { });
        console.log(`🔔 [Job Push] "${job.title}" notified ${inAppSent} candidate(s) in-app and sent ${pushResult.sent} Web Push notification(s) (${pushResult.failed} failed, ${pushResult.removed} expired cleaned).`);
        return {
            inAppSent,
            pushSent: pushResult.sent,
            pushFailed: pushResult.failed,
        };
    }
    catch (err) {
        console.error('[Job Push] Failed notifying candidates for job:', jobId, err);
        return { inAppSent: 0, pushSent: 0, pushFailed: 0 };
    }
}
async function getPushBroadcastStats() {
    await ensurePushTables();
    const [totalSubscribers, candidateSubscribers, employerSubscribers, adminSubscribers, recentBroadcastsRaw, recentSubscribersRaw, recentJobsRaw, instantSetting, autoApproveSetting,] = await Promise.all([
        getPushSubDelegate().count({ where: { isActive: true } }),
        getPushSubDelegate().count({
            where: { isActive: true, user: { role: 'CANDIDATE', isActive: true } },
        }),
        getPushSubDelegate().count({
            where: { isActive: true, user: { role: 'EMPLOYER', isActive: true } },
        }),
        getPushSubDelegate().count({
            where: { isActive: true, user: { role: 'ADMIN', isActive: true } },
        }),
        getJobPushBroadcastDelegate().findMany({
            orderBy: { createdAt: 'desc' },
            take: 15,
        }),
        getPushSubDelegate().findMany({
            where: { isActive: true },
            orderBy: { updatedAt: 'desc' },
            take: 15,
            select: {
                id: true,
                userAgent: true,
                updatedAt: true,
                user: {
                    select: {
                        email: true,
                        role: true,
                        candidate: { select: { firstName: true, lastName: true } },
                        employer: { select: { firstName: true, lastName: true } },
                    },
                },
            },
        }),
        prisma_1.prisma.job.findMany({
            where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null },
            orderBy: { createdAt: 'desc' },
            take: 25,
            select: {
                id: true,
                title: true,
                slug: true,
                status: true,
                company: { select: { name: true } },
            },
        }),
        prisma_1.prisma.adminSetting.findUnique({ where: { key: 'INSTANT_JOB_PUSH_ENABLED' } }).catch(() => null),
        prisma_1.prisma.adminSetting.findUnique({ where: { key: 'AUTO_APPROVE_JOBS' } }).catch(() => null),
    ]);
    const broadcastJobIds = recentBroadcastsRaw.map((b) => b.jobId);
    const broadcastJobs = broadcastJobIds.length
        ? await prisma_1.prisma.job.findMany({
            where: { id: { in: broadcastJobIds } },
            select: { id: true, title: true, slug: true, company: { select: { name: true } } },
        })
        : [];
    const broadcastJobMap = new Map(broadcastJobs.map((j) => [j.id, j]));
    const allBroadcastRows = await getJobPushBroadcastDelegate()
        .findMany({ select: { jobId: true } })
        .catch(() => []);
    const broadcastedSet = new Set(allBroadcastRows.map((r) => r.jobId));
    const recentBroadcasts = recentBroadcastsRaw.map((b) => {
        const job = broadcastJobMap.get(b.jobId);
        return {
            ...b,
            jobTitle: job?.title || `Job #${b.jobId}`,
            jobSlug: job?.slug || null,
            companyName: job?.company?.name || null,
        };
    });
    const recentSubscribers = recentSubscribersRaw.map((s) => {
        const profile = s.user?.candidate || s.user?.employer;
        const name = profile ? `${profile.firstName || ''} ${profile.lastName || ''}`.trim() : '';
        return {
            id: s.id,
            email: s.user?.email || '',
            role: s.user?.role || '',
            name: name || s.user?.email || 'Registered User',
            userAgent: s.userAgent || '',
            updatedAt: s.updatedAt,
        };
    });
    const recentLiveJobs = recentJobsRaw.map((j) => ({
        id: j.id,
        title: j.title,
        slug: j.slug,
        status: j.status,
        companyName: j.company?.name || 'Company',
        broadcastSent: broadcastedSet.has(j.id),
    }));
    return {
        totalSubscribers,
        candidateSubscribers,
        employerSubscribers,
        adminSubscribers,
        recentBroadcasts,
        recentSubscribers,
        recentLiveJobs,
        settings: {
            instantJobPushEnabled: instantSetting?.value !== 'false',
            autoApproveJobs: autoApproveSetting?.value === 'true',
        },
    };
}
//# sourceMappingURL=push.service.js.map