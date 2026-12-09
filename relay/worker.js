// Relais facultatif (Cloudflare Workers, offre gratuite) si le navigateur bloque les flux temps réel (CORS).
// Il ne relaie QUE les trois flux officiels TCAT : aucun autre site n'est accessible par ce relais.
const ALLOWED = new Set([
  'https://proxy.transport.data.gouv.fr/resource/tcat-troyes-gtfs-rt-alerts',
  'https://proxy.transport.data.gouv.fr/resource/tcat-troyes-gtfs-rt-trip-update',
  'https://proxy.transport.data.gouv.fr/resource/tcat-troyes-gtfs-rt-vehicle-position',
]);
export default {
  async fetch(request) {
    const target = new URL(request.url).searchParams.get('url');
    if (!ALLOWED.has(target)) return new Response('Flux non autorisé', { status: 403 });
    const upstream = await fetch(target, { cf: { cacheTtl: 15 } });
    const headers = new Headers({ 'Content-Type': 'application/x-protobuf', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'max-age=15' });
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};
