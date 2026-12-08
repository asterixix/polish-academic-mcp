-- Wyniki cyklicznego sprawdzania źródeł (retencja 30 dni).
CREATE TABLE IF NOT EXISTS source_checks (
  run_at TEXT NOT NULL,
  source_id TEXT NOT NULL,
  tool TEXT NOT NULL,
  status TEXT NOT NULL,
  latency_ms INTEGER NOT NULL,
  error TEXT,
  PRIMARY KEY (run_at, source_id)
);

-- Bazy, których dotyczyło wywołanie narzędzia MCP: {"isap":1,"saos":0} (1 = odpowiedź bez błędu).
ALTER TABLE mcpspan_events ADD COLUMN sources_json TEXT;
