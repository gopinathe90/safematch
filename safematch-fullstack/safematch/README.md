# SafeMatch — Full Stack Dating App

A production-ready, secure dating app with Razorpay payments, built for Google Play deployment.

---

## 🏗️ Project Structure

```
safematch/
├── backend/               # Node.js + Express API
│   ├── config/            # DB, Redis, Firebase
│   ├── middleware/        # JWT auth, role checks
│   ├── routes/            # All API endpoints
│   ├── services/          # S3, external APIs
│   ├── socket/            # Socket.IO real-time
│   ├── server.js          # Entry point
│   └── .env.example       # Environment template
├── app/                   # React Native (Expo)
│   ├── src/
│   │   ├── screens/       # UI screens
│   │   ├── services/      # API, Socket, Payment
│   │   └── store/         # Zustand state
│   ├── App.js             # Root with navigation
│   └── app.json           # Expo / Play Store config
└── database/
    └── schema.sql         # Full PostgreSQL schema
```

---

## 🚀 Backend Deployment (AWS / Railway / Render)

### 1. Provision Infrastructure
```bash
# PostgreSQL with PostGIS
# Option A: AWS RDS (recommended for production)
# Option B: Railway.app (easier for first launch)

# Redis
# Option A: AWS ElastiCache
# Option B: Railway Redis or Upstash
```

### 2. Set Up Database
```bash
# Create database
psql -U postgres -c "CREATE DATABASE safematch;"
psql -U postgres -c "CREATE EXTENSION postgis;" -d safematch

# Run schema
psql -U postgres -d safematch -f database/schema.sql
```

### 3. Configure Environment
```bash
cd backend
cp .env.example .env
# Fill in all values in .env
```

### 4. Deploy Backend
```bash
# Railway (recommended for quick start)
npm install -g @railway/cli
railway login
railway init
railway up

# OR Docker
docker build -t safematch-api .
docker run -p 5000:5000 --env-file .env safematch-api

# OR PM2 on VPS
npm install -g pm2
pm install
pm2 start server.js --name safematch-api
pm2 save
```

---

## 📱 Mobile App — Google Play Deployment

### 1. Install EAS CLI
```bash
npm install -g eas-cli
eas login
```

### 2. Configure EAS
```bash
cd app
npm install
eas build:configure
```

Create `eas.json`:
```json
{
  "build": {
    "preview": {
      "android": { "buildType": "apk" }
    },
    "production": {
      "android": { "buildType": "app-bundle" }
    }
  },
  "submit": {
    "production": {
      "android": {
        "serviceAccountKeyPath": "./google-play-key.json",
        "track": "internal"
      }
    }
  }
}
```

### 3. Add Firebase Config
- Download `google-services.json` from Firebase Console
- Place in `app/google-services.json`

### 4. Update app.json
```json
{
  "expo": {
    "extra": {
      "API_BASE_URL": "https://api.yourdomain.com",
      "RAZORPAY_KEY_ID": "rzp_live_your_key"
    }
  }
}
```

### 5. Build for Android
```bash
# Test build (APK)
eas build --platform android --profile preview

# Production build (AAB for Play Store)
eas build --platform android --profile production
```

### 6. Submit to Google Play
```bash
# First time: create app in Google Play Console manually
# Then submit via EAS:
eas submit --platform android --profile production
```

---

## 💳 Razorpay Setup

1. Create account at [razorpay.com](https://razorpay.com)
2. Go to Settings → API Keys → Generate Live Key
3. Add to `.env`:
   ```
   RAZORPAY_KEY_ID=rzp_live_xxxx
   RAZORPAY_KEY_SECRET=xxxx
   ```
4. Set up Webhook:
   - URL: `https://api.yourdomain.com/api/payments/webhook`
   - Events: `subscription.charged`, `subscription.cancelled`, `payment.captured`
   - Copy webhook secret to `RAZORPAY_WEBHOOK_SECRET`

5. Install Razorpay in the app:
   ```bash
   cd app
   npm install react-native-razorpay
   # For Expo bare workflow:
   npx expo prebuild
   ```

---

## 🔐 Third-Party Services

| Service | Purpose | Cost |
|---|---|---|
| **Firebase Auth** | Phone OTP login | Free tier |
| **Firebase FCM** | Push notifications | Free |
| **AWS S3** | Photo storage | ~$0.023/GB |
| **AWS Rekognition** | Face verification | $1/1000 ops |
| **IDfy** | Aadhaar ID check | ₹15–25/check |
| **Razorpay** | Payments | 2% per transaction |
| **Redis** | Sessions, presence | ~$15/mo |
| **PostgreSQL** | Primary DB | ~$20/mo (Railway) |

---

## 💰 Monetization Revenue Streams

| Stream | Implementation | File |
|---|---|---|
| Subscriptions | Razorpay recurring | `routes/payments.js` |
| Power-Ups | Razorpay one-time order | `routes/payments.js` |
| Verifications | IDfy + Rekognition | `routes/verification.js` |
| Safe Date Bookings | One-time order | `routes/safeDates.js` |
| Serious Plan | Razorpay subscription | `routes/payments.js` |

---

## 🛡️ Security Features

- JWT access tokens (7d) + refresh tokens (30d) stored in SecureStore
- E2E encrypted messages (client-side AES-256)
- Rate limiting on all endpoints
- Helmet.js security headers
- PostGIS location blur (±1km fuzzing)
- ID documents auto-deleted after 30 days (S3 + cron)
- Admin audit logs for all sensitive actions
- Messages auto-expire after 7 days
- AI harassment filter on all messages
- Role-based admin access (superadmin, safety, support, finance)

---

## 📞 Support

For deployment help, check the [Expo docs](https://docs.expo.dev/build/introduction/) and [Razorpay docs](https://razorpay.com/docs/).
