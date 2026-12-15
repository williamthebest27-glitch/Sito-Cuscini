/**
 * Esporta il feed prodotti per ChatGPT in un file da caricare con
 * "Esegui l'upload di un file con i dati dei prodotti".
 *
 *   npm run feed:chatgpt                 # dal negozio online (WooCommerce)
 *   npm run feed:chatgpt -- --catalogo   # dal catalogo del sito Next.js
 *
 * Il negozio è https://thedoubletwenty.it; per un altro indirizzo imposta
 * WC_STORE_URL. Crea feed-export/chatgpt-feed.jsonl.gz (JSONL compresso:
 * ChatGPT accetta .parquet, .jsonl.gz, .csv.gz, .tsv.gz, .csv, .tsv, .txt, ma
 * non .jsonl semplice) e stampa i problemi da risolvere prima del caricamento.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { PRODUCTS } from "../lib/shop/data.ts";
import { BRAND, SITE_URL } from "../lib/site.ts";
import {
  buildChatGptFeed,
  buildChatGptFeedFromWooCommerce,
  toJsonl,
} from "../lib/feeds/chatgpt.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outFile = join(root, "feed-export", "chatgpt-feed.jsonl.gz");
/** Limite di ChatGPT, anche dopo la decompressione. */
const MAX_BYTES = 20 * 1024 * 1024;
const fromCatalog = process.argv.includes("--catalogo");

async function fetchWooProducts(storeUrl) {
  const all = [];
  for (let page = 1; ; page++) {
    const url = `${storeUrl}/wp-json/wc/store/v1/products?per_page=100&page=${page}`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
    const batch = await res.json();
    all.push(...batch);
    const totalPages = Number(res.headers.get("x-wp-totalpages") ?? 1);
    if (page >= totalPages || batch.length === 0) return all;
  }
}

let result;
if (fromCatalog) {
  result = buildChatGptFeed(PRODUCTS, { siteUrl: SITE_URL, brand: BRAND });
} else {
  const storeUrl = (process.env.WC_STORE_URL || "https://thedoubletwenty.it").replace(/\/+$/, "");
  const products = await fetchWooProducts(storeUrl);
  result = buildChatGptFeedFromWooCommerce(products, { storeUrl, brand: BRAND });
  if (result.skipped.length) {
    console.log(
      `Esclusi ${result.skipped.length} prodotti con pagina su un altro dominio ` +
        `(${[...new Set(result.skipped.map((p) => new URL(p.permalink).hostname))].join(", ")}).`,
    );
  }
}

const { rows, problems } = result;
const jsonl = Buffer.from(toJsonl(rows), "utf8");
if (jsonl.length > MAX_BYTES) {
  problems.push({
    item_id: "*",
    message: `il feed decompresso pesa ${(jsonl.length / 1048576).toFixed(1)} MiB, oltre i 20 MiB ammessi: usa URL ospitato o SFTP`,
  });
}
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, gzipSync(jsonl));

console.log(`${rows.length} prodotti esportati in feed-export/chatgpt-feed.jsonl.gz`);
if (problems.length) {
  console.log(`\n${problems.length} problemi da risolvere prima di caricare il feed:`);
  for (const p of problems) console.log(`  - [${p.item_id}] ${p.message}`);
  process.exitCode = 1;
}
