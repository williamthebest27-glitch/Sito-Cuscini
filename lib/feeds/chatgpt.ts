/**
 * FEED PRODOTTI PER CHATGPT (OpenAI merchants / ChatGPT Shopping).
 *
 * Due sorgenti: il negozio WooCommerce online (buildChatGptFeedFromWooCommerce,
 * usata da `npm run feed:chatgpt`) e il catalogo del sito Next.js in questo
 * repository (buildChatGptFeed, per quando sarà online). Una riga per
 * variante (= uno SKU vendibile), con i campi obbligatori del formato:
 *
 *   item_id, title, description, url, brand, seller_name, image_url,
 *   availability, price, target_countries, store_country
 *
 * Formato ufficiale: https://developers.openai.com/commerce/specs/file-upload/products
 * Se OpenAI rinomina o aggiunge un campo obbligatorio, si cambia solo qui.
 *
 * Funzione pura: importa solo tipi, così la usano sia la rotta del sito
 * (/feed/chatgpt.jsonl) sia lo script di esportazione (npm run feed:chatgpt).
 */
import type { Product, Variant } from "../shop/types";

export interface ChatGptFeedRow {
  item_id: string;
  title: string;
  description: string;
  url: string;
  brand: string;
  seller_name: string;
  image_url: string;
  availability: "in_stock" | "out_of_stock" | "backorder";
  /** Importo e valuta ISO 4217, es. "31.89 EUR". */
  price: string;
  /** Codici paese ISO 3166-1 alpha-2 in maiuscolo, es. ["IT"]. */
  target_countries: string[];
  store_country: string;
  /* Facoltativi: si omettono se il valore non è noto. */
  /** Prezzo scontato, strettamente minore di `price`. */
  sale_price?: string;
  additional_image_urls?: string[];
  condition?: "new";
  seller_url?: string;
  review_count?: number;
  /** Media 0–5 con due decimali, es. "4.50". */
  star_rating?: string;
}

export interface ChatGptFeedOptions {
  /** URL pubblico del sito, senza "/" finale (es. https://www.tuodominio.it). */
  siteUrl: string;
  brand: string;
  /** Nome del venditore mostrato in ChatGPT (di norma = brand). */
  sellerName?: string;
  /** Paesi in cui vendi. Default ["IT"]. */
  targetCountries?: string[];
  /** Paese del negozio. Default "IT". */
  storeCountry?: string;
  /** Valuta dei prezzi del catalogo. Default "EUR". */
  currency?: string;
}

/** Un problema che farebbe scartare la riga da ChatGPT. */
export interface ChatGptFeedProblem {
  item_id: string;
  message: string;
}

export const TITLE_MAX = 150;
export const DESCRIPTION_MAX = 5000;

/**
 * Accorcia a `max` caratteri. Preferisce tagliare all'ultimo separatore di
 * sezione (" - ", " – ", ", ") così il titolo non finisce a metà frase; altrimenti
 * all'ultima parola intera.
 */
export function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max + 1);
  const section = Math.max(
    cut.lastIndexOf(" - "),
    cut.lastIndexOf(" – "),
    cut.lastIndexOf(" — "),
    cut.lastIndexOf(", "),
  );
  const end = section >= max * 0.5 ? section : cut.lastIndexOf(" ");
  const clipped = end > 0 ? cut.slice(0, end) : clean.slice(0, max);
  return clipped.replace(/[\s\-–—,;:|]+$/, "");
}

function absoluteUrl(siteUrl: string, pathOrUrl: string): string {
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  return `${siteUrl}${pathOrUrl.startsWith("/") ? "" : "/"}${pathOrUrl}`;
}

/** Etichette delle opzioni di una variante (es. "50 × 70 cm, Medio"). */
function variantLabel(product: Product, variant: Variant): string {
  return product.options
    .map((opt) => opt.values.find((v) => v.id === variant.options[opt.type])?.label)
    .filter(Boolean)
    .join(", ");
}

export function buildChatGptFeed(
  products: Product[],
  options: ChatGptFeedOptions,
): { rows: ChatGptFeedRow[]; problems: ChatGptFeedProblem[] } {
  const siteUrl = options.siteUrl.replace(/\/+$/, "");
  const currency = options.currency ?? "EUR";
  const targetCountries = options.targetCountries ?? ["IT"];
  const storeCountry = options.storeCountry ?? "IT";
  const sellerName = options.sellerName ?? options.brand;

  const rows: ChatGptFeedRow[] = [];
  const problems: ChatGptFeedProblem[] = [];

  for (const product of products) {
    const photo = product.images.find((img) => img.src)?.src;

    for (const variant of product.variants) {
      const label = product.variants.length > 1 ? variantLabel(product, variant) : "";
      const row: ChatGptFeedRow = {
        item_id: variant.sku,
        title: label
          ? `${clip(product.name, TITLE_MAX - label.length - 3)} - ${label}`
          : clip(product.name, TITLE_MAX),
        description: product.description.trim().slice(0, DESCRIPTION_MAX),
        url: `${siteUrl}/prodotti/${product.slug}`,
        brand: options.brand,
        seller_name: sellerName,
        image_url: photo ? absoluteUrl(siteUrl, photo) : "",
        availability: variant.stock > 0 ? "in_stock" : "out_of_stock",
        price: `${(variant.price / 100).toFixed(2)} ${currency}`,
        target_countries: targetCountries,
        store_country: storeCountry,
      };

      if (!row.image_url) {
        problems.push({
          item_id: row.item_id,
          message: `nessuna foto reale per "${product.id}": metti la foto in public/images/products/ e aggiungi photos: [...] al prodotto in lib/shop/data.ts`,
        });
      }
      rows.push(row);
    }
  }

  return { rows, problems };
}

/** Serializza in JSON Lines: un oggetto JSON per riga, UTF-8. */
export function toJsonl(rows: ChatGptFeedRow[]): string {
  return rows.map((row) => JSON.stringify(row)).join("\n") + "\n";
}

/* ------------------------------------------------------------------ *
 * Feed dal negozio WooCommerce (il sito online thedoubletwenty.it).
 *
 * Il feed deve descrivere le pagine prodotto reali, con lo stesso prezzo che
 * il cliente trova sul sito: per questo si costruisce dai prodotti WooCommerce
 * (Store API pubblica, /wp-json/wc/store/v1/products). Lo scaricamento è in
 * scripts/export-chatgpt-feed.mjs.
 * ------------------------------------------------------------------ */

/** Il sottoinsieme della risposta della Store API che serve al feed. */
export interface WooStoreProduct {
  id: number;
  name: string;
  sku: string;
  permalink: string;
  description: string;
  short_description: string;
  on_sale: boolean;
  is_in_stock: boolean;
  is_on_backorder: boolean;
  average_rating: string;
  review_count: number;
  prices: {
    regular_price: string;
    sale_price: string;
    currency_code: string;
    currency_minor_unit: number;
  };
  images: { src: string }[];
  brands?: { name: string }[];
}

export interface WooFeedOptions {
  /** Indirizzo del negozio, es. https://thedoubletwenty.it */
  storeUrl: string;
  /** Marca di riserva se il prodotto non ne ha una in WooCommerce. */
  brand: string;
  sellerName?: string;
  targetCountries?: string[];
  storeCountry?: string;
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“",
  hellip: "…", times: "×", deg: "°", euro: "€", egrave: "è", eacute: "é",
  agrave: "à", igrave: "ì", ograve: "ò", ugrave: "ù",
};

/** Decodifica le entità HTML (WooCommerce scrive "–" come "&#8211;"). */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : match;
    }
    return NAMED_ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** HTML della descrizione → testo semplice, una riga per paragrafo/punto elenco. */
export function htmlToText(html: string): string {
  const text = html
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div|h[1-6]|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

function money(minorUnits: string, minorDigits: number, currency: string): string {
  return `${(Number(minorUnits) / 10 ** minorDigits).toFixed(minorDigits)} ${currency}`;
}

const host = (url: string) => new URL(url).hostname.replace(/^www\./, "");

export function buildChatGptFeedFromWooCommerce(
  products: WooStoreProduct[],
  options: WooFeedOptions,
): { rows: ChatGptFeedRow[]; problems: ChatGptFeedProblem[]; skipped: WooStoreProduct[] } {
  const storeUrl = options.storeUrl.replace(/\/+$/, "");
  const storeHost = host(storeUrl);
  const rows: ChatGptFeedRow[] = [];
  const problems: ChatGptFeedProblem[] = [];
  const skipped: WooStoreProduct[] = [];
  const seen = new Set<string>();

  for (const p of products) {
    // Lo stesso WordPress serve anche altri negozi (es. nutrexlab.it): nel feed
    // vanno solo i prodotti le cui pagine stanno su questo dominio.
    if (host(p.permalink) !== storeHost) {
      skipped.push(p);
      continue;
    }

    let itemId = decodeEntities(p.sku ?? "").trim() || `wc-${p.id}`;
    if (seen.has(itemId)) itemId = `${itemId}-${p.id}`;
    seen.add(itemId);

    const { regular_price, sale_price, currency_code, currency_minor_unit } = p.prices;
    const regular = Number(regular_price);
    const sale = Number(sale_price);
    const description =
      htmlToText(p.description) || htmlToText(p.short_description);
    const images = p.images.map((img) => img.src).filter(Boolean);
    const reviews = Number(p.review_count) || 0;
    const rating = Number(p.average_rating) || 0;

    const row: ChatGptFeedRow = {
      item_id: itemId,
      title: clip(decodeEntities(p.name), TITLE_MAX),
      description: description.slice(0, DESCRIPTION_MAX),
      url: p.permalink,
      brand: p.brands?.[0]?.name ? decodeEntities(p.brands[0].name) : options.brand,
      seller_name: options.sellerName ?? options.brand,
      image_url: images[0] ?? "",
      availability: p.is_in_stock ? "in_stock" : p.is_on_backorder ? "backorder" : "out_of_stock",
      price: money(regular_price, currency_minor_unit, currency_code),
      target_countries: options.targetCountries ?? ["IT"],
      store_country: options.storeCountry ?? "IT",
      condition: "new",
      seller_url: `${storeUrl}/`,
    };
    if (p.on_sale && sale > 0 && sale < regular) {
      row.sale_price = money(sale_price, currency_minor_unit, currency_code);
    }
    if (images.length > 1) row.additional_image_urls = images.slice(1);
    if (reviews > 0 && rating > 0) {
      row.review_count = reviews;
      row.star_rating = rating.toFixed(2);
    }

    if (!row.image_url) problems.push({ item_id: itemId, message: "nessuna foto in WooCommerce" });
    if (!row.description) problems.push({ item_id: itemId, message: "nessuna descrizione in WooCommerce" });
    if (!(regular > 0)) problems.push({ item_id: itemId, message: "prezzo mancante o zero in WooCommerce" });
    rows.push(row);
  }

  return { rows, problems, skipped };
}
