// Car Index server: serves the app from ./public and answers two endpoints that ask Claude.
// Secrets (set in Cloudflare, never in this repo):
//   ANTHROPIC_API_KEY  - the Claude API key
//   APP_PIN            - the code the phone must send in the x-app-pin header
import Anthropic from "@anthropic-ai/sdk";

const MODEL = "claude-opus-5-5";

const CAR = {
  type: "object",
  additionalProperties: false,
  required: ["isCar", "why", "make", "model", "years", "body", "country", "hp", "speed", "accel", "fuel", "weight", "value", "made", "rarity", "fun", "record", "confidence"],
  properties: {
    isCar: { type: "boolean" },
    why: { type: "string", description: "Kort forklaring på norsk hvis isCar er false, ellers tom streng." },
    make: { type: "string" },
    model: { type: "string" },
    years: { type: "string", description: "Årsmodeller for generasjonen, f.eks. 2017–" },
    body: { type: "string", description: "Biltype, f.eks. SUV, Sedan, Stasjonsvogn, Sportsbil" },
    country: { type: "string", description: "Landet merket kommer fra, på norsk" },
    hp: { type: "string" },
    speed: { type: "string" },
    accel: { type: "string" },
    fuel: { type: "string", enum: ["Elektrisk", "Bensin", "Diesel", "Hybrid", "Ladbar hybrid", "?"] },
    weight: { type: "string" },
    value: { type: "integer" },
    made: { type: "integer" },
    rarity: { type: "integer", enum: [1, 2, 3, 4, 5] },
    fun: { type: "string" },
    record: { type: "string" },
    confidence: { type: "string", enum: ["høy", "middels", "lav"] },
  },
};

const RULES = `Sjeldenhet (rarity) er hvor sjelden det er å se akkurat denne bilen på veien i Norge i dag, og ta hensyn til hvor mange som er laget: 1 = svært vanlig (f.eks. Tesla Model Y, VW ID.4, Toyota RAV4), 2 = uvanlig, 3 = sjelden (eldre klassikere, smale merker), 4 = episk (sportsbiler, luksusbiler), 5 = legendarisk (superbiler, veteranbiler, under ca. 10 000 laget).
hp (hestekrefter), speed (toppfart i km/t), accel (sekunder 0–100 km/t, komma som desimaltegn, f.eks. "6,9") og weight (kg) er typiske tall for modellen, bare tallet som tekst, eller "?" hvis ukjent.
value er omtrent hva et typisk eksemplar er verdt i Norge i dag i norske kroner (brukt pris for en vanlig årgang; samlerverdi for klassikere og superbiler). made er omtrent hvor mange av modellen (denne generasjonen) som er laget i hele verden. Bruk 0 hvis du virkelig ikke vet.
fun er en morsom, sann fakta om bilen på enkel norsk for et barn, maks 20 ord. record er en imponerende rekord eller superlativ om modellen på enkel norsk, maks 15 ord, eller tom streng.`;

const IDENTIFY = `Du hjelper et barn i Norge med å samle biler. Bildet er tatt av barnet med mobilen. Barnet sikter med et sikte midt i bildet, så velg bilen nærmest midten (ellers den tydeligste), og identifiser merke og modell så nøyaktig du kan (generasjon/årsmodell hvis mulig).
Hvis det ikke er en bil i bildet: sett isCar til false, skriv en kort forklaring på norsk i why, og fyll resten med tomme strenger, 0, rarity 1 og confidence "lav".
confidence er hvor sikker du er på merke og modell.
${RULES}`;

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });

const str = (x, n) => (typeof x === "string" ? x.trim().slice(0, n) : "");

async function ask(env, content) {
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, ...(env.ANTHROPIC_BASE_URL ? { baseURL: env.ANTHROPIC_BASE_URL } : {}), maxRetries: 1 });
  const params = {
    model: MODEL,
    max_tokens: 8000,
    output_config: { effort: "low", format: { type: "json_schema", schema: CAR } },
    messages: [{ role: "user", content }],
  };
  let msg;
  try {
    // If Claude declines, the API retries the same request on a fallback model.
    msg = await client.beta.messages.create({ ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" });
  } catch (e) {
    if (!(e instanceof Anthropic.BadRequestError)) throw e;
    msg = await client.messages.create(params); // fallback beta not accepted: plain request
  }
  if (msg.stop_reason === "refusal") return { error: "refused", status: 422 };
  const text = msg.content.find((b) => b.type === "text")?.text;
  if (!text) return { error: "server", status: 502 };
  return { data: JSON.parse(text) };
}

async function handleApi(request, env, path) {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  if (!env.APP_PIN || !env.ANTHROPIC_API_KEY) return json({ error: "not_configured" }, 500);
  if (request.headers.get("x-app-pin") !== env.APP_PIN) {
    await new Promise((r) => setTimeout(r, 600)); // slows down guessing
    return json({ error: "pin" }, 401);
  }
  if (path === "ping") return json({ ok: true });

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return json({ error: "bad_request" }, 400);

  let content;
  if (path === "identify") {
    const image = body.image;
    if (typeof image !== "string" || image.length < 100 || image.length > 4_000_000 || !/^[A-Za-z0-9+/=]+$/.test(image)) return json({ error: "bad_image" }, 400);
    content = [
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
      { type: "text", text: IDENTIFY },
    ];
  } else if (path === "facts") {
    const make = str(body.make, 40), model = str(body.model, 60), years = str(body.years, 20);
    if (!make || !model) return json({ error: "bad_request" }, 400);
    content = [{ type: "text", text: `Du hjelper et barn i Norge med å samle biler. Bilen er ${make} ${model}${years ? ` (${years})` : ""}. Sett isCar til true, why til tom streng, og make og model som oppgitt.\n${RULES}` }];
  } else return json({ error: "not_found" }, 404);

  try {
    const r = await ask(env, content);
    return r.error ? json({ error: r.error }, r.status) : json(r.data);
  } catch (e) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "rate" }, 429);
    if (e instanceof Anthropic.BadRequestError) return json({ error: "bad_image" }, 400);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "not_configured" }, 500);
    if (e instanceof Anthropic.APIError && (e.status === 529 || e.status >= 500)) return json({ error: "busy" }, 503);
    console.error(e);
    return json({ error: "server" }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return handleApi(request, env, url.pathname.slice(5));
    return env.ASSETS.fetch(request);
  },
};
