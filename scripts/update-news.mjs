// Daily news update: fetch RSS -> keep only fresh items -> Russian title + retellings via Claude -> merge into the archive.
// Run from /scripts:  node update-news.mjs   (needs ANTHROPIC_API_KEY; in CI it comes from a GitHub secret)
import Anthropic from "@anthropic-ai/sdk";
import fs from "fs";
import { loadEnv } from "./env.mjs";
import { fetchFeeds } from "./feeds.mjs";
import { SYS_NEWS, SYS_NEWS_EN, strip, parseJson, cyr } from "./prompts.mjs";
loadEnv();

const MODEL = "claude-haiku-5-5";
const PRICE = { in: 0.10, out: 0.50 }; // $ per 1M tokens, Haiku 5.5, no batch
const MAX_NEW = Number(process.env.NEWS_MAX_NEW || 40); // newest candidates translated per run
const INGEST_AGE_DAYS = 14; // ignore feed items older than this (some feeds list very old pieces)
const KEEP_AGE_DAYS = 30; // archive window
const KEEP_MAX = 500; // archive size cap (keeps the number of static pages bounded)
const NEWS = "../data/news.json", TR = "../data/translations/news-ru.json";
const read = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return d; } };

const archive = read(NEWS, []);
const tr = read(TR, {});
const known = new Set(archive.map(n => n.id));
const day = 864e5, now = Date.now();

const fresh = await fetchFeeds();
const candidates = fresh.filter(n => !known.has(n.id) && now - +new Date(n.date) < INGEST_AGE_DAYS * day).slice(0, MAX_NEW);
console.log(`feed items: ${fresh.length}, new candidates: ${candidates.length}`);
if (!candidates.length) { console.log("nothing new"); process.exit(0); }

const client = new Anthropic();
let thinking = { thinking: { type: "disabled" } };
try { await client.messages.create({ model: MODEL, max_tokens: 5, ...thinking, messages: [{ role: "user", content: "hi" }] }); }
catch (e) { if (e.status === 400) thinking = { output_config: { effort: "low" } }; else throw e; }

const usage = { in: 0, out: 0 };
async function ask(system, text, tries = 3) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await client.messages.create({ model: MODEL, max_tokens: 600, ...thinking, system, messages: [{ role: "user", content: text }] });
      usage.in += r.usage.input_tokens; usage.out += r.usage.output_tokens;
      return r.content.filter(b => b.type === "text").map(b => b.text).join("").trim();
    } catch (e) { if (i === tries - 1) throw e; await new Promise(r => setTimeout(r, 2000 * (i + 1))); }
  }
}
async function pool(items, fn, n = 5) {
  const out = []; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

const results = await pool(candidates, async n => {
  const text = n.title + "\n" + n.summary;
  const t = { };
  try {
    const j = parseJson(await ask(SYS_NEWS, text));
    if (j.title && cyr(j.title) >= 0.35) { t.title = j.title; const b = strip(j.brief || ""); if (b && cyr(b) >= 0.5) t.brief = b; }
  } catch (e) { console.error("ru failed:", n.id, e.message); }
  try {
    const j = parseJson(await ask(SYS_NEWS_EN, text));
    const b = strip(j.brief || ""); if (b) t.briefEn = b;
  } catch (e) { console.error("en failed:", n.id, e.message); }
  return t.title || t.briefEn ? { item: n, t } : null; // publish only items that got something usable
});

const added = results.filter(Boolean);
for (const { item, t } of added) tr[item.id] = t;
const merged = [...added.map(a => a.item), ...archive]
  .filter(n => now - +new Date(n.date) < KEEP_AGE_DAYS * day)
  .sort((a, b) => b.date.localeCompare(a.date))
  .slice(0, KEEP_MAX);
const ids = new Set(merged.map(n => n.id));
for (const id of Object.keys(tr)) if (!ids.has(id)) delete tr[id];

fs.mkdirSync("../data/translations", { recursive: true });
fs.writeFileSync(NEWS, JSON.stringify(merged));
fs.writeFileSync(TR, JSON.stringify(tr));
const cost = (usage.in * PRICE.in + usage.out * PRICE.out) / 1e6;
console.log(`added ${added.length}, skipped ${candidates.length - added.length}, archive ${merged.length} (dropped ${archive.length + added.length - merged.length}) | tokens ${usage.in}/${usage.out} | cost $${cost.toFixed(4)}`);
