CREATE TABLE places (
  id text PRIMARY KEY CHECK (btrim(id) <> ''),
  market text NOT NULL CHECK (btrim(market) <> ''),
  kind text NOT NULL CHECK (kind IN ('city', 'district', 'postalCode')),
  canonical_name text NOT NULL CHECK (btrim(canonical_name) <> ''),
  aliases text[] NOT NULL DEFAULT '{}',
  parent_id text REFERENCES places(id) CHECK (parent_id <> id),
  postal_code text CHECK (postal_code ~ '^[0-9]{5}$'),
  reference_point geography(Point,4326) NOT NULL,
  CHECK ((kind = 'district') = (parent_id IS NOT NULL)),
  CHECK ((kind = 'postalCode') = (postal_code IS NOT NULL))
);
CREATE UNIQUE INDEX places_postal ON places (market, postal_code) WHERE kind = 'postalCode';
CREATE INDEX places_parent ON places (parent_id);

CREATE TABLE venues (
  id text PRIMARY KEY CHECK (btrim(id) <> ''),
  name text NOT NULL CHECK (btrim(name) <> ''),
  admin_place_id text NOT NULL REFERENCES places(id),
  street_address text NOT NULL CHECK (btrim(street_address) <> ''),
  postal_code text CHECK (postal_code ~ '^[0-9]{5}$'),
  location geography(Point,4326) NOT NULL,
  timezone text NOT NULL CHECK (btrim(timezone) <> ''),
  description text CHECK (btrim(description) <> ''),
  description_language text CHECK (description_language IN ('de', 'en')),
  description_hash text CHECK (description_hash ~ '^[0-9a-f]{64}$'),
  amenities jsonb,
  weekly_hours jsonb,
  date_exceptions jsonb,
  last_verified_at timestamptz NOT NULL,
  archived_at timestamptz,
  CHECK (num_nonnulls(description, description_language, description_hash) IN (0, 3))
);
CREATE INDEX venues_admin ON venues (admin_place_id);
CREATE INDEX venues_location ON venues USING gist (location);

CREATE TABLE offerings (
  id text PRIMARY KEY CHECK (btrim(id) <> ''),
  venue_id text NOT NULL REFERENCES venues(id),
  title text NOT NULL CHECK (btrim(title) <> ''),
  format_id text NOT NULL CHECK (btrim(format_id) <> ''),
  occasion_ids text[] NOT NULL CHECK (cardinality(occasion_ids) > 0),
  interest_ids text[],
  min_age smallint CHECK (min_age >= 0),
  max_age smallint CHECK (max_age >= min_age AND max_age >= 0),
  min_children integer CHECK (min_children >= 0),
  max_children integer CHECK (max_children >= min_children AND max_children >= 0),
  min_participants integer CHECK (min_participants >= 0),
  max_participants integer CHECK (max_participants >= min_participants AND max_participants >= 0),
  duration_minutes integer CHECK (duration_minutes > 0),
  valid_from date,
  valid_until date CHECK (valid_until >= valid_from),
  schedule jsonb,
  supervision jsonb,
  food_policy jsonb,
  price_rules jsonb,
  archived_at timestamptz,
  CHECK (min_children <= max_participants)
);
CREATE INDEX offerings_active_venue ON offerings (venue_id) WHERE archived_at IS NULL;

CREATE TABLE sources (
  id text PRIMARY KEY CHECK (btrim(id) <> ''),
  canonical_url text NOT NULL UNIQUE CHECK (btrim(canonical_url) <> ''),
  language text NOT NULL CHECK (language IN ('de', 'en')),
  last_checked_at timestamptz,
  last_success_at timestamptz CHECK (last_success_at <= last_checked_at),
  last_failure_code text,
  etag text,
  last_modified text,
  content_hash text CHECK (content_hash ~ '^[0-9a-f]{64}$')
);

CREATE TABLE evidence (
  id text PRIMARY KEY CHECK (btrim(id) <> ''),
  source_id text NOT NULL REFERENCES sources(id),
  venue_id text REFERENCES venues(id),
  offering_id text REFERENCES offerings(id),
  fact_key text NOT NULL CHECK (btrim(fact_key) <> ''),
  normalized_value jsonb NOT NULL CHECK (normalized_value <> 'null'::jsonb),
  excerpt text NOT NULL CHECK (btrim(excerpt) <> ''),
  observed_at timestamptz NOT NULL,
  verification_method text NOT NULL CHECK (btrim(verification_method) <> ''),
  expires_at timestamptz NOT NULL CHECK (expires_at > observed_at),
  superseded_by_id text REFERENCES evidence(id) CHECK (superseded_by_id <> id),
  CHECK (num_nonnulls(venue_id, offering_id) = 1)
);
CREATE INDEX evidence_venue ON evidence (venue_id, fact_key) WHERE venue_id IS NOT NULL;
CREATE INDEX evidence_offering ON evidence (offering_id, fact_key) WHERE offering_id IS NOT NULL;
CREATE INDEX evidence_source ON evidence (source_id);

CREATE TABLE venue_embeddings (
  venue_id text NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
  model_id text NOT NULL CHECK (btrim(model_id) <> ''),
  description_hash text NOT NULL CHECK (description_hash ~ '^[0-9a-f]{64}$'),
  embedding vector(1536) NOT NULL CHECK (vector_norm(embedding) > 0),
  generated_at timestamptz NOT NULL,
  PRIMARY KEY (venue_id, model_id)
);
