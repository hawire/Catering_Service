# CaterLink — Production Environment Variables & Secrets Reference

**Application:** Caterlink (Ethiopian Catering Marketplace)  
**Author:** DevOps Engineer & Security Auditor  
**Date:** November 9, 2026  
**Document Purpose:** Complete specification and configuration manual for all runtime environment variables, secrets generation, Neon PostgreSQL connection strings, cross-origin cookies, and platform deployments (Render & Vercel).

---

## 1. Overview & Security Principles

CaterLink follows strict **Twelve-Factor App** principles for configuration:
1. **Zero Secret Hardcoding:** No secrets, credentials, API keys, or database connection strings exist in client-side code, Git commits, or server source code.
2. **Fail-Fast Validation:** In production (`NODE_ENV === 'production'`), the backend refuses to boot if `JWT_SECRET` is missing/weak or if `DATABASE_URL` is undefined.
3. **Defense-in-Depth Cross-Origin Strategy:** Because frontend (Vercel) and backend (Render) reside on distinct origins, both `HttpOnly; Secure; SameSite=None` cookies AND `Authorization: Bearer <token>` headers are supported.
4. **Environment Segregation:** Separate staging and production database clusters and JWT secrets prevent data bleed or token replay across environments.

---

## 2. Render Backend Environment Variables

Configure these variables in the **Render Dashboard** under **Environment** for your web service, or via `render.yaml`.

| Variable Name | Required | Default / Example Value | Description & Security Guidelines |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | **Yes** | `production` | Enables production optimizations, disables verbose debug logs, and enforces fail-fast security constraints. |
| `PORT` | **Yes** | `10000` (Assigned by Render) | Port on which Express listens. Render injects this automatically; `server.js` listens on `process.env.PORT \|\| 5000`. |
| `DATABASE_URL` | **Yes** | `postgresql://user:pass@ep-xyz-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require` | Neon PostgreSQL pooled connection URI. Must include `sslmode=require`. **Must use the connection pooler endpoint.** |
| `JWT_SECRET` | **Yes** | *[64-character high-entropy hex string]* | 256-bit symmetric key used to sign and verify HMAC-SHA256 JWT tokens. Must **never** equal the development fallback. |
| `ALLOWED_ORIGINS` | **Yes** | `https://caterlink.vercel.app,https://caterlink-hawires-projects.vercel.app` | Comma-separated list of approved frontend origins. **Omit trailing slashes** to prevent preflight CORS failures. |
| `COOKIE_SAMESITE` | **Yes** | `none` | Controls the `SameSite` attribute on HTTP cookies. When Vercel and Render have different domains, this **must** be `none`. Render enforces HTTPS automatically, enabling `Secure`. |

### Important Backend Configuration Notes
- **Connection Pooling:** In serverless Neon databases, always copy the **pooled** connection string (which has `-pooler` in the host). This ensures PgBouncer handles client connection spikes safely without exhausting PostgreSQL connection limits.
- **SSL Mode:** `?sslmode=require` is strictly required by Neon to guarantee TLS 1.3 encryption in transit.

---

## 3. Vercel Frontend Environment Variables

Configure these variables in the **Vercel Dashboard** under **Project Settings > Environment Variables** (applied to Production, Preview, and Development as appropriate).

| Variable Name | Required | Example Value | Description & Guidelines |
| :--- | :--- | :--- | :--- |
| `VITE_API_BASE` | **Yes** | `https://caterlink-backend.onrender.com/api` | Base URL of the deployed Render backend API. **Do not include a trailing slash.** |

### Important Frontend Configuration Notes
- In Vite applications, only variables prefixed with `VITE_` are baked into the static bundle during build (`npm run build`).
- Ensure `VITE_API_BASE` points directly to the `/api` prefix of the Render backend URL.
- Vercel automatically deploys SPA routing rewrites specified in [vercel.json](file:///C:/Users/SURFACE/.gemini/antigravity/scratch/Catering_Service/vercel.json):
  ```json
  {
    "rewrites": [
      { "source": "/(.*)", "destination": "/index.html" }
    ]
  }
  ```

---

## 4. Secure Random Secret Generation

A weak or predictable `JWT_SECRET` allows attackers to forge administrative authentication tokens. Generate a cryptographically secure 256-bit secret using one of the following commands:

### Option A: Using Node.js (Cross-Platform)
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

### Option B: Using OpenSSL (macOS / Linux / Git Bash)
```bash
openssl rand -hex 32
```

### Option C: Using PowerShell (Windows)
```powershell
[Convert]::ToHexString((1..32 | ForEach-Object { Get-Random -Minimum 0 -Maximum 256 }))
```

*Example Output:*
`7f3a8c1e2b9d04a65e8f1c3d2a7b8e9f0123456789abcdef0123456789abcdef`

> [!CAUTION]
> Never use phrases like `my-super-secret-key` or shared team strings. Each environment (Staging, Production) must have a unique generated secret.

---

## 5. Neon PostgreSQL Connection String Structure

When creating a database on [Neon](https://console.neon.tech), the connection string format is:

```text
postgresql://[user]:[password]@[endpoint-id]-pooler.[region].aws.neon.tech/[database]?sslmode=require
```

### Direct vs. Pooled Connection String
- **Pooled Endpoint (`-pooler`) — USE THIS FOR `DATABASE_URL`:**
  - Port: `5432`
  - Handled by Neon PgBouncer pooler.
  - Optimized for stateless API instances, container restarts, and bursty web traffic.
- **Direct Endpoint (without `-pooler`):**
  - Used only for long-lived operations or migrations requiring persistent transaction state (our [backend/db/migrate.js](file:///C:/Users/SURFACE/.gemini/antigravity/scratch/Catering_Service/backend/db/migrate.js) is lightweight and works seamlessly on the pooled connection).

---

## 6. Cross-Origin Resource Sharing (CORS) & Cookie Matrix

Because the frontend and backend are hosted on separate domains, browsers enforce strict cross-site cookie and CORS rules.

### Configuration Checklist:
1. **`ALLOWED_ORIGINS`:**
   - Must match the exact origin in the browser's address bar.
   - Example: If the site is accessed at `https://caterlink.vercel.app`, `ALLOWED_ORIGINS` must include `https://caterlink.vercel.app`.
   - **No Trailing Slashes:** `https://caterlink.vercel.app/` will **fail** CORS matching because the browser sends `Origin: https://caterlink.vercel.app`.
2. **Cookie Attributes (`backend/server.js`):**
   - `httpOnly: true`: Prevents malicious XSS scripts from reading the token.
   - `secure: true`: Required whenever `SameSite=None` is set.
   - `sameSite: 'none'`: Allows the browser to include the cookie in cross-origin fetch requests from Vercel to Render.
3. **Dual Token Delivery (Defense in Depth):**
   - CaterLink's client ([src/services/api.ts](file:///C:/Users/SURFACE/.gemini/antigravity/scratch/Catering_Service/src/services/api.ts)) stores the returned token and automatically adds `Authorization: Bearer <token>` to request headers.
   - This ensures full functionality even if a user's browser blocks third-party cookies (e.g., Safari ITP or Brave shields).

---

## 7. Staging vs. Production Environment Matrix

| Setting | Local Development | Staging Environment | Production Environment |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | `development` | `production` | `production` |
| `PORT` | `5000` | Assigned by host | Assigned by host (`10000`) |
| `DATABASE_URL` | Neon Dev Branch or Local Postgres | Neon Staging Branch | Neon Production Main Branch |
| `JWT_SECRET` | Dev secret allowed with warning | Cryptographic random hex | Cryptographic random hex |
| `ALLOWED_ORIGINS` | `http://localhost:5173,http://localhost:3000` | `https://staging-caterlink.vercel.app` | `https://caterlink.vercel.app` |
| `COOKIE_SAMESITE` | `lax` | `none` | `none` |
| `VITE_API_BASE` | `http://localhost:5000/api` | `https://staging-api.onrender.com/api` | `https://caterlink-api.onrender.com/api` |

---

## 8. Pre-Flight Verification Checklist

Before publishing changes or deploying:

- [x] `.env.example` has placeholder keys and no real secrets.
- [x] `.env`, `.env.local`, and `.env.production` are listed in `.gitignore`.
- [x] In-memory database fallback is disabled in `NODE_ENV === 'production'`.
- [x] Build script runs `npm run migrate` before starting the production server.
- [x] Health check endpoint `/api/health` responds without exposing credentials.
