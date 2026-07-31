# AGENTS.md

## Cursor Cloud specific instructions

### Product overview

**SafeMatch** is a dating app monorepo under `safematch-fullstack/safematch/`:

| Component | Path | Port |
|-----------|------|------|
| Backend API (Express + Socket.IO) | `safematch-fullstack/safematch/backend/` | 5000 |
| Mobile app (Expo / React Native) | `safematch-fullstack/safematch/app/` | 8081 (Metro) |
| PostgreSQL schema | `safematch-fullstack/safematch/database/schema.sql` | 5432 |

There are **no** committed lint/test scripts, Docker Compose files, or `.env.example` files. Setup is manual.

### System services (must be running before the backend)

PostgreSQL 16 + PostGIS and Redis are required. On a fresh VM they may need installation and startup:

```bash
sudo service postgresql start
sudo redis-server --daemonize yes   # if redis-server is not already running
redis-cli ping                      # expect PONG
pg_isready -h localhost             # expect accepting connections
```

First-time database setup (idempotent where noted):

```bash
sudo -u postgres psql -c "CREATE DATABASE safematch;" 2>/dev/null || true
sudo -u postgres psql -d safematch -c "CREATE EXTENSION IF NOT EXISTS \"uuid-ossp\"; CREATE EXTENSION IF NOT EXISTS postgis; CREATE EXTENSION IF NOT EXISTS pg_trgm;"
sudo -u postgres psql -d safematch -f safematch-fullstack/safematch/database/schema.sql
```

### Backend environment

Create `safematch-fullstack/safematch/backend/.env` (not committed). Minimum local values:

```
NODE_ENV=development
PORT=5000
DB_HOST=localhost
DB_PORT=5432
DB_NAME=safematch
DB_USER=postgres
DB_PASSWORD=postgres
REDIS_URL=redis://localhost:6379
JWT_SECRET=dev-jwt-secret
JWT_REFRESH_SECRET=dev-refresh-secret
JWT_EXPIRES_IN=7d
JWT_REFRESH_EXPIRES_IN=30d
CLIENT_URL=http://localhost:8081
ADMIN_URL=http://localhost:3000
FIREBASE_PROJECT_ID=safematch-dev
FIREBASE_CLIENT_EMAIL=firebase-adminsdk@safematch-dev.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY=<PEM with \\n newlines>
AWS_ACCESS_KEY_ID=dev
AWS_SECRET_ACCESS_KEY=dev
AWS_REGION=ap-south-1
S3_BUCKET_PHOTOS=safematch-photos-dev
S3_BUCKET_DOCS=safematch-docs-dev
RAZORPAY_KEY_ID=rzp_test_dev
RAZORPAY_KEY_SECRET=dev_secret
RAZORPAY_WEBHOOK_SECRET=dev_webhook_secret
IDFY_API_KEY=dev
IDFY_ACCOUNT_ID=dev
```

Firebase/AWS/Razorpay/IDfy placeholders let the server boot; real credentials are needed for phone OTP, photo uploads, payments, and ID verification.

### Running the backend

```bash
cd safematch-fullstack/safematch/backend
npm run dev    # nodemon, port 5000
```

Health check: `curl http://localhost:5000/health`

### Mobile app caveat

`app/App.js` imports `./src/screens/*` but **`app/src/screens/` is not in the repo**. `npm start` in the app directory will fail until those screen files are added. Backend-only development and API testing (register/login/profile) work without the mobile client.

### Quick API smoke test

```bash
# Register
curl -s -X POST http://localhost:5000/api/auth/register \
  -H "Content-Type: application/json" \
  -d '{"name":"Dev User","email":"dev@test.local","password":"TestPass123!","dob":"1995-06-15","gender":"female"}'

# Login and use accessToken for authenticated routes
curl -s http://localhost:5000/api/profiles/me -H "Authorization: Bearer <accessToken>"
```

### Package managers

Use **npm** in both `backend/` and `app/` (no lockfiles in repo).
