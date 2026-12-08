# Autoscoring — comptage automatique de fléchettes

Application web (PWA) qui compte automatiquement les points d'une cible de fléchettes à
partir de la caméra d'un iPhone fixé au-dessus de la cible.

- **Site publié :** <https://stephc18031664-cloud.github.io/autoscoring-dartboard/>
- **Dépôt :** <https://github.com/stephc18031664-cloud/autoscoring-dartboard> (branche de travail `principal`, miroir de publication `main`)
- **Coût :** zéro (GitHub Pages + code statique, aucun serveur, aucune clé d'API).
- **Public visé :** iPhone 13 / Safari iOS 16+, installation sur l'écran d'accueil.

> Toutes les données (calibration, photo de référence, réglages) restent **sur l'appareil**,
> dans le `localStorage` du navigateur. Aucune image n'est envoyée sur un serveur.

---

## 1. Ce que fait l'application

1. **Caméra** — flux arrière plein écran (`facingMode: "environment"`, `playsinline`),
   message clair en cas de refus de permission.
2. **Calibration** — l'utilisateur touche 4 points du double extérieur (haut, bas, gauche,
   droite). Une **homographie** redresse la vue : la cible devient un cercle parfait centré.
   La calibration est enregistrée dans `localStorage` et reste valable tant que l'iPhone
   ne bouge pas. Un bouton permet de la réinitialiser ou de la refaire.
3. **Image de référence** — photo de la cible vide, prise après calibration. Elle sert de
   base de comparaison pour la détection.
4. **Détection** — comparaison pixel à pixel avec la référence (différence absolue,
   seuillage, nettoyage morphologique, composantes connexes). La pointe de chaque fléchette
   est le point de la zone détectée le plus proche du centre de la cible.
5. **Score** — conversion pixels → secteurs avec les rayons officiels de la cible.
6. **Correction manuelle** — chaque fléchette peut être modifiée ou supprimée ; on peut en
   ajouter une en touchant la cible redressée. Bouton « Annuler » pour le dernier lancer.
7. **Joueurs** — 1 à 8 joueurs, noms, ordre de jeu, tour par tour.
8. **Modes de jeu** — 501, Cricket (classique, Cut-throat, No Score), Around the clock.
9. **Interface** — portrait et paysage, sans défilement horizontal, adaptée à l'iPhone 13.
10. **PWA** — `manifest.webmanifest` + icônes, ajout à l'écran d'accueil depuis Safari.

---

## 2. Montage physique

```
        iPhone (paysage, fixé, stable)
              \\  ~10-15° vers le bas
               \\
        ┌───────\\────────┐
        │                 │   cible à ~70 cm
        │     ◎  cible    │   du centre de l'objectif
        │                 │
        └─────────────────┘
```

- iPhone **fixé solidement** (bras, trépied, support mural), objectif à **~70 cm** du centre
  de la cible, **en paysage**, légèrement incliné vers le bas (**10 à 15°**).
- Éclairage **constant** : la détection compare la scène à la photo de référence. Éviter les
  ombres mouvantes, le soleil direct qui varie, ou une lampe qui bouge.
- La cible est une cible standard : double extérieur Ø 340 mm, bull central, triple et double
  aux dimensions officielles.
- Une fois calibré, **ne plus toucher l'iPhone**. Si on le déplace, il faut refaire
  calibration + photo de référence.

---

## 3. Installation sur l'iPhone

1. Ouvrir <https://stephc18031664-cloud.github.io/autoscoring-dartboard/> dans **Safari**
   (pas Chrome : sur iOS, seul Safari autorise l'ajout à l'écran d'accueil avec caméra).
2. Bouton **Partager** → **Sur l'écran d'accueil** → **Ajouter**.
3. Lancer l'app depuis l'icône. Elle s'ouvre en plein écran.
4. Au premier lancement, accepter l'accès à la **caméra** quand Safari le demande.
   - La caméra exige **HTTPS** (c'est le cas sur GitHub Pages) et une **action de
     l'utilisateur** : c'est pour cela que le flux démarre au clic sur « Démarrer ».

> Si l'app est ouverte dans un onglet Safari classique, tout fonctionne aussi ; l'ajout à
> l'écran d'accueil sert surtout à avoir un affichage plein écran et un accès rapide.

---

## 4. Procédure de test sur iPhone

1. **Installer** l'app (section 3) et l'ouvrir.
2. **Démarrer** → autoriser la caméra. Vérifier que l'image est nette et que la cible est
   entièrement visible.
3. **Calibrer** : suivre les 4 étapes (haut, bas, gauche, droite du double extérieur).
   Vérifier sur l'aperçu redressé que le cercle de la cible coïncide avec le gabarit affiché.
   Si ce n'est pas le cas, refaire la calibration (bouton « Recommencer »).
4. **Photo de référence** : retirer toutes les fléchettes, puis appuyer sur
   « Prendre la photo de référence ». Attendre la confirmation.
5. **Nouvelle partie** : choisir le mode, le nombre de joueurs et les noms.
6. **Lancer une fléchette**, puis appuyer sur **« Lancer détection »**.
   - La fléchette doit apparaître avec son score (ex. `T20`).
   - Sinon : ajuster la **sensibilité** dans les réglages, ou corriger à la main.
7. **Corriger** si besoin : toucher une fléchette du tour pour la modifier ou la supprimer,
   toucher une case vide pour en ajouter une, ou toucher la cible redressée avec « Ajouter »
   pour placer une fléchette manuellement.
8. **Valider le tour**. Vérifier que le score du joueur évolue correctement.
9. Tester **Annuler** (dernier lancer), **Nouvelle partie**, puis passer l'iPhone en
   **paysage** et vérifier qu'il n'y a pas de défilement horizontal.

---

## 5. Modes de jeu et règles retenues

Les règles ci-dessous sont celles implémentées. En cas d'ambiguïté, l'option la plus
courante a été retenue ; elle est signalée quand elle mérite de l'être.

### 5.1 501

- Chaque joueur part de **501** (valeur réglable), retire les points de ses fléchettes.
- **Double-out obligatoire par défaut** (option pour le désactiver) : la dernière fléchette
  doit être un **double** ou le **bull central (50)**.
- **Dépassement** (score < 0) ou arrivée à **1** avec double-out → **tour annulé** : le score
  revient à sa valeur d'avant le tour.
- Le tour s'arrête dès qu'un joueur termine ou fait un dépassement.
- **Choix retenu :** arriver exactement à 0 sans double alors que le double-out est actif
  est un **dépassement** (tour annulé), conformément à la règle standard.

### 5.2 Cricket (mode par défaut)

Numéros : **15, 16, 17, 18, 19, 20 et le bull**.

- Trois marques ferment un numéro : simple = 1, double = 2, triple = 3.
- Bull : petit bull (25) = 1 marque, bull central (50) = 2 marques.
- Un numéro fermé (3 marques) rapporte des points à chaque marque supplémentaire **tant
  qu'au moins un adversaire ne l'a pas fermé**. Valeur d'une marque : le numéro
  (25 points pour le bull).
- **Victoire :** avoir fermé tous les numéros **et** avoir un score supérieur ou égal à
  celui de tous les adversaires.

#### Variantes

- **Cut-throat** : les points des marques supplémentaires vont **aux adversaires qui n'ont
  pas fermé** le numéro. Le **score le plus bas gagne**. Victoire : tous les numéros fermés
  et score inférieur ou égal à celui de tous les adversaires.
- **No Score** : aucun point n'est marqué. Le premier joueur à fermer tous les numéros
  gagne.

### 5.3 Around the clock

- Il faut atteindre **1, 2, 3, … 20 puis le bull**, dans l'ordre.
- **Choix retenu :** n'importe quelle zone du numéro compte (simple, double ou triple).
  Pour le bull, le petit bull (25) **et** le bull central (50) comptent.
- Un même tour peut faire avancer plusieurs fois (si la 1re fléchette touche 1 et la 2e
  touche 2, le joueur avance de deux cases).
- Le premier joueur à toucher le bull gagne.

### 5.4 Zones sans score

Une fléchette hors de la cible (ou hors du double extérieur) vaut **0 point**. Elle compte
comme une fléchette lancée (elle consomme un lancer du tour).

---

## 6. Calibration et géométrie

La cible est modélisée dans un repère **normalisé** :

- centre `(0, 0)`, rayon du **double extérieur** = `1` ;
- rayons officiels (mm) : double ext. 170, double int. 162, triple ext. 107,
  triple int. 99, petit bull 15,9, bull central 6,35 ;
- secteurs de 18°, le **20 en haut**, sens **horaire** :
  `20 1 18 4 13 6 10 15 2 17 3 19 7 16 8 11 14 9 12 5`.

La calibration demande 4 points : **haut, bas, gauche, droite** du double extérieur.
Ces 4 points sont les images de 4 points connus de la cible ; ils déterminent une
**homographie** unique (8 inconnues, 8 équations) qui redresse la vue. La vue redressée est
un carré de 640 × 640 px (rendu) dans lequel la cible est un cercle centré.

Trois réglages permettent d'absorber une calibration légèrement décalée :

- **échelle des rayons** (± 10 %) ;
- **décalage du centre** en X et Y (± 40 px dans le repère 1000 × 1000) ;
- **sensibilité de détection** (seuil de différence, 10 à 80).

Les valeurs par défaut sont dans `js/scoring.js` (`RATIOS`) et `js/app.js` (`DEFAULT_SETTINGS`).

---

## 7. Architecture

```
index.html                 interface (vues Accueil / Caméra / Partie)
manifest.webmanifest       manifeste PWA
sw.js                      service worker (cache hors-ligne)
css/style.css              styles (portrait + paysage, safe-area iOS)
js/app.js                  orchestration, interface, état de la partie
js/camera.js               accès caméra (getUserMedia)
js/calibration.js          homographie, redressement, sauvegarde
js/detection.js            différence d'images, composantes, pointes
js/opencv-worker.js        chargement d'OpenCV.js hors du thread principal
js/scoring.js              secteurs et conversion pixels → score
js/games/501.js            moteur 501
js/games/cricket.js        moteur Cricket (+ Cut-throat, No Score)
js/games/aroundtheclock.js moteur Around the clock
tests/scoring.test.html    tests navigateur (scoring + moteurs de jeu)
tests/harness.js           mini-harnais de test (navigateur + Node)
tests/cases.js             cas de test partagés navigateur / Node
tests/run-node.js          exécution des tests sans navigateur
tools/make-icons.js        génération des icônes PNG (une fois, hors runtime)
tools/serve.js             petit serveur statique local (développement)
assets/icons/              icônes 180 / 192 / 512 px
```

**Aucune étape de build** : les fichiers sont servis tels quels par GitHub Pages.
Les modules sont des scripts classiques (pas de bundler) exposant un objet global
(`Scoring`, `Calibration`, `Detection`, `Games`). Ils sont aussi exportables en CommonJS
pour les tests Node.

### Bibliothèque de vision

**OpenCV.js** est chargé depuis un CDN officiel :

```
https://docs.opencv.org/4.x/opencv.js
```

Il est chargé **à la demande** (au premier lancement d'une partie) et **dans un Web Worker**,
car il pèse environ 9 Mo : le thread principal n'est jamais bloqué, l'interface reste fluide.
L'application ne dépend pas de son chargement : si OpenCV.js est disponible, il est utilisé
pour les opérations morphologiques et l'étiquetage des composantes ; sinon, un pipeline
**JavaScript pur** équivalent prend le relais. Ce choix garantit que l'app reste utilisable
même si le CDN est lent ou indisponible sur le réseau local. Voir la section « Limites connues ».

---

## 8. Développement et tests

Servir le dossier avec n'importe quel serveur statique :

```bash
npx serve .
# ou
python -m http.server 8080
```

Puis ouvrir `http://localhost:8080/`.

Tests :

- **Navigateur :** ouvrir `tests/scoring.test.html` (ou en ligne
  `…/tests/scoring.test.html`). La page exécute les cas et affiche le résultat.
- **Node :** `node tests/run-node.js` (aucune dépendance).

La caméra n'est **pas** nécessaire pour les tests : `scoring.js` et les moteurs de jeu sont
indépendants de la caméra.

Régénérer les icônes (facultatif, une seule fois) :

```bash
node tools/make-icons.js
```

---

## 9. Limites connues

### Détection

- La détection compare chaque image à la **photo de référence**. Elle est sensible aux
  **variations d'éclairage** (soleil, lampe qui bouge, ombres), aux reflets et à une cible
  peu contrastée. En cas de doute, refaire la référence dans les mêmes conditions de lumière.
- Les **fléchettes fines et sombres** sur un fond sombre, les **pointes très courtes** ou les
  fléchettes **groupées** (zones qui se touchent) peuvent être fusionnées ou manquées.
  Le réglage de **sensibilité** et la correction manuelle servent de rattrapage.
- La détection renvoie les fléchettes **présentes dans l'image**, pas leur ordre d'arrivée.
  Les trois fléchettes d'un tour sont donc traitées ensemble ; l'ordre affiché suit la
  distance au centre.
- La précision dépend de la calibration : un double extérieur mal pointé fausse tous les
  rayons. Vérifier le gabarit sur l'aperçu redressé avant de valider.
- Il faut **retirer les fléchettes** avant de reprendre une nouvelle photo de référence.
- L'image est analysée en **640 × 640** après redressement : sur une cible vue de loin, un
  secteur peut faire seulement quelques pixels de large.

### Caméra et navigateur

- La caméra exige **HTTPS** et **Safari sur iOS**. Un onglet HTTP local ne permet pas
  `getUserMedia` (l'app affiche alors un message explicite).
- L'application a été **développée et testée en navigateur de bureau** (interface, scoring,
  moteurs de jeu, tests automatiques). La détection réelle **n'a pas pu être validée sur un
  iPhone physique** dans cet environnement : la procédure de la section 4 reste à dérouler.
- Si la caméra ne répond pas (fenêtre d'autorisation ignorée), l'écran « Démarrage… » propose
  un bouton **Annuler** ; un watchdog coupe de toute façon au bout de 25 s.
- Le script **OpenCV.js** (~9 Mo) est téléchargé depuis le CDN officiel au premier lancement
  d'une partie. Sans réseau, le pipeline JavaScript pur est utilisé. Le CDN n'est pas mis en
  cache par le service worker (seule l'application l'est).
- Le rendu est optimisé pour l'**iPhone 13** (390 × 844 et 844 × 390). D'autres tailles
  d'écran restent utilisables, mais n'ont pas été testées une par une.

### Modes de jeu

- **501** : double-out activé par défaut, bull central accepté pour finir. Pas de double-in,
  pas de master-out, pas de manches multiples.
- **Cricket** : numéros 15 à 20 et bull, trois marques pour fermer. Variantes classique,
  **Cut-throat** et **No Score**. Pas de « wild » ni de variante « no bull ».
- **Around the clock** : ordre 1 → 20 puis bull. Toute zone (simple, double, triple) fait
  avancer ; le bull final est accepté en petit ou grand bull.
- Une seule partie à la fois ; l'état est conservé dans `localStorage` (reprise possible
  après fermeture), mais il n'y a **ni compte joueur, ni historique, ni synchronisation**
  entre appareils. Aucune donnée n'est envoyée sur le réseau.
- L'annulation remonte jusqu'à **30 tours** en arrière, plus la fléchette en cours.

### PWA

- L'application fonctionne hors-ligne après le premier chargement (app shell en cache).
- Sur iOS, l'installation passe obligatoirement par **Partager → Sur l'écran d'accueil** ;
  il n'y a pas d'invite automatique.
- La mise à jour du service worker est immédiate (`skipWaiting`), mais Safari peut conserver
  l'ancienne version quelques instants : fermer puis rouvrir l'app en cas de doute.
- Le dépôt contient deux branches identiques : `principal` (branche de travail) et `main`
  (source actuelle de GitHub Pages). Le jeton de publication n'a pas les droits
  d'administration : pour basculer la branche par défaut et la source Pages sur `principal`,
  utiliser **Settings → General → Default branch**, puis **Settings → Pages**.
