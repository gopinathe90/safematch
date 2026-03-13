-- SafeMatch Full Database Schema
-- Run: psql -U postgres -c "CREATE DATABASE safematch;"
-- Then: psql -U postgres -d safematch -f schema.sql

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pg_trgm; -- For text search

-- ── USERS ──────────────────────────────────────────────────────────────────
CREATE TABLE users (
  id                    UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  phone                 VARCHAR(20) UNIQUE,
  email                 VARCHAR(255) UNIQUE,
  password_hash         VARCHAR(255),
  firebase_uid          VARCHAR(128) UNIQUE,
  fcm_token             VARCHAR(512),

  -- Profile
  name                  VARCHAR(100),
  bio                   TEXT,
  dob                   DATE,
  gender                VARCHAR(20),
  interests             TEXT[],
  looking_for           VARCHAR(20) DEFAULT 'relationship',

  -- Location (PostGIS)
  location              GEOMETRY(Point, 4326),
  location_blur         BOOLEAN DEFAULT true,

  -- Verification
  photo_verified        BOOLEAN DEFAULT false,
  id_verified           BOOLEAN DEFAULT false,
  background_checked    BOOLEAN DEFAULT false,
  phone_verified        BOOLEAN DEFAULT false,
  safety_score          INTEGER DEFAULT 0,

  -- Subscription
  plan                  VARCHAR(20) DEFAULT 'free' CHECK (plan IN ('free','plus','gold','platinum','serious')),
  subscription_expires_at TIMESTAMPTZ,

  -- Privacy
  incognito_mode        BOOLEAN DEFAULT false,
  read_receipts         BOOLEAN DEFAULT true,
  screenshot_alert      BOOLEAN DEFAULT true,
  ai_filter_enabled     BOOLEAN DEFAULT true,

  -- Admin
  role                  VARCHAR(20) DEFAULT 'user' CHECK (role IN ('user','safety','support','finance','admin','superadmin')),
  is_banned             BOOLEAN DEFAULT false,
  ban_reason            TEXT,

  -- Meta
  onboarding_complete   BOOLEAN DEFAULT false,
  last_active           TIMESTAMPTZ DEFAULT NOW(),
  created_at            TIMESTAMPTZ DEFAULT NOW(),
  updated_at            TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_users_location ON users USING GIST(location);
CREATE INDEX idx_users_plan ON users(plan);
CREATE INDEX idx_users_last_active ON users(last_active);
CREATE INDEX idx_users_gender ON users(gender);

-- ── USER PHOTOS ─────────────────────────────────────────────────────────────
CREATE TABLE user_photos (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID REFERENCES users(id) ON DELETE CASCADE,
  photo_url   VARCHAR(512) NOT NULL,  -- S3 key
  is_primary  BOOLEAN DEFAULT false,
  order_index INTEGER DEFAULT 0,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── SWIPES ─────────────────────────────────────────────────────────────────
CREATE TABLE swipes (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  swiper_id     UUID REFERENCES users(id) ON DELETE CASCADE,
  swipee_id     UUID REFERENCES users(id) ON DELETE CASCADE,
  direction     VARCHAR(10) NOT NULL CHECK (direction IN ('left', 'right')),
  is_super_like BOOLEAN DEFAULT false,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(swiper_id, swipee_id)
);

CREATE INDEX idx_swipes_swiper ON swipes(swiper_id);
CREATE INDEX idx_swipes_swipee ON swipes(swipee_id);

-- ── MATCHES ─────────────────────────────────────────────────────────────────
CREATE TABLE matches (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user1_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  user2_id    UUID REFERENCES users(id) ON DELETE CASCADE,
  matched_at  TIMESTAMPTZ DEFAULT NOW(),
  unmatched_at TIMESTAMPTZ,
  UNIQUE(user1_id, user2_id)
);

CREATE INDEX idx_matches_user1 ON matches(user1_id);
CREATE INDEX idx_matches_user2 ON matches(user2_id);

-- ── MESSAGES ────────────────────────────────────────────────────────────────
CREATE TABLE messages (
  id                  UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  match_id            UUID REFERENCES matches(id) ON DELETE CASCADE,
  sender_id           UUID REFERENCES users(id) ON DELETE CASCADE,
  content_encrypted   TEXT,   -- AES-256 encrypted on client (E2E)
  message_type        VARCHAR(20) DEFAULT 'text' CHECK (message_type IN ('text','image','gif','voice')),
  media_url           VARCHAR(512),
  is_flagged          BOOLEAN DEFAULT false,
  read_at             TIMESTAMPTZ,
  deleted_at          TIMESTAMPTZ,
  sent_at             TIMESTAMPTZ DEFAULT NOW()
);

-- Messages auto-expire after 7 days via cron
CREATE INDEX idx_messages_match ON messages(match_id);
CREATE INDEX idx_messages_sent_at ON messages(sent_at);

-- ── PAYMENT ORDERS ──────────────────────────────────────────────────────────
CREATE TABLE payment_orders (
  id                        VARCHAR(255) PRIMARY KEY,
  user_id                   UUID REFERENCES users(id),
  type                      VARCHAR(30) NOT NULL CHECK (type IN ('subscription','powerup','verification','safedate')),
  item_id                   VARCHAR(50),
  amount                    INTEGER NOT NULL,   -- in paise
  currency                  VARCHAR(10) DEFAULT 'INR',
  razorpay_order_id         VARCHAR(255),
  razorpay_payment_id       VARCHAR(255),
  razorpay_subscription_id  VARCHAR(255),
  status                    VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','refunded')),
  paid_at                   TIMESTAMPTZ,
  created_at                TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX idx_orders_user ON payment_orders(user_id);
CREATE INDEX idx_orders_status ON payment_orders(status);

-- ── USER POWER-UPS ───────────────────────────────────────────────────────────
CREATE TABLE user_powerups (
  user_id       UUID REFERENCES users(id) ON DELETE CASCADE,
  powerup_type  VARCHAR(30),
  quantity      INTEGER DEFAULT 0,
  expires_at    TIMESTAMPTZ,
  PRIMARY KEY (user_id, powerup_type)
);

-- ── ACTIVE BOOSTS ────────────────────────────────────────────────────────────
CREATE TABLE active_boosts (
  user_id     UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  expires_at  TIMESTAMPTZ NOT NULL
);

-- ── VERIFICATION ORDERS ──────────────────────────────────────────────────────
CREATE TABLE verification_orders (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID REFERENCES users(id) ON DELETE CASCADE,
  type            VARCHAR(30) CHECK (type IN ('id_verify','bg_check')),
  status          VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending','in_progress','passed','failed')),
  provider_ref_id VARCHAR(255),   -- IDfy / AWS Rekognition reference
  result_summary  JSONB,
  doc_s3_key      VARCHAR(512),   -- Auto-deleted after 30 days
  created_at      TIMESTAMPTZ DEFAULT NOW(),
  completed_at    TIMESTAMPTZ
);

-- ── SAFE DATE BOOKINGS ───────────────────────────────────────────────────────
CREATE TABLE safedate_bookings (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id     UUID REFERENCES users(id) ON DELETE CASCADE,
  venue_id    VARCHAR(50),
  match_id    UUID REFERENCES matches(id),
  status      VARCHAR(20) DEFAULT 'confirmed',
  date_time   TIMESTAMPTZ,
  booked_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ── BLOCKS ───────────────────────────────────────────────────────────────────
CREATE TABLE blocks (
  blocker_id  UUID REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  UUID REFERENCES users(id) ON DELETE CASCADE,
  reason      TEXT,
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id)
);

-- ── REPORTS ──────────────────────────────────────────────────────────────────
CREATE TABLE reports (
  id            UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  reporter_id   UUID REFERENCES users(id),
  reported_id   UUID REFERENCES users(id),
  reason        VARCHAR(100),
  details       TEXT,
  ai_flagged    BOOLEAN DEFAULT false,
  reviewed_by   UUID REFERENCES users(id),
  status        VARCHAR(20) DEFAULT 'pending' CHECK (status IN ('pending','reviewed','actioned','dismissed')),
  action_taken  VARCHAR(100),
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  reviewed_at   TIMESTAMPTZ
);

CREATE INDEX idx_reports_status ON reports(status);

-- ── ADMIN AUDIT LOG ──────────────────────────────────────────────────────────
CREATE TABLE admin_audit_log (
  id          UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  admin_id    UUID REFERENCES users(id),
  action      VARCHAR(100),
  target_id   VARCHAR(255),
  details     JSONB,
  ip_address  VARCHAR(45),
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ── SEED: Default serious relationship plan ───────────────────────────────
-- Plans are dynamic; users just have plan column in users table
-- No seed needed beyond the schema.

COMMENT ON TABLE users IS 'Core user table with profile, verification, and subscription data';
COMMENT ON TABLE messages IS 'E2E encrypted messages. Content is encrypted on client before transmission.';
COMMENT ON TABLE verification_orders IS 'ID and background check verification tracking. Doc keys auto-deleted after 30 days.';
