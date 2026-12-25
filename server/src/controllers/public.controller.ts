import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import {
  doesUploadedAssetExistEverywhere,
  resolveBrandLogoFallback,
  resolveEffectiveCompanyLogo,
  sanitizeCompaniesLogos,
  sanitizeJobsCompanyLogos,
} from '../lib/uploadedAssetStore';
import { sendSuccess, sendPaginated } from '../lib/response';
import { AppError } from '../lib/errors';
import { getCached, setCached } from '../lib/memoryCache';
import { sanitizeMysqlDatetimes } from '../lib/mysql-auto-init';
import { getEducationMasterData } from './admin.controller';
import { buildDefaultRobotsTxt, resolveProductionSiteUrl } from '../services/seo.service';
import { getVapidKeys } from '../services/push.service';
import { PUBLIC_JOB_CARD_SELECT } from './jobs.controller';

const PUBLIC_COMPANY_CARD_SELECT = {
  id: true,
  name: true,
  slug: true,
  logo: true,
  industry: true,
  headquarters: true,
  isVerified: true,
  isFeatured: true,
  companySize: true,
  _count: {
    select: {
      jobs: { where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null } },
    },
  },
};

export const getStats = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cached = getCached<Record<string, number>>('public_stats');
    if (cached) {
      sendSuccess(res, cached);
      return;
    }

    const [
      totalJobs,
      totalCompanies,
      totalCandidates,
      totalEmployers,
      totalCategories,
      totalLocations,
      totalApplications,
      totalPlaced,
    ] = await Promise.all([
      prisma.job.count({ where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null } }),
      prisma.company.count({ where: { deletedAt: null } }),
      prisma.candidate.count({ where: { deletedAt: null } }),
      prisma.employer.count({ where: { deletedAt: null } }),
      prisma.category.count({ where: { isActive: true } }),
      prisma.location.count(),
      prisma.application.count({ where: { deletedAt: null } }),
      prisma.application.count({ where: { status: 'SELECTED', deletedAt: null } }),
    ]);

    const payload = {
      jobs: totalJobs,
      companies: totalCompanies,
      candidates: totalCandidates,
      placed: totalPlaced,
      employers: totalEmployers,
      categories: totalCategories,
      locations: totalLocations,
      applications: totalApplications,
      totalJobs,
      totalCompanies,
      totalCandidates,
      totalPlacements: totalPlaced,
    };
    setCached('public_stats', payload, 30);
    sendSuccess(res, payload);
  } catch (error) {
    next(error);
  }
};

export const getPublicPackages = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { type } = req.query;
    const normalizedType = type ? String(type).toUpperCase() : 'ALL';
    const cacheKey = `public_packages:${normalizedType}`;
    const cached = getCached<any[]>(cacheKey);
    if (cached) {
      sendSuccess(res, cached);
      return;
    }

    const where: Record<string, unknown> = { isActive: true };
    if (type) where.type = normalizedType;

    let packages;
    try {
      packages = await prisma.package.findMany({
        where,
        orderBy: { sortOrder: 'asc' },
      });
    } catch (dbErr: any) {
      if (dbErr?.message?.includes('invalid datetime') || dbErr?.message?.includes('Value out of range')) {
        await sanitizeMysqlDatetimes().catch(() => { });
        packages = await prisma.package.findMany({
          where,
          orderBy: { sortOrder: 'asc' },
        });
      } else {
        throw dbErr;
      }
    }
    setCached(cacheKey, packages, 120);
    sendSuccess(res, packages);
  } catch (error) {
    next(error);
  }
};

export const getFeaturedJobs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cached = getCached<any[]>('public_featured_jobs_short');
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
      take: 8,
    });
    const sanitizedJobs = await sanitizeJobsCompanyLogos(jobs);
    setCached('public_featured_jobs_short', sanitizedJobs, 45);
    sendSuccess(res, sanitizedJobs);
  } catch (error) {
    next(error);
  }
};

const getCompanyActiveJobsWhere = (companyId: string) => ({
  status: { in: ['PUBLISHED', 'FEATURED'] },
  deletedAt: null,
  OR: [
    { companyId },
    { companyId: null, employer: { companyId } },
  ],
});

/**
 * Computes accurate open-job counts per company, including jobs linked via the
 * employer's companyId when Job.companyId was left null.
 */
const attachCompanyJobCounts = async <T extends { id: string; _count?: Record<string, number> }>(
  companies: T[]
): Promise<Array<T & { totalJobs: number }>> => {
  if (companies.length === 0) return [];

  const companyIds = companies.map((c) => c.id);
  const matchingJobs = await prisma.job.findMany({
    where: {
      status: { in: ['PUBLISHED', 'FEATURED'] },
      deletedAt: null,
      OR: [
        { companyId: { in: companyIds } },
        { companyId: null, employer: { companyId: { in: companyIds } } },
      ],
    },
    select: {
      companyId: true,
      employer: { select: { companyId: true } },
    },
  });

  const countMap = new Map<string, number>();
  for (const job of matchingJobs) {
    const cid = job.companyId || job.employer?.companyId;
    if (cid) {
      countMap.set(cid, (countMap.get(cid) || 0) + 1);
    }
  }

  return companies.map((comp) => {
    const totalJobs = countMap.get(comp.id) ?? 0;
    return {
      ...comp,
      totalJobs,
      _count: { ...(comp._count || {}), jobs: totalJobs },
    };
  });
};

export const getCompanies = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cacheKey = `public_companies:${req.originalUrl}`;
    const cached = getCached<{ companies: any[]; total: number; page: number; limit: number }>(cacheKey);
    if (cached) {
      sendPaginated(res, cached.companies, cached.total, cached.page, cached.limit);
      return;
    }

    const page = parseInt(req.query.page as string || '1', 10);
    const limit = parseInt(req.query.limit as string || '12', 10);
    const skip = (page - 1) * limit;
    const { q, industry, sort } = req.query;

    const where: Record<string, unknown> = { deletedAt: null };
    if (q) where.name = { contains: String(q) };
    if (industry) where.industry = String(industry);

    let enrichedCompanies: any[];
    let total: number;

    if (sort === 'jobs') {
      const allCompanies = await prisma.company.findMany({
        where,
        select: PUBLIC_COMPANY_CARD_SELECT,
        orderBy: [{ isFeatured: 'desc' }, { name: 'asc' }],
      });
      const counted = await attachCompanyJobCounts(allCompanies);
      counted.sort(
        (a, b) =>
          b.totalJobs - a.totalJobs ||
          (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0) ||
          String(a.name || '').localeCompare(String(b.name || ''))
      );
      total = counted.length;
      enrichedCompanies = counted.slice(skip, skip + limit);
    } else {
      const [companies, count] = await Promise.all([
        prisma.company.findMany({
          where,
          select: PUBLIC_COMPANY_CARD_SELECT,
          orderBy: [{ isFeatured: 'desc' }, { name: 'asc' }],
          skip,
          take: limit,
        }),
        prisma.company.count({ where }),
      ]);
      total = count;
      enrichedCompanies = await attachCompanyJobCounts(companies);
    }

    const sanitizedCompanies = await sanitizeCompaniesLogos(enrichedCompanies);
    setCached(cacheKey, { companies: sanitizedCompanies, total, page, limit }, 45);
    sendPaginated(res, sanitizedCompanies, total, page, limit);
  } catch (error) {
    next(error);
  }
};

export const getTopCompanies = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cached = getCached<any[]>('public_top_companies');
    if (cached) {
      sendSuccess(res, cached);
      return;
    }

    const companies = await prisma.company.findMany({
      where: { deletedAt: null },
      select: PUBLIC_COMPANY_CARD_SELECT,
      orderBy: [{ isFeatured: 'desc' }, { createdAt: 'desc' }],
      take: 8,
    });
    const enrichedCompanies = await sanitizeCompaniesLogos(await attachCompanyJobCounts(companies));
    setCached('public_top_companies', enrichedCompanies, 60);
    sendSuccess(res, enrichedCompanies);
  } catch (error) {
    next(error);
  }
};

export const getCompanyBySlug = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const company = await prisma.company.findUnique({
      where: { slug: req.params.slug },
    });

    if (!company || company.deletedAt) {
      throw new AppError('Company not found', 404);
    }

    const jobs = await prisma.job.findMany({
      where: getCompanyActiveJobsWhere(company.id),
      include: { location: true, category: true },
      orderBy: { publishedAt: 'desc' },
    });

    const resolvedLogo = await resolveEffectiveCompanyLogo(company);
    sendSuccess(res, {
      ...company,
      logo: resolvedLogo.logo,
      totalJobs: jobs.length,
      jobs,
    });
  } catch (error) {
    next(error);
  }
};

export const getCompanyJobs = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const company = await prisma.company.findUnique({ where: { slug: req.params.slug } });
    if (!company) throw new AppError('Company not found', 404);

    const page = parseInt(req.query.page as string || '1', 10);
    const limit = parseInt(req.query.limit as string || '10', 10);
    const skip = (page - 1) * limit;

    const where = getCompanyActiveJobsWhere(company.id);

    const [jobs, total] = await Promise.all([
      prisma.job.findMany({
        where,
        include: { location: true, category: true, company: true },
        orderBy: { publishedAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.job.count({ where }),
    ]);

    const sanitizedJobs = await sanitizeJobsCompanyLogos(jobs);
    sendPaginated(res, sanitizedJobs, total, page, limit);
  } catch (error) {
    next(error);
  }
};

export const getCategories = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cached = getCached<any[]>('public_categories');
    if (cached) {
      sendSuccess(res, cached);
      return;
    }

    const categories = await prisma.category.findMany({
      where: { isActive: true },
      include: {
        _count: {
          select: {
            jobs: { where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null } },
          },
        },
      },
      orderBy: { sortOrder: 'asc' },
    });
    setCached('public_categories', categories, 60);
    sendSuccess(res, categories);
  } catch (error) {
    next(error);
  }
};

export const getCategoryBySlug = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const category = await prisma.category.findUnique({
      where: { slug: req.params.slug },
    });
    if (!category) throw new AppError('Category not found', 404);

    const jobWhere = {
      categoryId: category.id,
      status: { in: ['PUBLISHED', 'FEATURED'] },
      deletedAt: null,
    };

    const [jobs, totalJobs] = await Promise.all([
      prisma.job.findMany({
        where: jobWhere,
        include: { company: true, location: true },
        orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
        take: 100,
      }),
      prisma.job.count({ where: jobWhere }),
    ]);

    const sanitizedJobs = await sanitizeJobsCompanyLogos(jobs);
    sendSuccess(res, {
      ...category,
      jobs: sanitizedJobs,
      totalJobs,
      _count: { jobs: totalJobs },
    });
  } catch (error) {
    next(error);
  }
};

const doesJobMatchLocation = (
  job: { locationId?: string | null; city?: string | null; locationText?: string | null },
  loc: { id: string; city: string }
): boolean => {
  if (job.locationId) return job.locationId === loc.id;
  const cityLower = loc.city.trim().toLowerCase();
  if (!cityLower) return false;
  const jCity = (job.city || '').trim().toLowerCase();
  const jLocText = (job.locationText || '').trim().toLowerCase();
  return jCity.includes(cityLower) || jLocText.includes(cityLower);
};

export const getLocations = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cached = getCached<any[]>('public_locations');
    if (cached) {
      sendSuccess(res, cached);
      return;
    }

    const [locations, activeJobs] = await Promise.all([
      prisma.location.findMany({
        orderBy: [{ isPopular: 'desc' }, { city: 'asc' }],
      }),
      prisma.job.findMany({
        where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null },
        select: { id: true, locationId: true, city: true, locationText: true },
      }),
    ]);

    const enrichedLocations = locations.map((loc) => ({
      ...loc,
      _count: {
        jobs: activeJobs.filter((job) => doesJobMatchLocation(job, loc)).length,
      },
    }));

    setCached('public_locations', enrichedLocations, 30);
    sendSuccess(res, enrichedLocations);
  } catch (error) {
    next(error);
  }
};

export const getLocationBySlug = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const location = await prisma.location.findUnique({
      where: { slug: req.params.slug },
    });
    if (!location) throw new AppError('Location not found', 404);

    const jobWhere = {
      status: { in: ['PUBLISHED', 'FEATURED'] },
      deletedAt: null,
      OR: [
        { locationId: location.id },
        {
          locationId: null,
          OR: [
            { city: { contains: location.city } },
            { locationText: { contains: location.city } },
          ],
        },
      ],
    };

    const [jobs, totalJobs] = await Promise.all([
      prisma.job.findMany({
        where: jobWhere,
        include: { company: true, category: true },
        orderBy: [{ isFeatured: 'desc' }, { publishedAt: 'desc' }],
        take: 100,
      }),
      prisma.job.count({ where: jobWhere }),
    ]);

    const sanitizedJobs = await sanitizeJobsCompanyLogos(jobs);
    sendSuccess(res, {
      ...location,
      jobs: sanitizedJobs,
      totalJobs,
      _count: { jobs: totalJobs },
    });
  } catch (error) {
    next(error);
  }
};

export const getSitemap = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const [jobs, companies, categories, locations] = await Promise.all([
      prisma.job.findMany({
        where: { status: { in: ['PUBLISHED', 'FEATURED'] }, deletedAt: null },
        select: { slug: true, updatedAt: true },
      }),
      prisma.company.findMany({
        where: { deletedAt: null },
        select: { slug: true, updatedAt: true },
      }),
      prisma.category.findMany({
        where: { isActive: true },
        select: { slug: true, createdAt: true },
      }),
      prisma.location.findMany({
        select: { slug: true, createdAt: true },
      }),
    ]);

    const baseUrl = process.env.CLIENT_URL || 'https://careerwings.in';

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;
    xml += `  <url><loc>${baseUrl}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>\n`;
    xml += `  <url><loc>${baseUrl}/jobs</loc><changefreq>hourly</changefreq><priority>0.9</priority></url>\n`;
    xml += `  <url><loc>${baseUrl}/companies</loc><changefreq>daily</changefreq><priority>0.8</priority></url>\n`;
    xml += `  <url><loc>${baseUrl}/pricing</loc><changefreq>weekly</changefreq><priority>0.7</priority></url>\n`;

    jobs.forEach(j => {
      xml += `  <url><loc>${baseUrl}/jobs/${j.slug}</loc><lastmod>${j.updatedAt.toISOString()}</lastmod><priority>0.8</priority></url>\n`;
    });

    companies.forEach(c => {
      xml += `  <url><loc>${baseUrl}/companies/${c.slug}</loc><lastmod>${c.updatedAt.toISOString()}</lastmod><priority>0.7</priority></url>\n`;
    });

    categories.forEach(cat => {
      xml += `  <url><loc>${baseUrl}/categories/${cat.slug}</loc><priority>0.6</priority></url>\n`;
    });

    locations.forEach(loc => {
      xml += `  <url><loc>${baseUrl}/locations/${loc.slug}</loc><priority>0.6</priority></url>\n`;
    });

    xml += `</urlset>`;

    res.header('Content-Type', 'application/xml');
    res.send(xml);
  } catch (error) {
    next(error);
  }
};

export const getRobots = (req: Request, res: Response): void => {
  const baseUrl = resolveProductionSiteUrl(process.env.CLIENT_URL);
  res.setHeader('Cache-Control', 'no-cache, must-revalidate');
  res.type('text/plain');
  res.send(buildDefaultRobotsTxt(baseUrl));
};

// ---- COOL PLACES TO WORK ----

export const resolveCoolPlaceBrandFallback = resolveBrandLogoFallback;

export const healCoolPlaceLogos = async <T extends { id: string; name: string; logoUrl: string }>(
  logos: T[]
): Promise<T[]> => {
  const healed: T[] = [];
  for (const logo of logos) {
    const isMissingUpload =
      !logo.logoUrl ||
      (logo.logoUrl.startsWith('/uploads/') && !(await doesUploadedAssetExistEverywhere(logo.logoUrl)));
    if (isMissingUpload) {
      const fallbackUrl = resolveCoolPlaceBrandFallback(logo.name);
      if (fallbackUrl) {
        await prisma.coolPlaceLogo
          .update({ where: { id: logo.id }, data: { logoUrl: fallbackUrl } })
          .catch(() => {});
        healed.push({ ...logo, logoUrl: fallbackUrl });
        continue;
      }
    }
    healed.push(logo);
  }
  return healed;
};

const DEFAULT_COOL_PLACES = [
  { name: 'Tata Consultancy', logoUrl: '/images/brands/tcs.png', website: 'https://www.tcs.com/careers', displayOrder: 1 },
  { name: 'Wipro', logoUrl: '/images/brands/wipro.png', website: 'https://careers.wipro.com', displayOrder: 2 },
  { name: 'Infosys', logoUrl: '/images/brands/infosys.png', website: 'https://www.infosys.com/careers', displayOrder: 3 },
  { name: 'Capgemini', logoUrl: '/images/brands/capgemini.png', website: 'https://www.capgemini.com/in-en/careers', displayOrder: 4 },
  { name: 'HCL Technologies', logoUrl: '/images/brands/hcl.png', website: 'https://www.hcltech.com/careers', displayOrder: 5 },
  { name: 'Kotak Mahindra', logoUrl: '/images/brands/kotak.png', website: 'https://www.kotak.com/en/general/careers.html', displayOrder: 6 },
  { name: 'NTT Data', logoUrl: '/images/brands/ntt-data.png', website: 'https://in.nttdata.com/en/careers', displayOrder: 7 },
  { name: 'LTIMindtree', logoUrl: '/images/brands/ltimindtree.png', website: 'https://www.ltimindtree.com/careers', displayOrder: 8 },
  { name: 'Oil India Limited', logoUrl: '/images/brands/oil-india.png', website: 'https://www.oil-india.com/careers', displayOrder: 9 },
  { name: 'HDFC Bank', logoUrl: '/images/brands/hdfc.png', website: 'https://www.hdfcbank.com/content/bbp/repositories/723fb80a-2dde-42a3-9793-7ae1be57c87f/careers', displayOrder: 10 },
];

export const getPublicCoolPlaces = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cached = getCached<any[]>('public_cool_places');
    if (cached) {
      sendSuccess(res, cached);
      return;
    }

    let logos = await prisma.coolPlaceLogo.findMany({
      where: { isActive: true },
      orderBy: { displayOrder: 'asc' },
    });

    // Auto-seed defaults if no logos exist
    if (logos.length === 0) {
      await prisma.coolPlaceLogo.createMany({
        data: DEFAULT_COOL_PLACES.map(d => ({ ...d, isActive: true })),
      });
      logos = await prisma.coolPlaceLogo.findMany({
        where: { isActive: true },
        orderBy: { displayOrder: 'asc' },
      });
    } else {
      logos = await healCoolPlaceLogos(logos);
    }

    setCached('public_cool_places', logos, 60);
    sendSuccess(res, logos);
  } catch (error) {
    next(error);
  }
};

export const getPublicSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cached = getCached<Record<string, string>>('public_settings');
    if (cached) {
      sendSuccess(res, cached);
      return;
    }

    const settings = await prisma.adminSetting.findMany({
      where: {
        group: { in: ['GENERAL', 'CMS', 'HERO', 'SEO'] },
      },
    });
    const map: Record<string, string> = {};
    settings.forEach((s) => {
      map[s.key] = s.value;
    });

    if (map.HERO_IMAGE_URL && map.HERO_IMAGE_URL.startsWith('/uploads/') && !(await doesUploadedAssetExistEverywhere(map.HERO_IMAGE_URL))) {
      map.HERO_IMAGE_URL = '/images/hero-banner.png';
      prisma.adminSetting
        .updateMany({ where: { key: 'HERO_IMAGE_URL' }, data: { value: '/images/hero-banner.png' } })
        .catch(() => {});
    }
    if (map.SITE_LOGO_URL && map.SITE_LOGO_URL.startsWith('/uploads/') && !(await doesUploadedAssetExistEverywhere(map.SITE_LOGO_URL))) {
      map.SITE_LOGO_URL = '/images/logo.png';
      prisma.adminSetting
        .updateMany({ where: { key: 'SITE_LOGO_URL' }, data: { value: '/images/logo.png' } })
        .catch(() => {});
    }

    setCached('public_settings', map, 60);
    sendSuccess(res, map);
  } catch (error) {
    next(error);
  }
};

export const getPublicEducationMaster = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const cached = getCached<any>('public_education_master');
    if (cached) {
      sendSuccess(res, cached, 'Education and degree master list');
      return;
    }
    const data = await getEducationMasterData();
    setCached('public_education_master', data, 300);
    sendSuccess(res, data, 'Education and degree master list');
  } catch (error) {
    next(error);
  }
};

export const getVapidPublicKey = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
  try {
    const { publicKey } = await getVapidKeys();
    sendSuccess(res, { publicKey });
  } catch (error) {
    next(error);
  }
};


