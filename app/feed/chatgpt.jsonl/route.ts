import { buildChatGptFeed, toJsonl } from "@/lib/feeds/chatgpt";
import { getRepository } from "@/lib/shop/repository";
import { BRAND, SITE_URL } from "@/lib/site";

/**
 * Feed prodotti per ChatGPT, servito su /feed/chatgpt.jsonl.
 * Da usare con "Usa un URL ospitato": ChatGPT lo rilegge da solo, quindi
 * prezzi e disponibilità restano allineati al catalogo senza ricaricare file.
 */
export const revalidate = 3600;

export async function GET() {
  const products = await getRepository().getAll();
  const { rows } = buildChatGptFeed(products, { siteUrl: SITE_URL, brand: BRAND });
  return new Response(toJsonl(rows), {
    headers: { "Content-Type": "application/jsonl; charset=utf-8" },
  });
}
