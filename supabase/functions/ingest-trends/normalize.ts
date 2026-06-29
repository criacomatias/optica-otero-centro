import type { Platform, SourceType, TrendInsert } from "./types.ts";

/**
 * Apify payloads no tienen schema estable entre actores. Estos normalizadores
 * son defensivos: cualquier campo faltante se vuelve null y guardamos el raw
 * completo en `trends.raw` para reprocesar si cambia algo.
 */

interface IGItem {
  url?: string;
  shortCode?: string;
  caption?: string;
  likesCount?: number;
  commentsCount?: number;
  videoViewCount?: number;
  videoPlayCount?: number;
  timestamp?: string;          // ISO
  ownerUsername?: string;
  ownerFollowersCount?: number;
}

interface TikTokItem {
  webVideoUrl?: string;
  id?: string;
  text?: string;
  diggCount?: number;           // likes
  commentCount?: number;
  playCount?: number;
  shareCount?: number;
  createTimeISO?: string;
  authorMeta?: { name?: string; fans?: number };
}

function safeInt(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  return null;
}

function igEngagement(item: IGItem): number | null {
  const followers = item.ownerFollowersCount ?? 0;
  const interactions =
    (item.likesCount ?? 0) +
    (item.commentsCount ?? 0);
  if (!followers || followers < 1) return null;
  return Math.min(1, interactions / followers);
}

function tiktokEngagement(item: TikTokItem): number | null {
  const views = item.playCount ?? 0;
  if (!views || views < 1) return null;
  const interactions =
    (item.diggCount ?? 0) +
    (item.commentCount ?? 0) +
    (item.shareCount ?? 0);
  return Math.min(1, interactions / views);
}

export function normalizeIG(
  item: IGItem,
  sourceType: SourceType,
  sourceHandle: string,
): TrendInsert | null {
  if (!item.url && !item.shortCode) return null;
  const post_url = item.url ?? `https://www.instagram.com/p/${item.shortCode}/`;
  return {
    platform: "instagram",
    source_type: sourceType,
    source_handle: sourceHandle,
    post_url,
    caption: item.caption ?? null,
    engagement_rate: igEngagement(item),
    likes: safeInt(item.likesCount),
    comments: safeInt(item.commentsCount),
    views: safeInt(item.videoViewCount ?? item.videoPlayCount),
    shares: null,
    posted_at: item.timestamp ?? null,
    raw: item as unknown as Record<string, unknown>,
  };
}

export function normalizeTikTok(
  item: TikTokItem,
  sourceType: SourceType,
  sourceHandle: string,
): TrendInsert | null {
  if (!item.webVideoUrl && !item.id) return null;
  const post_url = item.webVideoUrl ?? `https://www.tiktok.com/@/video/${item.id}`;
  return {
    platform: "tiktok",
    source_type: sourceType,
    source_handle: sourceHandle,
    post_url,
    caption: item.text ?? null,
    engagement_rate: tiktokEngagement(item),
    likes: safeInt(item.diggCount),
    comments: safeInt(item.commentCount),
    views: safeInt(item.playCount),
    shares: safeInt(item.shareCount),
    posted_at: item.createTimeISO ?? null,
    raw: item as unknown as Record<string, unknown>,
  };
}

export function normalizeBatch(
  platform: Platform,
  items: unknown[],
  sourceType: SourceType,
  sourceHandle: string,
): TrendInsert[] {
  const out: TrendInsert[] = [];
  for (const raw of items) {
    const item = raw as IGItem & TikTokItem;
    const norm = platform === "instagram"
      ? normalizeIG(item, sourceType, sourceHandle)
      : normalizeTikTok(item, sourceType, sourceHandle);
    if (norm) out.push(norm);
  }
  return out;
}
