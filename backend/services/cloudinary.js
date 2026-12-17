import crypto from 'crypto';
import dotenv from 'dotenv';

dotenv.config();

export const MAX_PROVIDER_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_FAMILIES = new Map([
  ['image/jpeg', 'jpeg'],
  ['image/jpg', 'jpeg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

let customUploadTransport = null;

/**
 * Deterministic test hook for Cloudinary uploads (mirrors email.js pattern).
 */
export function setImageUploadTransportForTests(transportFn) {
  customUploadTransport = transportFn;
}

export function resetImageUploadTransport() {
  customUploadTransport = null;
}

/**
 * Inspect binary magic bytes + declared MIME type + size bounds.
 * Never trusts client-provided filenames, extensions, or unverified MIME headers.
 */
export function validateImageFile(buffer, declaredMime = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    const err = new Error('Uploaded image file is empty.');
    err.statusCode = 400;
    throw err;
  }

  if (buffer.length > MAX_PROVIDER_IMAGE_BYTES) {
    const err = new Error('Image file must be 5 MB or smaller.');
    err.statusCode = 400;
    throw err;
  }

  const normalizedMime = String(declaredMime || '').trim().toLowerCase().split(';')[0];
  const declaredFamily = ALLOWED_MIME_FAMILIES.get(normalizedMime);
  if (!declaredFamily) {
    const err = new Error('Unsupported file type. Please upload a JPEG, PNG, or WebP image.');
    err.statusCode = 400;
    throw err;
  }

  let detected = null;

  // JPEG: FF D8 FF
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    detected = { format: 'jpeg', mimeType: 'image/jpeg', ext: 'jpg' };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  else if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    detected = { format: 'png', mimeType: 'image/png', ext: 'png' };
  }
  // WebP: RIFF....WEBP
  else if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    detected = { format: 'webp', mimeType: 'image/webp', ext: 'webp' };
  }

  if (!detected || detected.format !== declaredFamily) {
    const err = new Error('Invalid or corrupted image file. Please upload a valid JPEG, PNG, or WebP photo.');
    err.statusCode = 400;
    throw err;
  }

  return detected;
}

/**
 * Compute Cloudinary SHA-1 upload signature over alphabetically sorted params.
 */
export function signCloudinaryParams(params, apiSecret) {
  const canonical = Object.keys(params)
    .filter((key) => params[key] !== undefined && params[key] !== null && params[key] !== '')
    .sort()
    .map((key) => `${key}=${params[key]}`)
    .join('&');

  return crypto.createHash('sha1').update(`${canonical}${apiSecret}`).digest('hex');
}

/**
 * Upload a validated provider profile image buffer to Cloudinary using server-side credentials.
 * Never logs or exposes API keys, signatures, or secrets.
 */
export async function uploadProviderImage({ buffer, mimeType, ext, providerId }) {
  if (customUploadTransport) {
    const res = await customUploadTransport({ buffer, mimeType, ext, providerId });
    if (!res || typeof res.imageUrl !== 'string' || !res.imageUrl.startsWith('https://')) {
      const err = new Error('Image storage service returned an invalid URL.');
      err.statusCode = 502;
      throw err;
    }
    return { imageUrl: res.imageUrl };
  }

  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();

  if (!cloudName || !apiKey || !apiSecret) {
    const err = new Error('Cloud image storage is not configured on the server.');
    err.statusCode = 503;
    throw err;
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const folder = 'caterlink/providers';
  const publicId = `provider_${Number(providerId) || 'user'}_${timestamp}_${crypto.randomBytes(4).toString('hex')}`;

  const signature = signCloudinaryParams(
    {
      folder,
      public_id: publicId,
      timestamp,
    },
    apiSecret
  );

  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mimeType }), `provider-${providerId}.${ext}`);
  form.append('api_key', apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', folder);
  form.append('public_id', publicId);
  form.append('signature', signature);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;

  let response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(15000),
    });
  } catch (networkErr) {
    const isTimeout = networkErr && (networkErr.name === 'TimeoutError' || networkErr.name === 'AbortError');
    const err = new Error(
      isTimeout
        ? 'Image upload timed out. Please try again.'
        : 'Unable to reach image storage service. Please try again.'
    );
    err.statusCode = isTimeout ? 504 : 502;
    throw err;
  }

  if (!response.ok) {
    const err = new Error(`Image storage rejected upload (HTTP ${response.status}).`);
    err.statusCode = 502;
    throw err;
  }

  const data = await response.json();
  const secureUrl = typeof data?.secure_url === 'string' ? data.secure_url.trim() : '';
  if (!secureUrl.startsWith('https://')) {
    const err = new Error('Image storage returned an invalid image URL.');
    err.statusCode = 502;
    throw err;
  }

  return { imageUrl: secureUrl };
}
