// robots.txt and sitemap.xml for Google (vercel.json sends /robots.txt and /sitemap.xml here).
// The website address is read from the canonical line in index.html, so it is set in one place.
// While that still says YOUR-DOMAIN, the address the site was opened at is used instead.
import { readFileSync } from 'node:fs';

const PUBLIC_PAGES = ['/', '/privacy', '/terms']; // the pages Google should list

let fromIndex = null;
function siteUrl(req) {
  if (fromIndex === null) {
    try {
      const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
      fromIndex = html.match(/<link rel="canonical" href="(https?:\/\/[^"\/]+)\/?"/)?.[1] || '';
    } catch { fromIndex = ''; }
  }
  if (fromIndex && !/YOUR-DOMAIN/i.test(fromIndex)) return fromIndex;
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  return `https://${host}`;
}

export default function handler(req, res) {
  const site = siteUrl(req);
  const sitemap = String(req.query?.f || new URL(req.url, 'http://x').searchParams.get('f')) === 'sitemap';
  const body = sitemap
    ? `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
      PUBLIC_PAGES.map(p => `  <url><loc>${site}${p}</loc></url>`).join('\n') + '\n</urlset>\n'
    : `User-agent: *\nAllow: /\nDisallow: /api/\n\nSitemap: ${site}/sitemap.xml\n`;
  res.statusCode = 200;
  res.setHeader('Content-Type', sitemap ? 'application/xml; charset=utf-8' : 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=86400');
  res.end(body);
}
