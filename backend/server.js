import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import dotenv from 'dotenv';
import multer from 'multer';
import { query, transaction, initSchema, closePool } from './db/client.js';
import { runMigration } from './db/migrate.js';
import { sendPasswordResetEmail, buildResetPasswordUrl } from './services/email.js';
import {
  MAX_PROVIDER_IMAGE_BYTES,
  validateImageFile,
  uploadProviderImage,
} from './services/cloudinary.js';

dotenv.config();

const app = express();
app.set('trust proxy', 1);

// Production security check: ensure JWT_SECRET is explicitly configured
if (process.env.NODE_ENV === 'production') {
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET === 'caterlink-secure-jwt-secret-key-2026-min32chars') {
    throw new Error('[Security] FATAL: A unique, cryptographically random JWT_SECRET environment variable is mandatory in production.');
  }
}

const JWT_SECRET = process.env.JWT_SECRET || 'caterlink-secure-jwt-secret-key-2026-min32chars';
const JWT_EXPIRES_IN = '7d';
const COOKIE_NAME = 'caterlink_session';

const providerImageUploadMiddleware = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_PROVIDER_IMAGE_BYTES,
    files: 1,
  },
}).single('image');

function isValidHttpImageUrl(value) {
  if (!value) return true;
  try {
    const parsed = new URL(String(value).trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

// Allowed origins whitelist for CORS (normalized without trailing slashes)
const ALLOWED_ORIGINS = process.env.ALLOWED_ORIGINS
  ? process.env.ALLOWED_ORIGINS.split(',').map((o) => o.trim().replace(/\/+$/, ''))
  : [
      'http://localhost:5173',
      'http://localhost:3000',
      'http://localhost:5000',
      'http://localhost:5055',
      'http://localhost:5066',
      'http://127.0.0.1:5173',
      'http://127.0.0.1:3000',
      'http://127.0.0.1:5000',
      'http://127.0.0.1:5055',
      'http://127.0.0.1:5066',
    ];

// Configure CORS with explicit origin validation
app.use(cors({
  origin: (origin, callback) => {
    // Allow non-browser requests (mobile clients, curl, server-to-server)
    if (!origin) return callback(null, true);

    const isProduction = process.env.NODE_ENV === 'production';
    const normalizedOrigin = origin.replace(/\/+$/, '');

    if (isProduction) {
      if (ALLOWED_ORIGINS.includes(normalizedOrigin)) {
        return callback(null, true);
      }
      return callback(new Error('CORS request blocked by CaterLink security policy.'));
    }

    // In development mode, allow configured origins and local dev ports
    if (
      ALLOWED_ORIGINS.includes(normalizedOrigin) ||
      origin.startsWith('http://localhost:') ||
      origin.startsWith('http://127.0.0.1:')
    ) {
      return callback(null, true);
    }

    return callback(new Error('CORS request blocked by CaterLink security policy.'));
  },
  credentials: true,
}));

app.use(express.json());
app.use(cookieParser());

// In-memory rate limiting (note: resets on server restart; single-instance scope)
const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const RATE_LIMIT_MAX_MAP_ENTRIES = 5000;
const loginRateLimitMap = new Map();

function pruneRateLimitMap(map, now, windowMs) {
  for (const [key, rec] of map.entries()) {
    if (now - rec.firstAttempt > windowMs) {
      map.delete(key);
    }
  }
  while (map.size >= RATE_LIMIT_MAX_MAP_ENTRIES) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function checkLoginRateLimit(identifier) {
  const now = Date.now();
  const maxAttempts = 5;

  const record = loginRateLimitMap.get(identifier);
  if (!record) return { allowed: true };

  if (now - record.firstAttempt > RATE_LIMIT_WINDOW_MS) {
    loginRateLimitMap.delete(identifier);
    return { allowed: true };
  }

  if (record.attempts >= maxAttempts) {
    const retryAfterSeconds = Math.ceil((RATE_LIMIT_WINDOW_MS - (now - record.firstAttempt)) / 1000);
    return { allowed: false, retryAfterSeconds };
  }

  return { allowed: true };
}

function recordFailedLogin(identifier) {
  const now = Date.now();
  pruneRateLimitMap(loginRateLimitMap, now, RATE_LIMIT_WINDOW_MS);
  const record = loginRateLimitMap.get(identifier);

  if (!record || now - record.firstAttempt > RATE_LIMIT_WINDOW_MS) {
    loginRateLimitMap.set(identifier, { attempts: 1, firstAttempt: now });
  } else {
    record.attempts += 1;
  }
}

function clearLoginRateLimit(identifier) {
  loginRateLimitMap.delete(identifier);
}

// Dual rate limiting for forgot-password requests (by IP and by normalized email)
const forgotPasswordIpRateMap = new Map();
const forgotPasswordEmailRateMap = new Map();

function checkForgotPasswordRateLimit(ip, email) {
  const now = Date.now();
  const maxPerIp = 10;
  const maxPerEmail = 3;
  const ipKey = String(ip || 'unknown').trim();
  const emailKey = String(email || '').trim().toLowerCase();

  pruneRateLimitMap(forgotPasswordIpRateMap, now, RATE_LIMIT_WINDOW_MS);
  pruneRateLimitMap(forgotPasswordEmailRateMap, now, RATE_LIMIT_WINDOW_MS);

  const ipRec = forgotPasswordIpRateMap.get(ipKey);
  const emailRec = forgotPasswordEmailRateMap.get(emailKey);

  if (ipRec && ipRec.count >= maxPerIp) {
    return false;
  }
  if (emailRec && emailRec.count >= maxPerEmail) {
    return false;
  }

  if (!ipRec) {
    forgotPasswordIpRateMap.set(ipKey, { count: 1, firstAttempt: now });
  } else {
    ipRec.count += 1;
  }

  if (!emailRec) {
    forgotPasswordEmailRateMap.set(emailKey, { count: 1, firstAttempt: now });
  } else {
    emailRec.count += 1;
  }

  return true;
}

export function resetForgotPasswordRateLimitsForTests() {
  forgotPasswordIpRateMap.clear();
  forgotPasswordEmailRateMap.clear();
}

function validateResetPasswordStrength(password) {
  if (typeof password !== 'string' || password.trim().length < 8 || password.length < 8 || password.length > 128) {
    return 'Password must be between 8 and 128 characters long.';
  }
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return 'Password must contain at least one letter and one number.';
  }
  return null;
}

const RESET_TOKEN_HEX_REGEX = /^[a-f0-9]{64}$/i;
const TOKEN_CLEANUP_RETENTION_MS = 24 * 60 * 60 * 1000;
const TOKEN_CLEANUP_INTERVAL_MS = 60 * 60 * 1000;
let lastTokenCleanupAt = 0;

/**
 * Remove stale used or expired password-reset tokens older than retentionMs.
 * Never deletes active tokens (used_at IS NULL AND expires_at > NOW()).
 */
export async function cleanupPasswordResetTokens({ retentionMs = TOKEN_CLEANUP_RETENTION_MS } = {}) {
  const normalizedRetention = Math.max(0, Number(retentionMs) || 0);
  const cutoffIso = new Date(Date.now() - normalizedRetention).toISOString();
  const result = await query(
    `DELETE FROM password_reset_tokens
     WHERE (used_at IS NOT NULL OR expires_at <= NOW())
       AND ((used_at IS NOT NULL AND used_at <= $1) OR expires_at <= $1);`,
    [cutoffIso]
  );
  return result.rowCount || 0;
}

async function maybeCleanupPasswordResetTokens() {
  const now = Date.now();
  if (now - lastTokenCleanupAt < TOKEN_CLEANUP_INTERVAL_MS) {
    return 0;
  }
  lastTokenCleanupAt = now;
  try {
    return await cleanupPasswordResetTokens();
  } catch (err) {
    console.error('[Token Cleanup Warning]', err.message);
    return 0;
  }
}

// Helpers to format database records to API response models
export function formatUser(row) {
  if (!row) return null;
  const isProvider = (row.user_type || row.userType) === 'provider';
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    phone: row.phone || '',
    location: row.location || 'Bahir Dar, Ethiopia',
    userType: row.user_type || row.userType,
    isActive: row.is_active !== undefined ? row.is_active : row.isActive,
    accountLocked: Boolean(row.account_locked !== undefined ? row.account_locked : row.accountLocked),
    loginAttempts: Number(row.login_attempts !== undefined ? row.login_attempts : row.loginAttempts) || 0,
    lastLogin: row.last_login || row.lastLogin || null,
    createdAt: row.created_at || row.createdAt,
    category: isProvider ? (row.category || 'traditional') : undefined,
    startingPricePerPerson: isProvider && (row.starting_price_per_person !== undefined || row.startingPricePerPerson !== undefined)
      ? Number(row.starting_price_per_person !== undefined ? row.starting_price_per_person : row.startingPricePerPerson)
      : undefined,
    menuItems: isProvider ? (row.menu_items || row.menuItems) : undefined,
    imageUrl: isProvider ? (row.image_url || row.imageUrl) : undefined,
    description: isProvider ? (row.description) : undefined,
  };
}

// Hydrate provider users with their profile & menu items from relational tables
async function hydrateUser(userRow) {
  if (!userRow) return null;
  if ((userRow.user_type || userRow.userType) !== 'provider') {
    return formatUser(userRow);
  }

  const profileRes = await query(
    'SELECT category, starting_price_per_person, image_url, description, rating, review_count FROM provider_profiles WHERE provider_id = $1',
    [userRow.id]
  );
  const menuRes = await query('SELECT name FROM menu_items WHERE provider_id = $1', [userRow.id]);

  const profile = profileRes.rows[0] || {};
  const merged = {
    ...userRow,
    category: profile.category ?? userRow.category,
    starting_price_per_person: profile.starting_price_per_person ?? userRow.starting_price_per_person,
    image_url: profile.image_url ?? userRow.image_url,
    description: profile.description ?? userRow.description,
    menu_items: menuRes.rows.length > 0 ? menuRes.rows.map((m) => m.name) : userRow.menu_items,
  };

  return formatUser(merged);
}

export function formatTransaction(row) {
  if (!row) return null;
  return {
    id: row.id,
    providerId: row.provider_id !== undefined ? Number(row.provider_id) : Number(row.providerId),
    providerName: row.provider_name || row.providerName || 'Mama Almaz Kitchen',
    customerId: row.customer_id !== null && row.customer_id !== undefined ? Number(row.customer_id) : (row.customerId ? Number(row.customerId) : null),
    customerEmail: row.customer_email || row.customerEmail,
    customerName: row.customer_name || row.customerName,
    customerPhone: row.customer_phone || row.customerPhone || '',
    customerLocation: row.customer_location || row.customerLocation || '',
    eventType: row.event_type || row.eventType || 'Catering Event',
    eventDate: row.event_date || row.eventDate,
    eventTime: row.event_time || row.eventTime,
    guestCount: row.guest_count !== undefined && row.guest_count !== null ? Number(row.guest_count) : (row.guestCount ? Number(row.guestCount) : undefined),
    notes: row.notes || undefined,
    menuItems: row.menu_items || row.menuItems || [],
    amount: Number(row.amount),
    commission: Number(row.commission || 0),
    netAmount: Number(row.net_amount !== undefined ? row.net_amount : (row.netAmount || 0)),
    status: row.status,
    date: row.created_at || row.date,
  };
}

export function formatReview(row) {
  if (!row) return null;
  return {
    id: row.id,
    providerId: row.provider_id !== undefined ? Number(row.provider_id) : Number(row.providerId),
    customerId: row.customer_id !== null && row.customer_id !== undefined ? Number(row.customer_id) : (row.customerId ? Number(row.customerId) : null),
    customerName: row.customer_name || row.customerName,
    rating: Number(row.rating),
    comment: row.comment,
    date: row.created_at || row.date,
  };
}

// Database & Security Bootstrap: Initialize PostgreSQL tables and run migration
let isDbReady = false;
export async function ensureDatabaseReady() {
  if (!isDbReady) {
    try {
      await initSchema();
      // In development / testing, run migration on first boot if needed.
      // In production, migrations are executed as a discrete deploy step (npm run migrate).
      if (process.env.NODE_ENV !== 'production') {
        await runMigration();
      }
      isDbReady = true;
      void maybeCleanupPasswordResetTokens();
    } catch (err) {
      console.error('[DB Init Error]', err);
    }
  }
}
ensureDatabaseReady().catch(console.error);

// ==========================================
// Health Check Endpoint (Production Ready)
// ==========================================
app.get('/api/health', async (req, res) => {
  try {
    await query('SELECT 1;');
    return res.json({
      status: 'healthy',
      database: 'connected',
      uptime: process.uptime(),
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(503).json({
      status: 'unhealthy',
      database: 'disconnected',
      error: 'Database ping failed',
    });
  }
});

// Helper to generate JWT token and set session cookie
function issueSession(res, user, tokenVersion = 0) {
  const payload = {
    id: user.id,
    email: user.email,
    userType: user.userType,
    name: user.name,
    tokenVersion: Number(tokenVersion) || 0,
  };

  const token = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });

  const isProduction = process.env.NODE_ENV === 'production';
  const sameSiteSetting = process.env.COOKIE_SAMESITE || (isProduction ? 'none' : 'lax');

  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProduction || sameSiteSetting === 'none',
    sameSite: sameSiteSetting,
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 days
  });

  return token;
}

// Authentication Middleware: Verifies JWT from cookie or Authorization header
async function authenticateToken(req, res, next) {
  await ensureDatabaseReady();
  let token = req.cookies?.[COOKIE_NAME];

  if (!token && req.headers.authorization) {
    const parts = req.headers.authorization.split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
      token = parts[1];
    }
  }

  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const result = await query('SELECT * FROM users WHERE id = $1', [decoded.id]);
    const user = result.rows[0];

    if (!user) {
      return res.status(401).json({ error: 'User session invalid. Please log in again.' });
    }

    if (user.is_active === false || user.account_locked === true) {
      return res.status(403).json({ error: 'Account is deactivated or locked.' });
    }

    const dbTokenVersion = Number(user.token_version ?? 0);
    const jwtTokenVersion = Number(decoded.tokenVersion ?? 0);
    if (jwtTokenVersion !== dbTokenVersion) {
      return res.status(401).json({ error: 'Session invalidated after password update. Please log in again.' });
    }

    req.user = await hydrateUser(user);
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired session token.' });
  }
}

// Role-Based Authorization Middleware
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Authentication required.' });
    }

    if (!allowedRoles.includes(req.user.userType)) {
      return res.status(403).json({
        error: `Access denied. Requires one of roles: ${allowedRoles.join(', ')}.`,
      });
    }

    next();
  };
}

// ==========================================
// Authentication Endpoints
// ==========================================

// POST /api/auth/register
app.post('/api/auth/register', async (req, res) => {
  await ensureDatabaseReady();
  try {
    const { email, password, name, phone, location, category, startingPricePerPerson, menuItems, imageUrl, description, userType } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Invalid email address format.' });
    }

    if (typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }

    // STRICT: Prohibit public creation of administrator accounts
    const targetRole = userType === 'provider' ? 'provider' : 'customer';
    if (userType === 'admin') {
      return res.status(403).json({ error: 'Public administrator registration is prohibited.' });
    }

    // Check duplicate email
    const existing = await query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [normalizedEmail]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'An account with this email address already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const userName = name ? String(name).trim() : (targetRole === 'provider' ? 'New Caterer' : 'New Customer');
    const userPhone = phone ? String(phone).trim() : '';
    const userLoc = location ? String(location).trim() : 'Bahir Dar, Ethiopia';

    // Atomic transaction for user creation and provider profile insertion
    const createdUser = await transaction(async (client) => {
      const insertUserSql = `
        INSERT INTO users (
          name, email, phone, location, user_type, password_hash, is_active
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *;
      `;

      const userRes = await client.query(insertUserSql, [
        userName,
        normalizedEmail,
        userPhone,
        userLoc,
        targetRole,
        passwordHash,
        true,
      ]);

      const userRow = userRes.rows[0];

      if (targetRole === 'provider') {
        const insertProfileSql = `
          INSERT INTO provider_profiles (
            provider_id, category, starting_price_per_person, image_url, description
          )
          VALUES ($1, $2, $3, $4, $5);
        `;

        await client.query(insertProfileSql, [
          userRow.id,
          category || 'traditional',
          Number(startingPricePerPerson) || 350.00,
          '', // Client-supplied registration image URLs are ignored; upload via /api/uploads/provider-image
          description ? String(description).trim() : '',
        ]);

        if (Array.isArray(menuItems) && menuItems.length > 0) {
          for (const item of menuItems) {
            const itemName = typeof item === 'string' ? item : item.name;
            if (itemName) {
              await client.query(
                'INSERT INTO menu_items (provider_id, name, price) VALUES ($1, $2, $3);',
                [userRow.id, itemName, Number(startingPricePerPerson) || 350]
              );
            }
          }
        }
      }

      return userRow;
    });

    const safeUser = await hydrateUser(createdUser);
    const token = issueSession(res, safeUser, createdUser.token_version ?? 0);

    return res.status(201).json({
      message: 'Account created successfully.',
      user: safeUser,
      token,
    });
  } catch (error) {
    console.error('[Register Error]', error);
    return res.status(500).json({ error: 'Internal server error during registration.' });
  }
});

// POST /api/auth/login
app.post('/api/auth/login', async (req, res) => {
  await ensureDatabaseReady();
  try {
    const { email, password, userType } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const rateLimitCheck = checkLoginRateLimit(normalizedEmail);
    if (!rateLimitCheck.allowed) {
      return res.status(429).json({
        error: `Too many failed login attempts. Please try again in ${rateLimitCheck.retryAfterSeconds} seconds.`,
      });
    }

    const result = await query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [normalizedEmail]);
    const user = result.rows[0];

    if (!user) {
      recordFailedLogin(normalizedEmail);
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Role check if client requested specific role
    if (userType && user.user_type !== userType) {
      recordFailedLogin(normalizedEmail);
      return res.status(401).json({ error: `Account exists but is not registered as a ${userType}.` });
    }

    if (user.is_active === false) {
      return res.status(403).json({ error: 'Account is deactivated. Please contact support.' });
    }

    if (user.account_locked === true) {
      return res.status(403).json({ error: 'Account is locked due to security policy.' });
    }

    if (!user.password_hash) {
      recordFailedLogin(normalizedEmail);
      return res.status(401).json({ error: 'Password not set for account. Please contact administrator.' });
    }

    const isMatch = await bcrypt.compare(String(password), user.password_hash);
    if (!isMatch) {
      recordFailedLogin(normalizedEmail);
      await query('UPDATE users SET login_attempts = login_attempts + 1 WHERE id = $1', [user.id]);
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    // Successful login: reset attempts and update timestamp
    clearLoginRateLimit(normalizedEmail);
    const loginUpdateRes = await query(
      'UPDATE users SET last_login = $1, login_attempts = 0 WHERE id = $2 RETURNING *;',
      [new Date().toISOString(), user.id]
    );
    const refreshedUser = loginUpdateRes.rows[0] || { ...user, login_attempts: 0 };

    const safeUser = await hydrateUser(refreshedUser);
    const token = issueSession(res, safeUser, user.token_version ?? 0);

    return res.json({
      message: 'Login successful.',
      user: safeUser,
      token,
    });
  } catch (error) {
    console.error('[Login Error]', error);
    return res.status(500).json({ error: 'Internal server error during login.' });
  }
});

// POST /api/auth/change-password
app.post('/api/auth/change-password', authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: 'Current password and new password are required.' });
    }

    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    }

    const result = await query('SELECT password_hash FROM users WHERE id = $1', [req.user.id]);
    const user = result.rows[0];

    if (!user || !user.password_hash) {
      return res.status(404).json({ error: 'User account not found.' });
    }

    const isMatch = await bcrypt.compare(String(currentPassword), user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Current password is incorrect.' });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    const updateRes = await query(
      'UPDATE users SET password_hash = $1, token_version = COALESCE(token_version, 0) + 1, updated_at = NOW() WHERE id = $2 RETURNING *;',
      [newHash, req.user.id]
    );
    const updatedRow = updateRes.rows[0];
    const updatedTokenVersion = Number(updatedRow?.token_version ?? 0);
    const safeUser = updatedRow ? await hydrateUser(updatedRow) : req.user;
    const token = issueSession(res, safeUser, updatedTokenVersion);

    return res.json({
      message: 'Password updated successfully.',
      user: safeUser,
      token,
    });
  } catch (error) {
    console.error('[Change Password Error]', error);
    return res.status(500).json({ error: 'Internal server error during password update.' });
  }
});

// POST /api/auth/forgot-password
app.post('/api/auth/forgot-password', async (req, res) => {
  await ensureDatabaseReady();
  void maybeCleanupPasswordResetTokens();
  const genericResponse = {
    message: 'If an active account exists for that email address, password reset instructions have been sent.',
  };

  try {
    const rawEmail = req.body?.email;
    const normalizedEmail = String(rawEmail || '').trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!normalizedEmail || !emailRegex.test(normalizedEmail)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    if (!checkForgotPasswordRateLimit(clientIp, normalizedEmail)) {
      return res.status(429).json({
        error: 'Too many password reset requests. Please try again in 15 minutes.',
      });
    }

    const result = await query(
      'SELECT id, name, email, is_active, account_locked FROM users WHERE LOWER(email) = LOWER($1)',
      [normalizedEmail]
    );
    const user = result.rows[0];

    // Silently return generic response if account does not exist or is deactivated/locked
    if (!user || user.is_active === false || user.account_locked === true) {
      return res.status(200).json(genericResponse);
    }

    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

    await transaction(async (client) => {
      await client.query(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL;',
        [user.id]
      );
      await client.query(
        'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3);',
        [user.id, tokenHash, expiresAt]
      );
    });

    try {
      const resetUrl = buildResetPasswordUrl(rawToken);
      await sendPasswordResetEmail({
        toEmail: user.email,
        recipientName: user.name,
        resetUrl,
      });
    } catch (deliveryError) {
      // Remove undelivered token so stale tokens do not accumulate; keep response generic
      await query('DELETE FROM password_reset_tokens WHERE token_hash = $1;', [tokenHash]).catch(() => {});
      console.error('[Password Reset Delivery Failed]', deliveryError.message);
    }

    return res.status(200).json(genericResponse);
  } catch (error) {
    console.error('[Forgot Password Error]', error.message);
    return res.status(200).json(genericResponse);
  }
});

// POST /api/auth/reset-password
app.post('/api/auth/reset-password', async (req, res) => {
  await ensureDatabaseReady();
  void maybeCleanupPasswordResetTokens();
  try {
    const rawToken = String(req.body?.token || '').trim();
    const newPassword = req.body?.newPassword;

    if (!RESET_TOKEN_HEX_REGEX.test(rawToken)) {
      return res.status(400).json({ error: 'Invalid or malformed password reset token.' });
    }

    const passwordError = validateResetPasswordStrength(newPassword);
    if (passwordError) {
      return res.status(400).json({ error: passwordError });
    }

    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    const newHash = await bcrypt.hash(newPassword, 10);

    let resetUserEmail = null;
    await transaction(async (client) => {
      // Atomic single-use claim: row lock ensures concurrent requests cannot reuse the same token
      const claimRes = await client.query(
        `UPDATE password_reset_tokens
         SET used_at = NOW()
         WHERE token_hash = $1
           AND used_at IS NULL
           AND expires_at > NOW()
         RETURNING id, user_id;`,
        [tokenHash]
      );

      if (claimRes.rows.length === 0) {
        const inspectRes = await client.query(
          'SELECT used_at, expires_at FROM password_reset_tokens WHERE token_hash = $1;',
          [tokenHash]
        );
        const existing = inspectRes.rows[0];
        if (!existing) {
          const err = new Error('Invalid or malformed password reset token.');
          err.statusCode = 400;
          throw err;
        }
        if (existing.used_at !== null) {
          const err = new Error('This password reset link has already been used. Please request a new one.');
          err.statusCode = 400;
          throw err;
        }
        const err = new Error('This password reset link has expired. Please request a new one.');
        err.statusCode = 400;
        throw err;
      }

      const targetUserId = claimRes.rows[0].user_id;
      const userRes = await client.query(
        'SELECT id, email, is_active, account_locked FROM users WHERE id = $1 FOR UPDATE;',
        [targetUserId]
      );
      const targetUser = userRes.rows[0];

      if (!targetUser || targetUser.is_active === false || targetUser.account_locked === true) {
        const err = new Error('Account is deactivated or locked.');
        err.statusCode = 403;
        throw err;
      }

      resetUserEmail = String(targetUser.email).toLowerCase();

      // Update ONLY password_hash, failed login count, and token_version (revokes existing sessions)
      await client.query(
        `UPDATE users
         SET password_hash = $1,
             login_attempts = 0,
             token_version = COALESCE(token_version, 0) + 1,
             updated_at = NOW()
         WHERE id = $2;`,
        [newHash, targetUserId]
      );

      // Invalidate any remaining unused reset tokens for this account
      await client.query(
        'UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL;',
        [targetUserId]
      );
    });

    if (resetUserEmail) {
      clearLoginRateLimit(resetUserEmail);
    }

    return res.json({
      message: 'Your password has been reset successfully. You may now sign in with your new password.',
    });
  } catch (error) {
    if (error && error.statusCode) {
      return res.status(error.statusCode).json({ error: error.message });
    }
    console.error('[Reset Password Error]', error.message);
    return res.status(500).json({ error: 'Internal server error resetting password.' });
  }
});

// POST /api/auth/logout
app.post('/api/auth/logout', (req, res) => {
  const isProduction = process.env.NODE_ENV === 'production';
  const sameSiteSetting = process.env.COOKIE_SAMESITE || (isProduction ? 'none' : 'lax');

  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    sameSite: sameSiteSetting,
    secure: isProduction || sameSiteSetting === 'none',
  });
  return res.json({ message: 'Logged out successfully.' });
});

// GET /api/auth/me
app.get('/api/auth/me', authenticateToken, (req, res) => {
  return res.json(req.user);
});

// ==========================================
// User & Provider Endpoints (Protected)
// ==========================================

// GET /api/users: Restricted to administrators only. Never exposes password hashes or admin codes.
app.get('/api/users', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    const { type, email } = req.query;

    let sql = 'SELECT * FROM users WHERE 1=1';
    const params = [];

    if (type) {
      params.push(type);
      sql += ` AND user_type = $${params.length}`;
    }

    if (email) {
      params.push(String(email).toLowerCase());
      sql += ` AND LOWER(email) = LOWER($${params.length})`;
    }

    sql += ' ORDER BY id ASC;';
    const result = await query(sql, params);

    const hydratedUsers = await Promise.all(result.rows.map(hydrateUser));
    return res.json(hydratedUsers);
  } catch (error) {
    console.error('[Get Users Error]', error);
    return res.status(500).json({ error: 'Internal server error fetching users.' });
  }
});

// GET /api/users/:id: Accessible by self or administrator
app.get('/api/users/:id', authenticateToken, async (req, res) => {
  try {
    const targetId = Number(req.params.id);
    if (req.user.userType !== 'admin' && req.user.id !== targetId) {
      return res.status(403).json({ error: 'Access denied. You can only view your own user profile.' });
    }

    const result = await query('SELECT * FROM users WHERE id = $1', [targetId]);
    const user = result.rows[0];

    if (!user) return res.status(404).json({ error: 'User not found.' });

    return res.json(await hydrateUser(user));
  } catch (error) {
    console.error('[Get User Error]', error);
    return res.status(500).json({ error: 'Internal server error fetching user.' });
  }
});

// POST /api/users: Restricted to administrators
app.post('/api/users', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    const payload = req.body;

    if (!payload.email || !payload.password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const normalizedEmail = String(payload.email).trim().toLowerCase();
    const existing = await query('SELECT id FROM users WHERE LOWER(email) = LOWER($1)', [normalizedEmail]);
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'Email already exists.' });
    }

    const passwordHash = await bcrypt.hash(payload.password, 10);
    const targetRole = payload.userType || 'customer';

    const createdUser = await transaction(async (client) => {
      const insertUserSql = `
        INSERT INTO users (name, email, phone, location, user_type, password_hash, is_active)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        RETURNING *;
      `;

      const userRes = await client.query(insertUserSql, [
        payload.name || 'User',
        normalizedEmail,
        payload.phone || '',
        payload.location || 'Bahir Dar, Ethiopia',
        targetRole,
        passwordHash,
        true,
      ]);

      const userRow = userRes.rows[0];

      if (targetRole === 'provider') {
        const insertProfileSql = `
          INSERT INTO provider_profiles (provider_id, category, starting_price_per_person, image_url, description)
          VALUES ($1, $2, $3, $4, $5);
        `;

        await client.query(insertProfileSql, [
          userRow.id,
          payload.category || 'traditional',
          Number(payload.startingPricePerPerson) || 350.00,
          payload.imageUrl || '',
          payload.description || '',
        ]);
      }

      return userRow;
    });

    return res.status(201).json(await hydrateUser(createdUser));
  } catch (error) {
    console.error('[Admin Create User Error]', error);
    return res.status(500).json({ error: 'Internal server error creating user.' });
  }
});

// PATCH /api/users/:id: Strict field allowlists per role.
app.patch('/api/users/:id', authenticateToken, async (req, res) => {
  try {
    const userId = Number(req.params.id);
    const existing = await query('SELECT * FROM users WHERE id = $1', [userId]);
    const user = existing.rows[0];

    if (!user) {
      return res.status(404).json({ error: 'User not found.' });
    }

    const isAdmin = req.user.userType === 'admin';
    const isSelf = req.user.id === userId;

    if (!isAdmin && !isSelf) {
      return res.status(403).json({ error: 'Access denied. You cannot modify other users.' });
    }

    // Strict allowlists by role: prevents customers modifying provider/admin fields
    const allowedUserFields = [];
    const allowedProfileFields = [];

    if (isAdmin) {
      allowedUserFields.push('name', 'phone', 'location', 'is_active', 'account_locked');
      allowedProfileFields.push('category', 'starting_price_per_person', 'image_url', 'description');
    } else if (req.user.userType === 'provider') {
      allowedUserFields.push('name', 'phone', 'location');
      allowedProfileFields.push('category', 'starting_price_per_person', 'image_url', 'description');
    } else {
      // Customers can only modify personal contact information
      allowedUserFields.push('name', 'phone', 'location');
    }

    if (req.body.imageUrl !== undefined && allowedProfileFields.includes('image_url')) {
      const candidateImageUrl = String(req.body.imageUrl || '').trim();
      if (candidateImageUrl && !isValidHttpImageUrl(candidateImageUrl)) {
        return res.status(400).json({ error: 'Image URL must be a valid HTTP or HTTPS URL.' });
      }
    }

    // Mapping between camelCase request body and snake_case DB columns
    const userUpdates = [];
    const userParams = [];

    if (req.body.name !== undefined && allowedUserFields.includes('name')) {
      userParams.push(req.body.name);
      userUpdates.push(`name = $${userParams.length}`);
    }
    if (req.body.phone !== undefined && allowedUserFields.includes('phone')) {
      userParams.push(req.body.phone);
      userUpdates.push(`phone = $${userParams.length}`);
    }
    if (req.body.location !== undefined && allowedUserFields.includes('location')) {
      userParams.push(req.body.location);
      userUpdates.push(`location = $${userParams.length}`);
    }
    if (req.body.isActive !== undefined && allowedUserFields.includes('is_active')) {
      userParams.push(Boolean(req.body.isActive));
      userUpdates.push(`is_active = $${userParams.length}`);
    }
    if (req.body.accountLocked !== undefined && allowedUserFields.includes('account_locked')) {
      userParams.push(Boolean(req.body.accountLocked));
      userUpdates.push(`account_locked = $${userParams.length}`);
    }

    await transaction(async (client) => {
      if (userUpdates.length > 0) {
        userParams.push(userId);
        const updateSql = `UPDATE users SET ${userUpdates.join(', ')}, updated_at = NOW() WHERE id = $${userParams.length} RETURNING *;`;
        await client.query(updateSql, userParams);
      }

      // If provider profile updates exist
      const profileUpdates = [];
      const profileParams = [];

      if (req.body.category !== undefined && allowedProfileFields.includes('category')) {
        profileParams.push(req.body.category);
        profileUpdates.push(`category = $${profileParams.length}`);
      }
      if (req.body.startingPricePerPerson !== undefined && allowedProfileFields.includes('starting_price_per_person')) {
        profileParams.push(Number(req.body.startingPricePerPerson));
        profileUpdates.push(`starting_price_per_person = $${profileParams.length}`);
      }
      if (req.body.imageUrl !== undefined && allowedProfileFields.includes('image_url')) {
        const trimmedUrl = String(req.body.imageUrl || '').trim();
        profileParams.push(trimmedUrl);
        profileUpdates.push(`image_url = $${profileParams.length}`);
      }
      if (req.body.description !== undefined && allowedProfileFields.includes('description')) {
        profileParams.push(req.body.description);
        profileUpdates.push(`description = $${profileParams.length}`);
      }

      if (profileUpdates.length > 0) {
        profileParams.push(userId);
        const updateProfileSql = `UPDATE provider_profiles SET ${profileUpdates.join(', ')}, updated_at = NOW() WHERE provider_id = $${profileParams.length};`;
        await client.query(updateProfileSql, profileParams);
      }

      // Update menu items if authorized
      if ((isAdmin || req.user.userType === 'provider') && Array.isArray(req.body.menuItems)) {
        await client.query('DELETE FROM menu_items WHERE provider_id = $1;', [userId]);
        for (const item of req.body.menuItems) {
          const itemName = typeof item === 'string' ? item : item.name;
          if (itemName) {
            await client.query('INSERT INTO menu_items (provider_id, name) VALUES ($1, $2);', [userId, itemName]);
          }
        }
      }
    });

    const updatedRes = await query('SELECT * FROM users WHERE id = $1', [userId]);
    return res.json(await hydrateUser(updatedRes.rows[0]));
  } catch (error) {
    console.error('[Patch User Error]', error);
    return res.status(500).json({ error: 'Internal server error updating user.' });
  }
});

// ==========================================
// Provider Image Upload (Protected: Provider Only)
// ==========================================

app.post('/api/uploads/provider-image', authenticateToken, requireRole('provider'), (req, res) => {
  providerImageUploadMiddleware(req, res, async (uploadErr) => {
    if (uploadErr) {
      if (uploadErr.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Image file must be 5 MB or smaller.' });
      }
      return res.status(400).json({ error: 'Invalid image upload request.' });
    }

    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Please select a JPEG, PNG, or WebP image file.' });
    }

    try {
      const detected = validateImageFile(req.file.buffer, req.file.mimetype);
      const { imageUrl } = await uploadProviderImage({
        buffer: req.file.buffer,
        mimeType: detected.mimeType,
        ext: detected.ext,
        providerId: req.user.id,
      });

      await query(
        'UPDATE provider_profiles SET image_url = $1, updated_at = NOW() WHERE provider_id = $2;',
        [imageUrl, req.user.id]
      );

      const userRes = await query('SELECT * FROM users WHERE id = $1', [req.user.id]);
      const safeUser = userRes.rows[0] ? await hydrateUser(userRes.rows[0]) : { ...req.user, imageUrl };

      return res.json({
        message: 'Provider profile image uploaded successfully.',
        imageUrl,
        user: safeUser,
      });
    } catch (error) {
      const status = error?.statusCode || 500;
      const safeMessage = status >= 500 && status !== 502 && status !== 503 && status !== 504
        ? 'Internal server error uploading image.'
        : error.message;
      if (status >= 500) {
        console.error('[Provider Image Upload Error]', error.message);
      }
      return res.status(status).json({ error: safeMessage });
    }
  });
});

// GET /api/providers: Public marketplace directory (sanitized provider data)
app.get('/api/providers', async (req, res) => {
  await ensureDatabaseReady();
  try {
    const sql = `
      SELECT u.id, u.name, u.email, u.phone, u.location,
             p.category, p.starting_price_per_person, p.image_url,
             p.description, p.rating, p.review_count
      FROM users u
      LEFT JOIN provider_profiles p ON u.id = p.provider_id
      WHERE u.user_type = 'provider' AND u.is_active = true
      ORDER BY u.id ASC;
    `;
    const result = await query(sql);

    const providers = [];
    for (const row of result.rows) {
      const menuRes = await query('SELECT name FROM menu_items WHERE provider_id = $1', [row.id]);
      const menuItems = menuRes.rows.map((m) => m.name);

      providers.push({
        id: row.id,
        name: row.name,
        location: row.location || 'Bahir Dar, Ethiopia',
        category: row.category || 'traditional',
        startingPricePerPerson: Number(row.starting_price_per_person) || 350,
        menuItems: menuItems.length > 0 ? menuItems : ['Doro Wat', 'Kitfo', 'Shiro'],
        imageUrl: row.image_url || '',
        description: row.description || '',
        phone: row.phone || '',
        email: row.email,
        rating: Number(row.rating) || 4.8,
        reviews: Number(row.review_count) || 0,
      });
    }

    return res.json(providers);
  } catch (error) {
    console.error('[Get Providers Error]', error);
    return res.status(500).json({ error: 'Internal server error fetching providers.' });
  }
});

// ==========================================
// Transaction / Order Endpoints (Protected)
// ==========================================

// GET /api/transactions: Admin sees all. Provider sees own orders. Customer sees own bookings.
app.get('/api/transactions', authenticateToken, async (req, res) => {
  try {
    if (req.user.userType === 'admin') {
      const result = await query('SELECT * FROM transactions ORDER BY id DESC;');
      return res.json(result.rows.map(formatTransaction));
    }

    if (req.user.userType === 'provider') {
      const result = await query('SELECT * FROM transactions WHERE provider_id = $1 ORDER BY id DESC;', [req.user.id]);
      return res.json(result.rows.map(formatTransaction));
    }

    if (req.user.userType === 'customer') {
      const result = await query(
        'SELECT * FROM transactions WHERE (customer_id = $1 OR LOWER(customer_email) = LOWER($2)) ORDER BY id DESC;',
        [req.user.id, req.user.email]
      );
      return res.json(result.rows.map(formatTransaction));
    }

    return res.json([]);
  } catch (error) {
    console.error('[Get Transactions Error]', error);
    return res.status(500).json({ error: 'Internal server error fetching transactions.' });
  }
});

// POST /api/transactions: Strictly requires authentication. Customer identity locked to authenticated caller.
app.post('/api/transactions', authenticateToken, async (req, res) => {
  try {
    const payload = req.body;

    if (!payload.providerId || !payload.amount) {
      return res.status(400).json({ error: 'providerId and amount are required.' });
    }

    const providerId = Number(payload.providerId);
    const amount = Number(payload.amount);
    const commission = payload.commission ? Number(payload.commission) : (amount * 0.1);
    const netAmount = payload.netAmount ? Number(payload.netAmount) : (amount * 0.9);

    const insertSql = `
      INSERT INTO transactions (
        provider_id, provider_name, customer_id, customer_name, customer_email,
        customer_phone, customer_location, event_type, event_date, event_time,
        guest_count, notes, menu_items, amount, commission, net_amount, status
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
      RETURNING *;
    `;

    const result = await query(insertSql, [
      providerId,
      payload.providerName || 'Mama Almaz Kitchen',
      req.user.id,
      req.user.name || 'Customer',
      req.user.email,
      payload.customerPhone || req.user.phone || '',
      payload.customerLocation || req.user.location || '',
      payload.eventType || 'Catering Event',
      payload.eventDate || null,
      payload.eventTime || null,
      payload.guestCount ? Number(payload.guestCount) : null,
      payload.notes ? String(payload.notes).trim() : null,
      JSON.stringify(payload.menuItems || []),
      amount,
      commission,
      netAmount,
      'pending', // Strictly enforce 'pending' status on creation
    ]);

    return res.status(201).json(formatTransaction(result.rows[0]));
  } catch (error) {
    console.error('[Create Transaction Error]', error);
    return res.status(500).json({ error: 'Internal server error creating transaction.' });
  }
});

// PATCH /api/transactions/:id/status: Only assigned provider or admin can update status.
app.patch('/api/transactions/:id/status', authenticateToken, async (req, res) => {
  try {
    const transactionId = Number(req.params.id);
    const result = await query('SELECT * FROM transactions WHERE id = $1', [transactionId]);
    const transaction = result.rows[0];

    if (!transaction) {
      return res.status(404).json({ error: 'Transaction not found.' });
    }

    const isAdmin = req.user.userType === 'admin';
    const isAssignedProvider = req.user.userType === 'provider' && req.user.id === Number(transaction.provider_id);

    if (!isAdmin && !isAssignedProvider) {
      return res.status(403).json({ error: 'Access denied. Only the assigned provider or an administrator can update this transaction.' });
    }

    const allowedStatuses = ['pending', 'completed', 'cancelled'];
    const newStatus = req.body.status;

    if (!allowedStatuses.includes(newStatus)) {
      return res.status(400).json({ error: `Invalid status. Must be one of: ${allowedStatuses.join(', ')}.` });
    }

    const updateRes = await query('UPDATE transactions SET status = $1 WHERE id = $2 RETURNING *;', [newStatus, transactionId]);
    return res.json(formatTransaction(updateRes.rows[0]));
  } catch (error) {
    console.error('[Update Transaction Status Error]', error);
    return res.status(500).json({ error: 'Internal server error updating transaction status.' });
  }
});

// ==========================================
// Review Endpoints
// ==========================================

// GET /api/reviews: Public reviews
app.get('/api/reviews', async (req, res) => {
  await ensureDatabaseReady();
  try {
    const result = await query('SELECT * FROM reviews ORDER BY id DESC;');
    return res.json(result.rows.map(formatReview));
  } catch (error) {
    console.error('[Get Reviews Error]', error);
    return res.status(500).json({ error: 'Internal server error fetching reviews.' });
  }
});

// GET /api/reviews/provider/:providerId: Public reviews for a provider
app.get('/api/reviews/provider/:providerId', async (req, res) => {
  await ensureDatabaseReady();
  try {
    const providerId = Number(req.params.providerId);
    const result = await query('SELECT * FROM reviews WHERE provider_id = $1 ORDER BY id DESC;', [providerId]);
    return res.json(result.rows.map(formatReview));
  } catch (error) {
    console.error('[Get Provider Reviews Error]', error);
    return res.status(500).json({ error: 'Internal server error fetching provider reviews.' });
  }
});

// POST /api/reviews: Requires authentication. Locks customer identity to caller.
app.post('/api/reviews', authenticateToken, async (req, res) => {
  try {
    const payload = req.body;

    if (!payload.providerId || !payload.rating || !payload.comment) {
      return res.status(400).json({ error: 'providerId, rating, and comment are required.' });
    }

    const ratingNum = Number(payload.rating);
    if (isNaN(ratingNum) || ratingNum < 1 || ratingNum > 5) {
      return res.status(400).json({ error: 'Rating must be an integer between 1 and 5.' });
    }

    const insertSql = `
      INSERT INTO reviews (provider_id, customer_id, customer_name, rating, comment)
      VALUES ($1, $2, $3, $4, $5)
      RETURNING *;
    `;

    const result = await query(insertSql, [
      Number(payload.providerId),
      req.user.id,
      req.user.name || 'Customer',
      ratingNum,
      String(payload.comment).trim(),
    ]);

    return res.status(201).json(formatReview(result.rows[0]));
  } catch (error) {
    console.error('[Create Review Error]', error);
    return res.status(500).json({ error: 'Internal server error submitting review.' });
  }
});

// ==========================================
// Admin Statistics (Protected: Admin Only)
// ==========================================

// GET /api/admin/stats: Restricted to administrators
app.get('/api/admin/stats', authenticateToken, requireRole('admin'), async (req, res) => {
  try {
    const statsRes = await query(`
      SELECT
        COUNT(*) FILTER (WHERE user_type = 'customer') AS customers,
        COUNT(*) FILTER (WHERE user_type = 'provider') AS providers
      FROM users;
    `);

    const txStatsRes = await query(`
      SELECT
        COUNT(*) AS completed_orders,
        COALESCE(SUM(amount), 0) AS revenue
      FROM transactions
      WHERE status = 'completed';
    `);

    const customers = Number(statsRes.rows[0].customers) || 0;
    const providers = Number(statsRes.rows[0].providers) || 0;
    const completedOrders = Number(txStatsRes.rows[0].completed_orders) || 0;
    const revenue = Number(txStatsRes.rows[0].revenue) || 0;

    return res.json({
      totalUsers: customers + providers,
      customers,
      providers,
      completedOrders,
      revenue,
    });
  } catch (error) {
    console.error('[Admin Stats Error]', error);
    return res.status(500).json({ error: 'Internal server error fetching admin stats.' });
  }
});

const port = process.env.PORT || 5000;
const server = app.listen(port, () => {
  console.log(`Backend API server is running on http://localhost:${port}`);
});

// Graceful shutdown handling for cloud orchestrators (Render SIGTERM/SIGINT)
const handleGracefulShutdown = async (signal) => {
  console.log(`\n[Server] Received ${signal}. Closing server gracefully...`);
  server.close(async () => {
    console.log('[Server] HTTP server closed.');
    try {
      await closePool();
    } catch (err) {
      console.error('[DB] Error during pool close:', err);
    }
    process.exit(0);
  });

  // Force close process after 10s timeout
  setTimeout(() => {
    console.error('[Server] Graceful shutdown timed out after 10s. Forcing exit.');
    process.exit(1);
  }, 10000);
};

process.on('SIGTERM', () => handleGracefulShutdown('SIGTERM'));
process.on('SIGINT', () => handleGracefulShutdown('SIGINT'));

export default app;
