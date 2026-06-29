export type Platform = "instagram" | "tiktok";
export type SourceType = "hashtag" | "competitor" | "sound";

export interface ScrapeSourceRow {
  id: number;
  platform: Platform;
  kind: "hashtag" | "sound";
  value: string;
  results_limit: number;
}

export interface CompetitorRow {
  id: number;
  handle: string;
  platform: Platform;
}

export interface TrendInsert {
  platform: Platform;
  source_type: SourceType;
  source_handle: string;
  post_url: string;
  caption: string | null;
  engagement_rate: number | null;
  likes: number | null;
  comments: number | null;
  views: number | null;
  shares: number | null;
  posted_at: string | null;
  raw: Record<string, unknown>;
}

export interface ScrapeOutcome {
  source_type: SourceType;
  source_value: string;
  platform: Platform;
  actor: string;
  apify_run_id?: string;
  items_fetched: number;
  items_inserted: number;
  items_skipped: number;
  status: "success" | "partial" | "failed";
  error_message?: string;
}
