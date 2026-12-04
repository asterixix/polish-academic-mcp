CREATE TABLE IF NOT EXISTS mcpspan_events (
  id TEXT PRIMARY KEY NOT NULL,
  tool_name TEXT NOT NULL,
  duration_ms REAL NOT NULL,
  success INTEGER NOT NULL CHECK (success IN (0, 1)),
  error_source TEXT,
  response_bytes INTEGER,
  started_at TEXT NOT NULL,
  sdk_version TEXT NOT NULL,
  server_version TEXT NOT NULL,
  session_id TEXT,
  client_name TEXT,
  client_version TEXT
);
CREATE INDEX IF NOT EXISTS idx_mcpspan_events_started_at ON mcpspan_events (started_at);
