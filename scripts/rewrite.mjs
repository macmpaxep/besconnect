// Rewrites company and person profiles into short original texts (RU + EN) instead of Wikipedia copies.
// Usage: LIMIT=10 node rewrite.mjs   (LIMIT=0 or unset = everything not yet rewritten)
// Output: data/rewrites/people.json, data/rewrites/companies.json  ->  { slug: { ru, en, model, at } }
import Anthropic from "@anthropic-ai/sdk";
import fs from "fs";
import { loadEnv } from "./env.mjs";
import { parseJson } from "./prompts.mjs";
loadEnv();
const client = new Anthropic();
const MODEL = process.env.MODEL || "claude-sonnet-5-5";
const PRICE = { in: 2.0, out: 10.0 }; // $ per 1M tokens (Sonnet 5.5)
const MAX_COST = +(process.env.MAX_COST || 45);
const LIMIT = +(process.env.LIMIT || 0);
const CONC = +(process.env.CONC || 8);
const SKIP = new Set(["aibar-abilov", "ozgerim-holding"]); // hand-written pages, never touched
const DIR = "../data/rewrites";
const R = f => JSON.parse(fs.readFileSync("../data/" + f));
const C = R("companies.json"), P = R("people.json");
fs.mkdirSync(DIR, { recursive: true });
const load = f => (fs.existsSync(`${DIR}/${f}`) ? JSON.parse(fs.readFileSync(`${DIR}/${f}`)) : {});
const store = { people: load("people.json"), companies: load("companies.json") };
const save = () => { for (const k of ["people", "companies"]) fs.writeFileSync(`${DIR}/${k}.json`, JSON.stringify(store[k], null, 1)); };

const RULES_RU = `Правила русского текста:
- Пиши своими словами. Не переводи и не пересказывай источник фразу за фразой, меняй порядок изложения и подачу.
- Запрещены слова и обороты: является, представляет собой, осуществлять, данный, в рамках, на сегодняшний день, в настоящее время, ключевой, уникальный, инновационный, революционный, значимый, неотъемлемый, беспрецедентный, впечатляющий, экосистема, синергия, трансформация, путь (о карьере), безусловно, несомненно, поистине, стоит отметить, важно отметить, следует подчеркнуть, кроме того, более того, помимо этого, интересно что, примечательно что, таким образом, в заключение, подводя итог, не только но и, это не просто, играет ключевую роль, оказывает влияние, в современном мире.
- Разная длина предложений: короткие рядом с длинными. Не руби мысль на обрывки, связывай союзами (потому что, поэтому, хотя, зато).
- Не группируй всё по три. Без восклицательных знаков. Тире только там, где оно нужно по грамматике.
- Меньше пассива: кто что сделал. Абзацы разные по длине, не каждый заканчивается выводом.
- Тон: спокойный, деловой, как у толкового журналиста, без восторгов и без морали.`;
const RULES_EN = `English text rules:
- Write in your own words; do not paraphrase the source sentence by sentence.
- Banned: delve, landscape, ecosystem, synergy, leverage, robust, seamless, pivotal, crucial, vital, groundbreaking, revolutionary, innovative, cutting-edge, unparalleled, testament, tapestry, journey, navigate, realm, boasts, notably, furthermore, moreover, additionally, in conclusion, it is worth noting, it's not just X it's Y, plays a key role.
- Vary sentence length. No rule-of-three lists, no exclamation marks, no em dashes. Plain, calm business register.`;

const SYS = `You write original profile pages for BESconnect, a business directory. From the facts and the reference text you get, write a NEW profile in Russian and in English.

Content:
- First paragraph: a direct answer to what people search about this subject (for a company: what it is, which country it is from, who founded it or owns it / parent company, main business; for a person: who they are, nationality, what made them known, which companies they founded or ran). Two or three sentences.
- Then 3-4 more paragraphs: history and key turning points, business today, notable facts. 220-380 words per language in total.
- Use ONLY facts present in the input. Never invent numbers, dates, quotes, net worth or events. If the input does not cover something, leave it out. Do not mention Wikipedia, sources or what is missing.
- Russian: every person name in standard Russian transliteration, even if the input gives it only in Latin (Morten Wierod -> Мортен Вирод); company and brand names in Latin script. Dates in Russian style.
- Do not explain or guess what names, brands or subsidiaries mean or do beyond what the input says. If the input is thin, write a shorter text rather than padding it.
- Plain paragraphs only: no headings, no lists, no markdown, no bold. Paragraphs separated by a blank line.

${RULES_RU}

${RULES_EN}

Output ONLY JSON: {"ru": "...", "en": "..."}`;

const paras = (t, n, cap) => t.split(/\n+/).map(s => s.trim()).filter(s => s && !/^=+\s.*\s=+$/.test(s)).slice(0, n).join("\n\n").slice(0, cap);
const facts = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null && !(Array.isArray(v) && !v.length) && v !== ""));
const personInput = p => JSON.stringify(facts({
  name: p.name, nameRu: p.nameRu, description: p.description, descriptionRu: p.descriptionRu, birth: p.birth, death: p.death,
  birthplace: p.birthplace, citizenship: p.citizenship, education: p.education?.slice(0, 4), occupations: p.occupations, awards: p.awards?.slice(0, 6),
  works: p.works?.slice(0, 8), owns: p.owns, companies: p.companies?.map(c => c.name),
})) + "\n\nReference text:\n" + paras(p.bio, 12, 9000);
const companyInput = c => JSON.stringify(facts({
  name: c.name, nameRu: c.nameRu, description: c.description, country: c.country, hq: c.hq, founded: c.founded, employees: c.employees, revenue: c.revenue,
  industries: c.industries, founders: c.founders, ceo: c.ceo, parent: c.parent, products: c.products?.slice(0, 12), subsidiaries: c.subsidiaries?.slice(0, 12), brands: c.brands?.slice(0, 12),
})) + "\n\nReference text:\n" + paras(c.extract || "", 12, 6000);

const tasks = [];
for (const c of C) if (!SKIP.has(c.slug) && !c.id.startsWith("manual-") && !store.companies[c.slug]) tasks.push({ kind: "companies", slug: c.slug, input: companyInput(c) });
for (const p of P) if (!SKIP.has(p.slug) && !p.id.startsWith("manual-") && !store.people[p.slug]) tasks.push({ kind: "people", slug: p.slug, input: personInput(p) });
const queue = LIMIT ? [...tasks.filter(t => t.kind === "companies").slice(0, Math.ceil(LIMIT / 2)), ...tasks.filter(t => t.kind === "people").slice(0, Math.floor(LIMIT / 2))] : tasks;
console.log(`todo: ${tasks.length}, this run: ${queue.length}, model ${MODEL}`);

const usage = { in: 0, out: 0 }; const cost = () => (usage.in * PRICE.in + usage.out * PRICE.out) / 1e6;
const BAD = /является|представляет собой|осуществля|стоит отметить|важно отметить|не только .{1,40} но и|кроме того|более того|delve|tapestry|testament/i;
let done = 0, fail = 0;
async function one(t) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await client.messages.create({ model: MODEL, max_tokens: 4000, system: SYS, messages: [{ role: "user", content: t.input }] });
      usage.in += r.usage.input_tokens; usage.out += r.usage.output_tokens;
      const j = parseJson(r.content.filter(b => b.type === "text").map(b => b.text).join(""));
      if (!j.ru || !j.en || j.ru.length < 400 || j.en.length < 400) throw new Error("too short");
      // light cleanup: em dash used as comma in EN, markdown leftovers
      j.en = j.en.replace(/\s—\s/g, ", ").replace(/\*\*/g, "");
      j.ru = j.ru.replace(/\*\*/g, "");
      if ((BAD.test(j.ru) || BAD.test(j.en)) && attempt < 2) throw new Error("slop");
      store[t.kind][t.slug] = { ru: j.ru.trim(), en: j.en.trim(), model: MODEL, at: new Date().toISOString().slice(0, 10) };
      if (++done % 10 === 0) { save(); console.log(`${done}/${queue.length}  $${cost().toFixed(2)}`); }
      return;
    } catch (e) { if (attempt === 2) { fail++; console.log("FAIL", t.kind, t.slug, e.message); } }
  }
}
let i = 0;
await Promise.all(Array.from({ length: CONC }, async () => {
  while (i < queue.length) { if (cost() > MAX_COST) { console.log("cost cap reached"); return; } await one(queue[i++]); }
}));
save();
console.log(`done ${done}, failed ${fail}, tokens in/out ${usage.in}/${usage.out}, cost $${cost().toFixed(2)}`);
