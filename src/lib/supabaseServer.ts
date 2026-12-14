export interface SupabaseConfig {
  url: string;
  secretKey: string;
}

export function getSupabaseConfig(): SupabaseConfig | null {
  const url = process.env.SUPABASE_URL?.trim().replace(/\/+$/, "");
  const secretKey = process.env.SUPABASE_SECRET_KEY?.trim();
  if (!url || !secretKey) return null;
  return { url, secretKey };
}

export async function supabaseRest<T = unknown>(
  path: string,
  init: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const cfg = getSupabaseConfig();
  if (!cfg) {
    return { ok: false, status: 500, data: null, error: "Supabase env vars not configured" };
  }

  const headers = new Headers(init.headers);
  headers.set("apikey", cfg.secretKey);
  headers.set("Authorization", `Bearer ${cfg.secretKey}`);
  if (!headers.has("Content-Type") && init.body) {
    headers.set("Content-Type", "application/json");
  }
  if (!headers.has("Prefer") && (init.method === "POST" || init.method === "PATCH")) {
    headers.set("Prefer", "return=representation");
  }

  const res = await fetch(`${cfg.url}/rest/v1/${path.replace(/^\/+/, "")}`, {
    ...init,
    headers,
    cache: "no-store",
  });

  const text = await res.text();
  let parsed: T | null = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as T;
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const errMsg =
      (parsed && typeof parsed === "object" && "message" in parsed
        ? String((parsed as { message: unknown }).message)
        : text) || `HTTP ${res.status}`;
    return { ok: false, status: res.status, data: null, error: errMsg };
  }

  return { ok: true, status: res.status, data: parsed };
}
