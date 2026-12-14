/**
 * Esporta il feed prodotti per ChatGPT in un file da caricare con
 * "Esegui l'upload di un file con i dati dei prodotti".
 *
 *   npm run feed:chatgpt
 *
 * Crea feed-export/chatgpt-feed.jsonl e feed-export/chatgpt-feed.jsonl.gz
 * e stampa i problemi da risolvere prima del caricamento.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { PRODUCTS } from "../lib/shop/data.ts";
import { BRAND, SITE_URL } from "../lib/site.ts";
import { buildChatGptFeed, toJsonl } from "../lib/feeds/chatgpt.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outDir = join(root, "feed-export");

const { rows, problems } = buildChatGptFeed(PRODUCTS, { siteUrl: SITE_URL, brand: BRAND });

if (/\.example(\/|$)/.test(SITE_URL)) {
  problems.unshift({
    item_id: "*",
    message: `SITE_URL è ancora un segnaposto (${SITE_URL}): metti il dominio vero in lib/site.ts`,
  });
}

const jsonl = toJsonl(rows);
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "chatgpt-feed.jsonl"), jsonl);
writeFileSync(join(outDir, "chatgpt-feed.jsonl.gz"), gzipSync(jsonl));

console.log(`${rows.length} prodotti esportati in feed-export/chatgpt-feed.jsonl(.gz)`);
if (problems.length) {
  console.log(`\n${problems.length} problemi da risolvere prima di caricare il feed:`);
  for (const p of problems) console.log(`  - [${p.item_id}] ${p.message}`);
  process.exitCode = 1;
}
