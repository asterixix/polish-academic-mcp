-- Usunięcie czatu AI Search: wątki, preferencje, ustawienia modelu i limity AI. Nieodwracalne.
DROP TABLE IF EXISTS search_threads;
DROP TABLE IF EXISTS user_preferences;
DELETE FROM usage_quotas WHERE bucket_type = 'ai_search_weekly';
DELETE FROM activity_logs WHERE event_type = 'ai_search';
DROP TABLE IF EXISTS app_settings;
ALTER TABLE user_quota_overrides DROP COLUMN ai_search_weekly_limit;
