import fs from 'fs';
import path from 'path';
import { prisma, getPersistentUploadsDir, isMysqlConfigured, getAllUploadRoots, doesUploadedAssetExist } from './prisma';

export const BRAND_LOGO_MATCHERS: Array<[RegExp, string]> = [
  [/axis/, '/images/brands/axis-bank.png'],
  [/mahindra|mhindra/, '/images/brands/tech-mahindra.png'],
  [/future|generali|generli/, '/images/brands/future-generali.png'],
  [/iifl|infoline/, '/images/brands/iifl.png'],
  [/wipro/, '/images/brands/wipro.png'],
  [/tcs|tata\s*consultancy/, '/images/brands/tcs.png'],
  [/hcl/, '/images/brands/hcl.png'],
  [/hdfc/, '/images/brands/hdfc.png'],
  [/infosys/, '/images/brands/infosys.png'],
  [/capgemini/, '/images/brands/capgemini.png'],
  [/kotak/, '/images/brands/kotak.png'],
  [/ntt/, '/images/brands/ntt-data.png'],
  [/lti|mindtree/, '/images/brands/ltimindtree.png'],
  [/oil\s*india/, '/images/brands/oil-india.png'],
];

export const resolveBrandLogoFallback = (name?: string | null): string | null => {
  const norm = (name || '').toLowerCase().trim();
  if (!norm) return null;
  const hit = BRAND_LOGO_MATCHERS.find(([regex]) => regex.test(norm));
  return hit ? hit[1] : null;
};

const MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export function guessMimeTypeFromFilename(filename: string): string {
  const ext = path.extname(filename || '').toLowerCase();
  return MIME_MAP[ext] || 'application/octet-stream';
}

export function normalizeUploadUrlPath(assetUrl?: string | null): string | null {
  if (!assetUrl) return null;
  let cleaned = String(assetUrl).trim().replace(/\\/g, '/');
  if (!cleaned) return null;
  if (cleaned.startsWith('uploads/')) {
    cleaned = `/${cleaned}`;
  }
  if (!cleaned.startsWith('/uploads/')) return null;

  const noQuery = cleaned.split('?')[0].split('#')[0];
  let decoded = noQuery;
  try {
    decoded = decodeURIComponent(noQuery);
  } catch {
    return null;
  }

  if (decoded.includes('..') || decoded.length > 191) return null;
  const rel = decoded.replace(/^\/uploads\//, '');
  const parts = rel.split('/').filter(Boolean);
  if (parts.length < 2) return null;
  return `/uploads/${parts.join('/')}`;
}

let tableInitPromise: Promise<void> | null = null;
let tableVerified = false;

export async function ensureUploadedAssetTable(): Promise<void> {
  if (tableVerified) return;
  if (tableInitPromise) return tableInitPromise;

  tableInitPromise = (async () => {
    try {
      if (isMysqlConfigured()) {
        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS \`UploadedAsset\` (
            \`id\` VARCHAR(191) NOT NULL,
            \`urlPath\` VARCHAR(191) NOT NULL,
            \`folder\` VARCHAR(191) NOT NULL,
            \`filename\` VARCHAR(191) NOT NULL,
            \`mimeType\` VARCHAR(191) NOT NULL,
            \`size\` INTEGER NOT NULL DEFAULT 0,
            \`data\` LONGBLOB NOT NULL,
            \`createdAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            \`updatedAt\` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
            UNIQUE INDEX \`UploadedAsset_urlPath_key\`(\`urlPath\`),
            INDEX \`UploadedAsset_folder_filename_idx\`(\`folder\`, \`filename\`),
            PRIMARY KEY (\`id\`)
          ) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
        `);
      } else {
        await prisma.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS "UploadedAsset" (
            "id" TEXT NOT NULL PRIMARY KEY,
            "urlPath" TEXT NOT NULL UNIQUE,
            "folder" TEXT NOT NULL,
            "filename" TEXT NOT NULL,
            "mimeType" TEXT NOT NULL,
            "size" INTEGER NOT NULL DEFAULT 0,
            "data" BLOB NOT NULL,
            "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
            "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
          );
        `);
        await prisma.$executeRawUnsafe(
          `CREATE UNIQUE INDEX IF NOT EXISTS "UploadedAsset_urlPath_key" ON "UploadedAsset"("urlPath");`
        );
        await prisma.$executeRawUnsafe(
          `CREATE INDEX IF NOT EXISTS "UploadedAsset_folder_filename_idx" ON "UploadedAsset"("folder", "filename");`
        );
      }
      tableVerified = true;
    } catch (err) {
      tableInitPromise = null;
      console.warn('[UploadedAsset] Table initialization notice:', err);
    }
  })();

  return tableInitPromise;
}

const MAX_DB_ASSET_BYTES = 12 * 1024 * 1024; // 12 MB safety cap

function getUploadedAssetDelegate() {
  return (prisma as unknown as { uploadedAsset?: any }).uploadedAsset;
}

export async function persistUploadedFileToDb(
  filePath: string,
  urlPath: string,
  mimeType?: string
): Promise<boolean> {
  try {
    const normalized = normalizeUploadUrlPath(urlPath);
    if (!normalized || !filePath || !fs.existsSync(filePath)) return false;

    const stats = fs.statSync(filePath);
    if (!stats.isFile() || stats.size <= 0 || stats.size > MAX_DB_ASSET_BYTES) {
      return false;
    }

    const buffer = fs.readFileSync(filePath);
    const rel = normalized.replace(/^\/uploads\//, '');
    const segments = rel.split('/');
    const filename = segments[segments.length - 1];
    const folder = segments.slice(0, -1).join('/') || 'images';
    const resolvedMime = (mimeType && mimeType.trim()) || guessMimeTypeFromFilename(filename);

    await ensureUploadedAssetTable();

    const delegate = getUploadedAssetDelegate();
    if (delegate) {
      await delegate.upsert({
        where: { urlPath: normalized },
        create: {
          urlPath: normalized,
          folder,
          filename,
          mimeType: resolvedMime,
          size: buffer.length,
          data: buffer,
        },
        update: {
          folder,
          filename,
          mimeType: resolvedMime,
          size: buffer.length,
          data: buffer,
        },
      });
      return true;
    }

    return false;
  } catch (err) {
    console.warn(`[UploadedAsset] Could not persist ${urlPath} to database:`, err);
    return false;
  }
}

export interface StoredUploadAsset {
  urlPath: string;
  folder: string;
  filename: string;
  mimeType: string;
  size: number;
  data: Buffer;
}

export async function getUploadedAssetFromDb(urlPath: string): Promise<StoredUploadAsset | null> {
  try {
    const normalized = normalizeUploadUrlPath(urlPath);
    if (!normalized) return null;

    await ensureUploadedAssetTable();
    const delegate = getUploadedAssetDelegate();
    if (!delegate) return null;

    const row = await delegate.findUnique({
      where: { urlPath: normalized },
      select: {
        urlPath: true,
        folder: true,
        filename: true,
        mimeType: true,
        size: true,
        data: true,
      },
    });

    if (!row || !row.data) return null;
    return {
      urlPath: row.urlPath,
      folder: row.folder,
      filename: row.filename,
      mimeType: row.mimeType || guessMimeTypeFromFilename(row.filename),
      size: row.size || row.data.length,
      data: Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data),
    };
  } catch (err) {
    console.warn(`[UploadedAsset] Failed reading ${urlPath} from DB:`, err);
    return null;
  }
}

export async function deleteUploadedAssetFromDb(urlPath?: string | null): Promise<void> {
  try {
    const normalized = normalizeUploadUrlPath(urlPath);
    if (!normalized) return;
    await ensureUploadedAssetTable();
    const delegate = getUploadedAssetDelegate();
    if (!delegate) return;
    await delegate.deleteMany({ where: { urlPath: normalized } });
  } catch {
    // ignore cleanup failures
  }
}

export async function doesUploadedAssetExistEverywhere(assetUrl?: string | null): Promise<boolean> {
  const normalized = normalizeUploadUrlPath(assetUrl);
  if (!normalized) return false;
  if (doesUploadedAssetExist(normalized)) return true;

  try {
    await ensureUploadedAssetTable();
    const delegate = getUploadedAssetDelegate();
    if (!delegate) return false;
    const hit = await delegate.findUnique({
      where: { urlPath: normalized },
      select: { id: true },
    });
    return Boolean(hit);
  } catch {
    return false;
  }
}

export function writeAssetToPersistentDisk(asset: { folder: string; filename: string; data: Buffer }): string | null {
  try {
    const persistentUploads = getPersistentUploadsDir();
    const safeSubdir = asset.folder.replace(/\.\./g, '').replace(/^\/+|\/+$/g, '') || 'images';
    const targetDir = path.resolve(persistentUploads.root, safeSubdir);
    if (!targetDir.startsWith(path.resolve(persistentUploads.root))) return null;
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    const targetFile = path.join(targetDir, path.basename(asset.filename));
    if (!fs.existsSync(targetFile)) {
      fs.writeFileSync(targetFile, asset.data);
    }
    return targetFile;
  } catch {
    return null;
  }
}

/**
 * Restore any assets stored in UploadedAsset DB that are missing from disk
 * (e.g. after a Hostinger deployment wiped the ephemeral container filesystem).
 */
export async function restoreUploadedAssetsFromDb(): Promise<number> {
  try {
    await ensureUploadedAssetTable();
    const delegate = getUploadedAssetDelegate();
    if (!delegate) return 0;

    const entries: Array<{ id: string; urlPath: string; folder: string; filename: string }> =
      await delegate.findMany({
        select: { id: true, urlPath: true, folder: true, filename: true },
      });

    let restored = 0;
    for (const entry of entries) {
      if (doesUploadedAssetExist(entry.urlPath)) continue;
      const fullRow = await delegate.findUnique({
        where: { id: entry.id },
        select: { folder: true, filename: true, data: true },
      });
      if (!fullRow?.data) continue;
      const buf = Buffer.isBuffer(fullRow.data) ? fullRow.data : Buffer.from(fullRow.data);
      if (writeAssetToPersistentDisk({ folder: fullRow.folder, filename: fullRow.filename, data: buf })) {
        restored++;
      }
    }
    if (restored > 0) {
      console.log(`🛡️ [UploadedAsset] Restored ${restored} persisted upload(s) from database to disk.`);
    }
    return restored;
  } catch (err) {
    console.warn('[UploadedAsset] Restore notice:', err);
    return 0;
  }
}

/**
 * Backfill existing files on disk (images, resumes) into UploadedAsset DB so
 * they also survive future deployments.
 */
export async function backfillDiskUploadsToDb(): Promise<number> {
  try {
    await ensureUploadedAssetTable();
    const delegate = getUploadedAssetDelegate();
    if (!delegate) return 0;

    const existingRows: Array<{ urlPath: string }> = await delegate.findMany({
      select: { urlPath: true },
    });
    const known = new Set(existingRows.map((r) => r.urlPath));

    let backedUp = 0;
    const folders = ['images', 'resumes'];
    for (const rootDir of getAllUploadRoots()) {
      for (const folder of folders) {
        const dirPath = path.join(rootDir, folder);
        if (!fs.existsSync(dirPath)) continue;
        let files: string[] = [];
        try {
          files = fs.readdirSync(dirPath);
        } catch {
          continue;
        }
        for (const file of files) {
          if (file.startsWith('.')) continue;
          const urlPath = `/uploads/${folder}/${file}`;
          if (known.has(urlPath)) continue;
          const fullPath = path.join(dirPath, file);
          const ok = await persistUploadedFileToDb(fullPath, urlPath);
          if (ok) {
            known.add(urlPath);
            backedUp++;
          }
        }
      }
    }
    if (backedUp > 0) {
      console.log(`📦 [UploadedAsset] Backfilled ${backedUp} existing disk upload(s) into database.`);
    }
    return backedUp;
  } catch (err) {
    console.warn('[UploadedAsset] Backfill notice:', err);
    return 0;
  }
}

/**
 * Resolve a company's logo for display/API responses:
 * - Preserves valid external URLs, built-in `/images/...` paths, and verified `/uploads/...` files.
 * - If an `/uploads/...` logo is missing on both disk & DB, falls back to built-in brand logo if matched,
 *   or returns `null` so public UI renders a crisp monogram instead of firing broken 404 requests.
 */
export async function resolveEffectiveCompanyLogo(
  company?: { name?: string | null; logo?: string | null } | null
): Promise<{ logo: string | null; logoMissing: boolean }> {
  if (!company) return { logo: null, logoMissing: false };
  const raw = typeof company.logo === 'string' ? company.logo.trim() : '';
  if (!raw) return { logo: null, logoMissing: false };

  const normalized = raw.startsWith('uploads/') ? `/${raw}` : raw;
  if (normalized.startsWith('/uploads/')) {
    const exists = await doesUploadedAssetExistEverywhere(normalized);
    if (exists) {
      return { logo: normalized, logoMissing: false };
    }
    const brandFallback = resolveBrandLogoFallback(company.name);
    if (brandFallback) {
      return { logo: brandFallback, logoMissing: false };
    }
    return { logo: null, logoMissing: true };
  }

  return { logo: normalized, logoMissing: false };
}

export async function sanitizeCompaniesLogos<T extends { name?: string | null; logo?: string | null }>(
  companies: T[]
): Promise<T[]> {
  return Promise.all(
    companies.map(async (comp) => {
      const resolved = await resolveEffectiveCompanyLogo(comp);
      if (resolved.logo === comp.logo) return comp;
      return { ...comp, logo: resolved.logo };
    })
  );
}

export async function sanitizeJobsCompanyLogos<T extends { company?: { name?: string | null; logo?: string | null } | null }>(
  jobs: T[]
): Promise<T[]> {
  return Promise.all(
    jobs.map(async (job) => {
      if (!job.company) return job;
      const resolved = await resolveEffectiveCompanyLogo(job.company);
      if (resolved.logo === job.company.logo) return job;
      return {
        ...job,
        company: {
          ...job.company,
          logo: resolved.logo,
        },
      };
    })
  );
}
