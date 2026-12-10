/**
 * Visitor analytics note:
 * Unconditional third-party IP-geolocation scraping and fabricated base counters
 * are retired under PDPA data-minimization and Field Guide CP-06/ST-13.
 * Cookieless aggregate analytics are handled solely by Cloudflare Web Analytics.
 */

export async function trackVisitor() {
  return null;
}

export async function getVisitorCount() {
  return null;
}
