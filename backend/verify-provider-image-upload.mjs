import http from 'http';
import crypto from 'crypto';
import app from './server.js';
import { query } from './db/client.js';
import {
  MAX_PROVIDER_IMAGE_BYTES,
  validateImageFile,
  signCloudinaryParams,
  uploadProviderImage,
  setImageUploadTransportForTests,
  resetImageUploadTransport,
} from './services/cloudinary.js';

const PORT = 5078;
const baseUrl = `http://localhost:${PORT}/api`;
let server;
const results = [];

function assert(cond, name, details = '') {
  if (cond) {
    console.log(`  PASS: ${name}`);
    results.push({ name, passed: true, details });
  } else {
    console.error(`  FAIL: ${name} - ${details}`);
    results.push({ name, passed: false, details });
  }
}

function makeJpegBuffer(size = 64) {
  const buf = Buffer.alloc(size, 0x22);
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xe0;
  return buf;
}

function makePngBuffer(size = 64) {
  const buf = Buffer.alloc(size, 0x11);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  return buf;
}

function makeWebpBuffer(size = 64) {
  const buf = Buffer.alloc(size, 0x33);
  Buffer.from('RIFF', 'ascii').copy(buf, 0);
  buf.writeUInt32LE(Math.max(12, size - 8), 4);
  Buffer.from('WEBP', 'ascii').copy(buf, 8);
  return buf;
}

async function uploadImageRequest({ token, buffer, mimeType, filename }) {
  const form = new FormData();
  if (buffer !== null) {
    form.append('image', new Blob([buffer], { type: mimeType }), filename);
  }
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return fetch(`${baseUrl}/uploads/provider-image`, {
    method: 'POST',
    headers,
    body: form,
  });
}

async function runTests() {
  console.log('\n=============================================================');
  console.log(' Caterlink Provider Image Upload & Security Verification Suite');
  console.log('=============================================================\n');

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(PORT, resolve));
  console.log(`Upload Verification Server running on port ${PORT}\n`);

  const ts = Date.now();
  const providerEmail = `upload_provider_${ts}@test.com`;
  const noImgProviderEmail = `noimg_provider_${ts}@test.com`;
  const customerEmail = `upload_customer_${ts}@test.com`;

  try {
    // 1. Register provider without image — ignores any client-supplied imageUrl
    const regProvRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Habesha Feast Kitchen',
        email: providerEmail,
        password: 'ProviderPass99!',
        phone: '0911223344',
        location: 'Bahir Dar, Ethiopia',
        userType: 'provider',
        category: 'traditional',
        startingPricePerPerson: 420,
        menuItems: ['Doro Wat', 'Tibs'],
        description: 'Authentic dishes',
        imageUrl: 'https://evil.example.com/spoofed.jpg',
      }),
    });
    const regProvData = await regProvRes.json();
    const providerToken = regProvData.token;
    const providerId = regProvData.user?.id;
    const regProvDb = await query(
      'SELECT image_url FROM provider_profiles WHERE provider_id = $1;',
      [providerId]
    );
    assert(
      regProvRes.status === 201 &&
        Boolean(providerToken) &&
        !regProvData.user?.imageUrl &&
        regProvDb.rows[0]?.image_url === '',
      'Provider registration succeeds and ignores client-supplied imageUrl',
      `status=${regProvRes.status}, imageUrl=${regProvData.user?.imageUrl}, db=${regProvDb.rows[0]?.image_url}`
    );

    // 2. Register provider cleanly with no image at all
    const noImgRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'No Image Kitchen',
        email: noImgProviderEmail,
        password: 'ProviderPass99!',
        phone: '0911223355',
        location: 'Addis Ababa',
        userType: 'provider',
      }),
    });
    const noImgData = await noImgRes.json();
    assert(
      noImgRes.status === 201 && !noImgData.user?.imageUrl && Boolean(noImgData.token),
      'Provider registration without an image succeeds cleanly',
      `status=${noImgRes.status}`
    );

    // 3. Register customer to verify role isolation
    const regCustRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Test Customer',
        email: customerEmail,
        password: 'CustomerPass99!',
        phone: '0911223366',
        location: 'Bahir Dar',
        userType: 'customer',
      }),
    });
    const regCustData = await regCustRes.json();
    const customerToken = regCustData.token;
    assert(regCustRes.status === 201 && Boolean(customerToken), 'Customer control account registered');

    // 4. Unauthenticated upload rejected (401)
    let uploadCalls = 0;
    setImageUploadTransportForTests(async ({ mimeType, ext, providerId: pId }) => {
      uploadCalls += 1;
      return {
        imageUrl: `https://res.cloudinary.com/test-cloud/image/upload/v1/caterlink/providers/provider_${pId}_${uploadCalls}.${ext}`,
      };
    });

    const unauthRes = await uploadImageRequest({
      token: null,
      buffer: makeJpegBuffer(),
      mimeType: 'image/jpeg',
      filename: 'test.jpg',
    });
    assert(unauthRes.status === 401 && uploadCalls === 0, 'Unauthenticated image upload rejected with 401');

    // 5. Customer upload rejected (403)
    const custUploadRes = await uploadImageRequest({
      token: customerToken,
      buffer: makeJpegBuffer(),
      mimeType: 'image/jpeg',
      filename: 'test.jpg',
    });
    assert(custUploadRes.status === 403 && uploadCalls === 0, 'Customer attempting provider image upload rejected with 403');

    // 6. Missing file field rejected (400)
    const missingRes = await uploadImageRequest({
      token: providerToken,
      buffer: null,
      mimeType: 'image/jpeg',
      filename: 'none.jpg',
    });
    assert(missingRes.status === 400 && uploadCalls === 0, 'Upload without file field rejected with 400');

    // 7. Unsupported / spoofed file types rejected (400)
    const txtRes = await uploadImageRequest({
      token: providerToken,
      buffer: Buffer.from('not an image', 'utf8'),
      mimeType: 'text/plain',
      filename: 'payload.txt',
    });
    const svgRes = await uploadImageRequest({
      token: providerToken,
      buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8'),
      mimeType: 'image/svg+xml',
      filename: 'xss.svg',
    });
    const spoofedRes = await uploadImageRequest({
      token: providerToken,
      buffer: makePngBuffer(),
      mimeType: 'image/jpeg',
      filename: 'fake.jpg',
    });
    const emptyRes = await uploadImageRequest({
      token: providerToken,
      buffer: Buffer.alloc(0),
      mimeType: 'image/jpeg',
      filename: 'empty.jpg',
    });
    assert(
      txtRes.status === 400 &&
        svgRes.status === 400 &&
        spoofedRes.status === 400 &&
        emptyRes.status === 400 &&
        uploadCalls === 0,
      'Invalid MIME, SVG, spoofed magic bytes, and empty file are all rejected before cloud upload',
      `statuses=${txtRes.status},${svgRes.status},${spoofedRes.status},${emptyRes.status}, calls=${uploadCalls}`
    );

    // 8. Oversized (> 5 MB) file rejected (400)
    const oversizedBuf = makeJpegBuffer(MAX_PROVIDER_IMAGE_BYTES + 1);
    const largeRes = await uploadImageRequest({
      token: providerToken,
      buffer: oversizedBuf,
      mimeType: 'image/jpeg',
      filename: 'huge.jpg',
    });
    assert(
      largeRes.status === 400 && uploadCalls === 0,
      'File exceeding 5 MB limit rejected with 400 before Cloudinary upload',
      `status=${largeRes.status}, calls=${uploadCalls}`
    );

    // 9. Valid JPEG upload succeeds & persists to DB + GET /api/providers + GET /api/auth/me
    const jpegRes = await uploadImageRequest({
      token: providerToken,
      buffer: makeJpegBuffer(256),
      mimeType: 'image/jpeg',
      filename: 'kitchen.jpg',
    });
    const jpegData = await jpegRes.json();
    const expectedJpegUrl = `https://res.cloudinary.com/test-cloud/image/upload/v1/caterlink/providers/provider_${providerId}_1.jpg`;
    assert(
      jpegRes.status === 200 &&
        jpegData.imageUrl === expectedJpegUrl &&
        jpegData.user?.imageUrl === expectedJpegUrl,
      'Valid JPEG upload returns 200 and updated provider user object',
      `status=${jpegRes.status}, url=${jpegData.imageUrl}`
    );

    const dbRowRes = await query(
      'SELECT image_url FROM provider_profiles WHERE provider_id = $1;',
      [providerId]
    );
    const providersRes = await fetch(`${baseUrl}/providers`);
    const providersData = await providersRes.json();
    const listedProvider = Array.isArray(providersData)
      ? providersData.find((p) => Number(p.id) === Number(providerId))
      : null;

    assert(
      dbRowRes.rows[0]?.image_url === expectedJpegUrl &&
        listedProvider?.imageUrl === expectedJpegUrl,
      'Uploaded JPEG URL persists in provider_profiles and public GET /api/providers',
      `db=${dbRowRes.rows[0]?.image_url}, api=${listedProvider?.imageUrl}`
    );

    // 10. Valid PNG upload succeeds & updates DB
    const pngRes = await uploadImageRequest({
      token: providerToken,
      buffer: makePngBuffer(256),
      mimeType: 'image/png',
      filename: 'kitchen.png',
    });
    const pngData = await pngRes.json();
    assert(
      pngRes.status === 200 && pngData.imageUrl.endsWith('.png'),
      'Valid PNG upload succeeds and updates image_url',
      `status=${pngRes.status}, url=${pngData.imageUrl}`
    );

    // 11. Valid WebP upload succeeds & updates DB
    const webpRes = await uploadImageRequest({
      token: providerToken,
      buffer: makeWebpBuffer(256),
      mimeType: 'image/webp',
      filename: 'kitchen.webp',
    });
    const webpData = await webpRes.json();
    const latestUrl = webpData.imageUrl;
    assert(
      webpRes.status === 200 && latestUrl.endsWith('.webp'),
      'Valid WebP upload succeeds and updates image_url',
      `status=${webpRes.status}, url=${latestUrl}`
    );

    // 12. Simulated Cloudinary failure preserves created account, previous DB image_url, and leaks no secrets
    const prevSecret = process.env.CLOUDINARY_API_SECRET;
    const prevKey = process.env.CLOUDINARY_API_KEY;
    const prevCloud = process.env.CLOUDINARY_CLOUD_NAME;
    const originalFetch = globalThis.fetch;
    resetImageUploadTransport();
    process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud-xyz';
    process.env.CLOUDINARY_API_KEY = 'dummy-api-key-987654';
    process.env.CLOUDINARY_API_SECRET = 'super-secret-value-never-leak';

    let capturedCloudinaryRequest = null;
    globalThis.fetch = async (url, options) => {
      if (String(url).startsWith('https://api.cloudinary.com/')) {
        capturedCloudinaryRequest = { url, method: options?.method, body: options?.body };
        return new Response(JSON.stringify({ error: { message: 'Simulated upstream error' } }), {
          status: 502,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return originalFetch(url, options);
    };

    const failRes = await uploadImageRequest({
      token: providerToken,
      buffer: makeJpegBuffer(128),
      mimeType: 'image/jpeg',
      filename: 'retry.jpg',
    });
    const failBodyText = await failRes.text();

    // Verify account remains intact and existing DB image_url wasn't corrupted
    const meAfterFailRes = await originalFetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${providerToken}` },
    });
    const meAfterFail = await meAfterFailRes.json();

    // Also test freshly registered provider experiencing post-registration upload failure
    const failPostRegEmail = `post_reg_fail_${ts}@test.com`;
    const postRegRes = await originalFetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Post Reg Retry Kitchen',
        email: failPostRegEmail,
        password: 'ProviderPass99!',
        phone: '0911229988',
        location: 'Bahir Dar',
        userType: 'provider',
      }),
    });
    const postRegData = await postRegRes.json();
    const postRegUploadFail = await uploadImageRequest({
      token: postRegData.token,
      buffer: makeJpegBuffer(128),
      mimeType: 'image/jpeg',
      filename: 'initial.jpg',
    });
    const postRegLoginRes = await originalFetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: failPostRegEmail,
        password: 'ProviderPass99!',
        userType: 'provider',
      }),
    });

    assert(
      failRes.status === 502 &&
        !failBodyText.includes('super-secret-value-never-leak') &&
        !failBodyText.includes('dummy-api-key-987654') &&
        capturedCloudinaryRequest?.url === 'https://api.cloudinary.com/v1_1/demo-cloud-xyz/image/upload' &&
        meAfterFailRes.status === 200 &&
        meAfterFail.imageUrl === latestUrl &&
        postRegRes.status === 201 &&
        postRegUploadFail.status === 502 &&
        postRegLoginRes.status === 200,
      'Cloud upload failure returns safe error without leaking secrets and preserves account & DB state',
      `status=${failRes.status}, meStatus=${meAfterFailRes.status}, urlPreserved=${meAfterFail.imageUrl === latestUrl}, postReg=${postRegRes.status}/${postRegUploadFail.status}/${postRegLoginRes.status}`
    );

    // 13. Signed upload happy path + signature unit check + timeout check
    const expectedSig = crypto
      .createHash('sha1')
      .update('folder=caterlink/providers&public_id=abc&timestamp=1700000000my_secret')
      .digest('hex');
    const actualSig = signCloudinaryParams(
      { timestamp: 1700000000, folder: 'caterlink/providers', public_id: 'abc' },
      'my_secret'
    );
    assert(actualSig === expectedSig, 'Cloudinary SHA-1 parameter signing matches expected specification');

    // Timeout simulation on live uploadProviderImage call
    globalThis.fetch = async () => {
      const abortErr = new Error('The operation timed out.');
      abortErr.name = 'TimeoutError';
      throw abortErr;
    };
    let timeoutCaught = null;
    try {
      await uploadProviderImage({
        buffer: makeJpegBuffer(64),
        mimeType: 'image/jpeg',
        ext: 'jpg',
        providerId,
      });
    } catch (e) {
      timeoutCaught = e;
    }
    assert(
      timeoutCaught?.statusCode === 504 &&
        !String(timeoutCaught?.message || '').includes('super-secret-value-never-leak'),
      'Upload timeout produces safe 504 error without exposing credentials'
    );

    // Restore fetch & env
    globalThis.fetch = originalFetch;
    if (prevSecret === undefined) delete process.env.CLOUDINARY_API_SECRET;
    else process.env.CLOUDINARY_API_SECRET = prevSecret;
    if (prevKey === undefined) delete process.env.CLOUDINARY_API_KEY;
    else process.env.CLOUDINARY_API_KEY = prevKey;
    if (prevCloud === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
    else process.env.CLOUDINARY_CLOUD_NAME = prevCloud;

    // 14. PATCH /api/users/:id still rejects non-HTTP image URLs cleanly
    const badPatchRes = await fetch(`${baseUrl}/users/${providerId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${providerToken}`,
      },
      body: JSON.stringify({ imageUrl: 'javascript:alert(1)' }),
    });
    assert(badPatchRes.status === 400, 'PATCH /api/users/:id rejects javascript: image URLs');

    // Confirm validateImageFile returns exact metadata
    const detected = validateImageFile(makeWebpBuffer(32), 'image/webp');
    assert(
      detected.format === 'webp' && detected.mimeType === 'image/webp' && detected.ext === 'webp',
      'validateImageFile identifies WebP metadata accurately'
    );
  } finally {
    resetImageUploadTransport();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  }

  const passed = results.filter((r) => r.passed).length;
  const failed = results.filter((r) => !r.passed).length;
  console.log(`\n-------------------------------------------------------------`);
  console.log(` Total Upload Tests: ${results.length} | Passed: ${passed} | Failed: ${failed}`);
  console.log(`-------------------------------------------------------------\n`);

  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Unhandled error in upload verification:', err);
  process.exit(1);
});
