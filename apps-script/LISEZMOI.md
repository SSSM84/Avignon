# Installer Check-list SDS84 dans « WEB APP SSSM »

Deux fichiers à coller dans l'éditeur Apps Script (script.google.com) :

1. **Code.gs** : remplacer tout le contenu du fichier `Code.gs` par celui du dépôt [SSSM84/Backend](https://github.com/SSSM84/Backend).
2. **Index** : menu `+` › **HTML**, nommer le fichier `Index` (sans `.html`), y coller tout `Index.html`.
3. Enregistrer, choisir la fonction **`installer`** dans la liste en haut, **Exécuter**, accepter les autorisations.
   Cela crée le classeur « Check-list SDS84 — données » et le dossier « Check-list SDS84 photos » dans le Drive
   du compte propriétaire du script. Relancer `installer` après la v0.4.0 : Drive demande une nouvelle autorisation.
4. **Déployer** › Nouveau déploiement › type **Application web** :
   - Exécuter en tant que : **Moi** ;
   - Qui a accès : **Tous les utilisateurs disposant d'un compte Google** (ou « Tout le monde » si les agents n'ont pas de compte Google).
5. Ouvrir l'URL `/exec` sur le téléphone. Dans **Réglages**, « Charger la démonstration » envoie les données fictives au serveur (facultatif).

À chaque mise à jour du code : coller les deux fichiers, puis **Déployer › Gérer les déploiements › Modifier › Nouvelle version** (l'URL ne change pas).

`Index.html` est généré : ne pas le modifier à la main. Modifier les fichiers de `js/` et `css/`, puis `node apps-script/construire.mjs`.

## Limites de HtmlService

- La page s'ouvre dans un cadre servi par Google : **pas d'installation comme une appli ni de chargement sans réseau**.
  Une fois ouverte, la saisie continue sans réseau (file d'attente sur l'appareil), et part au retour du réseau.
- Pour retrouver l'appli installable et hors ligne : héberger le dossier de l'appli ailleurs (ex. GitHub Pages)
  et mettre l'URL `/exec` dans `URL_API` de `js/synchro.js`. Le même `Code.gs` sert dans les deux cas (`doPost`).
