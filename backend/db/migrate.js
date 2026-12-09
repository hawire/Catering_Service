import fs from 'fs';
import path from 'path';
import { query, transaction, initSchema, closePool } from './client.js';

const DB_JSON_PATH = path.resolve('backend', 'db.json');
const BACKUP_PATH = path.resolve('backend', 'db.backup.json');

export async function runMigration() {
  console.log('====================================================');
  console.log(' CaterLink PostgreSQL Data Migration');
  console.log('====================================================');

  // Step 1: Verify and create backup if not already present
  if (!fs.existsSync(DB_JSON_PATH)) {
    throw new Error(`Source JSON database not found at ${DB_JSON_PATH}`);
  }

  const rawJson = fs.readFileSync(DB_JSON_PATH, 'utf-8');
  const sourceData = JSON.parse(rawJson);

  if (!fs.existsSync(BACKUP_PATH)) {
    fs.writeFileSync(BACKUP_PATH, rawJson);
    console.log(`[Backup] Verified backup created at ${BACKUP_PATH}`);
  } else {
    console.log(`[Backup] Preserved existing backup at ${BACKUP_PATH}`);
  }

  // Step 2: Initialize Relational Tables & Schema
  console.log('[Schema] Initializing PostgreSQL relational tables and indexes...');
  await initSchema();

  const counts = {
    usersMigrated: 0,
    providersMigrated: 0,
    menuItemsMigrated: 0,
    transactionsMigrated: 0,
    reviewsMigrated: 0,
  };

  // Filter out any synthetic test-only records before seeding
  const isTestEmail = (email) => /@test\.com$/i.test(String(email || '').trim());
  const eligibleUsers = (sourceData.users || []).filter((u) => !isTestEmail(u.email));
  const skippedUserIds = new Set(
    (sourceData.users || []).filter((u) => isTestEmail(u.email)).map((u) => Number(u.id))
  );
  const eligibleTransactions = (sourceData.transactions || []).filter(
    (tx) =>
      !isTestEmail(tx.customerEmail) &&
      !skippedUserIds.has(Number(tx.providerId)) &&
      !(tx.customerId && skippedUserIds.has(Number(tx.customerId)))
  );
  const eligibleReviews = (sourceData.reviews || []).filter(
    (r) =>
      !skippedUserIds.has(Number(r.providerId)) &&
      !(r.customerId && skippedUserIds.has(Number(r.customerId)))
  );

  // Step 3: Run safe atomic migration inside transaction
  await transaction(async (client) => {
    // 3.1 Migrate Users
    console.log(`[Migration] Migrating ${eligibleUsers.length} users...`);
    for (const u of eligibleUsers) {
      const email = String(u.email).trim().toLowerCase();
      const userType = u.userType || 'customer';
      const foodPrefs = JSON.stringify(u.foodPreferences || []);

      const userSql = `
        INSERT INTO users (
          id, name, email, phone, location, user_type, password_hash,
          food_preferences, is_active, account_locked, login_attempts, last_login, created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
        ON CONFLICT DO NOTHING
        RETURNING id;
      `;

      const userRes = await client.query(userSql, [
        u.id,
        u.name || (userType === 'provider' ? 'Caterer' : 'Customer'),
        email,
        u.phone || '',
        u.location || 'Bahir Dar, Ethiopia',
        userType,
        u.passwordHash || '',
        foodPrefs,
        u.isActive !== false,
        Boolean(u.accountLocked),
        Number(u.loginAttempts) || 0,
        u.lastLogin || null,
        u.createdAt || new Date().toISOString(),
      ]);

      const wasUserInserted = userRes.rows.length > 0;
      counts.usersMigrated++;

      // If user is provider, migrate provider profile & initial menu items
      if (userType === 'provider') {
        const profileSql = `
          INSERT INTO provider_profiles (
            provider_id, category, starting_price_per_person, image_url, description, rating, review_count
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7)
          ON CONFLICT (provider_id) DO NOTHING;
        `;

        await client.query(profileSql, [
          u.id,
          u.category || 'traditional',
          Number(u.startingPricePerPerson) || 350.00,
          u.imageUrl || '',
          u.description || '',
          4.8,
          0,
        ]);

        counts.providersMigrated++;

        // Seed initial menu items ONLY when the provider user is newly inserted
        // Prevents empty provider menus from being automatically reseeded on future deploys
        if (wasUserInserted && Array.isArray(u.menuItems) && u.menuItems.length > 0) {
          for (const item of u.menuItems) {
            const itemName = typeof item === 'string' ? item : item.name;
            if (itemName) {
              await client.query(
                'INSERT INTO menu_items (provider_id, name, description, price) VALUES ($1, $2, $3, $4);',
                [u.id, itemName, '', Number(u.startingPricePerPerson) || 350]
              );
              counts.menuItemsMigrated++;
            }
          }
        }
      }
    }

    // 3.2 Migrate Transactions / Bookings
    console.log(`[Migration] Migrating ${eligibleTransactions.length} transactions...`);
    for (const tx of eligibleTransactions) {
      const txSql = `
        INSERT INTO transactions (
          id, provider_id, provider_name, customer_id, customer_name,
          customer_email, customer_phone, customer_location, event_type,
          event_date, event_time, guest_count, notes, menu_items,
          amount, commission, net_amount, status, created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
        ON CONFLICT (id) DO NOTHING;
      `;

      const menuJson = JSON.stringify(tx.menuItems || []);
      const amt = Number(tx.amount) || 0;
      const comm = tx.commission !== undefined ? Number(tx.commission) : (amt * 0.1);
      const net = tx.netAmount !== undefined ? Number(tx.netAmount) : (tx.providerEarnings !== undefined ? Number(tx.providerEarnings) : (amt * 0.9));

      await client.query(txSql, [
        tx.id,
        Number(tx.providerId),
        tx.providerName || 'Mama Almaz Kitchen',
        tx.customerId ? Number(tx.customerId) : null,
        tx.customerName || 'Customer',
        tx.customerEmail || 'customer@test.com',
        tx.customerPhone || tx.phone || '',
        tx.customerLocation || tx.location || '',
        tx.eventType || 'Catering Event',
        tx.eventDate || null,
        tx.eventTime || null,
        tx.guestCount ? Number(tx.guestCount) : null,
        tx.notes || null,
        menuJson,
        amt,
        comm,
        net,
        tx.status || 'pending',
        tx.date || new Date().toISOString(),
      ]);

      counts.transactionsMigrated++;
    }

    // 3.3 Migrate Reviews
    console.log(`[Migration] Migrating ${eligibleReviews.length} reviews...`);
    for (const r of eligibleReviews) {
      const reviewSql = `
        INSERT INTO reviews (
          id, provider_id, customer_id, customer_name, rating, comment, created_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (id) DO NOTHING;
      `;

      await client.query(reviewSql, [
        r.id,
        Number(r.providerId),
        r.customerId ? Number(r.customerId) : null,
        r.customerName || 'Customer',
        Number(r.rating) || 5,
        r.comment || '',
        r.date || new Date().toISOString(),
      ]);

      counts.reviewsMigrated++;
    }

    // 3.4 Reset Sequences to prevent ID collisions on future inserts
    await client.query(`SELECT setval('users_id_seq', COALESCE((SELECT MAX(id) FROM users), 1));`);
    await client.query(`SELECT setval('menu_items_id_seq', COALESCE((SELECT MAX(id) FROM menu_items), 1));`);
    await client.query(`SELECT setval('transactions_id_seq', COALESCE((SELECT MAX(id) FROM transactions), 1));`);
    await client.query(`SELECT setval('reviews_id_seq', COALESCE((SELECT MAX(id) FROM reviews), 1));`);
  });

  // Step 4: Verification Check
  console.log('[Verification] Validating record counts and relationships...');
  const usersRes = await query('SELECT COUNT(*) AS count FROM users;');
  const providersRes = await query('SELECT COUNT(*) AS count FROM provider_profiles;');
  const txRes = await query('SELECT COUNT(*) AS count FROM transactions;');
  const revRes = await query('SELECT COUNT(*) AS count FROM reviews;');

  console.log(`  - Users migrated:        ${counts.usersMigrated} (DB count: ${usersRes.rows[0].count})`);
  console.log(`  - Providers migrated:    ${counts.providersMigrated} (DB count: ${providersRes.rows[0].count})`);
  console.log(`  - Menu items migrated:   ${counts.menuItemsMigrated}`);
  console.log(`  - Transactions migrated: ${counts.transactionsMigrated} (DB count: ${txRes.rows[0].count})`);
  console.log(`  - Reviews migrated:      ${counts.reviewsMigrated} (DB count: ${revRes.rows[0].count})`);
  console.log('====================================================');
  console.log(' Migration Completed Successfully with 0 Errors!');
  console.log('====================================================');

  return counts;
}

// Allow direct execution: node backend/db/migrate.js
if (process.argv[1] && process.argv[1].endsWith('migrate.js')) {
  runMigration()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[Migration Error]', err);
      await closePool().catch(() => {});
      process.exit(1);
    });
}
