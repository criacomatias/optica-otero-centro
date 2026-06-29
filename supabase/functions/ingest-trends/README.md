# ingest-trends

Edge function de Supabase (Deno). Scrapea Apify por cada source activo en
`scrape_sources` + cada competidor activo en `competitors` y guarda los posts
en `trends`. Cada intento queda registrado en `scrape_runs`.

## Estructura

```
ingest-trends/
├── index.ts        # entry point (Deno.serve) + orquestación
├── apify.ts        # cliente HTTP de Apify (run-sync-get-dataset-items)
├── normalize.ts    # IG/TikTok payload → fila de `trends` (defensivo)
├── db.ts           # helpers de Supabase (load sources, upsert, run log)
├── types.ts        # tipos del dominio
├── deno.json       # tasks de lint/fmt y mapeo de imports
└── README.md       # este archivo
```

## Inputs / contrato

POST body (todos los campos opcionales):

```json
{
  "trigger": "cron",                  // cron | manual | test
  "only_platforms": ["instagram"],    // filtra por plataforma
  "only_source_ids": [3, 7, 11],      // corre solo estos source ids
  "dry_run": false                    // no llama Apify, no inserta
}
```

Response:

```json
{
  "trigger": "manual",
  "started_at": "2026-06-27T17:00:00.000Z",
  "finished_at": "2026-06-27T17:03:42.180Z",
  "outcomes": [ /* uno por source */ ],
  "totals": {
    "sources_attempted": 23,
    "items_fetched": 980,
    "items_inserted": 612,
    "items_skipped": 368,
    "failures": 1
  }
}
```

## Variables de entorno requeridas

| Var | Para qué |
|---|---|
| `SUPABASE_URL` | Cliente de DB |
| `SUPABASE_SERVICE_ROLE_KEY` | Bypass RLS para insertar trends |
| `APIFY_TOKEN` | Auth contra api.apify.com |
| `APIFY_ACTOR_IG_HASHTAG` | Opcional (default: `apify/instagram-hashtag-scraper`) |
| `APIFY_ACTOR_IG_PROFILE` | Opcional (default: `apify/instagram-profile-scraper`) |
| `APIFY_ACTOR_TIKTOK` | Opcional (default: `clockworks/free-tiktok-scraper`) |
| `LOG_LEVEL` | debug \| info \| warn \| error (default: info) |

## Cómo invocar

### Local (supabase CLI levantada)

```bash
supabase functions serve ingest-trends --env-file .env.local --no-verify-jwt
```

En otra terminal:

```bash
# Dry run rapidísimo (no toca Apify, no inserta)
curl -X POST http://127.0.0.1:54321/functions/v1/ingest-trends \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"trigger":"test","dry_run":true}'

# Run real, solo un source
curl -X POST http://127.0.0.1:54321/functions/v1/ingest-trends \
  -H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY" \
  -H "Content-Type: application/json" \
  -d '{"trigger":"manual","only_source_ids":[1]}'
```

### Remoto

```bash
supabase functions deploy ingest-trends --no-verify-jwt
supabase secrets set --env-file .env.local  # APIFY_TOKEN y demás
```

Después invocá con `curl` o desde `pg_cron` (ver template comentado en
`supabase/migrations/20260627180000_scrape_sources.sql`).

## Decisiones de diseño

- **Serial, no paralelo.** Apify cobra por run y queremos evitar 20 runs
  simultáneos. Para 30 sources × 5 min de timeout, peor caso 2.5h —
  bien dentro de la ventana de 12h del cron. Si esto crece, pool con
  concurrency 3-4 y backoff en S9.
- **Sync API (`run-sync-get-dataset-items`).** Apify cierra la conexión a
  los 5 min. Si un actor tarda más, la run sigue corriendo en Apify pero
  la perdemos. Aceptable para el volumen actual; migrar a async con
  webhook en S9 si vemos timeouts seguido.
- **Dedupe por `post_url`.** El upsert chequea existencia y solo inserta
  nuevos. `engagement_rate` queda fijado al snapshot inicial; no
  re-scrapeamos posts ya guardados para no inflar la cuenta de Apify.
- **`scrape_runs` siempre se cierra.** Incluso si Apify falla, el `finally`
  marca el run como `failed` con el mensaje de error.
- **Raw siempre en `trends.raw`.** Cualquier cambio futuro de normalización
  puede reprocesarse offline sin volver a llamar Apify.

## Próximo paso (S2)

`score-trends` lee `trends` recientes sin score, llama Claude API con un
batch prompt y escribe `trend_scores`.
