// Configuration de la web app TCAT. Aucune clé secrète : toutes les sources sont publiques.
export const CONFIG = {
  // Données préparées chaque nuit par GitHub Actions à partir du GTFS officiel.
  networkUrl: 'data/network.json',
  faresUrl: 'fares.json',
  // Copie des alertes officielles relevée par GitHub Actions (utilisée si le flux direct est bloqué).
  alertsRelayUrl: 'data/alerts.json',
  // Actualités officielles de tcat.fr (titres et liens), relevées par GitHub Actions.
  newsUrl: 'data/news.json',

  // Flux temps réel officiels (GTFS-RT, transport.data.gouv.fr).
  // Si le navigateur les bloque (CORS), renseignez `realtimeProxy` (voir README) ; sinon le temps réel est indiqué indisponible.
  realtime: {
    alerts: 'https://proxy.transport.data.gouv.fr/resource/tcat-troyes-gtfs-rt-alerts',
    tripUpdates: 'https://proxy.transport.data.gouv.fr/resource/tcat-troyes-gtfs-rt-trip-update',
    vehicles: 'https://proxy.transport.data.gouv.fr/resource/tcat-troyes-gtfs-rt-vehicle-position',
  },
  realtimeProxy: '', // ex. 'https://mon-relais.workers.dev/?url='
  refreshSeconds: 30,

  // Recherche d'adresses : API publique de géocodage de l'IGN (Géoplateforme, gratuite, sans clé).
  geocoder: 'https://data.geopf.fr/geocodage/search',

  // Fond de carte : Plan IGN (Géoplateforme, service public gratuit, sans clé).
  tiles: {
    url: 'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILECOL={x}&TILEROW={y}',
    attribution: '&copy; <a href="https://www.ign.fr/">IGN</a> Plan IGN',
    maxZoom: 19,
  },

  links: {
    official: 'https://www.tcat.fr',
    news: 'https://tcat.fr/actualites/',
    perturbations: 'https://services.tcat.fr/perturbations/',
    fares: 'https://tcat.fr/titres-et-tarifs/la-gamme-tarifaire/',
    traffic: 'https://tcat.fr/se-deplacer/le-reseau-tcat/infos-trafic/',
    contact: 'https://tcat.fr/contact/',
    dataset: 'https://transport.data.gouv.fr/datasets/donnees-tcat-troyes-champagne-metropole-1',
    odbl: 'https://opendatacommons.org/licenses/odbl/1.0/',
  },
  center: [48.2973, 4.0744],
  version: '1.1.0',
};
