import { corsHeaders } from "../_shared/cors.ts";
import { log } from "../_shared/logger.ts";
import { ApifyError, runActorSync } from "./apify.ts";
import {
  finishRun,
  loadActiveCompetitors,
  loadActiveSources,
  markCompetitorScraped,
  markSourceScraped,
  startRun,
  upsertTrends,
} from "./db.ts";
import { normalizeBatch } from "./normalize.ts";
import type {
  CompetitorRow,
  Platform,
  ScrapeOutcome,
  ScrapeSourceRow,
} from "./types.ts";

const ACTORS = {
  ig_hashtag:
    Deno.env.get("APIFY_ACTOR_IG_HASHTAG") ?? "apify/instagram-hashtag-scraper",
  ig_profile:
    Deno.env.get("APIFY_ACTOR_IG_PROFILE") ?? "apify/instagram-profile-scraper",
  tiktok:
    Deno.env.get("APIFY_ACTOR_TIKTOK") ?? "clockworks/free-tiktok-scraper",
} as const;

const ACTOR_TIMEOUT_MS = 5 * 60 * 1000;

interface InvokeBody {
  trigger?: "cron" | "manual" | "test";
  only_platforms?: Platform[];
  only_source_ids?: number[];
  dry_run?: boolean;
}

interface RunSummary {
  trigger: string;
  started_at: string;
  finished_at: string;
  outcomes: ScrapeOutcome[];
  totals: {
    sources_attempted: number;
    items_fetched: number;
    items_inserted: number;
    items_skipped: number;
    failures: number;
  };
}

function actorForHashtag(platform: Platform): string {
  return platform === "instagram" ? ACTORS.ig_hashtag : ACTORS.tiktok;
}

function buildHashtagInput(source: ScrapeSourceRow): Record<string, unknown> {
  if (source.platform === "instagram") {
    return {
      hashtags: [source.value],
      resultsLimit: source.results_limit,
      addParentData: false,
    };
  }
  return {
    hashtags: [source.value],
    resultsPerPage: source.results_limit,
    shouldDownloadVideos: false,
    shouldDownloadCovers: false,
  };
}

function buildProfileInput(comp: CompetitorRow): Record<string, unknown> {
  return {
    username: [comp.handle],
    resultsLimit: 30,
    addParentData: false,
  };
}

async function scrapeHashtag(
  source: ScrapeSourceRow,
  dryRun: boolean,
): Promise<ScrapeOutcome> {
  const actor = actorForHashtag(source.platform);
  const runId = await startRun({
    platform: source.platform,
    source_type: "hashtag",
    source_value: source.value,
    actor,
  });

  const outcome: ScrapeOutcome = {
    platform: source.platform,
    source_type: "hashtag",
    source_value: source.value,
    actor,
    items_fetched: 0,
    items_inserted: 0,
    items_skipped: 0,
    status: "success",
  };

  try {
    if (dryRun) {
      log.info("ingest.hashtag.dry_run", { value: source.value });
      outcome.status = "success";
    } else {
      const { items, runId: apifyRunId } = await runActorSync<unknown>(
        actor,
        buildHashtagInput(source),
        { timeoutMs: ACTOR_TIMEOUT_MS },
      );
      outcome.apify_run_id = apifyRunId;
      outcome.items_fetched = items.length;

      const normalized = normalizeBatch(
        source.platform,
        items,
        "hashtag",
        `#${source.value}`,
      );
      const { inserted, skipped } = await upsertTrends(normalized);
      outcome.items_inserted = inserted;
      outcome.items_skipped = skipped + (items.length - normalized.length);
      outcome.status = inserted > 0 ? "success" : "partial";

      await markSourceScraped(source.id);
    }
  } catch (err) {
    const e = err as Error;
    log.error("ingest.hashtag.failed", {
      value: source.value,
      platform: source.platform,
      error: e.message,
      apify_status: err instanceof ApifyError ? err.status : undefined,
    });
    outcome.status = "failed";
    outcome.error_message = e.message;
  } finally {
    await finishRun(runId, outcome);
  }

  return outcome;
}

async function scrapeCompetitor(
  comp: CompetitorRow,
  dryRun: boolean,
): Promise<ScrapeOutcome> {
  const actor = ACTORS.ig_profile;
  const runId = await startRun({
    platform: comp.platform,
    source_type: "competitor",
    source_value: `@${comp.handle}`,
    actor,
  });

  const outcome: ScrapeOutcome = {
    platform: comp.platform,
    source_type: "competitor",
    source_value: `@${comp.handle}`,
    actor,
    items_fetched: 0,
    items_inserted: 0,
    items_skipped: 0,
    status: "success",
  };

  try {
    if (dryRun) {
      log.info("ingest.competitor.dry_run", { handle: comp.handle });
    } else {
      // Por ahora solo IG. TikTok competitor scraping queda para más adelante.
      if (comp.platform !== "instagram") {
        outcome.status = "success";
        return outcome;
      }

      const { items, runId: apifyRunId } = await runActorSync<unknown>(
        actor,
        buildProfileInput(comp),
        { timeoutMs: ACTOR_TIMEOUT_MS },
      );
      outcome.apify_run_id = apifyRunId;
      outcome.items_fetched = items.length;

      const normalized = normalizeBatch(
        "instagram",
        items,
        "competitor",
        `@${comp.handle}`,
      );
      const { inserted, skipped } = await upsertTrends(normalized);
      outcome.items_inserted = inserted;
      outcome.items_skipped = skipped + (items.length - normalized.length);
      outcome.status = inserted > 0 ? "success" : "partial";

      await markCompetitorScraped(comp.id);
    }
  } catch (err) {
    const e = err as Error;
    log.error("ingest.competitor.failed", {
      handle: comp.handle,
      error: e.message,
    });
    outcome.status = "failed";
    outcome.error_message = e.message;
  } finally {
    await finishRun(runId, outcome);
  }

  return outcome;
}

async function ingest(body: InvokeBody): Promise<RunSummary> {
  const started = new Date().toISOString();
  const trigger = body.trigger ?? "manual";
  const dryRun = body.dry_run === true;

  log.info("ingest.start", { trigger, dryRun });

  let sources = await loadActiveSources();
  if (body.only_platforms?.length) {
    sources = sources.filter((s) => body.only_platforms!.includes(s.platform));
  }
  if (body.only_source_ids?.length) {
    sources = sources.filter((s) => body.only_source_ids!.includes(s.id));
  }

  const competitors = body.only_source_ids?.length
    ? []
    : await loadActiveCompetitors();

  const outcomes: ScrapeOutcome[] = [];

  // Serial por ahora — Apify cobra por run y queremos evitar bursts.
  // En S9 (hardening) consideramos un small concurrency pool con backoff.
  for (const s of sources) {
    outcomes.push(await scrapeHashtag(s, dryRun));
  }
  for (const c of competitors) {
    outcomes.push(await scrapeCompetitor(c, dryRun));
  }

  const totals = outcomes.reduce(
    (acc, o) => ({
      sources_attempted: acc.sources_attempted + 1,
      items_fetched: acc.items_fetched + o.items_fetched,
      items_inserted: acc.items_inserted + o.items_inserted,
      items_skipped: acc.items_skipped + o.items_skipped,
      failures: acc.failures + (o.status === "failed" ? 1 : 0),
    }),
    {
      sources_attempted: 0,
      items_fetched: 0,
      items_inserted: 0,
      items_skipped: 0,
      failures: 0,
    },
  );

  const finished = new Date().toISOString();
  log.info("ingest.done", { trigger, ...totals });

  return { trigger, started_at: started, finished_at: finished, outcomes, totals };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(
      JSON.stringify({ error: "method not allowed" }),
      { status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  let body: InvokeBody = {};
  try {
    const text = await req.text();
    body = text ? JSON.parse(text) : {};
  } catch {
    return new Response(
      JSON.stringify({ error: "invalid json body" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  try {
    const summary = await ingest(body);
    return new Response(JSON.stringify(summary), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const e = err as Error;
    log.error("ingest.fatal", { error: e.message, stack: e.stack });
    return new Response(
      JSON.stringify({ error: e.message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
