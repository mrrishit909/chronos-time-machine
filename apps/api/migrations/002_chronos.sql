-- CHRONOS domain tables (blueprint 08 section 5), with (+) additions. Historical data is shared reference data; tenant rows
-- (institutions' curator notes, plus idempotency and audit) are isolated by row-level security.
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE sources (                                  -- (+) citation service
  id TEXT PRIMARY KEY, kind TEXT NOT NULL, citation TEXT NOT NULL, licence TEXT
);

CREATE TABLE historical_entities (
  id UUID PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,                            -- (+) stable public id
  entity_type TEXT NOT NULL CHECK (entity_type IN ('polity','city','person','technology')),
  name TEXT NOT NULL,
  start_year INT CHECK (start_year <> 0),              -- historical numbering: -500 = 500 BCE; there is no year 0
  end_year INT CHECK (end_year <> 0),
  uncertainty_start INT DEFAULT 0,
  uncertainty_end INT DEFAULT 0,
  metadata JSONB,                                       -- aliases with validity, active windows, region, tags, summary, colour, citations
  location GEOGRAPHY(POINT, 4326),                      -- (+) cities, people, technologies
  CHECK (end_year IS NULL OR (CASE WHEN end_year < 0 THEN end_year + 1 ELSE end_year END) >= (CASE WHEN start_year < 0 THEN start_year + 1 ELSE start_year END))
);

CREATE TABLE temporal_geometries (
  id UUID PRIMARY KEY,
  entity_id UUID REFERENCES historical_entities(id),
  valid_from_year INT NOT NULL CHECK (valid_from_year <> 0),
  valid_to_year INT CHECK (valid_to_year <> 0),         -- the polity's next keyframe (or its end)
  geom GEOMETRY(GEOMETRY, 4326) NOT NULL,
  source_reference TEXT NOT NULL,
  metadata JSONB                                        -- (+) parts with ids and labels, uncertainty km, interpolate flag, note, citations
);
CREATE INDEX temporal_geometries_geom ON temporal_geometries USING GIST (geom);
CREATE INDEX temporal_geometries_years ON temporal_geometries (valid_from_year, valid_to_year);

CREATE TABLE historical_relationships (
  id UUID PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  source_id UUID REFERENCES historical_entities(id),
  target_id UUID REFERENCES historical_entities(id),
  relationship_type TEXT NOT NULL,
  valid_from_year INT NOT NULL CHECK (valid_from_year <> 0),
  valid_to_year INT NOT NULL CHECK (valid_to_year <> 0),
  confidence DOUBLE PRECISION CHECK (confidence BETWEEN 0 AND 1),
  source_reference TEXT NOT NULL,
  metadata JSONB
);

CREATE TABLE events (
  id UUID PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  name TEXT,
  year_start INT NOT NULL CHECK (year_start <> 0),
  year_end INT CHECK (year_end <> 0),
  location GEOGRAPHY(POINT, 4326),
  event_type TEXT,
  description TEXT,
  source_reference TEXT NOT NULL,
  metadata JSONB
);
CREATE INDEX events_years ON events (year_start);

CREATE TABLE population_estimates (                     -- (+) published city estimates (Morris, Modelski, Chandler)
  id BIGSERIAL PRIMARY KEY, entity_id UUID REFERENCES historical_entities(id), year INT NOT NULL CHECK (year <> 0),
  source_id TEXT REFERENCES sources(id), low NUMERIC, high NUMERIC, raw TEXT
);

CREATE TABLE stories (slug TEXT PRIMARY KEY, title TEXT NOT NULL, body JSONB NOT NULL);   -- (+) story engine
CREATE TABLE routes (slug TEXT PRIMARY KEY, name TEXT NOT NULL, geom GEOMETRY(LINESTRING, 4326), body JSONB NOT NULL);  -- (+)

CREATE TABLE annotations (                              -- (+) an institution's private curator notes
  id UUID PRIMARY KEY,
  tenant_id UUID NOT NULL REFERENCES organizations(id),
  entity_id UUID REFERENCES historical_entities(id),
  year INT NOT NULL CHECK (year <> 0),
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 500),
  created_by TEXT, updated_at TIMESTAMPTZ DEFAULT now(), deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT now()
);

CREATE TABLE client_telemetry (id BIGSERIAL PRIMARY KEY, at TIMESTAMPTZ DEFAULT now(), sample JSONB NOT NULL);

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'chronos_app') THEN CREATE ROLE chronos_app LOGIN PASSWORD 'app-dev-only'; END IF;
END $$;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO chronos_app;
GRANT INSERT, UPDATE ON annotations, idempotency_keys, client_telemetry TO chronos_app;
GRANT INSERT ON audit_log TO chronos_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO chronos_app;
DO $$ DECLARE t TEXT; BEGIN
  FOREACH t IN ARRAY ARRAY['annotations', 'audit_log', 'idempotency_keys'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (tenant_id = NULLIF(current_setting(''app.tenant'', true), '''')::uuid) WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant'', true), '''')::uuid)', t);
  END LOOP;
END $$;
