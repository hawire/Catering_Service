import pg from 'pg';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

const DATABASE_URL = process.env.DATABASE_URL;

let pool = null;
let isInMemory = false;

// In-Memory PostgreSQL Simulator for local development / testing without live external Neon instance
class InMemoryDatabase {
  constructor() {
    this.users = new Map();
    this.providerProfiles = new Map();
    this.menuItems = new Map();
    this.transactions = new Map();
    this.reviews = new Map();

    this.userSeq = 1;
    this.menuItemSeq = 1;
    this.transactionSeq = 1;
    this.reviewSeq = 1;
  }

  reset() {
    this.users.clear();
    this.providerProfiles.clear();
    this.menuItems.clear();
    this.transactions.clear();
    this.reviews.clear();
    this.userSeq = 1;
    this.menuItemSeq = 1;
    this.transactionSeq = 1;
    this.reviewSeq = 1;
  }

  setSequence(name, val) {
    const nextVal = Number(val) + 1;
    if (name === 'users_id_seq') this.userSeq = Math.max(this.userSeq, nextVal);
    if (name === 'menu_items_id_seq') this.menuItemSeq = Math.max(this.menuItemSeq, nextVal);
    if (name === 'transactions_id_seq') this.transactionSeq = Math.max(this.transactionSeq, nextVal);
    if (name === 'reviews_id_seq') this.reviewSeq = Math.max(this.reviewSeq, nextVal);
  }

  async query(sqlText, params = []) {
    const trimmed = sqlText.trim().replace(/\s+/g, ' ');

    // Health check ping
    if (/SELECT\s+1/i.test(trimmed)) {
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    }

    // Sequence setval
    if (/SELECT\s+setval\('([^']+)',\s*COALESCE\(\(SELECT\s+MAX\(id\)\s+FROM\s+([a-zA-Z0-9_]+)\),\s*1\)\)/i.test(trimmed)) {
      const match = trimmed.match(/SELECT\s+setval\('([^']+)'/i);
      if (match) {
        const seqName = match[1];
        let maxId = 1;
        if (seqName.includes('users')) maxId = Math.max(0, ...Array.from(this.users.keys()));
        if (seqName.includes('menu')) maxId = Math.max(0, ...Array.from(this.menuItems.keys()));
        if (seqName.includes('transactions')) maxId = Math.max(0, ...Array.from(this.transactions.keys()));
        if (seqName.includes('reviews')) maxId = Math.max(0, ...Array.from(this.reviews.keys()));
        this.setSequence(seqName, maxId);
        return { rows: [{ setval: maxId }], rowCount: 1 };
      }
    }

    // SELECT COUNT(*) AS count FROM <table>
    if (/SELECT\s+COUNT\(\*\)\s+AS\s+count\s+FROM\s+([a-zA-Z0-9_]+)/i.test(trimmed)) {
      const match = trimmed.match(/FROM\s+([a-zA-Z0-9_]+)/i);
      const tbl = match ? match[1].toLowerCase() : '';
      let count = 0;
      if (tbl === 'users') count = this.users.size;
      if (tbl === 'provider_profiles') count = this.providerProfiles.size;
      if (tbl === 'menu_items') count = this.menuItems.size;
      if (tbl === 'transactions') count = this.transactions.size;
      if (tbl === 'reviews') count = this.reviews.size;
      return { rows: [{ count }], rowCount: 1 };
    }

    // CREATE TABLE / INDEX statements
    if (/^CREATE\s+/i.test(trimmed)) {
      return { rows: [], rowCount: 0 };
    }

    // BEGIN / COMMIT / ROLLBACK with Atomic Snapshot Support
    if (/^BEGIN/i.test(trimmed)) {
      this._snapshot = {
        users: new Map(this.users),
        providerProfiles: new Map(this.providerProfiles),
        menuItems: new Map(this.menuItems),
        transactions: new Map(this.transactions),
        reviews: new Map(this.reviews),
        userSeq: this.userSeq,
        menuItemSeq: this.menuItemSeq,
        transactionSeq: this.transactionSeq,
        reviewSeq: this.reviewSeq,
      };
      return { rows: [], rowCount: 0 };
    }

    if (/^ROLLBACK/i.test(trimmed)) {
      if (this._snapshot) {
        this.users = new Map(this._snapshot.users);
        this.providerProfiles = new Map(this._snapshot.providerProfiles);
        this.menuItems = new Map(this._snapshot.menuItems);
        this.transactions = new Map(this._snapshot.transactions);
        this.reviews = new Map(this._snapshot.reviews);
        this.userSeq = this._snapshot.userSeq;
        this.menuItemSeq = this._snapshot.menuItemSeq;
        this.transactionSeq = this._snapshot.transactionSeq;
        this.reviewSeq = this._snapshot.reviewSeq;
        this._snapshot = null;
      }
      return { rows: [], rowCount: 0 };
    }

    if (/^COMMIT/i.test(trimmed)) {
      this._snapshot = null;
      return { rows: [], rowCount: 0 };
    }

    // -------------------------------------------------------------
    // AGGREGATION & ADMIN STATS QUERIES
    // -------------------------------------------------------------
    if (/SELECT\s+COUNT\(\*\)\s+FILTER\s*\(WHERE\s+user_type\s*=\s*'customer'\)\s+AS\s+customers/i.test(trimmed)) {
      const usersList = Array.from(this.users.values());
      const customers = usersList.filter((u) => u.user_type === 'customer').length;
      const providers = usersList.filter((u) => u.user_type === 'provider').length;

      return {
        rows: [
          {
            customers,
            providers,
          },
        ],
        rowCount: 1,
      };
    }

    if (/SELECT\s+COUNT\(\*\)\s+AS\s+completed_orders.*FROM\s+transactions\s+WHERE\s+status\s*=\s*'completed'/i.test(trimmed)) {
      const txsList = Array.from(this.transactions.values());
      const completed = txsList.filter((t) => t.status === 'completed');
      const completed_orders = completed.length;
      const revenue = completed.reduce((sum, t) => sum + Number(t.amount || 0), 0);

      return {
        rows: [
          {
            completed_orders,
            revenue,
          },
        ],
        rowCount: 1,
      };
    }

    // -------------------------------------------------------------
    // USERS QUERIES
    // -------------------------------------------------------------

    // SELECT user by email
    if (/SELECT\s+.*FROM\s+users\s+WHERE\s+(?:LOWER\(email\)\s*=\s*LOWER\(\$1\)|email\s*=\s*\$1)/i.test(trimmed)) {
      const email = String(params[0]).toLowerCase();
      const user = Array.from(this.users.values()).find((u) => u.email.toLowerCase() === email);
      return { rows: user ? [this._enrichUser(user)] : [], rowCount: user ? 1 : 0 };
    }

    // SELECT user by id (with optional user_type check)
    if (/SELECT\s+.*FROM\s+users\s+WHERE\s+id\s*=\s*\$1/i.test(trimmed)) {
      const id = Number(params[0]);
      const user = this.users.get(id);
      if (!user) return { rows: [], rowCount: 0 };
      if (/AND\s+user_type\s*=\s*'provider'/i.test(trimmed) && user.user_type !== 'provider') {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [this._enrichUser(user)], rowCount: 1 };
    }

    // SELECT users with optional type or email filter
    if (/SELECT\s+.*FROM\s+users/i.test(trimmed)) {
      let users = Array.from(this.users.values()).map((u) => this._enrichUser(u));

      if (/WHERE\s+1=1/i.test(trimmed)) {
        if (/user_type\s*=\s*\$1/i.test(trimmed) && /LOWER\(email\)\s*=\s*LOWER\(\$2\)/i.test(trimmed)) {
          const type = params[0];
          const email = String(params[1]).toLowerCase();
          users = users.filter((u) => u.user_type === type && u.email.toLowerCase() === email);
        } else if (/user_type\s*=\s*\$1/i.test(trimmed)) {
          const type = params[0];
          users = users.filter((u) => u.user_type === type);
        } else if (/LOWER\(email\)\s*=\s*LOWER\(\$1\)/i.test(trimmed)) {
          const email = String(params[0]).toLowerCase();
          users = users.filter((u) => u.email.toLowerCase() === email);
        }
      }

      return { rows: users, rowCount: users.length };
    }

    // INSERT INTO users
    if (/INSERT\s+INTO\s+users/i.test(trimmed)) {
      let id;
      let name, email, phone, location, user_type, password_hash;
      let food_preferences = '[]';
      let is_active = true, account_locked = false, login_attempts = 0, last_login = null, created_at = new Date().toISOString();

      if (/OVERRIDING SYSTEM VALUE/i.test(trimmed) || /id,\s*name,\s*email/i.test(trimmed)) {
        id = Number(params[0]);
        name = params[1];
        email = String(params[2]).toLowerCase();
        phone = params[3] || '';
        location = params[4] || 'Bahir Dar, Ethiopia';
        user_type = params[5];
        password_hash = params[6];
        food_preferences = params[7] || '[]';
        is_active = params[8] !== undefined ? Boolean(params[8]) : true;
        account_locked = params[9] !== undefined ? Boolean(params[9]) : false;
        login_attempts = Number(params[10]) || 0;
        last_login = params[11] || null;
        created_at = params[12] || new Date().toISOString();
        this.setSequence('users_id_seq', id);
      } else {
        id = this.userSeq++;
        name = params[0];
        email = String(params[1]).toLowerCase();
        phone = params[2] || '';
        location = params[3] || 'Bahir Dar, Ethiopia';
        user_type = params[4];
        password_hash = params[5];
        food_preferences = params[6] || '[]';
        is_active = params[7] !== undefined ? Boolean(params[7]) : true;
        account_locked = false;
        login_attempts = 0;
        last_login = new Date().toISOString();
        created_at = new Date().toISOString();
      }

      // Check unique email and id conflicts
      for (const existing of this.users.values()) {
        if (existing.email.toLowerCase() === email || existing.id === id) {
          if (/ON\s+CONFLICT(?:\s+\([^)]+\))?\s+DO\s+NOTHING/i.test(trimmed)) {
            return { rows: [], rowCount: 0 };
          }
          const err = new Error(`duplicate key value violates unique constraint "users_email_key"`);
          err.code = '23505';
          throw err;
        }
      }

      const userRecord = {
        id,
        name,
        email,
        phone,
        location,
        user_type,
        password_hash,
        food_preferences,
        is_active,
        account_locked,
        login_attempts,
        last_login,
        created_at,
        updated_at: new Date().toISOString(),
      };

      this.users.set(id, userRecord);
      return { rows: [this._enrichUser(userRecord)], rowCount: 1 };
    }

    // UPDATE users
    if (/UPDATE\s+users\s+SET/i.test(trimmed)) {
      // Find user by ID in params
      const idParam = params[params.length - 1];
      const user = this.users.get(Number(idParam));
      if (!user) return { rows: [], rowCount: 0 };

      if (/last_login\s*=\s*\$1,\s*login_attempts\s*=\s*0/i.test(trimmed)) {
        user.last_login = params[0];
        user.login_attempts = 0;
      } else if (/login_attempts\s*=\s*login_attempts\s*\+\s*1/i.test(trimmed)) {
        user.login_attempts = (user.login_attempts || 0) + 1;
      } else if (/password_hash\s*=\s*\$1/i.test(trimmed)) {
        user.password_hash = params[0];
      } else {
        // Dynamic update from PATCH
        // Matches SET name = $1, phone = $2, updated_at = NOW() WHERE id = $3
        const setPart = trimmed.substring(trimmed.indexOf('SET') + 3, trimmed.indexOf('WHERE')).trim();
        const assignments = setPart.split(',').map((s) => s.trim());
        let pIdx = 0;
        assignments.forEach((assignment) => {
          const parts = assignment.split('=');
          const col = parts[0].trim();
          const expr = parts[1] ? parts[1].trim() : '';
          if (expr.startsWith('$')) {
            user[col] = params[pIdx++];
          } else if (expr.toUpperCase() === 'NOW()') {
            user[col] = new Date().toISOString();
          }
        });
      }
      user.updated_at = new Date().toISOString();
      return { rows: [this._enrichUser(user)], rowCount: 1 };
    }

    // -------------------------------------------------------------
    // PROVIDER PROFILES QUERIES
    // -------------------------------------------------------------

    // SELECT FROM provider_profiles WHERE provider_id = $1
    if (/SELECT\s+.*FROM\s+provider_profiles\s+WHERE\s+provider_id\s*=\s*\$1/i.test(trimmed)) {
      const provider_id = Number(params[0]);
      const profile = this.providerProfiles.get(provider_id);
      return { rows: profile ? [profile] : [], rowCount: profile ? 1 : 0 };
    }

    // INSERT INTO provider_profiles
    if (/INSERT\s+INTO\s+provider_profiles/i.test(trimmed)) {
      const provider_id = Number(params[0]);
      if (/ON\s+CONFLICT\s+\(provider_id\)\s+DO\s+NOTHING/i.test(trimmed) && this.providerProfiles.has(provider_id)) {
        return { rows: [this.providerProfiles.get(provider_id)], rowCount: 0 };
      }
      const category = params[1] || 'traditional';
      const starting_price_per_person = Number(params[2]) || 350.00;
      const image_url = params[3] || '';
      const description = params[4] || '';
      const rating = params[5] ? Number(params[5]) : 4.8;
      const review_count = params[6] ? Number(params[6]) : 0;

      const profile = {
        provider_id,
        category,
        starting_price_per_person,
        image_url,
        description,
        rating,
        review_count,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      this.providerProfiles.set(provider_id, profile);
      return { rows: [profile], rowCount: 1 };
    }

    // UPDATE provider_profiles
    if (/UPDATE\s+provider_profiles\s+SET/i.test(trimmed)) {
      const provider_id = Number(params[params.length - 1]);
      let profile = this.providerProfiles.get(provider_id);
      if (!profile) {
        profile = {
          provider_id,
          category: 'traditional',
          starting_price_per_person: 350,
          image_url: '',
          description: '',
          rating: 4.8,
          review_count: 0,
        };
        this.providerProfiles.set(provider_id, profile);
      }

      const setPart = trimmed.substring(trimmed.indexOf('SET') + 3, trimmed.indexOf('WHERE')).trim();
      const assignments = setPart.split(',').map((s) => s.trim());
      let pIdx = 0;
      assignments.forEach((assignment) => {
        const parts = assignment.split('=');
        const col = parts[0].trim();
        const expr = parts[1] ? parts[1].trim() : '';
        if (expr.startsWith('$')) {
          profile[col] = params[pIdx++];
        } else if (expr.toUpperCase() === 'NOW()') {
          profile[col] = new Date().toISOString();
        }
      });
      profile.updated_at = new Date().toISOString();
      return { rows: [profile], rowCount: 1 };
    }

    // -------------------------------------------------------------
    // MENU ITEMS QUERIES
    // -------------------------------------------------------------

    // INSERT INTO menu_items
    if (/INSERT\s+INTO\s+menu_items/i.test(trimmed)) {
      const provider_id = Number(params[0]);
      const name = params[1];
      const description = params[2] || '';
      const price = params[3] ? Number(params[3]) : null;
      const id = this.menuItemSeq++;

      const item = { id, provider_id, name, description, price, created_at: new Date().toISOString() };
      this.menuItems.set(id, item);
      return { rows: [item], rowCount: 1 };
    }

    // SELECT FROM menu_items WHERE provider_id = $1
    if (/SELECT\s+name\s+FROM\s+menu_items\s+WHERE\s+provider_id\s*=\s*\$1/i.test(trimmed)) {
      const provider_id = Number(params[0]);
      const items = Array.from(this.menuItems.values())
        .filter((item) => item.provider_id === provider_id)
        .map((item) => ({ name: item.name }));
      return { rows: items, rowCount: items.length };
    }

    // DELETE FROM menu_items WHERE provider_id = $1
    if (/DELETE\s+FROM\s+menu_items\s+WHERE\s+provider_id\s*=\s*\$1/i.test(trimmed)) {
      const provider_id = Number(params[0]);
      let count = 0;
      for (const [id, item] of this.menuItems.entries()) {
        if (item.provider_id === provider_id) {
          this.menuItems.delete(id);
          count++;
        }
      }
      return { rows: [], rowCount: count };
    }

    // -------------------------------------------------------------
    // TRANSACTIONS QUERIES
    // -------------------------------------------------------------

    // SELECT all transactions or filtered
    if (/SELECT\s+.*FROM\s+transactions/i.test(trimmed)) {
      let txs = Array.from(this.transactions.values());

      if (/WHERE\s+provider_id\s*=\s*\$1/i.test(trimmed)) {
        const provider_id = Number(params[0]);
        txs = txs.filter((t) => t.provider_id === provider_id);
      } else if (/WHERE\s+\(customer_id\s*=\s*\$1\s+OR\s+LOWER\(customer_email\)\s*=\s*LOWER\(\$2\)\)/i.test(trimmed)) {
        const customer_id = Number(params[0]);
        const customer_email = String(params[1]).toLowerCase();
        txs = txs.filter((t) => t.customer_id === customer_id || (t.customer_email && t.customer_email.toLowerCase() === customer_email));
      } else if (/WHERE\s+id\s*=\s*\$1/i.test(trimmed)) {
        const id = Number(params[0]);
        txs = txs.filter((t) => t.id === id);
      }

      // Order by created_at DESC or id ASC
      txs.sort((a, b) => b.id - a.id);
      return { rows: txs, rowCount: txs.length };
    }

    // INSERT INTO transactions
    if (/INSERT\s+INTO\s+transactions/i.test(trimmed)) {
      let id;
      let provider_id, provider_name, customer_id, customer_name, customer_email, customer_phone, customer_location;
      let event_type, event_date, event_time, guest_count, notes, menu_items, amount, commission, net_amount, status, created_at;

      if (/OVERRIDING SYSTEM VALUE/i.test(trimmed) || /id,\s*provider_id/i.test(trimmed)) {
        id = Number(params[0]);
        if (/ON\s+CONFLICT\s+\(id\)\s+DO\s+NOTHING/i.test(trimmed) && this.transactions.has(id)) {
          return { rows: [this.transactions.get(id)], rowCount: 0 };
        }
        provider_id = Number(params[1]);
        provider_name = params[2];
        customer_id = params[3] !== null && params[3] !== undefined ? Number(params[3]) : null;
        customer_name = params[4];
        customer_email = params[5];
        customer_phone = params[6] || '';
        customer_location = params[7] || '';
        event_type = params[8];
        event_date = params[9] || null;
        event_time = params[10] || null;
        guest_count = params[11] ? Number(params[11]) : null;
        notes = params[12] || null;
        menu_items = params[13] || '[]';
        amount = Number(params[14]);
        commission = Number(params[15]) || 0;
        net_amount = Number(params[16]) || 0;
        status = params[17] || 'pending';
        created_at = params[18] || new Date().toISOString();
        this.setSequence('transactions_id_seq', id);
      } else {
        id = this.transactionSeq++;
        provider_id = Number(params[0]);
        provider_name = params[1];
        customer_id = params[2] !== null && params[2] !== undefined ? Number(params[2]) : null;
        customer_name = params[3];
        customer_email = params[4];
        customer_phone = params[5] || '';
        customer_location = params[6] || '';
        event_type = params[7] || 'Catering Event';
        event_date = params[8] || null;
        event_time = params[9] || null;
        guest_count = params[10] ? Number(params[10]) : null;
        notes = params[11] || null;
        menu_items = params[12] || '[]';
        amount = Number(params[13]);
        commission = Number(params[14]) || (amount * 0.1);
        net_amount = Number(params[15]) || (amount * 0.9);
        status = params[16] || 'pending';
        created_at = new Date().toISOString();
      }

      const txRecord = {
        id,
        provider_id,
        provider_name,
        customer_id,
        customer_name,
        customer_email,
        customer_phone,
        customer_location,
        event_type,
        event_date,
        event_time,
        guest_count,
        notes,
        menu_items: typeof menu_items === 'string' ? JSON.parse(menu_items) : menu_items,
        amount,
        commission,
        net_amount,
        status,
        created_at,
      };

      this.transactions.set(id, txRecord);
      return { rows: [txRecord], rowCount: 1 };
    }

    // UPDATE transactions SET status = $1 WHERE id = $2
    if (/UPDATE\s+transactions\s+SET\s+status\s*=\s*\$1\s+WHERE\s+id\s*=\s*\$2/i.test(trimmed)) {
      const status = params[0];
      const id = Number(params[1]);
      const tx = this.transactions.get(id);
      if (!tx) return { rows: [], rowCount: 0 };
      tx.status = status;
      return { rows: [tx], rowCount: 1 };
    }

    // -------------------------------------------------------------
    // REVIEWS QUERIES
    // -------------------------------------------------------------

    // SELECT reviews
    if (/SELECT\s+.*FROM\s+reviews/i.test(trimmed)) {
      let revs = Array.from(this.reviews.values());
      if (/WHERE\s+provider_id\s*=\s*\$1/i.test(trimmed)) {
        const provider_id = Number(params[0]);
        revs = revs.filter((r) => r.provider_id === provider_id);
      }
      revs.sort((a, b) => b.id - a.id);
      return { rows: revs, rowCount: revs.length };
    }

    // INSERT INTO reviews
    if (/INSERT\s+INTO\s+reviews/i.test(trimmed)) {
      let id;
      let provider_id, customer_id, customer_name, rating, comment, created_at;

      if (/OVERRIDING SYSTEM VALUE/i.test(trimmed) || /id,\s*provider_id/i.test(trimmed)) {
        id = Number(params[0]);
        if (/ON\s+CONFLICT\s+\(id\)\s+DO\s+NOTHING/i.test(trimmed) && this.reviews.has(id)) {
          return { rows: [this.reviews.get(id)], rowCount: 0 };
        }
        provider_id = Number(params[1]);
        customer_id = params[2] !== null && params[2] !== undefined ? Number(params[2]) : null;
        customer_name = params[3];
        rating = Number(params[4]);
        comment = params[5];
        created_at = params[6] || new Date().toISOString();
        this.setSequence('reviews_id_seq', id);
      } else {
        id = this.reviewSeq++;
        provider_id = Number(params[0]);
        customer_id = params[1] !== null && params[1] !== undefined ? Number(params[1]) : null;
        customer_name = params[2];
        rating = Number(params[3]);
        comment = params[4];
        created_at = new Date().toISOString();
      }

      const revRecord = {
        id,
        provider_id,
        customer_id,
        customer_name,
        rating,
        comment,
        created_at,
      };

      this.reviews.set(id, revRecord);
      return { rows: [revRecord], rowCount: 1 };
    }

    // Fallback: return empty
    return { rows: [], rowCount: 0 };
  }

  _enrichUser(user) {
    if (!user) return null;
    if (user.user_type !== 'provider') {
      return { ...user };
    }
    const profile = this.providerProfiles.get(user.id);
    const menuItems = Array.from(this.menuItems.values())
      .filter((m) => m.provider_id === user.id)
      .map((m) => m.name);

    return {
      ...user,
      category: profile ? profile.category : (user.category || 'traditional'),
      starting_price_per_person: profile ? profile.starting_price_per_person : (user.starting_price_per_person || 350.00),
      image_url: profile ? profile.image_url : (user.image_url || ''),
      description: profile ? profile.description : (user.description || ''),
      rating: profile ? profile.rating : 4.8,
      review_count: profile ? profile.review_count : 0,
      menu_items: menuItems.length > 0 ? menuItems : (user.menu_items || ['Doro Wat', 'Kitfo', 'Shiro']),
    };
  }
}

const memoryDb = new InMemoryDatabase();

// Connect to PostgreSQL (Neon) or InMemory
if (DATABASE_URL && DATABASE_URL.trim() !== '') {
  try {
    const isNeon = DATABASE_URL.includes('neon.tech');
    const isLocal = DATABASE_URL.includes('localhost') || DATABASE_URL.includes('127.0.0.1');

    pool = new Pool({
      connectionString: DATABASE_URL,
      ssl: isNeon || !isLocal ? { rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false' } : false,
      max: 20,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });

    console.log(`[DB] Configured PostgreSQL Pool with DATABASE_URL (${isNeon ? 'Neon Serverless' : 'PostgreSQL'})`);
  } catch (err) {
    console.warn(`[DB] Failed to initialize Pool with DATABASE_URL: ${err.message}. Falling back to in-memory engine.`);
    isInMemory = true;
  }
} else {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('[Database] FATAL: DATABASE_URL environment variable is mandatory in production mode.');
  }
  console.log('[DB] No DATABASE_URL set. Running in-memory PostgreSQL engine for local development/testing.');
  isInMemory = true;
}

/**
 * Execute parameterized SQL query
 */
export async function query(sqlText, params = []) {
  if (pool && !isInMemory) {
    try {
      const result = await pool.query(sqlText, params);
      return result;
    } catch (err) {
      // If pool connection fails at runtime, provide clear diagnostic
      console.error(`[DB Query Error] SQL: ${sqlText}`, err.message);
      throw err;
    }
  }

  return memoryDb.query(sqlText, params);
}

/**
 * Execute a transaction with automatic BEGIN, COMMIT, ROLLBACK
 */
export async function transaction(callback) {
  if (pool && !isInMemory) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await callback(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  // In-Memory transaction
  await memoryDb.query('BEGIN');
  try {
    const result = await callback(memoryDb);
    await memoryDb.query('COMMIT');
    return result;
  } catch (error) {
    await memoryDb.query('ROLLBACK');
    throw error;
  }
}

/**
 * Run schema initialization
 */
export async function initSchema() {
  const schemaPath = path.resolve('backend', 'db', 'schema.sql');
  if (fs.existsSync(schemaPath)) {
    const schemaSql = fs.readFileSync(schemaPath, 'utf-8');
    if (pool && !isInMemory) {
      await pool.query(schemaSql);
      console.log('[DB] PostgreSQL schema initialized successfully.');
    } else {
      await memoryDb.query(schemaSql);
      console.log('[DB] In-memory schema initialized successfully.');
    }
  }
}

export function getInMemoryDb() {
  return memoryDb;
}

export function isUsingMemory() {
  return isInMemory || !pool;
}

export async function closePool() {
  if (pool) {
    await pool.end();
    console.log('[DB] PostgreSQL pool closed successfully.');
  }
}

export default {
  query,
  transaction,
  initSchema,
  closePool,
  getInMemoryDb,
  isUsingMemory,
};
