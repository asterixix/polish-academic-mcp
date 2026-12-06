import { ORIGIN } from "@/lib/site";

export function GET() {
  return new Response(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /account\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
}
