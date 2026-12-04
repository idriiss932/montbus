# Montauban en bus
Application web installable (PWA) basée sur les horaires ouverts du réseau TGM.

- `src/` : sources (template, moteur, service worker, icônes)
- `index.html`, `sw.js`, icônes, `manifest.webmanifest` : site généré, publié par GitHub Pages (Settings → Pages → branche `main`, dossier `/ (root)`)
- `python3 build.py` régénère le site (numéro de version automatique → les téléphones affichent « Nouvelle version disponible »)

## Licences
Code : MIT (`LICENSE`). Données, cartes et marques : voir `NOTICE.md`. Application non officielle, sans lien avec TGM.
