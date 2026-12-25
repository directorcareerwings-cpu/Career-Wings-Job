import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { sendSuccess, sendPaginated } from '../lib/response';
import { AppError } from '../lib/errors';
import { getCached, setCached } from '../lib/memoryCache';
import { resolveEffectiveCompanyLogo, sanitizeJobsCompanyLogos } from '../lib/uploadedAssetStore';

/** Lean projection for job cards in listing/featured endpoints (omits large HTML descriptions). */
export const PUBLIC_JOB_CARD_SELECT = {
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
} as const;

// Public job search
export const searchJobs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cacheKey = `public_jobs:${req.originalUrl}`;
    const cached = getCached<{ jobs: unknown[]; total: number; page: number; limit: number }>(cacheKey);
    if (cached) {
      sendPaginated(res, cached.jobs, cached.total, cached.page, cached.limit);
      return;
    }

    const page = parseInt(req.query.page as string || '1', 10);
    const limit = Math.min(parseInt(req.query.limit as string || '20', 10), 50); // Max 50 per page
    const skip = (page - 1) * limit;

    const {
      q, keyword, category, location, jobType, workMode, experienceMin, experienceMax,
      salaryMin, salaryMax, featured, datePosted, sort,
    } = req.query;

    const searchTerm = (q || keyword) as string;

    // Build where clause
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const where: any = {
      status: { in: ['PUBLISHED', 'FEATURED'] },
      deletedAt: null,
    };

    const andClauses: any[] = [];

    if (searchTerm) {
      andClauses.push({
        OR: [
          { title: { contains: searchTerm } },
          { description: { contains: searchTerm } },
          { company: { name: { contains: searchTerm } } },
        ],
      });
    }
    if (category) where.category = { slug: category as string };
    if (location) {
      const locRaw = String(location).trim();
      const locRecord = await prisma.location.findUnique({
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
    if (jobType) where.jobType = (jobType as string).toUpperCase();
    if (workMode) where.workMode = (workMode as string).toLowerCase();
    if (experienceMin) where.experienceMin = { lte: parseInt(experienceMin as string, 10) };
    if (experienceMax) where.experienceMax = { gte: parseInt(experienceMax as string, 10) };
    if (salaryMin) where.salaryMax = { gte: parseInt(salaryMin as string, 10) };
    if (salaryMax) where.salaryMin = { lte: parseInt(salaryMax as string, 10) };
    if (featured === 'true') where.isFeatured = true;

    // Date filter
    if (datePosted) {
      const daysMap: Record<string, number> = { '24h': 1, '3d': 3, '7d': 7, '30d': 30 };
      const days = daysMap[datePosted as string];
      if (days) {
        const cutoff = new Date();
        cutoff.setDate(cutoff.getDate() - days);
        where.publishedAt = { gte: cutoff };
      }
    }

    // Sorting
    const orderByMap: Record<string, object> = {
      latest: { publishedAt: 'desc' },
      createdAt: { createdAt: 'desc' },
      salary_high: { salaryMax: 'desc' },
      salary_low: { salaryMin: 'asc' },
      salary_desc: { salaryMax: 'desc' },
      salary_asc: { salaryMin: 'asc' },
    };
    const orderBy = orderByMap[sort as string] || [{ isFeatured: 'desc' }, { publishedAt: 'desc' }];

    const [jobs, total] = await Promise.all([
      prisma.job.findMany({
        where,
        select: PUBLIC_JOB_CARD_SELECT,
        orderBy,
        skip,
        take: limit,
      }),
      prisma.job.count({ where }),
    ]);

    const sanitizedJobs = await sanitizeJobsCompanyLogos(jobs);
    setCached(cacheKey, { jobs: sanitizedJobs, total, page, limit }, 30);
    sendPaginated(res, sanitizedJobs, total, page, limit);
  } catch (error) { next(error); }
};

// Public job detail
export const getJobDetail = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { slug } = req.params;
    const job = await prisma.job.findUnique({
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
      throw new AppError('Job not found', 404);
    }

    // Increment view count (best effort) without bumping updatedAt
    prisma.job
      .update({
        where: { slug },
        data: { viewCount: { increment: 1 }, updatedAt: job.updatedAt },
      })
      .catch(console.error);

    if (job.company) {
      const resolvedLogo = await resolveEffectiveCompanyLogo(job.company);
      job.company = { ...job.company, logo: resolvedLogo.logo };
    }

    sendSuccess(res, job);
  } catch (error) { next(error); }
};

// Similar jobs
export const getSimilarJobs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cacheKey = `public_similar_jobs:${req.params.slug}`;
    const cached = getCached<unknown[]>(cacheKey);
    if (cached) {
      sendSuccess(res, cached);
      return;
    }

    const job = await prisma.job.findUnique({
      where: { slug: req.params.slug },
      select: { id: true, categoryId: true, locationId: true, jobType: true },
    });
    if (!job) throw new AppError('Job not found', 404);

    const similar = await prisma.job.findMany({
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

    const sanitizedSimilar = await sanitizeJobsCompanyLogos(similar);
    setCached(cacheKey, sanitizedSimilar, 60);
    sendSuccess(res, sanitizedSimilar);
  } catch (error) { next(error); }
};

// Featured jobs
export const getFeaturedJobs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cached = getCached<unknown[]>('public_featured_jobs');
    if (cached) {
      sendSuccess(res, cached);
      return;
    }

    const jobs = await prisma.job.findMany({
      where: {
        status: { in: ['PUBLISHED', 'FEATURED'] },
        deletedAt: null,
      },
      select: PUBLIC_JOB_CARD_SELECT,
      orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
      take: 12,
    });

    const sanitizedJobs = await sanitizeJobsCompanyLogos(jobs);
    setCached('public_featured_jobs', sanitizedJobs, 45);
    sendSuccess(res, sanitizedJobs);
  } catch (error) { next(error); }
};
