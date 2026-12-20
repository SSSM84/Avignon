# Check-list SDS84 — version 0.4.0

PWA d'inventaire des vecteurs de la sous-direction santé du SDIS 84 (infirmiers, médecins, sapeurs-pompiers).
Reprend deux briques de MySMUR : l'**arbre récursif de contenants** et la **gestion des péremptions**.

## Lancer

Aucune installation : des fichiers statiques, JavaScript « vanilla » en modules ES, sans bundler (comme MySMUR).

```
python3 -m http.server 8000      # puis http://localhost:8000
npm test                          # tests du modèle (Node 18+)
```

Au premier lancement, des **données de démonstration fictives** sont chargées (CS Avignon, VLI et VL médecin).

## Architecture

| Fichier | Rôle | Origine MySMUR |
|---|---|---|
| `js/dates.js` | saisie (`0327` → 03/2027), affichage, jours restants, niveaux (périmé / proche / à saisir) | `analyserDate`, `joursRestants`, `etatPeremption`, rendus purs, calcul en jours UTC |
| `js/arbre.js` | table à plat `parent`/`ordre`, index parent → enfants, chemin, descendants, `bilan()` récursif, manquants, remontée après validation, alertes | `enfants`, `chemin`, `descendants`, `bilan`, `articleIncomplet`, `remonterApresValidation` |
| `js/stockage.js` | `localStorage`, file d'attente des saisies (`idSaisie`, `dateSaisie`), export / import JSON | principe de la file hors ligne |
| `js/app.js` | interface : accueil, `#inv=<id>`, liste à cocher, gestion, péremptions, historique, réglages | `valider`, `brouillon`, navigation par l'URL |
| `js/types.js` | inventaires types (tronc commun) et exemplaires : copie, répercussion à trois voies, adaptations locales conservées, « Revenir au type », types imbriqués | `instantane`, `personnalisations`, `copierDepuisModele`, `fusionnerArticles`, `repercuter`, `repercuterEnChaine` |
| `js/photos.js` | photos des contenants : réduction (1280 px, JPEG), IndexedDB, identifiant `local-…` jusqu'à l'envoi sur Drive | `Photos`, `prechargerPhotos` |
| `js/recadrage.js` | écran de recadrage et de redressement (quarts de tour, -45° à +45°, cadre toujours dans la photo) | `recadrerPhoto` |
| `js/bibliotheque.js` | bibliothèque de photos : dossier Drive « Photos » et ses sous-dossiers, aperçus (administrateurs) | `choisirDansBibliotheque` |
| `js/synchro.js` | envoi des photos, puis de la file d'attente, puis relecture du serveur Apps Script | `pousser`, `tirer` |
| `js/demo.js` | données fictives (sac ISP type, deux exemplaires dont un adapté à Carpentras) | — |
| `sw.js`, `manifest.webmanifest` | hors ligne et installation | même règle de cache |
| `tests/` | matrice de dates de l'annexe A, arbre à 4 niveaux, avancement, remontée, manquants, alertes | checklist de non-régression du document |

**Multi-centres** : une table `centres` (nom, seuil d'alerte, durée de validité d'une vérification) ; chaque vecteur (racine) porte `centre`. Tout ce qui est en dessous en hérite.

**Inventaires types** : un type (ex. « Sac ISP (type) ») est commun à tous les centres. Chaque sac réel en est un exemplaire. Quand on modifie le type puis « Répercuter », ce qui n'a pas été touché dans un exemplaire suit le type ; ce qui a été adapté localement (quantité, article en plus, poche retirée ou renommée) est conservé. Pas de question posée en cas de conflit : l'adaptation locale gagne toujours. « Revenir au type » efface les adaptations d'un contenant.

**Photos et gommettes** : chaque contenant peut avoir une photo. En mode « Modifier », on choisit un sous-contenant puis on touche la photo pour y poser sa gommette. La couleur de la gommette suit l'avancement, et un badge signale une péremption dépassée, proche ou à saisir. Une photo de type se répercute sur ses exemplaires comme le reste. Toute photo ajoutée (prise, choisie sur l'appareil ou dans la bibliothèque « Photos » du Drive) passe par l'écran de recadrage et de redressement.

**Pharmacie et réserves** : une racine de l'arbre marquée « lieu » (Nature : Pharmacie, réserve, local) apparaît à part sur l'accueil. L'écran Péremptions se filtre par vecteurs, pharmacie et réserves, ou contenants mobiles ; l'écran « Contenants mobiles » liste les sacs et ampouliers où qu'ils soient.

**Dotation pharmacie** (`js/pharmacie.js`, écran `#pharma`) : base des produits et des lots importée de PharmSap (*Traçabilité / Inventaire*). Un administrateur colle l'export (copie de la page web, tableau Excel ou fichier CSV/TSV) ; l'appli reconnaît les colonnes, regroupe les lots par produit (DCI, liste, stock mini/maxi, code PharmSap) et montre les lots périmés, bientôt périmés et les produits sous le stock mini. L'export peut se coller en plusieurs fois : « Compléter » ne remplace que les produits de l'extrait, « Tout remplacer » efface le lieu PharmSap d'abord ; les lignes sans date (ex. aimant de test) sont lues aussi (onglet « Pharmacie » du classeur, `Pharmacie.gs` du backend). Les comptes sans accès aux péremptions voient les produits et quantités, sans lot ni date. Les noms de produits sont proposés quand on nomme un article en mode Modifier. La base sert à créer les inventaires : « Créer un inventaire avec cette dotation » ajoute un article par produit (rangé par sous-famille, quantité = stock mini ou quantité valable, date = prochain lot valable) dans un nouveau vecteur ou un contenant existant. Aucune donnée réelle n'est dans ce dépôt (public).

**Accès aux péremptions** (différence avec MySMUR) : seuls les infirmiers, médecins et pharmaciens voient et saisissent les dates (qualité choisie à l'identification). Les autres font l'inventaire sans dates ni alertes. C'est un choix d'affichage, pas un contrôle d'accès : la qualité est déclarée sur l'appareil et le serveur envoie les dates à tous.

**Pas dans cette appli** : le suivi des numéros biomédicaux.

**Laissé de côté pour cette version** : QR / NFC, base des articles (catalogue), rôles et authentification, serveur.

**Ajouté par rapport à MySMUR** : index de l'arbre, contrôle des cycles au déplacement, validation calendaire des dates, vue transversale des péremptions regroupée par produit (commande pharmacie) avec remplacement direct, réglages par centre, durée de validité d'une vérification réglable.

## Hypothèses à confirmer

1. Une vérification vaut pour la journée (comme MySMUR) ; réglable par centre (ex. 7 jours pour un inventaire hebdomadaire).
2. Pas de serveur pour l'instant : tout reste sur l'appareil, les saisies attendent dans une file prête à être envoyée.
3. Tout le monde peut modifier la structure (bouton « Modifier ») ; seules les péremptions dépendent de la qualité.
4. Une seule date par article et par contenant (la plus proche), comme MySMUR.
