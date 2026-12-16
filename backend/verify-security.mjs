import app from './server.js';
import http from 'http';

// Test runner for Caterlink Security Remediation & Independent Verification
const PORT = 5055;
let server;
let baseUrl = `http://localhost:${PORT}/api`;

const results = [];

function assert(condition, testName, details = '') {
  if (condition) {
    console.log(`  PASS: ${testName}`);
    results.push({ name: testName, passed: true, details });
  } else {
    console.error(`  FAIL: ${testName} - ${details}`);
    results.push({ name: testName, passed: false, details });
  }
}

async function runTests() {
  console.log('\n=============================================================');
  console.log(' Caterlink Stage 1.5: Security & Deployment Verification Suite');
  console.log('=============================================================\n');

  // Start dedicated test server instance
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(PORT, resolve));
  console.log(`Security Test Server running on port ${PORT}\n`);

  try {
    const timestamp = Date.now();
    const testCustomerEmail = `cust_${timestamp}@test.com`;
    const testProviderEmail = `prov_${timestamp}@test.com`;
    const otherProviderEmail = `prov_b_${timestamp}@test.com`;
    const testPassword = 'SecurePassword123!';

    let customerToken = '';
    let providerToken = '';
    let otherProviderToken = '';
    let adminToken = '';
    let testCustomerId = null;
    let testProviderId = null;
    let otherProviderId = null;

    // ----------------------------------------------------
    // SECTION 1: Registration & Account Creation
    // ----------------------------------------------------
    console.log('[Phase 1: Registration & Account Protection]');
    
    // Test 1: Prohibit public admin registration
    const adminRegRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `hacker_${timestamp}@evil.com`,
        password: testPassword,
        userType: 'admin',
      }),
    });
    assert(
      adminRegRes.status === 403,
      'Prohibit public creation of administrator accounts',
      `Expected status 403, got ${adminRegRes.status}`
    );

    // Test 2: Reject short passwords
    const shortPassRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `short_${timestamp}@test.com`,
        password: '123',
        userType: 'customer',
      }),
    });
    assert(
      shortPassRes.status === 400,
      'Reject passwords shorter than 8 characters',
      `Expected status 400, got ${shortPassRes.status}`
    );

    // Test 3: Customer registration
    const custRegRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testCustomerEmail,
        password: testPassword,
        name: 'Test Customer',
        phone: '+251 911 000 111',
        userType: 'customer',
      }),
    });
    const custRegData = await custRegRes.json();
    assert(
      custRegRes.status === 201 && custRegData.user && custRegData.token,
      'Successfully register customer with hashed password',
      `Expected status 201 with token, got ${custRegRes.status}`
    );
    assert(
      custRegData.user.passwordHash === undefined && custRegData.user.adminCode === undefined,
      'Registration response does NOT expose passwordHash or secrets',
      'passwordHash must be stripped'
    );
    customerToken = custRegData.token;
    testCustomerId = custRegData.user.id;

    // Test 4: Provider registration
    const provRegRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testProviderEmail,
        password: testPassword,
        name: 'Test Caterer Kitchen',
        phone: '+251 912 333 444',
        userType: 'provider',
        startingPricePerPerson: 400,
        category: 'traditional',
      }),
    });
    const provRegData = await provRegRes.json();
    assert(
      provRegRes.status === 201 && provRegData.user.userType === 'provider',
      'Successfully register provider account',
      `Expected status 201, got ${provRegRes.status}`
    );
    providerToken = provRegData.token;
    testProviderId = provRegData.user.id;

    // Register a secondary provider for cross-provider isolation checks
    const otherProvRegRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: otherProviderEmail,
        password: testPassword,
        name: 'Secondary Caterer',
        userType: 'provider',
      }),
    });
    const otherProvData = await otherProvRegRes.json();
    otherProviderToken = otherProvData.token;
    otherProviderId = otherProvData.user.id;

    // Test 5: Reject duplicate email registration
    const dupRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testCustomerEmail,
        password: 'AnotherPassword123!',
        userType: 'customer',
      }),
    });
    assert(
      dupRes.status === 400,
      'Reject registration with duplicate email',
      `Expected status 400, got ${dupRes.status}`
    );

    // ----------------------------------------------------
    // SECTION 2: Authentication, Passwords & Session
    // ----------------------------------------------------
    console.log('\n[Phase 2: Authentication & Password Verification]');
    
    // Test 6: Incorrect password rejected
    const wrongPassRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testCustomerEmail,
        password: 'WrongPassword!',
      }),
    });
    assert(
      wrongPassRes.status === 401,
      'Reject login with incorrect password',
      `Expected status 401, got ${wrongPassRes.status}`
    );

    // Test 7: Non-existent user rejected
    const nonExistentRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: `ghost_${timestamp}@test.com`,
        password: testPassword,
      }),
    });
    assert(
      nonExistentRes.status === 401,
      'Reject login for non-existent user',
      `Expected status 401, got ${nonExistentRes.status}`
    );

    // Test 8: Valid login verifies password and returns token + cookie
    const correctLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testCustomerEmail,
        password: testPassword,
      }),
    });
    const correctLoginData = await correctLoginRes.json();
    const setCookieHeader = correctLoginRes.headers.get('set-cookie') || '';
    assert(
      correctLoginRes.status === 200 && correctLoginData.token,
      'Verify password and grant session token on valid credentials',
      `Expected status 200 with token, got ${correctLoginRes.status}`
    );
    assert(
      setCookieHeader.includes('caterlink_session') && setCookieHeader.includes('HttpOnly'),
      'Set-Cookie header includes HttpOnly caterlink_session',
      `Got Set-Cookie: ${setCookieHeader}`
    );

    // Test 9: System Administrator login
    const adminLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@caterlink.et',
        password: 'Password123!',
        userType: 'admin',
      }),
    });
    const adminLoginData = await adminLoginRes.json();
    assert(
      adminLoginRes.status === 200 && adminLoginData.user.userType === 'admin',
      'System administrator can securely log in with bcrypt password',
      `Expected status 200, got ${adminLoginRes.status}`
    );
    adminToken = adminLoginData.token;

    // Test 10: Authenticated Password Change (rotates session without logging caller out)
    const oldCustomerToken = customerToken;
    const changePassRes = await fetch(`${baseUrl}/auth/change-password`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${oldCustomerToken}`,
      },
      body: JSON.stringify({
        currentPassword: testPassword,
        newPassword: 'BrandNewPassword2026!',
      }),
    });
    const changePassData = await changePassRes.json();
    const changePassCookie = changePassRes.headers.get('set-cookie') || '';
    assert(
      changePassRes.status === 200 &&
        Boolean(changePassData.token) &&
        changePassData.token !== oldCustomerToken &&
        changePassCookie.includes('caterlink_session=') &&
        changePassCookie.toLowerCase().includes('httponly'),
      'Authenticated user updates password and receives replacement session token & HttpOnly cookie',
      `Expected status 200 with rotated token and cookie, got status=${changePassRes.status}`
    );

    const staleChangePassMeRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${oldCustomerToken}` },
    });
    assert(
      staleChangePassMeRes.status === 401,
      'Previous JWT session is invalidated after /api/auth/change-password',
      `Expected status 401, got ${staleChangePassMeRes.status}`
    );

    const replacementMeRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${changePassData.token}` },
    });
    assert(
      replacementMeRes.status === 200,
      'Replacement session token from /api/auth/change-password remains authenticated on /api/auth/me',
      `Expected status 200, got ${replacementMeRes.status}`
    );
    customerToken = changePassData.token;

    // Verify login with new password succeeds
    const newLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testCustomerEmail,
        password: 'BrandNewPassword2026!',
      }),
    });
    const newLoginData = await newLoginRes.json();
    assert(
      newLoginRes.status === 200 && newLoginData.token,
      'Login with newly changed password succeeds',
      `Expected status 200, got ${newLoginRes.status}`
    );
    customerToken = newLoginData.token;

    // ----------------------------------------------------
    // SECTION 3: Protected Profile & Access Control
    // ----------------------------------------------------
    console.log('\n[Phase 3: Protected Endpoints & Authorization]');
    
    // Test 11: GET /api/auth/me rejects unauthenticated callers
    const meAnonRes = await fetch(`${baseUrl}/auth/me`);
    assert(
      meAnonRes.status === 401,
      'GET /api/auth/me rejects unauthenticated callers with 401',
      `Expected status 401, got ${meAnonRes.status}`
    );

    // Test 12: GET /api/auth/me returns identity
    const meAuthRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    const meAuthData = await meAuthRes.json();
    assert(
      meAuthRes.status === 200 && meAuthData.email === testCustomerEmail,
      'GET /api/auth/me returns authenticated user identity',
      `Expected status 200, got ${meAuthRes.status}`
    );

    // Test 13: GET /api/users blocks unauthenticated callers
    const usersAnonRes = await fetch(`${baseUrl}/users`);
    assert(
      usersAnonRes.status === 401,
      'GET /api/users blocks unauthenticated callers from scraping user list',
      `Expected status 401, got ${usersAnonRes.status}`
    );

    // Test 14: GET /api/users denies customer access
    const usersCustRes = await fetch(`${baseUrl}/users`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert(
      usersCustRes.status === 403,
      'GET /api/users denies customer access with 403 Forbidden',
      `Expected status 403, got ${usersCustRes.status}`
    );

    // Test 15: GET /api/users allows admin access and completely strips secrets
    const usersAdminRes = await fetch(`${baseUrl}/users`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const usersAdminData = await usersAdminRes.json();
    const hasExposedSecrets = usersAdminData.some((u) => u.passwordHash !== undefined || u.adminCode !== undefined);
    assert(
      usersAdminRes.status === 200 && Array.isArray(usersAdminData) && !hasExposedSecrets,
      'GET /api/users allows admin access and completely strips passwordHash/secrets',
      `Expected status 200 without exposed secrets, got ${usersAdminRes.status}`
    );

    // Test 16: PATCH /api/users/:id blocks unauthenticated callers
    const patchAnonRes = await fetch(`${baseUrl}/users/${testCustomerId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Hacked Name' }),
    });
    assert(
      patchAnonRes.status === 401,
      'PATCH /api/users/:id blocks unauthenticated modification',
      `Expected status 401, got ${patchAnonRes.status}`
    );

    // Test 17: User cannot modify another user's profile
    const patchOtherRes = await fetch(`${baseUrl}/users/${testProviderId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ name: 'Tampered Name' }),
    });
    assert(
      patchOtherRes.status === 403,
      'Prevent modifying other users profiles with 403 Forbidden',
      `Expected status 403, got ${patchOtherRes.status}`
    );

    // Test 18: Privilege escalation prevention (user cannot change userType)
    const patchPrivEscRes = await fetch(`${baseUrl}/users/${testCustomerId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ userType: 'admin' }),
    });
    const patchPrivEscData = await patchPrivEscRes.json();
    assert(
      patchPrivEscData.userType === 'customer',
      'Prevent privilege escalation: userType cannot be modified by user',
      `Expected userType to remain 'customer', got '${patchPrivEscData.userType}'`
    );

    // Test 19: Customers cannot inject provider fields
    const patchCustProviderFieldsRes = await fetch(`${baseUrl}/users/${testCustomerId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        startingPricePerPerson: 9999,
        category: 'wedding',
        menuItems: ['Doro Wat'],
      }),
    });
    const patchCustProviderFieldsData = await patchCustProviderFieldsRes.json();
    assert(
      patchCustProviderFieldsData.startingPricePerPerson === undefined &&
      patchCustProviderFieldsData.category === undefined &&
      patchCustProviderFieldsData.menuItems === undefined,
      'Customers cannot inject provider fields (startingPricePerPerson, category, menuItems)',
      'Provider fields must be stripped by role allowlist'
    );

    // ----------------------------------------------------
    // SECTION 4: Transaction & Order Authorization
    // ----------------------------------------------------
    console.log('\n[Phase 4: Transaction Security & Identity Lock]');
    
    // Test 20: POST /api/transactions strictly requires authentication
    const txAnonRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerId: testProviderId,
        amount: 25000,
      }),
    });
    assert(
      txAnonRes.status === 401,
      'POST /api/transactions strictly requires authentication (blocks anonymous requests)',
      `Expected status 401, got ${txAnonRes.status}`
    );

    // Test 21: POST /api/transactions enforces customer identity (blocks customerId/email spoofing)
    const txSpoofRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        providerId: testProviderId,
        providerName: 'Test Caterer Kitchen',
        customerId: 999999, // Attempted spoof
        customerEmail: 'innocent_victim@caterlink.et', // Attempted spoof
        customerName: 'Spoofed Victim',
        amount: 20000,
        notes: 'Strict customer fasting menu',
      }),
    });
    const txData = await txSpoofRes.json();
    assert(
      txSpoofRes.status === 201 &&
      txData.customerId === testCustomerId &&
      txData.customerEmail === testCustomerEmail,
      'POST /api/transactions locks customerId and email to authenticated caller (prevents spoofing)',
      `Expected customerId ${testCustomerId}, got ${txData.customerId}`
    );
    assert(
      txData.status === 'pending' && txData.notes === 'Strict customer fasting menu',
      'Transaction enforces pending status and preserves notes',
      `Got status ${txData.status}`
    );

    // Test 22: Unauthenticated callers cannot change transaction status
    const patchTxAnonRes = await fetch(`${baseUrl}/transactions/${txData.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' }),
    });
    assert(
      patchTxAnonRes.status === 401,
      'PATCH /api/transactions/:id/status blocks unauthenticated status changes',
      `Expected status 401, got ${patchTxAnonRes.status}`
    );

    // Test 23: Customer cannot mark transaction completed
    const patchTxCustRes = await fetch(`${baseUrl}/transactions/${txData.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({ status: 'completed' }),
    });
    assert(
      patchTxCustRes.status === 403,
      'PATCH /api/transactions/:id/status blocks customer from altering order status',
      `Expected status 403, got ${patchTxCustRes.status}`
    );

    // Test 24: Secondary provider cannot update Primary provider's booking
    const patchTxOtherProvRes = await fetch(`${baseUrl}/transactions/${txData.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${otherProviderToken}`,
      },
      body: JSON.stringify({ status: 'completed' }),
    });
    assert(
      patchTxOtherProvRes.status === 403,
      'Cross-provider isolation: Provider B cannot modify Provider A bookings',
      `Expected status 403, got ${patchTxOtherProvRes.status}`
    );

    // Test 25: Assigned provider can update transaction status
    const patchTxProvRes = await fetch(`${baseUrl}/transactions/${txData.id}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${providerToken}`,
      },
      body: JSON.stringify({ status: 'completed' }),
    });
    const patchTxProvData = await patchTxProvRes.json();
    assert(
      patchTxProvRes.status === 200 && patchTxProvData.status === 'completed',
      'Assigned provider can successfully update order status to completed',
      `Expected status 200 with completed status, got ${patchTxProvRes.status}`
    );

    // ----------------------------------------------------
    // SECTION 5: Review Submission Authorization
    // ----------------------------------------------------
    console.log('\n[Phase 5: Review Authentication & Spam Protection]');
    
    // Test 26: POST /api/reviews blocks unauthenticated callers
    const reviewAnonRes = await fetch(`${baseUrl}/reviews`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        providerId: testProviderId,
        rating: 5,
        comment: 'Anonymous fake spam review',
      }),
    });
    assert(
      reviewAnonRes.status === 401,
      'POST /api/reviews blocks unauthenticated callers from posting reviews',
      `Expected status 401, got ${reviewAnonRes.status}`
    );

    // Test 27: Authenticated customer submits review with locked identity
    const reviewCustRes = await fetch(`${baseUrl}/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        providerId: testProviderId,
        customerId: 99999, // Attempted spoof
        rating: 5,
        comment: 'Excellent traditional injera feast!',
      }),
    });
    const reviewData = await reviewCustRes.json();
    assert(
      reviewCustRes.status === 201 && reviewData.customerId === testCustomerId,
      'POST /api/reviews records review and binds customerId to caller',
      `Expected customerId ${testCustomerId}, got ${reviewData.customerId}`
    );

    // ----------------------------------------------------
    // SECTION 6: Admin Statistics & Account Deactivation
    // ----------------------------------------------------
    console.log('\n[Phase 6: Admin Controls & Account Deactivation]');
    
    // Test 28: GET /api/admin/stats blocks unauthenticated callers
    const statsAnonRes = await fetch(`${baseUrl}/admin/stats`);
    assert(
      statsAnonRes.status === 401,
      'GET /api/admin/stats blocks unauthenticated callers with 401',
      `Expected status 401, got ${statsAnonRes.status}`
    );

    // Test 29: GET /api/admin/stats denies customer access
    const statsCustRes = await fetch(`${baseUrl}/admin/stats`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert(
      statsCustRes.status === 403,
      'GET /api/admin/stats denies customer access with 403 Forbidden',
      `Expected status 403, got ${statsCustRes.status}`
    );

    // Test 30: GET /api/admin/stats allows administrator
    const statsAdminRes = await fetch(`${baseUrl}/admin/stats`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const statsAdminData = await statsAdminRes.json();
    assert(
      statsAdminRes.status === 200 && statsAdminData.totalUsers !== undefined,
      'GET /api/admin/stats allows administrator access',
      `Expected status 200, got ${statsAdminRes.status}`
    );

    // Test 31: Deactivation immediate token revocation
    // Admin deactivates testCustomerId
    const deactRes = await fetch(`${baseUrl}/users/${testCustomerId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ isActive: false }),
    });
    assert(
      deactRes.status === 200,
      'Admin can deactivate user account',
      `Expected status 200, got ${deactRes.status}`
    );

    // The deactivated customer tries to make an authenticated request using existing JWT
    const deactTokenRes = await fetch(`${baseUrl}/auth/me`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert(
      deactTokenRes.status === 403,
      'Deactivated account cannot perform actions even with previously valid JWT token',
      `Expected status 403, got ${deactTokenRes.status}`
    );

    // Reactivate user to restore clean state
    await fetch(`${baseUrl}/users/${testCustomerId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ isActive: true }),
    });

  } catch (error) {
    console.error('Fatal error during test execution:', error);
  } finally {
    if (server) {
      server.close();
      console.log('\nSecurity Test Server closed.');
    }

    const passed = results.filter((r) => r.passed).length;
    const total = results.length;
    console.log('\n=============================================================');
    console.log(` Verification Summary: ${passed} / ${total} tests passed (${Math.round((passed / total) * 100)}%)`);
    console.log('=============================================================\n');

    if (passed === total) {
      process.exit(0);
    } else {
      process.exit(1);
    }
  }
}

runTests();
