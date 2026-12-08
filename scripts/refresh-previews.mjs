// Rebuilds the clean preview of every already-uploaded photo from its original, in place (same file, same URL):
//   node scripts/refresh-previews.mjs --dry-run   # report only
//   node scripts/refresh-previews.mjs             # rewrite previews that are not yet JPEG within PREVIEW_MAX_EDGE
//
// Safe to re-run: previews already in the current format are skipped. Database rows are not touched.
// Needs SUPABASE_SERVICE_ROLE_KEY in .env.local, like refresh-watermarks.mjs; keep it local.
import dotenv from 'dotenv';
import sharp from 'sharp';
import { createClient } from '@supabase/supabase-js';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import s3Client from '../server/r2Config.js';
import { PREVIEW_MAX_EDGE, makePreview, r2KeyFromUrl, fetchAllRows } from '../server/watermark.js';

dotenv.config({ path: '.env.local', quiet: true });
const dryRun = process.argv.includes('--dry-run');
const Bucket = process.env.R2_BUCKET_NAME;

if (!process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_SERVICE_ROLE_KEY in .env.local (Supabase → Project Settings → API → service_role).');
  process.exit(1);
}
const admin = createClient(process.env.VITE_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false },
});

const read = async (Key) =>
  Buffer.from(await (await s3Client.send(new GetObjectCommand({ Bucket, Key }))).Body.transformToByteArray());

const images = await fetchAllRows((from, to) =>
  admin.from('images').select('id, image_url, preview_url').order('id').range(from, to));
console.log(`${images.length} photo(s)${dryRun ? ' (dry run: nothing is changed)' : ''}\n`);

let rebuilt = 0, current = 0, failed = 0, savedBytes = 0;
for (const [i, image] of images.entries()) {
  const previewKey = r2KeyFromUrl(image.preview_url);
  const originalKey = r2KeyFromUrl(image.image_url);
  if (!previewKey || !originalKey) { console.log(`skip ${image.id}: no preview or original URL`); failed++; continue; }
  try {
    const oldPreview = await read(previewKey);
    const { format, width, height } = await sharp(oldPreview).metadata();
    if (format === 'jpeg' && Math.max(width, height) <= PREVIEW_MAX_EDGE) { current++; continue; }

    const preview = await makePreview(await read(originalKey));
    savedBytes += oldPreview.length - preview.length;
    if (!dryRun) {
      await s3Client.send(new PutObjectCommand({ Bucket, Key: previewKey, Body: preview, ContentType: 'image/jpeg' }));
    }
    rebuilt++;
    console.log(`[${i + 1}/${images.length}] ${dryRun ? 'would rebuild' : 'rebuilt'} ${previewKey}  ${format} ${width}×${height}, ${(oldPreview.length / 1e6).toFixed(2)} MB → ${(preview.length / 1e6).toFixed(2)} MB`);
  } catch (err) {
    failed++;
    console.log(`skip ${image.id}: ${err.name === 'NoSuchKey' ? 'file missing from storage' : err.message}`);
  }
}

console.log(`\n${dryRun ? 'Would rebuild' : 'Rebuilt'} ${rebuilt}, already current ${current}, skipped ${failed}. Storage ${savedBytes >= 0 ? 'saved' : 'added'}: ${(Math.abs(savedBytes) / 1e6).toFixed(1)} MB`);
