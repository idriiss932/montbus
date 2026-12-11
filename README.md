# Montauban en bus

Application web installable (PWA) : itinéraires, lignes et prochains passages du réseau TGM (Grand Montauban), à partir des horaires ouverts (GTFS). Fonctionne hors ligne une fois les horaires chargés.

## Structure

- `src/` — sources
  - `template.html`, `style.css` — interface (thème clair/sombre, animations GPU, `prefers-reduced-motion`)
  - `engine.js` — lecture GTFS + calcul d'itinéraires (Connection Scan, correspondances à pied), exécuté dans un Web Worker
  - `app/` — interface, un fichier par thème (`00-utilitaires` … `17-demarrage`), assemblés dans l'ordre du nom par `build.py` dans une seule portée : routage (`#itineraire`, `#lignes/<id>`, `#arrets/<clé>`), cartes, mise à jour
  - `sw.template.js` — service worker ; `assets/` — icônes et manifest ; `vendor/` — MapLibre GL (hébergé localement)
- `index.html`, `sw.js`, `vendor/`, icônes, `manifest.webmanifest` — **site généré**, publié par GitHub Pages (branche `main`, dossier racine)
- `tests/` — tests du moteur et test e2e

## Mettre à jour

1. Modifier les fichiers dans `src/`.
2. `python3 build.py` régénère le site. Le numéro de version dépend du contenu : les téléphones n'affichent « Nouvelle version disponible » que s'il y a vraiment un changement.
3. Commit + push sur `main`.

Les horaires TGM eux-mêmes se mettent à jour automatiquement dans l'appli (vérification au lancement, remplacement silencieux).

## Tests

```
node --test tests/engine.test.mjs          # moteur (jeu de données synthétique)
AXE_PATH=<axe.min.js> node tests/e2e.mjs <dossier-captures>   # parcours Playwright + accessibilité axe
```

Limites : horaires théoriques (pas de temps réel), transport à la demande exclu.

## Fonctions

Itinéraires (partir à / arriver avant, options : plus rapide, moins de correspondances, moins de marche, direct seulement), favoris de lieux (Maison, Travail…), arrêts favoris, partage d'un trajet par lien, suivi de trajet avec alertes, « autour de moi », lignes et horaires dans les deux sens, prochains passages, carte, thèmes clair / sombre / nuit auto et 5 couleurs, mode hors ligne. Raccourcis installables : `#go=home`, `#go=work`, `#lignes`, `#arrets`.

## Licences

Code : MIT (`LICENSE`). Données, cartes et marques : voir `NOTICE.md`. Application non officielle, sans lien avec TGM.
