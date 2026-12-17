// Reads the GA4 service-account settings from the environment. Server-side
// only by usage (process.env values without NEXT_PUBLIC_ never reach the
// browser bundle); kept free of `server-only` so the check script can run it.

export interface Ga4Config {
  propertyId: string; // numeric, e.g. "559331917"
  clientEmail: string;
  privateKey: string; // PEM with real newlines
}

export type Ga4ConfigResult =
  | { ok: true; config: Ga4Config }
  | { ok: false; missing: string[]; problems: string[] };

type Env = Record<string, string | undefined>;

// GA_* is the documented name; GA4_* is accepted as an alias.
function read(env: Env, name: string): string {
  return (env[`GA_${name}`] ?? env[`GA4_${name}`] ?? "").trim();
}

function unquote(value: string): string {
  const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
  return quoted ? quoted[2] : value;
}

// Netlify / .env files usually hold the key on one line with literal "\n".
export function normalizePrivateKey(raw: string): string {
  return unquote(raw.trim()).replace(/\\r/g, "").replace(/\\n/g, "\n").trim() + "\n";
}

export function readGa4Config(env: Env = process.env): Ga4ConfigResult {
  const rawProperty = unquote(read(env, "PROPERTY_ID")).replace(/^properties\//, "");
  const clientEmail = unquote(read(env, "CLIENT_EMAIL"));
  const rawKey = read(env, "PRIVATE_KEY");

  const missing: string[] = [];
  if (!rawProperty) missing.push("GA_PROPERTY_ID");
  if (!clientEmail) missing.push("GA_CLIENT_EMAIL");
  if (!rawKey) missing.push("GA_PRIVATE_KEY");

  const problems: string[] = [];
  if (rawProperty && /^G-/i.test(rawProperty)) {
    problems.push(
      "GA_PROPERTY_ID holds a G- measurement ID. Use the numeric property ID from GA4 › Admin › Property details.",
    );
  } else if (rawProperty && !/^\d+$/.test(rawProperty)) {
    problems.push("GA_PROPERTY_ID must be the numeric GA4 property ID.");
  }
  if (clientEmail && !/^[^@\s]+@[^@\s]+\.iam\.gserviceaccount\.com$/.test(clientEmail)) {
    problems.push("GA_CLIENT_EMAIL should be a service account email (…@….iam.gserviceaccount.com).");
  }
  const privateKey = rawKey ? normalizePrivateKey(rawKey) : "";
  if (rawKey && !/-----BEGIN PRIVATE KEY-----[\s\S]+-----END PRIVATE KEY-----/.test(privateKey)) {
    problems.push(
      "GA_PRIVATE_KEY must be the full private_key value from the JSON key, including the BEGIN/END PRIVATE KEY lines.",
    );
  }

  if (missing.length > 0 || problems.length > 0) {
    return { ok: false, missing, problems };
  }
  return { ok: true, config: { propertyId: rawProperty, clientEmail, privateKey } };
}
