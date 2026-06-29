-- =============================================================================
-- Sprint S1 — Fuentes de scraping + audit log de runs
-- =============================================================================

-- =============================================================================
-- scrape_sources: hashtags y sonidos que scrapeamos periódicamente.
-- Los handles de cuentas ya viven en `competitors` (con su propio scraper).
-- =============================================================================
CREATE TABLE public.scrape_sources (
  id              BIGSERIAL PRIMARY KEY,
  platform        TEXT NOT NULL CHECK (platform IN ('instagram','tiktok')),
  kind            TEXT NOT NULL CHECK (kind IN ('hashtag','sound')),
  value           TEXT NOT NULL,                        -- 'opticasargentina' (sin #) o sound_id
  results_limit   INT  NOT NULL DEFAULT 50 CHECK (results_limit BETWEEN 1 AND 500),
  notes           TEXT,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  last_scraped_at TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (platform, kind, value)
);

CREATE INDEX idx_scrape_sources_active ON public.scrape_sources (is_active, last_scraped_at NULLS FIRST);

COMMENT ON TABLE public.scrape_sources IS 'Hashtags y sonidos a scrapear. Una fila por (plataforma, tipo, valor).';
COMMENT ON COLUMN public.scrape_sources.value IS 'Sin prefijo (sin # ni @). Solo el slug.';


-- =============================================================================
-- scrape_runs: audit log de cada run.
-- Una fila por (source, intento). Útil para debugging, alertas y métricas.
-- =============================================================================
CREATE TABLE public.scrape_runs (
  id              BIGSERIAL PRIMARY KEY,
  started_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at     TIMESTAMPTZ,
  platform        TEXT NOT NULL,
  source_type     TEXT NOT NULL,                        -- 'hashtag','competitor','sound'
  source_value    TEXT NOT NULL,                        -- 'opticasargentina' o '@lutzferrando'
  actor           TEXT NOT NULL,                        -- ej 'apify/instagram-hashtag-scraper'
  status          TEXT NOT NULL CHECK (status IN ('running','success','partial','failed')),
  items_fetched   INT,
  items_inserted  INT,
  items_skipped   INT,                                  -- duplicados
  error_message   TEXT,
  apify_run_id    TEXT
);

CREATE INDEX idx_scrape_runs_started ON public.scrape_runs (started_at DESC);
CREATE INDEX idx_scrape_runs_status ON public.scrape_runs (status, started_at DESC);

ALTER TABLE public.scrape_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scrape_runs    ENABLE ROW LEVEL SECURITY;

CREATE POLICY "deny_all_anon" ON public.scrape_sources FOR ALL TO anon USING (false);
CREATE POLICY "deny_all_anon" ON public.scrape_runs    FOR ALL TO anon USING (false);


-- =============================================================================
-- Seeds — hashtags iniciales
-- Categorías: 1) categoría general, 2) intención local AR, 3) precio-sensible, 4) educativo
-- =============================================================================
INSERT INTO public.scrape_sources (platform, kind, value, results_limit, notes) VALUES
  -- Categoría general
  ('instagram','hashtag','opticasargentina', 80, 'Categoría general AR'),
  ('instagram','hashtag','anteojosargentina',60, 'Categoría general AR'),
  ('instagram','hashtag','lentesdesol',      80, 'Sunglasses genérico'),
  ('instagram','hashtag','anteojosrecetados',60, 'Recetados genérico'),
  -- Local AR / CABA
  ('instagram','hashtag','opticabuenosaires',50, 'Local CABA'),
  ('instagram','hashtag','opticacaba',       50, 'Local CABA'),
  ('instagram','hashtag','anteojosbsas',     50, 'Local BSAS'),
  -- Señal precio-sensible (clave para nuestra audiencia)
  ('instagram','hashtag','promooptica',      60, 'Señal precio'),
  ('instagram','hashtag','cuotassininteres', 40, 'Señal precio'),
  ('instagram','hashtag','2x1anteojos',      40, 'Señal precio'),
  -- Educativo (formato carrusel/tip)
  ('instagram','hashtag','saludvisual',      50, 'Contenido educativo'),
  ('instagram','hashtag','tipsoptica',       40, 'Contenido educativo'),
  -- TikTok mirror
  ('tiktok',   'hashtag','opticasargentina', 50, 'Mirror IG'),
  ('tiktok',   'hashtag','anteojosrecetados',40, 'Mirror IG'),
  ('tiktok',   'hashtag','lentesdesol',      50, 'Sunglasses TikTok'),
  ('tiktok',   'hashtag','tipsoptica',       40, 'Educativo TikTok')
ON CONFLICT (platform, kind, value) DO NOTHING;


-- =============================================================================
-- Cron schedule (pg_cron) — invoca la edge function ingest-trends cada 12 h.
--
-- ⚠️  REQUIERE setup manual una vez creado el proyecto Supabase remoto:
--    1. En el dashboard de Supabase → Database → Vault, guardar dos secrets:
--         - 'project_url'   = https://<ref>.supabase.co
--         - 'service_role'  = el service_role JWT
--    2. Descomentar el bloque de abajo y correr la migration en remoto.
--    3. Verificar con: SELECT * FROM cron.job;
--
-- Lo dejamos comentado porque las URLs / keys no existen todavía en S0/S1.
-- =============================================================================

/*
SELECT cron.schedule(
  'ingest-trends-every-12h',
  '0 */12 * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_url') || '/functions/v1/ingest-trends',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role')
    ),
    body := '{"trigger":"cron"}'::jsonb,
    timeout_milliseconds := 300000
  );
  $$
);
*/
