"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getFeaturedJobs = exports.getSimilarJobs = exports.getJobDetail = exports.searchJobs = exports.PUBLIC_JOB_CARD_SELECT = void 0;
const prisma_1 = require("../lib/prisma");
const response_1 = require("../lib/response");
const errors_1 = require("../lib/errors");
const memoryCache_1 = require("../lib/memoryCache");
const uploadedAssetStore_1 = require("../lib/uploadedAssetStore");
/** Lean projection for job cards in listing/featured endpoints (omits large HTML descriptions). */
exports.PUBLIC_JOB_CARD_SELECT = {
    id: true,
    slug: true,
    title: true,
    jobType: true,
    workMode: true,
    city: true,
    state: true,
    locationText: true,
    salaryMin: true,
    salaryMax: true,
    salaryPeriod: true,
    salaryCurrency: true,
    showSalary: true,
    experienceMin: true,
    experienceMax: true,
    isFeatured: true,
    publishedAt: true,
    createdAt: true,
    status: true,
    vacancies: true,
    company: { select: { name: true, logo: true, slug: true, isVerified: true } },
    location: { select: { city: true, state: true, slug: true } },
    category: { select: { name: true, slug: true } },
    jobSkills: { select: { skill: { select: { name: true } } }, take: 5 },
};
// Public job search
const searchJobs = async (req, res, next) => {
    try {
        const cacheKey = `public_jobs:${req.originalUrl}`;
        const cached = (0, memoryCache_1.getCached)(cacheKey);
        if (cached) {
            (0, response_1.sendPaginated)(res, cached.jobs, cached.total, cached.page, cached.limit);
            return;
        }
        const page = parseInt(req.query.page || '1', 10);
        const limit = Math.min(parseInt(req.query.limit || '20', 10), 50); // Max 50 per page
        const skip = (page - 1) * limit;
        const { q, keyword, category, location, jobType, workMode, experienceMin, experienceMax, salaryMin, salaryMax, featured, datePosted, sort, } = req.query;
        const searchTerm = (q || keyword);
        // Build where clause
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const where = {
            status: { in: ['PUBLISHED', 'FEATURED'] },
            deletedAt: null,
        };
        const andClauses = [];
        if (searchTerm) {
            andClauses.push({
                OR: [
                    { title: { contains: searchTerm } },
                    { description: { contains: searchTerm } },
                    { company: { name: { contains: searchTerm } } },
                ],
            });
        }
        if (category)
            where.category = { slug: category };
        if (location) {
            const locRaw = String(location).trim();
            const locRecord = await prisma_1.prisma.location.findUnique({
                where: { slug: locRaw },
                select: { id: true, city: true },
            }).catch(() => null);
            const locText = locRecord?.city || locRaw.replace(/-/g, ' ');
            andClauses.push({
                OR: [
                    { location: { slug: locRaw } },
                    { city: { contains: locText } },
                    { locationText: { contains: locText } },
                ],
            });
        }
        if (andClauses.length > 0) {
            where.AND = andClauses;
        }
        if (jobType)
            where.jobType = jobType.toUpperCase();
        if (workMode)
            where.workMode = workMode.toLowerCase();
        if (experienceMin)
            where.experienceMin = { lte: parseInt(experienceMin, 10) };
        if (experienceMax)
            where.experienceMax = { gte: parseInt(experienceMax, 10) };
        if (salaryMin)
            where.salaryMax = { gte: parseInt(salaryMin, 10) };
        if (salaryMax)
            where.salaryMin = { lte: parseInt(salaryMax, 10) };
        if (featured === 'true')
            where.isFeatured = true;
        // Date filter
        if (datePosted) {
            const daysMap = { '24h': 1, '3d': 3, '7d': 7, '30d': 30 };
            const days = daysMap[datePosted];
            if (days) {
                const cutoff = new Date();
                cutoff.setDate(cutoff.getDate() - days);
                where.publishedAt = { gte: cutoff };
            }
        }
        // Sorting
        const orderByMap = {
            latest: { publishedAt: 'desc' },
            createdAt: { createdAt: 'desc' },
            salary_high: { salaryMax: 'desc' },
            salary_low: { salaryMin: 'asc' },
            salary_desc: { salaryMax: 'desc' },
            salary_asc: { salaryMin: 'asc' },
        };
        const orderBy = orderByMap[sort] || [{ isFeatured: 'desc' }, { publishedAt: 'desc' }];
        const [jobs, total] = await Promise.all([
            prisma_1.prisma.job.findMany({
                where,
                select: exports.PUBLIC_JOB_CARD_SELECT,
                orderBy,
                skip,
                take: limit,
            }),
            prisma_1.prisma.job.count({ where }),
        ]);
        const sanitizedJobs = await (0, uploadedAssetStore_1.sanitizeJobsCompanyLogos)(jobs);
        (0, memoryCache_1.setCached)(cacheKey, { jobs: sanitizedJobs, total, page, limit }, 30);
        (0, response_1.sendPaginated)(res, sanitizedJobs, total, page, limit);
    }
    catch (error) {
        next(error);
    }
};
exports.searchJobs = searchJobs;
// Public job detail
const getJobDetail = async (req, res, next) => {
    try {
        const { slug } = req.params;
        const job = await prisma_1.prisma.job.findUnique({
            where: { slug },
            include: {
                company: true,
                location: true,
                category: true,
                industry: true,
                employer: { select: { firstName: true, designation: true } },
                jobSkills: { include: { skill: true } },
            },
        });
        if (!job || job.deletedAt || (job.status !== 'PUBLISHED' && job.status !== 'FEATURED')) {
            throw new errors_1.AppError('Job not found', 404);
        }
        // Increment view count (best effort) without bumping updatedAt
        prisma_1.prisma.job
            .update({
            where: { slug },
            data: { viewCount: { increment: 1 }, updatedAt: job.updatedAt },
        })
            .catch(console.error);
        if (job.company) {
            const resolvedLogo = await (0, uploadedAssetStore_1.resolveEffectiveCompanyLogo)(job.company);
            job.company = { ...job.company, logo: resolvedLogo.logo };
        }
        (0, response_1.sendSuccess)(res, job);
    }
    catch (error) {
        next(error);
    }
};
exports.getJobDetail = getJobDetail;
// Similar jobs
const getSimilarJobs = async (req, res, next) => {
    try {
        const cacheKey = `public_similar_jobs:${req.params.slug}`;
        const cached = (0, memoryCache_1.getCached)(cacheKey);
        if (cached) {
            (0, response_1.sendSuccess)(res, cached);
            return;
        }
        const job = await prisma_1.prisma.job.findUnique({
            where: { slug: req.params.slug },
            select: { id: true, categoryId: true, locationId: true, jobType: true },
        });
        if (!job)
            throw new errors_1.AppError('Job not found', 404);
        const similar = await prisma_1.prisma.job.findMany({
            where: {
                status: { in: ['PUBLISHED', 'FEATURED'] },
                deletedAt: null,
                id: { not: job.id },
                OR: [
                    { categoryId: job.categoryId || undefined },
                    { locationId: job.locationId || undefined },
                    { jobType: job.jobType },
                ],
            },
            select: {
                id: true,
                slug: true,
                title: true,
                jobType: true,
                workMode: true,
                city: true,
                state: true,
                locationText: true,
                salaryMin: true,
                salaryMax: true,
                salaryPeriod: true,
                showSalary: true,
                experienceMin: true,
                experienceMax: true,
                isFeatured: true,
                createdAt: true,
                company: { select: { name: true, logo: true, isVerified: true } },
                location: { select: { city: true, state: true } },
                category: { select: { name: true } },
            },
            take: 5,
            orderBy: { publishedAt: 'desc' },
        });
        const sanitizedSimilar = await (0, uploadedAssetStore_1.sanitizeJobsCompanyLogos)(similar);
        (0, memoryCache_1.setCached)(cacheKey, sanitizedSimilar, 60);
        (0, response_1.sendSuccess)(res, sanitizedSimilar);
    }
    catch (error) {
        next(error);
    }
};
exports.getSimilarJobs = getSimilarJobs;
// Featured jobs
const getFeaturedJobs = async (req, res, next) => {
    try {
        const cached = (0, memoryCache_1.getCached)('public_featured_jobs');
        if (cached) {
            (0, response_1.sendSuccess)(res, cached);
            return;
        }
        const jobs = await prisma_1.prisma.job.findMany({
            where: {
                status: { in: ['PUBLISHED', 'FEATURED'] },
                deletedAt: null,
            },
            select: exports.PUBLIC_JOB_CARD_SELECT,
            orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
            take: 12,
        });
        const sanitizedJobs = await (0, uploadedAssetStore_1.sanitizeJobsCompanyLogos)(jobs);
        (0, memoryCache_1.setCached)('public_featured_jobs', sanitizedJobs, 45);
        (0, response_1.sendSuccess)(res, sanitizedJobs);
    }
    catch (error) {
        next(error);
    }
};
exports.getFeaturedJobs = getFeaturedJobs;
//# sourceMappingURL=jobs.controller.js.map