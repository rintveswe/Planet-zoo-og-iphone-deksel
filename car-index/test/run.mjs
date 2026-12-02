// End-to-end test without a real API key: a fake Claude API + the real worker + the real page in Chromium.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../src/worker.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.join(here, "..", "public");
const seen = [];

// 1) fake Anthropic Messages API
const fake = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => {
    const body = JSON.parse(b); seen.push({ url: req.url, beta: req.headers["anthropic-beta"], body });
    const hasImg = body.messages[0].content.some((c) => c.type === "image");
    const out = { isCar: true, why: "", make: hasImg ? "Ferrari" : "Volvo", model: hasImg ? "F40" : "240", years: "1987–1992", body: "Sportsbil", country: "Italia", hp: "478", speed: "324", accel: "4,1", fuel: "Bensin", weight: "1100", value: 30000000, made: 1315, rarity: 5, fun: "Test-fakta.", record: "", confidence: "høy" };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ id: "msg_1", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify(out) }], usage: { input_tokens: 1, output_tokens: 1 } }));
  });
}).listen(8788);

// 2) the worker behind a tiny Node server (ASSETS = files in public/)
const env = {
  APP_PIN: "hugo-test-1234", ANTHROPIC_API_KEY: "sk-test", ANTHROPIC_BASE_URL: "http://127.0.0.1:8788",
  ASSETS: { fetch: async (req) => { let p = new URL(req.url).pathname; if (p === "/") p = "/index.html"; const f = path.join(pub, p); if (!f.startsWith(pub) || !fs.existsSync(f)) return new Response("nf", { status: 404 }); const t = { ".html": "text/html", ".png": "image/png", ".webmanifest": "application/manifest+json" }[path.extname(f)] || "application/octet-stream"; return new Response(fs.readFileSync(f), { headers: { "content-type": t } }); } },
};
const site = http.createServer(async (req, res) => {
  const chunks = []; for await (const c of req) chunks.push(c);
  const r = await worker.fetch(new Request("http://localhost:8787" + req.url, { method: req.method, headers: req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
}).listen(8787);

// 3) API checks
const post = (p, pin, body) => fetch("http://localhost:8787/api/" + p, { method: "POST", headers: { "content-type": "application/json", "x-app-pin": pin }, body: JSON.stringify(body || {}) });
const check = (name, ok) => { console.log((ok ? "OK   " : "FEIL ") + name); if (!ok) process.exitCode = 1; };
check("feil kode gir 401", (await post("ping", "feil")).status === 401);
check("riktig kode gir 200", (await post("ping", env.APP_PIN)).status === 200);
check("ugyldig bilde avvises", (await post("identify", env.APP_PIN, { image: "<script>" })).status === 400);
const f = await (await post("facts", env.APP_PIN, { make: "Volvo", model: "240" })).json();
check("facts svarer med JSON", f.make === "Volvo" && f.rarity === 5);
const s0 = seen.at(-1);
check("modell claude-opus-5-5, effort low, json_schema", s0.body.model === "claude-opus-5-5" && s0.body.output_config.effort === "low" && s0.body.output_config.format.type === "json_schema");
check("refusal-fallback er slått på", s0.beta?.includes("server-side-fallback-2026-07-01") && s0.body.fallbacks === "default");
check("GET på /api avvises", (await fetch("http://localhost:8787/api/ping")).status === 405);
check("forsiden serveres", (await fetch("http://localhost:8787/")).status === 200);

// 4) browser: pin, live camera, scan, backup
const { createRequire } = await import("node:module");
const { chromium, devices } = createRequire(import.meta.url)("playwright");
const b = await chromium.launch({ args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
const ctx = await b.newContext({ ...devices["iPhone 13"], permissions: ["camera"], acceptDownloads: true });
const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(e.message));
await p.goto("http://localhost:8787/"); await p.waitForSelector("#pinin");
await p.screenshot({ path: path.join(process.env.SHOTS || here, "1-kode.png") });
await p.fill("#pinin", "feil"); await p.click("#pinf button[type=submit]"); await p.waitForFunction(() => /Feil kode/.test(document.querySelector("#pinerr").textContent));
check("feil kode vises i appen", true);
await p.fill("#pinin", env.APP_PIN); await p.click("#pinf button[type=submit]"); await p.waitForSelector("#ov", { state: "hidden" });
await p.click("#scan"); await p.waitForFunction(() => document.querySelector("#vid").videoWidth > 0);
await p.screenshot({ path: path.join(process.env.SHOTS || here, "2-kamera.png") });
await p.click("#shot"); await p.waitForSelector(".sheet h3");
const title = await p.textContent(".sheet h3");
check("skann gir bilkort uten «Bruk bilde»: " + title, title.includes("Ferrari F40"));
await p.waitForTimeout(500); await p.screenshot({ path: path.join(process.env.SHOTS || here, "3-kort.png") });
check("bildet ble sendt som base64 JPEG", seen.at(-1).body.messages[0].content[0].source.media_type === "image/jpeg");
await p.click("[data-a=close]");
await p.reload(); await p.waitForSelector(".c[data-id=ferrari-f40]");
check("samlingen er lagret etter omstart", true);
await p.click("#menu"); const [dl] = await Promise.all([p.waitForEvent("download"), p.click("[data-m=exp]")]);
const backup = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
check("sikkerhetskopi inneholder bilen", backup.cars.length === 1 && backup.cars[0].make === "Ferrari");
await p.evaluate(() => indexedDB.deleteDatabase("carindex")); await p.reload(); await p.waitForTimeout(500);
if (await p.isVisible("#pinin")) await p.keyboard.press("Escape");
await p.click("#menu"); await p.setInputFiles("#bfile", await dl.path()); await p.waitForSelector(".c[data-id=ferrari-f40]");
check("sikkerhetskopi kan hentes inn igjen", true);
check("ingen JavaScript-feil", errs.length === 0 || (console.log(errs), false));
await b.close(); fake.close(); site.close();
