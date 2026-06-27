# Óptica Otero Centro — sistema automatizado de contenido

Sistema end-to-end de investigación de trends, generación y publicación
de contenido para Instagram y Facebook. Pensado para una óptica de CABA
con audiencia precio-sensitiva.

Ver **[PLAN.md](./PLAN.md)** para la arquitectura completa, sprints y
costos. Este README cubre solo el setup local.

---

## Estado actual

| Sprint | Estado |
|---|---|
| S0 — Setup repo + .env + schema | ✅ en curso |
| S1 — Ingest de trends (Apify) | ⏳ |
| S2 — Scoring (Claude) | ⏳ |
| S3 — Planificación de calendario | ⏳ |
| S4 — Dashboard de aprobación (Vercel) | ⏳ |
| S5 — Render de diseños (Canva) | ⏳ |
| S6 — Render de video UGC (HeyGen) | ⏳ |
| S7 — Publicación (Meta Graph API) | ⏳ |
| S8 — Métricas y feedback loop | ⏳ |
| S9 — Hardening | ⏳ |

---

## Estructura del repo

```
.
├── PLAN.md                      # Plan maestro (leer primero)
├── README.md                    # Este archivo
├── .env.example                 # Plantilla de variables de entorno
├── apps/
│   └── dashboard/               # Next.js — dashboard de aprobación (S4)
└── supabase/
    ├── config.toml              # Config del proyecto Supabase
    ├── migrations/              # Schema y cambios de DB
    └── functions/               # Edge functions (Deno)
        ├── ingest-trends/       # S1
        ├── score-trends/        # S2
        ├── plan-calendar/       # S3
        ├── render-canva/        # S5
        ├── render-heygen/       # S6
        ├── publish-meta/        # S7
        └── pull-metrics/        # S8
```

---

## Prerrequisitos

- **Node.js** ≥ 20 (recomendado: usar `nvm`)
- **pnpm** ≥ 9 (`npm i -g pnpm`)
- **Docker Desktop** (para `supabase start` local)
- **Supabase CLI** (`brew install supabase/tap/supabase` o
  `npm i -g supabase`)
- Cuenta en cada uno de los servicios listados en `.env.example`
  (ver **PLAN.md §3** para instrucciones de cómo sacar cada credencial)

---

## Setup local — paso a paso

### 1. Clonar y entrar al repo

```bash
git clone https://github.com/criacomatias/optica-otero-centro.git
cd optica-otero-centro
```

### 2. Configurar variables de entorno

```bash
cp .env.example .env.local
# Editar .env.local y completar al menos:
#   APIFY_TOKEN
#   ANTHROPIC_API_KEY
#   SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY
# El resto se puede completar a medida que avancen los sprints.
```

### 3. Levantar Supabase local

```bash
supabase start
```

Esto levanta Postgres + Auth + Storage + Studio en Docker. Al terminar
imprime las URLs y keys locales — copialas a `.env.local` como
`SUPABASE_URL=http://127.0.0.1:54321` etc.

### 4. Aplicar migrations

```bash
supabase db reset
```

Esto borra el estado local y corre todas las migrations de
`supabase/migrations/` en orden. Verificar que las tablas existen:

```bash
supabase db dump --schema public --data-only=false | head -100
```

### 5. Linkear a proyecto remoto (cuando lo creemos en S0)

```bash
supabase link --project-ref <ref>
# Pushear schema al remoto:
supabase db push
```

### 6. Deploy de edge functions (cuando las haya)

```bash
supabase functions deploy ingest-trends
# o todas:
supabase functions deploy
```

---

## Comandos útiles

| Comando | Descripción |
|---|---|
| `supabase status` | Ver estado de los servicios locales |
| `supabase db reset` | Reset DB + aplicar todas las migrations |
| `supabase migration new <name>` | Crear nueva migration |
| `supabase functions serve <name>` | Correr edge function local con hot reload |
| `supabase db diff -f <name>` | Generar migration desde cambios en Studio |

---

## Convenciones

- **Branch de trabajo:** `claude/optometry-content-automation-amecwh`
- **Commits:** convencionales (`feat:`, `fix:`, `docs:`, `chore:`)
- **SQL:** snake_case, sin prefijos, plurales en nombres de tablas
- **Edge functions:** kebab-case, una carpeta por función, `index.ts`
  como entry point
- **Timezone:** todo el sistema corre en `America/Argentina/Buenos_Aires`
- **Idioma:** copies y prompts en español rioplatense (voseo)

---

## Seguridad

- **Nunca** commitear `.env*` (excepto `.env.example`)
- El `SUPABASE_SERVICE_ROLE_KEY` solo va en edge functions y servidor,
  jamás en el frontend
- El `META_ACCESS_TOKEN` es de larga duración pero rotable — agendar
  rotación cada 60 días
- RLS habilitado en todas las tablas (ver migrations)

---

## Próximo paso

Cuando estén:
- ✅ Cuenta Supabase + proyecto creado en `sa-east-1`
- ✅ `APIFY_TOKEN` cargado
- ✅ `ANTHROPIC_API_KEY` con saldo

pasamos a **S1: Ingest de trends**.
