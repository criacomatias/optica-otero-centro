import { getServiceClient } from "../_shared/supabase.ts";
import { log } from "../_shared/logger.ts";
import type {
  CompetitorRow,
  ScrapeOutcome,
  ScrapeSourceRow,
  TrendInsert,
} from "./types.ts";

export async function loadActiveSources(): Promise<ScrapeSourceRow[]> {
  const sb = getServiceClient();
  const { data, error } = await sb
    .from("scrape_sources")
    .select("id, platform, kind, value, results_limit")
    .eq("is_active", true);
  if (error) throw error;
  return (data ?? []) as ScrapeSourceRow[];
}

export async function loadActiveCompetitors(): Promise<CompetitorRow[]> {
  const sb = getServiceClient();
  const { data, error } = await sb
    .from("competitors")
    .select("id, handle, platform")
    .eq("is_active", true);
  if (error) throw error;
  return (data ?? []) as CompetitorRow[];
}

/**
 * Inserta trends de a uno via upsert sobre post_url para dedupe.
 * Devuelve {inserted, skipped} basado en el conteo de filas que ON CONFLICT
 * efectivamente escribió (status=204 → duplicado).
 *
 * Por simplicidad usamos un upsert masivo: si la fila ya existe la
 * descartamos. No reescribimos engagement_rate porque cambia con el tiempo y
 * preferimos snapshot-at-capture-time.
 */
export async function upsertTrends(
  rows: TrendInsert[],
): Promise<{ inserted: number; skipped: number }> {
  if (rows.length === 0) return { inserted: 0, skipped: 0 };

  const sb = getServiceClient();

  // Primero consultamos qué post_urls ya existen para reportar skipped real.
  const urls = rows.map((r) => r.post_url);
  const { data: existing, error: selErr } = await sb
    .from("trends")
    .select("post_url")
    .in("post_url", urls);
  if (selErr) throw selErr;

  const known = new Set((existing ?? []).map((r) => r.post_url));
  const fresh = rows.filter((r) => !known.has(r.post_url));

  if (fresh.length === 0) {
    return { inserted: 0, skipped: rows.length };
  }

  const { error: insErr } = await sb
    .from("trends")
    .insert(fresh, { count: "exact" });
  if (insErr) throw insErr;

  return { inserted: fresh.length, skipped: rows.length - fresh.length };
}

export async function markSourceScraped(sourceId: number): Promise<void> {
  const sb = getServiceClient();
  await sb
    .from("scrape_sources")
    .update({ last_scraped_at: new Date().toISOString() })
    .eq("id", sourceId);
}

export async function markCompetitorScraped(
  competitorId: number,
): Promise<void> {
  const sb = getServiceClient();
  await sb
    .from("competitors")
    .update({ last_scraped_at: new Date().toISOString() })
    .eq("id", competitorId);
}

export async function startRun(
  outcome: Omit<
    ScrapeOutcome,
    "items_fetched" | "items_inserted" | "items_skipped" | "status"
  >,
): Promise<number> {
  const sb = getServiceClient();
  const { data, error } = await sb
    .from("scrape_runs")
    .insert({
      platform: outcome.platform,
      source_type: outcome.source_type,
      source_value: outcome.source_value,
      actor: outcome.actor,
      status: "running",
    })
    .select("id")
    .single();
  if (error) throw error;
  return data!.id as number;
}

export async function finishRun(
  runId: number,
  outcome: ScrapeOutcome,
): Promise<void> {
  const sb = getServiceClient();
  const { error } = await sb
    .from("scrape_runs")
    .update({
      finished_at: new Date().toISOString(),
      status: outcome.status,
      items_fetched: outcome.items_fetched,
      items_inserted: outcome.items_inserted,
      items_skipped: outcome.items_skipped,
      error_message: outcome.error_message ?? null,
      apify_run_id: outcome.apify_run_id ?? null,
    })
    .eq("id", runId);
  if (error) log.warn("db.finishRun.failed", { runId, error: error.message });
}
