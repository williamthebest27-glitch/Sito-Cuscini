/**
 * FEED PRODOTTI PER CHATGPT (OpenAI merchants / ChatGPT Shopping).
 *
 * Trasforma il catalogo in righe del feed prodotti di ChatGPT, una riga per
 * variante (= uno SKU vendibile). Contiene solo i campi obbligatori del formato:
 *
 *   item_id, title, description, url, brand, seller_name, image_url,
 *   availability, price, target_countries, store_country
 *
 * Prima di caricare, confronta i nomi dei campi con il link "Visualizza il
 * formato del feed di prodotti" nella pagina di caricamento di ChatGPT: se
 * OpenAI rinomina o aggiunge un campo obbligatorio, si cambia solo qui.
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
  availability: "in_stock" | "out_of_stock";
  /** Importo e valuta ISO 4217, es. "31.89 EUR". */
  price: string;
  /** Codici paese ISO 3166-1 alpha-2 in maiuscolo, es. ["IT"]. */
  target_countries: string[];
  store_country: string;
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

const TITLE_MAX = 150;
const DESCRIPTION_MAX = 5000;

/**
 * Accorcia a `max` caratteri. Preferisce tagliare all'ultimo separatore di
 * sezione (" - ", " – ", ", ") così il titolo non finisce a metà frase; altrimenti
 * all'ultima parola intera.
 */
function clip(text: string, max: number): string {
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
