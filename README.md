# TCAT — web app installable (gratuite)

Application pour le réseau de bus **TCAT** de Troyes : horaires, prochains passages, carte, itinéraires, perturbations, tarifs et favoris.
Elle s'ouvre dans Safari et s'installe sur l'écran d'accueil de l'iPhone (plein écran, icône TCAT), **sans App Store, sans TestFlight, sans rien payer**.

- **Hébergement gratuit** : GitHub Pages (dépôt public).
- **Données à jour automatiquement** : chaque nuit, GitHub télécharge le GTFS officiel TCAT (transport.data.gouv.fr), le convertit et republie le site. Si le téléchargement échoue, la version précédente reste en ligne.
- **Temps réel** : retards, positions des bus et perturbations sont lus en direct depuis les flux officiels GTFS-RT. S'ils ne répondent pas, l'app affiche « Temps réel indisponible » et les horaires **théoriques** — jamais de faux bus ni d'horaire inventé.
- **Hors-ligne** : la dernière version des horaires reste consultable sans réseau.

## Mettre l'app en ligne (≈ 10 minutes, une seule fois)

1. Créez un compte gratuit sur **https://github.com**.
2. En haut à droite : **+ > New repository**. Nom : `tcat` · cochez **Public** · **Create repository**.
3. Sur la page du dépôt : **uploading an existing file**, puis glissez **tout le contenu** du dossier `tcat-web` (y compris le dossier caché `.github` — sur Mac, affichez-le avec ⌘⇧. ; sinon créez le fichier `.github/workflows/deploy.yml` via **Add file > Create new file** et collez son contenu). **Commit changes**.
4. **Settings > Pages** : Source = **Deploy from a branch**, branche **gh-pages** / **(root)** (souvent réglé automatiquement).
5. Onglet **Actions** : ouvrez « Publier TCAT » > **Run workflow**. Après 1 à 2 minutes, la coche verte apparaît.
6. Votre lien : **https://VOTRE-PSEUDO.github.io/NOM-DU-DEPOT/** (respectez les majuscules : ici https://azmoweb.github.io/Tcat/) (affiché aussi dans Settings > Pages).

## L'installer sur iPhone (et la partager)

Envoyez le lien à vos testeurs. Sur iPhone : ouvrir le lien dans **Safari** > bouton **Partager** > **Sur l'écran d'accueil** > **Ajouter**.
Sur Android : Chrome > menu ⋮ > **Installer l'application**.

## Si le temps réel reste « indisponible »

Le navigateur peut refuser de lire les flux officiels directement (règle de sécurité CORS). Solution gratuite :
1. Compte gratuit sur **https://dash.cloudflare.com** > **Workers & Pages > Create > Worker**.
2. Remplacez le code par celui de `relay/worker.js` > **Deploy**. Notez l'adresse (ex. `https://tcat-relais.votrenom.workers.dev`).
3. Dans `site/js/config.js`, mettez : `realtimeProxy: 'https://tcat-relais.votrenom.workers.dev/?url=',` puis enregistrez (le site se republie seul).

## Contenu

```
site/                 Le site publié
  index.html, css/, js/   Interface (JavaScript sans framework)
  js/data.js          Horaires théoriques (GTFS converti)
  js/rt.js            Temps réel GTFS-RT (décodage dans le navigateur)
  js/planner.js       Calcul d'itinéraires (Connection Scan)
  js/map.js           Carte (Leaflet, fond Plan IGN)
  fares.json          Tarifs officiels relevés sur tcat.fr (à revérifier avant chaque diffusion)
  sw.js, manifest     Installation et hors-ligne
scripts/build_data.py Conversion du GTFS officiel en JSON
.github/workflows/    Mise à jour quotidienne + publication GitHub Pages
relay/worker.js       Relais temps réel facultatif
tests/                Générateur d'un GTFS fictif pour tester en local
```

Tester sur ordinateur : `python3 tests/make_test_gtfs.py /tmp/t.zip && mkdir -p site/data && python3 scripts/build_data.py /tmp/t.zip site/data/network.json && cd site && python3 -m http.server` puis http://localhost:8000 (données fictives « Test … » : supprimez `site/data` ensuite, le site en ligne utilise les vraies données).

## Sources et mentions

- Horaires, arrêts, tracés, temps réel : jeu « Réseau urbain TCAT », transport.data.gouv.fr — licence **ODbL** (mentions affichées dans l'app).
- Tarifs : https://tcat.fr/titres-et-tarifs/la-gamme-tarifaire/
- Adresses : Géoplateforme IGN (gratuite, sans clé). Carte : Plan IGN (Géoplateforme, gratuit, sans clé).
- Application **indépendante**, non éditée par TCAT ; le logo est une création originale. Pour une diffusion large sous le nom « TCAT », demandez l'accord de TCAT / Troyes Champagne Métropole.

## Limites de la version web

- Pas de notifications push (elles exigent un serveur).
- Sur iPhone, la carte et la géolocalisation fonctionnent dans Safari et une fois installée ; la position n'est utilisée que sur le téléphone.
