-- =============================================================================
-- Migration inicial — schema completo del sistema
-- Ver PLAN.md §4 para el racional de cada tabla.
-- =============================================================================

-- Extensiones necesarias
CREATE EXTENSION IF NOT EXISTS "pgcrypto";       -- gen_random_uuid()
CREATE EXTENSION IF NOT EXISTS "pg_cron";        -- jobs programados
CREATE EXTENSION IF NOT EXISTS "pg_net";         -- HTTP desde Postgres (para disparar edge functions)

-- =============================================================================
-- Tabla: trends
-- Posts crudos scrapeados por Apify. Una fila por post de IG o TikTok.
-- =============================================================================
CREATE TABLE public.trends (
  id              BIGSERIAL PRIMARY KEY,
  platform        TEXT NOT NULL CHECK (platform IN ('instagram','tiktok')),
  source_type     TEXT NOT NULL CHECK (source_type IN ('hashtag','competitor','sound')),
  source_handle   TEXT NOT NULL,                 -- ej: '#opticasargentina' o '@lutzferrando'
  post_url        TEXT NOT NULL UNIQUE,
  caption         TEXT,
  engagement_rate NUMERIC(6,4),
  likes           INT,
  comments        INT,
  views           INT,
  shares          INT,
  posted_at       TIMESTAMPTZ,
  captured_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  raw             JSONB NOT NULL
);

CREATE INDEX idx_trends_platform_posted_at ON public.trends (platform, posted_at DESC);
CREATE INDEX idx_trends_source ON public.trends (source_type, source_handle);
CREATE INDEX idx_trends_captured_at ON public.trends (captured_at DESC);
CREATE INDEX idx_trends_raw_gin ON public.trends USING GIN (raw);

COMMENT ON TABLE public.trends IS 'Posts crudos scrapeados de IG/TikTok. Una fila por post único.';
COMMENT ON COLUMN public.trends.engagement_rate IS 'Likes + comentarios + shares dividido por followers o views, según plataforma.';


-- =============================================================================
-- Tabla: competitors
-- Cuentas locales que monitoreamos sistemáticamente.
-- =============================================================================
CREATE TABLE public.competitors (
  id              BIGSERIAL PRIMARY KEY,
  handle          TEXT NOT NULL,
  platform        TEXT NOT NULL CHECK (platform IN ('instagram','tiktok')),
  display_name    TEXT,
  notes           TEXT,
  is_argentine    BOOLEAN NOT NULL DEFAULT TRUE,
  is_active       BOOLEAN NOT NULL DEFAULT TRUE,
  last_scraped_at TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (handle, platform)
);

CREATE INDEX idx_competitors_active ON public.competitors (is_active, last_scraped_at NULLS FIRST);

COMMENT ON TABLE public.competitors IS 'Ópticas locales que scrapeamos para benchmarkear y detectar movimientos.';


-- =============================================================================
-- Tabla: trend_scores
-- Score de relevancia generado por Claude para cada trend.
-- =============================================================================
CREATE TABLE public.trend_scores (
  trend_id                 BIGINT PRIMARY KEY REFERENCES public.trends(id) ON DELETE CASCADE,
  relevance_score          NUMERIC(3,2) NOT NULL CHECK (relevance_score BETWEEN 0 AND 1),
  price_sensitivity_match  NUMERIC(3,2) NOT NULL CHECK (price_sensitivity_match BETWEEN 0 AND 1),
  argentine_audience_fit   NUMERIC(3,2) NOT NULL CHECK (argentine_audience_fit BETWEEN 0 AND 1),
  composite_score          NUMERIC(3,2) GENERATED ALWAYS AS (
    (relevance_score * 0.5) +
    (price_sensitivity_match * 0.3) +
    (argentine_audience_fit * 0.2)
  ) STORED,
  rationale                TEXT,
  scorer_model             TEXT NOT NULL,
  scored_at                TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_trend_scores_composite ON public.trend_scores (composite_score DESC);

COMMENT ON TABLE public.trend_scores IS 'Score generado por Claude. composite_score es el ranking final.';


-- =============================================================================
-- Tabla: brand_guidelines
-- Reglas de marca que Claude lee en cada prompt.
-- =============================================================================
CREATE TABLE public.brand_guidelines (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

COMMENT ON TABLE public.brand_guidelines IS 'Pares key/value que se inyectan en los prompts de Claude.';


-- =============================================================================
-- Tabla: content_calendar
-- El calendario propuesto + aprobado + publicado.
-- =============================================================================
CREATE TABLE public.content_calendar (
  id                    BIGSERIAL PRIMARY KEY,
  scheduled_at          TIMESTAMPTZ NOT NULL,
  platform              TEXT NOT NULL CHECK (platform IN ('instagram','facebook')),
  format                TEXT NOT NULL CHECK (format IN ('reel','carousel','image','story')),
  hook                  TEXT,
  copy_es_ar            TEXT NOT NULL,
  hashtags              TEXT[] NOT NULL DEFAULT '{}',
  cta                   TEXT,
  inspired_by_trend_id  BIGINT REFERENCES public.trends(id) ON DELETE SET NULL,

  -- Render artifacts
  canva_design_id       TEXT,
  canva_export_url      TEXT,
  heygen_project_id     TEXT,
  heygen_video_url      TEXT,

  -- Workflow
  status                TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','pending_approval','approved','rejected',
                      'rendering','scheduled','published','failed')),
  approved_by           TEXT,
  approved_at           TIMESTAMPTZ,
  rejection_reason      TEXT,

  -- Publicación
  published_at          TIMESTAMPTZ,
  meta_post_id          TEXT,
  publish_error         TEXT,

  -- Métricas (se llenan post-publicación)
  metrics               JSONB,
  metrics_pulled_at     TIMESTAMPTZ,

  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_calendar_scheduled_status ON public.content_calendar (status, scheduled_at);
CREATE INDEX idx_calendar_platform_scheduled ON public.content_calendar (platform, scheduled_at DESC);

COMMENT ON TABLE public.content_calendar IS 'Cola de publicaciones desde draft hasta published.';


-- =============================================================================
-- Trigger para mantener updated_at
-- =============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_content_calendar_updated_at
  BEFORE UPDATE ON public.content_calendar
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TRIGGER trg_brand_guidelines_updated_at
  BEFORE UPDATE ON public.brand_guidelines
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();


-- =============================================================================
-- Row Level Security
-- Por ahora: las edge functions usan el service_role (bypass de RLS).
-- Cuando exista el dashboard (S4) habilitamos políticas para usuarios autenticados.
-- =============================================================================
ALTER TABLE public.trends             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.competitors        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.trend_scores       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.brand_guidelines   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_calendar   ENABLE ROW LEVEL SECURITY;

-- Política temporal: bloquear todo acceso anónimo hasta que esté el dashboard.
-- service_role bypassea RLS automáticamente.
CREATE POLICY "deny_all_anon" ON public.trends           FOR ALL TO anon USING (false);
CREATE POLICY "deny_all_anon" ON public.competitors      FOR ALL TO anon USING (false);
CREATE POLICY "deny_all_anon" ON public.trend_scores     FOR ALL TO anon USING (false);
CREATE POLICY "deny_all_anon" ON public.brand_guidelines FOR ALL TO anon USING (false);
CREATE POLICY "deny_all_anon" ON public.content_calendar FOR ALL TO anon USING (false);


-- =============================================================================
-- Seeds — brand guidelines iniciales
-- =============================================================================
INSERT INTO public.brand_guidelines (key, value) VALUES
  ('tono',
   'Cercano porteño, sin formalidad de manual. Voseo. Frases cortas.'),
  ('no_decir',
   'barato, low cost, outlet, ganga, chanta, oferta loca'),
  ('siempre_mencionar_si_aplica',
   'cuotas sin interés, atención personalizada, sucursal Centro CABA'),
  ('audiencia',
   'Adultos 25-55 en CABA y GBA, ingreso medio, sensible al precio, valoran trato humano y cercanía. No compran premium aspiracional.'),
  ('cta_preferidas',
   'Vení al local; Escribinos por WhatsApp; Reservá tu turno; Mirá el catálogo'),
  ('sucursal_direccion',
   'Buenos Aires Centro — completar dirección exacta en .env'),
  ('horario',
   'Lunes a sábados 9 a 19hs (verificar)'),
  ('emojis_permitidos',
   '👓 🕶️ 👁️ ✨ 💛 📍 📲 (sin abusar — máximo 2 por copy)')
ON CONFLICT (key) DO NOTHING;


-- =============================================================================
-- Seeds — competencia inicial (handles tentativos, confirmar con la dueña)
-- =============================================================================
INSERT INTO public.competitors (handle, platform, display_name, notes) VALUES
  ('opticaoterocentro',  'instagram', 'Óptica Otero Centro', 'La propia — baseline'),
  ('lutzferrando',        'instagram', 'Lutz Ferrando',        'Premium tradicional'),
  ('gmoargentina',        'instagram', 'GMO Argentina',         'Cadena mid-market'),
  ('sunplanetargentina',  'instagram', 'Sun Planet',            'Foco en sunglasses'),
  ('opticaplaza',         'instagram', 'Óptica Plaza',           'Competidor barrial'),
  ('anteojeria',          'instagram', 'Anteojería',             'D2C online'),
  ('opticasilvera',       'instagram', 'Óptica Silvera',         'Tradicional CABA')
ON CONFLICT (handle, platform) DO NOTHING;
