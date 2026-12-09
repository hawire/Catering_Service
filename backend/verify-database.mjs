import http from 'http';
import app from './server.js';
import { query, transaction } from './db/client.js';
import { runMigration } from './db/migrate.js';

const PORT = 5066;
let server;
const baseUrl = `http://localhost:${PORT}/api`;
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

async function runDatabaseTests() {
  console.log('\n=============================================================');
  console.log(' Caterlink Stage 2: PostgreSQL & Database Integration Suite');
  console.log('=============================================================\n');

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(PORT, resolve));
  console.log(`Database Integration Test Server running on port ${PORT}\n`);

  try {
    const timestamp = Date.now();
    const testEmail = `pg_cust_${timestamp}@test.com`;
    const testProvEmail = `pg_prov_${timestamp}@test.com`;
    const testPassword = 'PostgresPassword123!';

    let customerToken = '';
    let customerId = null;
    let providerToken = '';
    let providerId = null;
    let adminToken = '';

    // -----------------------------------------------------------------
    // PHASE 1: Schema & Migration Integrity
    // -----------------------------------------------------------------
    console.log('[Phase 1: Relational Schema & Migration Validation]');
    
    // Test 1: Validate users table count matches migrated records
    const usersCountRes = await query('SELECT COUNT(*) AS count FROM users;');
    const initialUsersCount = Number(usersCountRes.rows[0].count);
    assert(initialUsersCount >= 12, 'Users table contains all migrated legitimate seed records', `Count: ${initialUsersCount}`);

    // Test 2: Validate provider_profiles count
    const provCountRes = await query('SELECT COUNT(*) AS count FROM provider_profiles;');
    const initialProvCount = Number(provCountRes.rows[0].count);
    assert(initialProvCount >= 5, 'Provider profiles table initialized with 1:1 records', `Count: ${initialProvCount}`);

    // Test 3: Validate transactions count
    const txCountRes = await query('SELECT COUNT(*) AS count FROM transactions;');
    const initialTxCount = Number(txCountRes.rows[0].count);
    assert(initialTxCount >= 6, 'Transactions table initialized with migrated records', `Count: ${initialTxCount}`);

    // Test 4: Validate reviews count
    const revCountRes = await query('SELECT COUNT(*) AS count FROM reviews;');
    const initialRevCount = Number(revCountRes.rows[0].count);
    assert(initialRevCount >= 1, 'Reviews table initialized with migrated records', `Count: ${initialRevCount}`);

    // Test 4b: Verify test-only @test.com records were excluded and empty menus stay empty on rerun
    const allSeededUsersRes = await query('SELECT * FROM users;');
    const seededTestEmails = allSeededUsersRes.rows.filter((u) => /@test\.com$/i.test(u.email));
    assert(seededTestEmails.length === 0, 'Production seed excludes synthetic @test.com user records', `Found: ${seededTestEmails.length}`);

    await query('DELETE FROM menu_items WHERE provider_id = $1;', [4]);
    await runMigration();
    const afterEmptyMenuRes = await query('SELECT name FROM menu_items WHERE provider_id = $1;', [4]);
    assert(afterEmptyMenuRes.rows.length === 0, 'Rerunning migration does not reseed intentionally cleared provider menus');
    for (const item of ['Doro Wat', 'Kitfo', 'Shiro']) {
      await query('INSERT INTO menu_items (provider_id, name, description, price) VALUES ($1, $2, $3, $4);', [4, item, '', 400]);
    }

    // -----------------------------------------------------------------
    // PHASE 2: Database Transactions & Atomicity
    // -----------------------------------------------------------------
    console.log('\n[Phase 2: Database Transactions & Atomicity]');

    // Test 5: Successful transaction commits all changes
    const txCommitRes = await transaction(async (client) => {
      const uRes = await client.query(
        'INSERT INTO users (name, email, phone, location, user_type, password_hash) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id;',
        ['Tx Commit Test', `commit_${timestamp}@test.com`, '111', 'Bahir Dar', 'customer', 'hash123']
      );
      return uRes.rows[0].id;
    });
    const checkCommit = await query('SELECT * FROM users WHERE id = $1;', [txCommitRes]);
    assert(checkCommit.rows.length === 1, 'Transaction commit persists records atomically');

    // Test 6: Failed transaction rolls back and leaves no partial records
    let rollbackThrew = false;
    try {
      await transaction(async (client) => {
        await client.query(
          'INSERT INTO users (name, email, phone, location, user_type, password_hash) VALUES ($1, $2, $3, $4, $5, $6);',
          ['Tx Rollback Test', `rollback_${timestamp}@test.com`, '222', 'Bahir Dar', 'customer', 'hash456']
        );
        // Force error to trigger rollback
        throw new Error('Simulated atomic transaction failure');
      });
    } catch {
      rollbackThrew = true;
    }
    const checkRollback = await query('SELECT * FROM users WHERE email = $1;', [`rollback_${timestamp}@test.com`]);
    assert(rollbackThrew && checkRollback.rows.length === 0, 'Transaction rollback reverts all changes on error');

    // -----------------------------------------------------------------
    // PHASE 3: Parameterized SQL & Injection Resistance
    // -----------------------------------------------------------------
    console.log('\n[Phase 3: Parameterized SQL & Injection Resistance]');

    // Test 7: Malicious SQL injection in email search
    const sqlInjectionEmail = "' OR 1=1; DROP TABLE users; --";
    const injectionRes = await query('SELECT * FROM users WHERE LOWER(email) = LOWER($1);', [sqlInjectionEmail]);
    assert(injectionRes.rows.length === 0, 'Parameterized queries safely escape SQL injection payloads');

    // Test 8: Verify table still exists and data is intact after injection probe
    const usersIntactRes = await query('SELECT COUNT(*) AS count FROM users;');
    assert(Number(usersIntactRes.rows[0].count) >= initialUsersCount, 'Database integrity preserved after SQL injection attempt');

    // -----------------------------------------------------------------
    // PHASE 4: End-to-End API Integration with PostgreSQL
    // -----------------------------------------------------------------
    console.log('\n[Phase 4: Customer & Provider PostgreSQL Flows]');

    // Test 9: Register customer into PostgreSQL
    const custRegRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testEmail,
        password: testPassword,
        name: 'Postgres Customer',
        phone: '+251 911 888 999',
        userType: 'customer',
      }),
    });
    const custRegData = await custRegRes.json();
    assert(custRegRes.status === 201 && custRegData.user, 'Customer registers into PostgreSQL database');
    customerToken = custRegData.token;
    customerId = custRegData.user.id;

    // Test 10: Register provider with profile & menu items in PostgreSQL
    const provRegRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testProvEmail,
        password: testPassword,
        name: 'Postgres Traditional Kitchen',
        phone: '+251 922 777 666',
        userType: 'provider',
        category: 'traditional',
        startingPricePerPerson: 450,
        menuItems: ['Doro Wat Special', 'Tibs Feast', 'Gomen Kitfo'],
        description: 'Authentic gourmet feast prepared fresh.',
      }),
    });
    const provRegData = await provRegRes.json();
    assert(provRegRes.status === 201 && provRegData.user, 'Provider registers with profile & menu items in PostgreSQL');
    providerToken = provRegData.token;
    providerId = provRegData.user.id;

    // Test 11: Customer creates booking in PostgreSQL
    const bookRes = await fetch(`${baseUrl}/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        providerId: providerId,
        providerName: 'Postgres Traditional Kitchen',
        eventType: 'Wedding Feast',
        eventDate: '2026-12-25',
        eventTime: '18:00',
        guestCount: 150,
        notes: 'Strict Ethiopian Orthodox fasting plate requirement',
        amount: 67500,
        commission: 6750,
        netAmount: 60750,
      }),
    });
    const bookData = await bookRes.json();
    assert(
      bookRes.status === 201 &&
      bookData.customerId === customerId &&
      bookData.status === 'pending' &&
      bookData.notes === 'Strict Ethiopian Orthodox fasting plate requirement',
      'Customer booking created in PostgreSQL with locked identity and pending status'
    );
    const bookingId = bookData.id;

    // Test 12: Provider retrieves own orders from PostgreSQL
    const provOrdersRes = await fetch(`${baseUrl}/transactions`, {
      headers: { Authorization: `Bearer ${providerToken}` },
    });
    const provOrders = await provOrdersRes.json();
    assert(
      provOrdersRes.status === 200 &&
      provOrders.some((t) => t.id === bookingId && t.providerId === providerId),
      'Provider queries assigned bookings from PostgreSQL transactions table'
    );

    // Test 13: Provider updates booking status in PostgreSQL
    const updateStatusRes = await fetch(`${baseUrl}/transactions/${bookingId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${providerToken}`,
      },
      body: JSON.stringify({ status: 'completed' }),
    });
    const updatedStatusData = await updateStatusRes.json();
    assert(
      updateStatusRes.status === 200 && updatedStatusData.status === 'completed',
      'Provider updates booking status to completed in PostgreSQL'
    );

    // Test 14: Customer posts review in PostgreSQL
    const reviewRes = await fetch(`${baseUrl}/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        providerId: providerId,
        rating: 5,
        comment: 'Outstanding catering service and traditional dishes!',
      }),
    });
    const reviewData = await reviewRes.json();
    assert(
      reviewRes.status === 201 &&
      reviewData.customerId === customerId &&
      reviewData.rating === 5,
      'Customer review stored in PostgreSQL reviews table'
    );

    // Test 15: Public reviews for provider queried from PostgreSQL
    const provReviewsRes = await fetch(`${baseUrl}/reviews/provider/${providerId}`);
    const provReviews = await provReviewsRes.json();
    assert(
      provReviewsRes.status === 200 && provReviews.length > 0 && provReviews[0].comment.includes('Outstanding'),
      'Public review directory correctly retrieves provider reviews from PostgreSQL'
    );

    // -----------------------------------------------------------------
    // PHASE 5: Admin Metrics & Aggregations
    // -----------------------------------------------------------------
    console.log('\n[Phase 5: Admin Aggregation Queries]');

    // Login as admin
    const adminLoginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'admin@caterlink.et',
        password: 'Password123!',
      }),
    });
    const adminLoginData = await adminLoginRes.json();
    adminToken = adminLoginData.token;

    // Test 16: Admin stats aggregation query & hydrated provider listing
    const statsRes = await fetch(`${baseUrl}/admin/stats`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const statsData = await statsRes.json();
    assert(
      statsRes.status === 200 &&
      statsData.totalUsers > 0 &&
      statsData.completedOrders > 0 &&
      statsData.revenue > 0,
      'Admin statistics computed from PostgreSQL aggregate queries (COUNT, SUM)'
    );

    const adminUsersRes = await fetch(`${baseUrl}/users?type=provider`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    const adminProviders = await adminUsersRes.json();
    const hydratedProv = Array.isArray(adminProviders) ? adminProviders.find((p) => p.id === 4) : null;
    assert(
      adminUsersRes.status === 200 &&
      hydratedProv &&
      hydratedProv.category === 'traditional' &&
      hydratedProv.startingPricePerPerson === 400 &&
      Array.isArray(hydratedProv.menuItems) &&
      hydratedProv.menuItems.includes('Doro Wat'),
      'Admin user list hydrates provider profiles and menu items'
    );

    // -----------------------------------------------------------------
    // PHASE 6: Data Constraints & Validation
    // -----------------------------------------------------------------
    console.log('\n[Phase 6: Data Constraints & Validation]');

    // Test 17: Duplicate email rejected
    const dupRegRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: testEmail,
        password: testPassword,
      }),
    });
    assert(dupRegRes.status === 400, 'Duplicate email registration rejected with 400');

    // Test 18: Invalid review rating (> 5) rejected
    const badReviewRes = await fetch(`${baseUrl}/reviews`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customerToken}`,
      },
      body: JSON.stringify({
        providerId: providerId,
        rating: 10,
        comment: 'Invalid rating test',
      }),
    });
    assert(badReviewRes.status === 400, 'Invalid rating (> 5) rejected by constraints');

    // Test 19: Invalid status update rejected
    const badStatusRes = await fetch(`${baseUrl}/transactions/${bookingId}/status`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${providerToken}`,
      },
      body: JSON.stringify({ status: 'fraudulent_status' }),
    });
    assert(badStatusRes.status === 400, 'Invalid transaction status transition rejected');

  } catch (err) {
    console.error('Fatal error during test execution:', err);
  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
      console.log('\nDatabase Integration Test Server closed.');
    }
  }

  const passed = results.filter((r) => r.passed).length;
  const total = results.length;
  console.log('\n=============================================================');
  console.log(` Database Verification Summary: ${passed} / ${total} tests passed (${Math.round((passed / total) * 100)}%)`);
  console.log('=============================================================\n');

  if (passed !== total) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runDatabaseTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
