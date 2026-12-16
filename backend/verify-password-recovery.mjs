import http from 'http';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import app, { resetForgotPasswordRateLimitsForTests, cleanupPasswordResetTokens } from './server.js';
import { query } from './db/client.js';
import { setEmailTransportForTests, resetEmailTransport, sendPasswordResetEmail } from './services/email.js';

const PORT = 5077;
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

function extractToken(resetUrl) {
  const url = new URL(resetUrl);
  return url.searchParams.get('token') || '';
}

async function runTests() {
  console.log('\n=============================================================');
  console.log(' Caterlink Password Recovery Security & Integration Suite');
  console.log('=============================================================\n');

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(PORT, resolve));
  console.log(`Password Recovery Test Server running on port ${PORT}\n`);

  const sentEmails = [];
  setEmailTransportForTests(async (msg) => {
    sentEmails.push(msg);
    return { id: `test_email_${sentEmails.length}` };
  });

  try {
    const ts = Date.now();
    const adminTestEmail = `rec_admin_${ts}@test.com`;
    const otherUserEmail = `rec_other_${ts}@test.com`;
    const lockedUserEmail = `rec_locked_${ts}@test.com`;
    const initialPw = 'InitialAdmin99!';
    const secondPw = 'RotatedAdmin2026!';
    const thirdPw = 'ConcurrentWin77!';

    // Seed isolated test accounts directly in test in-memory DB (never touches prod accounts)
    const adminHash = await bcrypt.hash(initialPw, 10);
    const otherHash = await bcrypt.hash('OtherUserPass99!', 10);

    const adminInsert = await query(
      `INSERT INTO users (name, email, phone, location, user_type, password_hash, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *;`,
      ['Recovery Test Admin', adminTestEmail, '0911000001', 'Bahir Dar', 'admin', adminHash, true]
    );
    const adminUser = adminInsert.rows[0];

    const otherInsert = await query(
      `INSERT INTO users (name, email, phone, location, user_type, password_hash, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *;`,
      ['Unrelated Control Admin', otherUserEmail, '0911000002', 'Bahir Dar', 'admin', otherHash, true]
    );
    const otherUser = otherInsert.rows[0];

    await query(
      `INSERT INTO users (name, email, phone, location, user_type, password_hash, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *;`,
      ['Deactivated User', lockedUserEmail, '0911000003', 'Bahir Dar', 'customer', otherHash, false]
    );

    // Sign in before recovery to obtain an active JWT session that MUST be invalidated by recovery
    const preLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminTestEmail, password: initialPw, userType: 'admin' }),
    });
    const preLoginData = await preLoginRes.json();
    const preRecoveryJwt = preLoginData.token;
    assert(preLoginRes.status === 200 && Boolean(preRecoveryJwt), 'Test admin authenticated prior to recovery');

    // Control user active session (must remain valid after test admin resets password)
    const otherLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: otherUserEmail, password: 'OtherUserPass99!', userType: 'admin' }),
    });
    const otherLoginData = await otherLoginRes.json();
    const otherJwt = otherLoginData.token;

    // Increment failed login counter on test admin to verify reset-password clears it
    await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminTestEmail, password: 'WrongPassword1!' }),
    });

    console.log('[Phase 1: Generic Response & Token Issuance]');

    // 1. Unknown email receives generic 200 and sends 0 emails
    const unknownRes = await fetch(`${baseUrl}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `nobody_${ts}@test.com` }),
    });
    const unknownData = await unknownRes.json();
    assert(
      unknownRes.status === 200 && sentEmails.length === 0,
      'Unknown email receives generic 200 without sending email'
    );

    // 2. Deactivated account receives same generic 200 and sends 0 emails
    const lockedRes = await fetch(`${baseUrl}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: lockedUserEmail }),
    });
    const lockedData = await lockedRes.json();
    assert(
      lockedRes.status === 200 && lockedData.message === unknownData.message && sentEmails.length === 0,
      'Deactivated account receives identical generic 200 with zero tokens issued'
    );

    // 3. Valid recovery request issues hashed token, 15m expiry, no raw token in API response
    const validReqRes = await fetch(`${baseUrl}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminTestEmail }),
    });
    const validReqData = await validReqRes.json();
    assert(
      validReqRes.status === 200 &&
        validReqData.message === unknownData.message &&
        !validReqData.token &&
        sentEmails.length === 1 &&
        sentEmails[0].toEmail === adminTestEmail,
      'Valid forgot-password returns generic 200 without raw token and delivers email to DB email'
    );

    const firstRawToken = extractToken(sentEmails[0].resetUrl);
    const firstHash = crypto.createHash('sha256').update(firstRawToken).digest('hex');
    const storedTokenRes = await query('SELECT * FROM password_reset_tokens WHERE token_hash = $1;', [firstHash]);
    const storedToken = storedTokenRes.rows[0];
    const ttlMinutes = storedToken ? (new Date(storedToken.expires_at).getTime() - Date.now()) / 60000 : 0;
    assert(
      Boolean(storedToken) && storedToken.token_hash === firstHash && storedToken.token_hash !== firstRawToken && ttlMinutes > 13 && ttlMinutes <= 15.5,
      'Database stores SHA-256 digest only with ~15-minute expiry'
    );

    console.log('\n[Phase 2: Token Lifecycle, Rejection Cases & Concurrency]');

    // 4. Subsequent recovery request invalidates earlier unused token
    await fetch(`${baseUrl}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminTestEmail }),
    });
    const oldTokenCheck = await query('SELECT * FROM password_reset_tokens WHERE token_hash = $1;', [firstHash]);
    assert(oldTokenCheck.rows[0]?.used_at !== null, 'New recovery request invalidates prior unused tokens');

    const secondRawToken = extractToken(sentEmails[1].resetUrl);

    // 5. Invalid or malformed tokens (wrong length, non-hex, unknown 64-hex) rejected
    const malformedCandidates = ['a'.repeat(32), 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64), '0'.repeat(64)];
    const invalidStatuses = [];
    for (const candidate of malformedCandidates) {
      const r = await fetch(`${baseUrl}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: candidate, newPassword: secondPw }),
      });
      invalidStatuses.push(r.status);
    }
    assert(
      invalidStatuses.every((code) => code === 400),
      'Non-64-hex malformed and unknown reset tokens rejected with 400',
      `Statuses: ${invalidStatuses.join(', ')}`
    );

    // 6. Weak password rejected without consuming valid token
    const weakPwRes = await fetch(`${baseUrl}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: secondRawToken, newPassword: 'onlyletters' }),
    });
    assert(weakPwRes.status === 400, 'Weak password without numbers rejected with 400');

    // 7. Expired token rejected
    const expiredRaw = crypto.randomBytes(32).toString('hex');
    const expiredHash = crypto.createHash('sha256').update(expiredRaw).digest('hex');
    await query(
      'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3);',
      [adminUser.id, expiredHash, new Date(Date.now() - 60000).toISOString()]
    );
    const expiredRes = await fetch(`${baseUrl}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: expiredRaw, newPassword: secondPw }),
    });
    assert(expiredRes.status === 400, 'Expired token rejected with 400');

    // 8. Concurrent token submissions: only one succeeds, second is blocked
    const [concA, concB] = await Promise.all([
      fetch(`${baseUrl}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: secondRawToken, newPassword: secondPw }),
      }),
      fetch(`${baseUrl}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: secondRawToken, newPassword: thirdPw }),
      }),
    ]);
    const statuses = [concA.status, concB.status].sort((a, b) => a - b);
    assert(statuses[0] === 200 && statuses[1] === 400, 'Concurrent reset submissions allow exactly one 200 and block duplicate 400');

    // 9. Reused token after reset rejected
    const reuseRes = await fetch(`${baseUrl}/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: secondRawToken, newPassword: 'AnotherPass99!' }),
    });
    assert(reuseRes.status === 400, 'Reused reset token rejected with 400');

    console.log('\n[Phase 3: Credential Integrity & Session Invalidation]');

    // 10. Check reset-password cleared failed login_attempts in DB immediately
    const postResetDbCheck = await query('SELECT * FROM users WHERE id = $1;', [adminUser.id]);
    assert(
      Number(postResetDbCheck.rows[0]?.login_attempts) === 0,
      'Password reset clears failed login_attempts counter in database'
    );

    // 11. Old password fails, new password succeeds, admin identity & role preserved
    const oldLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminTestEmail, password: initialPw, userType: 'admin' }),
    });
    assert(oldLogin.status === 401, 'Old password rejected after reset');

    const winningPw = concA.status === 200 ? secondPw : thirdPw;
    const newLogin = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminTestEmail, password: winningPw, userType: 'admin' }),
    });
    const newLoginData = await newLogin.json();
    assert(
      newLogin.status === 200 &&
        newLoginData.user?.userType === 'admin' &&
        newLoginData.user?.email === adminTestEmail &&
        newLoginData.user?.loginAttempts === 0,
      'New password authenticates cleanly, preserves admin role/email, and resets loginAttempts',
      `status=${newLogin.status}, error=${newLoginData?.error}, type=${newLoginData?.user?.userType}, attempts=${newLoginData?.user?.loginAttempts}`
    );

    // 11. Pre-recovery JWT session is invalidated; other users' sessions & hashes untouched
    const staleJwtCheck = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${preRecoveryJwt}` },
    });
    assert(staleJwtCheck.status === 401, 'Pre-recovery JWT session is invalidated immediately after password reset');

    const otherSessionCheck = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${otherJwt}` },
    });
    const otherDbCheck = await query('SELECT * FROM users WHERE id = $1;', [otherUser.id]);
    assert(
      otherSessionCheck.status === 200 && otherDbCheck.rows[0].password_hash === otherHash,
      'Unrelated users keep intact sessions and unchanged password hashes'
    );

    console.log('\n[Phase 4: Provider Failure & Dual Rate Limiting]');

    // 12. Email provider failure returns generic 200 and cleans up undelivered token
    resetForgotPasswordRateLimitsForTests();
    setEmailTransportForTests(async () => {
      throw new Error('Simulated Resend 503 outage');
    });
    const failRes = await fetch(`${baseUrl}/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: adminTestEmail }),
    });
    const failData = await failRes.json();
    const activeAfterFail = await query('SELECT * FROM password_reset_tokens WHERE user_id = $1;', [adminUser.id]);
    const hasUnusedAfterFail = activeAfterFail.rows.some((t) => t.used_at === null);
    assert(
      failRes.status === 200 && failData.message === unknownData.message && !hasUnusedAfterFail,
      'Email delivery outage returns generic 200 without leaking state or leaving orphan active tokens'
    );

    // 13. Rate limiting per email (case-insensitive normalization; max 3 requests per 15m)
    resetForgotPasswordRateLimitsForTests();
    setEmailTransportForTests(async () => ({ id: 'ok' }));
    const rlEmail = `rl_email_${ts}@test.com`;
    let got429Email = false;
    for (let i = 0; i < 4; i++) {
      const candidateEmail = i % 2 === 1 ? rlEmail.toUpperCase() : `  ${rlEmail}  `;
      const r = await fetch(`${baseUrl}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: candidateEmail }),
      });
      if (r.status === 429) got429Email = true;
    }
    assert(got429Email, 'Forgot-password rate limiter normalizes email case/whitespace and blocks >3 requests (429)');

    // 14. Rate limiting per IP (max 10 requests per 15m across distinct emails)
    resetForgotPasswordRateLimitsForTests();
    let got429Ip = false;
    for (let i = 0; i < 11; i++) {
      const r = await fetch(`${baseUrl}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: `rl_ip_${i}_${ts}@test.com` }),
      });
      if (r.status === 429) got429Ip = true;
    }
    assert(got429Ip, 'Forgot-password rate limiter blocks excessive requests per IP (429)');

    // 15. Resend client attaches 10s AbortSignal timeout and handles timeout/403 without leaking secrets
    resetEmailTransport();
    const originalFetch = globalThis.fetch;
    const prevKey = process.env.RESEND_API_KEY;
    const prevFrom = process.env.EMAIL_FROM;
    process.env.RESEND_API_KEY = 're_test_dummy_key';
    process.env.EMAIL_FROM = 'CaterLink Test <noreply@example.com>';
    let sawSignal = false;
    let timeoutHandled = false;
    let authErrorSanitized = false;

    try {
      globalThis.fetch = async (url, init) => {
        if (String(url) === 'https://api.resend.com/emails') {
          sawSignal = Boolean(init?.signal);
          const err = new Error('Timed out');
          err.name = 'TimeoutError';
          throw err;
        }
        return originalFetch(url, init);
      };
      try {
        await sendPasswordResetEmail({
          toEmail: adminTestEmail,
          recipientName: 'Recovery Test Admin',
          resetUrl: 'https://catering-service-olive.vercel.app/reset-password?token=secret_token_should_not_leak',
        });
      } catch (err) {
        timeoutHandled =
          sawSignal &&
          err.message.includes('timed out') &&
          !err.message.includes('re_test_dummy_key') &&
          !err.message.includes('secret_token_should_not_leak');
      }

      globalThis.fetch = async (url, init) => {
        if (String(url) === 'https://api.resend.com/emails') {
          return new Response('Unauthorized', { status: 403 });
        }
        return originalFetch(url, init);
      };
      try {
        await sendPasswordResetEmail({
          toEmail: adminTestEmail,
          recipientName: 'Recovery Test Admin',
          resetUrl: 'https://catering-service-olive.vercel.app/reset-password?token=secret_token_should_not_leak',
        });
      } catch (err) {
        authErrorSanitized =
          err.message.includes('HTTP 403') &&
          !err.message.includes('re_test_dummy_key') &&
          !err.message.includes('secret_token_should_not_leak');
      }
    } finally {
      globalThis.fetch = originalFetch;
      if (prevKey === undefined) delete process.env.RESEND_API_KEY;
      else process.env.RESEND_API_KEY = prevKey;
      if (prevFrom === undefined) delete process.env.EMAIL_FROM;
      else process.env.EMAIL_FROM = prevFrom;
    }
    assert(timeoutHandled && authErrorSanitized, 'Resend email client enforces AbortSignal timeout and sanitizes 403/timeout errors');

    console.log('\n[Phase 5: Stale Token Cleanup]');

    // 16. Cleanup deletes stale expired/used tokens past retention without deleting recent or active tokens
    const staleExpiredHash = crypto.createHash('sha256').update(crypto.randomBytes(32).toString('hex')).digest('hex');
    const staleUsedHash = crypto.createHash('sha256').update(crypto.randomBytes(32).toString('hex')).digest('hex');
    const recentExpiredHash = crypto.createHash('sha256').update(crypto.randomBytes(32).toString('hex')).digest('hex');
    const activeTokenHash = crypto.createHash('sha256').update(crypto.randomBytes(32).toString('hex')).digest('hex');

    const staleIso = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
    const recentExpiredIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();
    const activeFutureIso = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    await query(
      'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3);',
      [adminUser.id, staleExpiredHash, staleIso]
    );
    await query(
      'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at, used_at) VALUES ($1, $2, $3, $4);',
      [adminUser.id, staleUsedHash, activeFutureIso, staleIso]
    );
    await query(
      'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3);',
      [adminUser.id, recentExpiredHash, recentExpiredIso]
    );
    await query(
      'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3);',
      [adminUser.id, activeTokenHash, activeFutureIso]
    );

    const deletedCount = await cleanupPasswordResetTokens({ retentionMs: 24 * 60 * 60 * 1000 });
    const staleExpiredCheck = await query('SELECT * FROM password_reset_tokens WHERE token_hash = $1;', [staleExpiredHash]);
    const staleUsedCheck = await query('SELECT * FROM password_reset_tokens WHERE token_hash = $1;', [staleUsedHash]);
    const recentExpiredCheck = await query('SELECT * FROM password_reset_tokens WHERE token_hash = $1;', [recentExpiredHash]);
    const activeAfterDefaultCleanup = await query('SELECT * FROM password_reset_tokens WHERE token_hash = $1;', [activeTokenHash]);

    assert(
      deletedCount >= 2 &&
        staleExpiredCheck.rows.length === 0 &&
        staleUsedCheck.rows.length === 0 &&
        recentExpiredCheck.rows.length === 1 &&
        activeAfterDefaultCleanup.rows.length === 1,
      'Token cleanup removes expired & used tokens past 24h retention while preserving recent & active tokens',
      `deleted=${deletedCount}, staleExp=${staleExpiredCheck.rows.length}, staleUsed=${staleUsedCheck.rows.length}, recentExp=${recentExpiredCheck.rows.length}, active=${activeAfterDefaultCleanup.rows.length}`
    );

    await cleanupPasswordResetTokens({ retentionMs: 0 });
    const recentAfterZeroRetention = await query('SELECT * FROM password_reset_tokens WHERE token_hash = $1;', [recentExpiredHash]);
    const activeAfterZeroRetention = await query('SELECT * FROM password_reset_tokens WHERE token_hash = $1;', [activeTokenHash]);
    assert(
      recentAfterZeroRetention.rows.length === 0 && activeAfterZeroRetention.rows.length === 1,
      'Zero-retention cleanup removes recently expired tokens while still preserving active unused tokens',
      `recentExp=${recentAfterZeroRetention.rows.length}, active=${activeAfterZeroRetention.rows.length}`
    );
  } catch (err) {
    console.error('Fatal error in password recovery suite:', err);
  } finally {
    resetEmailTransport();
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      console.log('\nPassword Recovery Test Server closed.');
    }
    const passedCount = results.filter((r) => r.passed).length;
    console.log('\n=============================================================');
    console.log(` Password Recovery Verification Summary: ${passedCount} / ${results.length} passed (${Math.round((passedCount / Math.max(1, results.length)) * 100)}%)`);
    console.log('=============================================================\n');
    process.exit(passedCount === results.length ? 0 : 1);
  }
}

runTests();
