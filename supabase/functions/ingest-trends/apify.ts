import { log } from "../_shared/logger.ts";

const APIFY_BASE = "https://api.apify.com/v2";

export class ApifyError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
    public readonly actor?: string,
  ) {
    super(message);
    this.name = "ApifyError";
  }
}

function token(): string {
  const t = Deno.env.get("APIFY_TOKEN");
  if (!t) throw new ApifyError("APIFY_TOKEN no configurado");
  return t;
}

function actorPath(actor: string): string {
  // Apify acepta '~' o '/' en el path. Normalizamos a '~'.
  return actor.replace("/", "~");
}

/**
 * Corre un actor de Apify de forma síncrona y devuelve los items del dataset
 * en JSON. Apify cierra la conexión a los 5 min — si el actor tarda más,
 * cambiar a runAsync.
 */
export async function runActorSync<T>(
  actor: string,
  input: Record<string, unknown>,
  opts: { timeoutMs?: number } = {},
): Promise<{ items: T[]; runId?: string }> {
  const url =
    `${APIFY_BASE}/acts/${actorPath(actor)}/run-sync-get-dataset-items` +
    `?token=${encodeURIComponent(token())}&clean=true&format=json`;

  log.info("apify.run.start", { actor, input_keys: Object.keys(input) });

  const ctl = new AbortController();
  const timer = opts.timeoutMs
    ? setTimeout(() => ctl.abort(), opts.timeoutMs)
    : null;

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
      signal: ctl.signal,
    });
  } catch (err) {
    throw new ApifyError(
      `apify fetch falló: ${(err as Error).message}`,
      undefined,
      actor,
    );
  } finally {
    if (timer) clearTimeout(timer);
  }

  const runId = res.headers.get("x-apify-run-id") ?? undefined;

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new ApifyError(
      `apify ${res.status}: ${body.slice(0, 500)}`,
      res.status,
      actor,
    );
  }

  const items = (await res.json()) as T[];
  log.info("apify.run.done", { actor, runId, items: items.length });
  return { items, runId };
}
