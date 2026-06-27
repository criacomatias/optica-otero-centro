# Sistema automatizado de contenido — Óptica Otero Centro

Plan de implementación. **Nada de infra está creado todavía.** Este documento
es para revisar antes de tocar Supabase, Vercel o cualquier API.

---

## 1. Qué hace el sistema

Pipeline end-to-end que corre solo, con un único punto de control humano
(la aprobación del calendario antes de publicar):

```
┌─────────────────────────────────────────────────────────────────────┐
│ 1. INVESTIGACIÓN  → Apify scrapea IG/TikTok cada 12 h               │
│ 2. RANKING        → Claude API filtra trends relevantes (AR, precio)│
│ 3. PLANIFICACIÓN  → Claude arma calendario mensual con copies       │
│ 4. APROBACIÓN     → Dueña aprueba/edita desde dashboard web         │
│ 5. DISEÑO         → Canva autocompleta carruseles y posts           │
│ 6. VIDEO UGC      → HeyGen genera reels con avatar                  │
│ 7. PUBLICACIÓN    → Meta Graph API postea en IG y FB                │
│ 8. MÉTRICAS       → Se levantan métricas reales y vuelven al paso 2 │
└─────────────────────────────────────────────────────────────────────┘
```

Cada paso es una **Edge Function** de Supabase (TypeScript/Deno) o un
cron job. La base de datos es Postgres en Supabase. El dashboard de
aprobación es Next.js en Vercel.

---

## 2. Stack y por qué

| Componente | Servicio | Por qué |
|---|---|---|
| Base de datos | Supabase (Postgres) | Región sa-east-1 (BA tiene 30ms de latencia). Edge functions + cron incluidos. |
| Cron / scheduling | `pg_cron` de Supabase | No requiere infra extra. |
| Scraping | Apify (HTTP API) | Tienen actores oficiales para IG/TikTok. ~USD 5–15/mes. |
| Copies / planificación | Anthropic API (Claude) | Mejor calidad de español rioplatense que GPT. Cache de prompts. |
| Diseños estáticos | Canva MCP (Autofill) | Reutiliza brand templates con tu identidad visual. |
| Video UGC | HeyGen API (Avatar IV) | Avatares hablando en es-AR. ~USD 24/mes. |
| Publicación | Meta Graph API v22 | API oficial. Soporta IG Business + Facebook Pages. |
| Dashboard | Next.js en Vercel | Hosting gratis hasta tráfico bajo. Auth via Supabase. |
| Repo / CI | GitHub | Ya está. |

**Costos estimados (mes 1):** USD 30–50 (Supabase Pro USD 25 + Apify USD 10 + HeyGen USD 24 + Vercel free + Claude USD 5–20 según volumen).

---

## 3. Credenciales: qué son y cómo se sacan

Esto es lo que **vos** tenés que conseguir antes de que arranquemos.
Cada item incluye qué es, para qué sirve, y el link directo donde sacarlo.

### 3.1 Apify Token
- **Qué es:** Apify es una plataforma que corre "actores" (scrapers ya
  hechos) en su infra. Vos solo le pegás a su API con tu token y te
  devuelve datos limpios.
- **Para qué:** Levantar posts virales de IG/TikTok por hashtag, y
  scrapear competencia (Lutz Ferrando, GMO, Sun Planet, Óptica Plaza, etc.).
- **Cómo sacarlo:**
  1. Cuenta gratis en https://console.apify.com/sign-up
  2. Settings → Integrations → API tokens → "Create new token"
  3. El free tier da USD 5/mes de uso. Para producción, el plan Starter
     (USD 49/mes) o pay-as-you-go va sobrado.

### 3.2 Anthropic API Key
- **Qué es:** Acceso a Claude vía API. Tu cuenta de Claude.ai
  (la del chat) **no** sirve directo — la API es producto separado.
- **Para qué:** Generar copies en porteño, rankear trends, planificar
  calendario, escribir scripts para los videos.
- **Cómo sacarla:**
  1. https://console.anthropic.com/ (mismo email que claude.ai)
  2. Settings → API Keys → Create Key
  3. Cargar USD 5–20 de saldo prepago.

### 3.3 Meta Access Token + IG Business User ID
- **Qué son:** Token de larga duración de una app de Meta Developers,
  más el ID de tu cuenta de Instagram Business. Sin esto no podés
  publicar programáticamente.
- **Para qué:** Postear reels, carruseles y stories en IG y FB.
- **Cómo sacarlos (esto lleva su tiempo):**
  1. La cuenta de IG de la óptica tiene que ser **Business** o
     **Creator** (no personal). Settings → Switch to professional account.
  2. La cuenta tiene que estar **conectada a una Facebook Page**.
     (Settings de IG → Linked accounts → Facebook).
  3. Ir a https://developers.facebook.com/ y crear una "App" tipo
     **Business**.
  4. Agregar el producto "Instagram Graph API".
  5. Generar un **System User token** desde Business Manager con
     permisos: `instagram_basic`, `instagram_content_publish`,
     `pages_show_list`, `pages_read_engagement`.
  6. Para sacar el **IG Business User ID** se llama una vez a
     `GET /me/accounts` con el token, y de ahí a `GET /{page-id}?fields=instagram_business_account`.
  7. **Importante:** Para publicar en otras cuentas (no la propia),
     Meta exige App Review. Para la propia óptica no hace falta.

### 3.4 HeyGen API Key
- **Qué es:** Acceso programático al generador de videos con avatar.
- **Para qué:** UGC sintético — un "humano" hablando a cámara recomendando
  el modelo de anteojo, con voz neutra rioplatense.
- **Cómo sacarla:**
  1. https://app.heygen.com/ (cuenta paga: plan Creator USD 24/mes mínimo
     para tener acceso a API. El free **no** incluye API).
  2. Space settings → API → Generate token.
  3. Para voz en español de Argentina: HeyGen tiene voces es-AR
     nativas (María, Camila) o se puede clonar la voz de la dueña con
     2 min de audio.

### 3.5 Canva Connect (vía MCP)
- **Qué es:** Ya está conectado en este entorno (MCP de Canva activo).
- **Para qué:** Crear posts/carruseles desde brand templates con autofill.
- **Lo que vos tenés que hacer:**
  1. Tener cuenta Canva Pro (USD 13/mes) — sin Pro no hay brand
     templates ni autofill.
  2. Crear **4 a 6 brand templates** con la identidad de la óptica:
     - Promo precio (campos: `producto`, `precio`, `cuotas`, `foto`)
     - Producto nuevo (`marca`, `modelo`, `descripcion`, `foto`)
     - Carrusel educativo (`titulo`, `slide_1..5`, `cta`)
     - Tip de salud visual (`titulo`, `tip`, `firma`)
     - Testimonio cliente (`nombre`, `quote`, `foto`)
     - Story de horario / sucursal
  3. En cada campo de texto/imagen del template, taggearlo con
     `autofill_field_label` (lo hacemos juntos cuando estén creados).

### 3.6 Supabase
- **Qué es:** Postgres gestionado + edge functions + auth + storage.
- **Para qué:** El cerebro de todo el sistema.
- **Cómo arrancar:**
  1. https://supabase.com/ con el mismo Google que GitHub.
  2. Plan **Free** alcanza para empezar; cuando le agreguemos cron y
     edge functions con frecuencia, pasamos a **Pro** (USD 25/mes).
  3. El proyecto lo creo yo desde el MCP cuando me digas adelante.

### 3.7 Vercel
- **Qué es:** Hosting para el dashboard de aprobación.
- **Para qué:** Que la dueña entre desde el celu y apruebe lo de la semana.
- **Cómo:** Free tier alcanza. Lo deployamos al final del MVP.

---

## 4. Modelo de datos (schema inicial)

```sql
-- Trends crudos scrapeados
CREATE TABLE trends (
  id BIGSERIAL PRIMARY KEY,
  platform TEXT CHECK (platform IN ('instagram','tiktok')),
  source_type TEXT CHECK (source_type IN ('hashtag','competitor','sound')),
  source_handle TEXT,
  post_url TEXT UNIQUE,
  caption TEXT,
  engagement_rate NUMERIC,
  likes INT, comments INT, views INT,
  posted_at TIMESTAMPTZ,
  captured_at TIMESTAMPTZ DEFAULT NOW(),
  raw JSONB
);

-- Competencia que monitoreamos
CREATE TABLE competitors (
  id BIGSERIAL PRIMARY KEY,
  handle TEXT NOT NULL,
  platform TEXT NOT NULL,
  display_name TEXT,
  is_argentine BOOLEAN DEFAULT TRUE,
  last_scraped_at TIMESTAMPTZ,
  UNIQUE (handle, platform)
);

-- Trends ya rankeados con score de Claude
CREATE TABLE trend_scores (
  trend_id BIGINT REFERENCES trends(id) PRIMARY KEY,
  relevance_score NUMERIC,           -- 0..1
  price_sensitivity_match NUMERIC,   -- 0..1
  argentine_audience_fit NUMERIC,    -- 0..1
  rationale TEXT,
  scored_at TIMESTAMPTZ DEFAULT NOW()
);

-- Calendario de contenido
CREATE TABLE content_calendar (
  id BIGSERIAL PRIMARY KEY,
  scheduled_at TIMESTAMPTZ NOT NULL,
  platform TEXT CHECK (platform IN ('instagram','facebook')),
  format TEXT CHECK (format IN ('reel','carousel','image','story')),
  copy_es_ar TEXT NOT NULL,
  hashtags TEXT[],
  hook TEXT,                          -- primeros 3 segundos
  cta TEXT,                           -- "vení al local", "WhatsApp", etc.
  inspired_by_trend_id BIGINT REFERENCES trends(id),
  canva_design_id TEXT,
  canva_export_url TEXT,
  heygen_project_id TEXT,
  heygen_video_url TEXT,
  status TEXT DEFAULT 'draft'
    CHECK (status IN ('draft','pending_approval','approved','rejected',
                      'scheduled','published','failed')),
  approved_by TEXT,
  approved_at TIMESTAMPTZ,
  published_at TIMESTAMPTZ,
  meta_post_id TEXT,
  metrics JSONB
);

-- Brand voice / restricciones (Claude las lee en cada prompt)
CREATE TABLE brand_guidelines (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
-- ej: tono='cercano porteño', no_decir='barato',
--     siempre_mencionar='cuotas sin interés', sucursal='Centro CABA'
```

---

## 5. Edge Functions

| Función | Trigger | Qué hace |
|---|---|---|
| `ingest-trends` | cron cada 12 h | Llama Apify, guarda en `trends` |
| `score-trends` | después de ingest | Claude rankea, guarda en `trend_scores` |
| `plan-calendar` | manual + cron semanal lunes 8 AM | Genera calendario semana siguiente, status='pending_approval' |
| `render-canva` | trigger DB al aprobar | Llama Canva MCP autofill, exporta PNG/MP4, guarda URL |
| `render-heygen` | trigger DB al aprobar (si format=reel) | Genera video UGC con avatar |
| `publish-meta` | cron cada hora | Toma items approved con scheduled_at<=now(), postea |
| `pull-metrics` | cron cada 6 h | Levanta métricas reales de los posts publicados |

---

## 6. Investigación de trends — qué scrapeamos exactamente

**Hashtags (IG + TikTok):**
- `#opticasargentina` `#anteojosargentina` `#lentesdesol` `#anteojosrecetados`
- `#opticabuenosaires` `#opticacaba` `#anteojosbsas`
- `#promooptica` `#cuotassininteres` `#2x1anteojos` (señal precio-sensible)
- `#saludvisual` `#tipsoptica` (educativo)

**Competencia local (handles tentativos — confirmamos con vos):**
- `@opticaoterocentro` (la propia, para baseline)
- `@lutzferrando` `@gmoargentina` `@sunplanetargentina` `@opticaplaza`
- `@anteojeria` `@opticasilvera`

**Sonidos virales en TikTok:** se levantan automáticamente del scraper
de hashtags y se filtran por uso reciente alto.

**Filtros aplicados antes de pasarle a Claude:**
- `posted_at >= now() - interval '14 days'`
- `engagement_rate > p70` del set
- Caption matchea heurística AR (palabras: "cuotas", "envío", "$",
  "pesos", "$ar", "cba", "bsas", emoji 🇦🇷)

---

## 7. Prompt para el planificador (Claude)

Esqueleto del prompt que va a `plan-calendar`:

```
Sos director creativo de Óptica Otero Centro (CABA, Argentina).
Audiencia: 25–55 años, sensible al precio, busca cuotas sin interés,
valora atención cercana, no compra "premium aspiracional".

Tono: porteño cercano, sin formalidad de manual. Usar voseo.
NO decir: "barato", "low cost", "outlet".
SIEMPRE mencionar cuando aplica: cuotas sin interés, atención personalizada,
sucursal Centro.

Brand guidelines: {brand_guidelines}

Trends de los últimos 14 días (rankeados): {top_trends}

Métricas de últimos posts propios: {recent_metrics}

Generá un calendario para la próxima semana (7 publicaciones):
- 3 reels (con hook fuerte primeros 3 seg)
- 2 carruseles educativos
- 1 post de promo
- 1 story serie

Devolver JSON con: scheduled_at, platform, format, hook, copy_es_ar,
hashtags, cta, inspired_by_trend_id.
```

---

## 8. Aprobación humana

Confirmaste que **sí, siempre** hay aprobación previa. Cómo funciona:

1. Lunes 8 AM, `plan-calendar` genera la semana siguiente con
   `status='pending_approval'`.
2. Bot manda WhatsApp / mail / push a la dueña: "Calendario semana
   X lista para aprobar. Link → dashboard.opticaotero.com".
3. Dashboard muestra cada post: preview del visual (cuando ya está
   renderizado), copy editable, schedule editable, botones
   **Aprobar / Rechazar / Editar**.
4. Solo cuando `status='approved'` se dispara `render-canva` /
   `render-heygen` y luego, cuando llega `scheduled_at`, `publish-meta`.

---

## 9. Plan de implementación por sprints

| Sprint | Duración | Entregables |
|---|---|---|
| **S0 — Setup** | 1 día | Repo estructurado, .env.example, schema migrations |
| **S1 — Ingest** | 2 días | Edge function ingest-trends + scraper Apify + tabla trends llena |
| **S2 — Scoring** | 1 día | score-trends con Claude API + brand_guidelines |
| **S3 — Planning** | 2 días | plan-calendar genera JSON válido aprobado por dueña |
| **S4 — Aprobación** | 3 días | Dashboard Next.js en Vercel, auth Supabase, CRUD calendario |
| **S5 — Canva** | 2 días | 4 brand templates creados + render-canva funcional |
| **S6 — HeyGen** | 2 días | Avatar es-AR + script→video end-to-end |
| **S7 — Publish** | 2 días | Meta Graph API integrado + manejo de errores |
| **S8 — Métricas** | 1 día | pull-metrics + dashboard de performance |
| **S9 — Hardening** | 2 días | Rate limits, retries, alertas, monitoring |

**Total: ~18 días de trabajo.** Para que sea realista calendar-wise,
3–4 semanas con feedback de la dueña en el medio.

---

## 10. Riesgos y mitigaciones

| Riesgo | Mitigación |
|---|---|
| Meta App Review tarda semanas | Empezar el trámite el día 1, mientras tanto desarrollar todo lo demás |
| Apify scrapers se rompen cuando IG cambia algo | Usar 2 actores distintos como backup; alerta si fall rate > 30% |
| Claude alucina precios o promos falsas | Prompt no le da poder de inventar precios; siempre toma valores de tabla `productos` |
| Avatar HeyGen suena "robotico" en español | Probar 3 voces antes de fijar; opción de clonar voz real |
| Meta rate limits | 25 publicaciones/24h por cuenta. Calendario respeta el límite. |
| Dueña no aprueba a tiempo y se vacía la cola | Fallback: republicar evergreen content automáticamente con nota visible |

---

## 11. Lo que NO hace este sistema (de forma deliberada)

- No responde DMs ni comentarios (otro proyecto, otro alcance).
- No corre ads. Esto es orgánico.
- No genera precios ni stock — los lee de un CSV que mantenés vos
  (o, en fase 2, de tu sistema de gestión si tiene API).
- No publica en TikTok (la API es restrictiva; se puede agregar
  después con `tiktok-business-api`).

---

## 12. Próximo paso

Cuando me confirmes que el plan te cierra, arrancamos S0:

1. Estructura del repo (`apps/dashboard`, `supabase/migrations`,
   `supabase/functions`).
2. `.env.example` con las 7 credenciales.
3. README con instrucciones de setup local.
4. Primera migration con el schema de la sección 4.

Sin tocar ninguna API todavía. Cuando tengas las credenciales de la
sección 3 (al menos Supabase + Apify + Anthropic), pasamos a S1.
