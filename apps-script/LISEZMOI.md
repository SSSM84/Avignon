# Installer Check-list SDS84 dans « WEB APP SSSM »

Le Raspberry Pi déploie automatiquement à chaque changement de `main` (voir `deploiement/RASPBERRY-PI.md` dans SSSM84/Backend).
À la main, les fichiers à coller dans l'éditeur Apps Script (script.google.com) sont :

1. **Code.gs**, **Comptes.gs**, **AccesTemporaires.gs**, **Pharmacie.gs** et **Bibliotheque.gs** : créer un fichier de script par fichier (menu `+` › **Script**, même nom sans `.gs`) et y coller le contenu du dépôt [SSSM84/Backend](https://github.com/SSSM84/Backend).
2. **Index** : menu `+` › **HTML**, nommer le fichier `Index` (sans `.html`), y coller tout `Index.html`.
3. Enregistrer, choisir la fonction **`installer`** dans la liste en haut, **Exécuter**, accepter les autorisations.
   Cela crée le classeur « Check-list SDS84 — données » et le dossier « Check-list SDS84 photos » dans le Drive
   du compte propriétaire du script. Relancer `installer` après la v0.4.0 (Drive) et après la v0.5.0 (envoi de mails).
   Le premier administrateur (Louis) est inscrit dans `Comptes.gs` (`ADMINS_DEFAUT`) ; d'autres adresses peuvent
   s'ajouter dans **Paramètres du projet › Propriétés du script**, propriété `ADMINS` (séparées par des virgules).
4. **Premier administrateur** : ouvrir l'appli, « Demander un accès » avec l'adresse administrateur. La demande est validée d'office et un
   mail arrive pour créer le mot de passe. Ensuite, les autres demandes arrivent par mail aux administrateurs, qui les valident
   dans l'appli (écran **Comptes**) ; une fois connecté, on le reste sur l'appareil (session d'un an, prolongée à chaque usage) ; la validation envoie à la personne un lien pour créer son mot de passe (valable 72 h).
   Médecins et infirmiers ont l'accès aux péremptions d'office, les conducteurs VLM/VLI non ; c'est réglable compte par compte.
   Les conducteurs VLM/VLI peuvent aussi se passer de compte : « Je suis conducteur VLM/VLI » sur l'écran de connexion, puis le médecin ou l'infirmier de garde valide leur accès (12 h, vérifications seulement) dans l'écran **Accès conducteurs**.
5. **Déployer** › Nouveau déploiement › type **Application web** :
   - Exécuter en tant que : **Moi** ;
   - Qui a accès : **Tout le monde** (nécessaire pour l'appli sur GitHub Pages ; c'est la connexion de l'appli qui protège les données).
6. Ouvrir l'URL `/exec` sur le téléphone. Dans **Réglages**, « Charger la démonstration » envoie les données fictives au serveur (facultatif).

À chaque mise à jour du code : recoller les fichiers `.gs` et `Index.html`, puis **Déployer › Gérer les déploiements › Modifier › Nouvelle version** (l'URL ne change pas).

`Index.html` est généré : ne pas le modifier à la main. Modifier les fichiers de `js/` et `css/`, puis `node apps-script/construire.mjs`.

## Limites de HtmlService

- La page s'ouvre dans un cadre servi par Google : **pas d'installation comme une appli ni de chargement sans réseau**.
  Une fois ouverte, la saisie continue sans réseau (file d'attente sur l'appareil), et part au retour du réseau.
- Pour retrouver l'appli installable et hors ligne : héberger le dossier de l'appli ailleurs (ex. GitHub Pages)
  et mettre l'URL `/exec` dans `URL_API` de `js/config.js`. Le même `Code.gs` sert dans les deux cas (`doPost`).
