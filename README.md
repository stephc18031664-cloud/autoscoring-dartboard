# Autoscoring — comptage des fléchettes (caméra ou voix)

Application web (PWA) qui compte les points d'une partie de fléchettes de deux façons, au
choix dans **Réglages → Saisie des fléchettes** :

- **mode caméra** : l'iPhone fixé au-dessus de la cible détecte les fléchettes posées
  (calibration 4 points, photo de référence, comparaison d'images) ;
- **mode voix** : on annonce ses fléchettes à voix haute, l'application les répète et on
  confirme d'un mot.

Les deux modes partagent les mêmes règles, le même tableau de score et les mêmes boutons
**Valider le tour**, **Corriger**, **Annuler** et **Ajouter**.

- **Site publié :** <https://stephc18031664-cloud.github.io/autoscoring-dartboard/>
- **Dépôt :** <https://github.com/stephc18031664-cloud/autoscoring-dartboard> (branche `principal`, branche par défaut et source GitHub Pages)
- **Coût :** zéro (GitHub Pages + code statique, aucun serveur, aucune clé d'API).
- **Public visé :** iPhone 13 / Safari iOS 16+, installation sur l'écran d'accueil.

> Toutes les données (calibration, photo de référence, réglages, parties) restent **sur
> l'appareil**, dans le `localStorage` du navigateur. Aucune image n'est envoyée sur un
> serveur. En mode voix, la transcription est celle du navigateur : sur iPhone, c'est Apple
> qui transcrit l'audio, ce qui demande une connexion Internet (voir « Limites connues »).

---

## 1. Ce que fait l'application

### Mode caméra

1. **Caméra** — flux arrière plein écran (`facingMode: "environment"`, `playsinline`),
   message clair en cas de refus de permission.
2. **Calibration** — l'utilisateur touche 4 points du double extérieur (haut, bas, gauche,
   droite). Une **homographie** redresse la vue : la cible devient un cercle parfait centré.
   La calibration est enregistrée dans `localStorage` et reste valable tant que l'iPhone ne
   bouge pas ; les boutons **Calibrer** et **Réinitialiser la calibration** permettent de la
   refaire à tout moment.
3. **Image de référence** — photo de la cible vide, prise après calibration. Elle sert de
   base de comparaison pour la détection.
4. **Détection** — comparaison pixel à pixel avec la référence (différence absolue,
   seuillage, nettoyage morphologique, composantes connexes). La pointe de chaque fléchette
   est le point de la zone détectée le plus proche du centre de la cible.
5. **Score** — conversion pixels → secteurs avec les rayons officiels de la cible.

### Mode voix

6. **Écoute** — après un appui unique (obligatoire : Safari exige un geste pour autoriser le
   micro), l'application écoute en continu à chaque tour, avec la reconnaissance vocale du
   navigateur (`webkitSpeechRecognition`, langue `fr-FR`).
7. **Compréhension** — on annonce les fléchettes dans l'ordre : « 20, 18, triple 12 ».
8. **Relecture** — dès que les 3 fléchettes sont comprises, l'application les répète :
   « Vous avez annoncé 20, 18 et triple 12. 74 points. C'est correct ? »
9. **Confirmation** — répondre « oui », ou appuyer sur **Valider le tour**. Répondre « non »
   efface le tour et redemande les fléchettes.
10. **Repli** — après deux incompréhensions de suite, la grille de saisie manuelle s'ouvre.

### Commun aux deux modes

11. **Correction manuelle** — chaque fléchette peut être modifiée ou supprimée ; on peut en
    ajouter une avec **Ajouter**.
12. **Joueurs** — 1 à 8 joueurs, noms, ordre de jeu, tour par tour. Le joueur courant est
    connu : **pas besoin de dire son nom**.
13. **Modes de jeu** — 501, Cricket (classique, Cut-throat, No Score), Around the clock.
14. **Interface** — portrait et paysage, sans défilement horizontal, adaptée à l'iPhone 13.
15. **PWA** — `manifest.webmanifest` + icônes, ajout à l'écran d'accueil depuis Safari.

---

## 2. Montage physique (mode caméra)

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
- La cible est une cible standard : double extérieur Ø 340 mm.
- Une fois calibré, **ne plus toucher l'iPhone**. Si on le déplace, il faut refaire
  calibration + photo de référence.

Le mode voix ne demande aucun montage : l'iPhone peut rester dans la main.

---

## 3. Installation sur l'iPhone

1. Ouvrir <https://stephc18031664-cloud.github.io/autoscoring-dartboard/> dans **Safari**
   (pas Chrome : sur iOS, seul Safari autorise l'ajout à l'écran d'accueil avec caméra).
2. Bouton **Partager** → **Sur l'écran d'accueil** → **Ajouter**.
3. Lancer l'app depuis l'icône : elle s'ouvre en plein écran.
4. Choisir le mode de saisie dans **Réglages → Saisie des fléchettes** (caméra ou voix).
5. En mode caméra, accepter l'accès à la **caméra** ; en mode voix, appuyer une fois sur
   **Activer la voix** et accepter le **micro**.

> La caméra et le micro exigent **HTTPS** (c'est le cas sur GitHub Pages) et une **action de
> l'utilisateur** : c'est pour cela que le flux démarre au clic sur « Démarrer la caméra » ou
> « Activer la voix ».

---

## 4. Procédure de test sur iPhone

### 4.1 Mode caméra

1. **Réglages → Saisie des fléchettes → Caméra**, puis revenir à l'accueil.
2. **Démarrer la caméra** → autoriser la caméra. Vérifier que l'image est nette et que la
   cible est entièrement visible.
3. **Calibrer** : suivre les 4 étapes (haut, bas, gauche, droite du double extérieur).
   Poser le doigt puis **glisser** : une loupe ×7 agrandit la zone sous le doigt pour
   ajuster le point au pixel près. Vérifier sur l'aperçu redressé que le cercle de la cible
   coïncide avec le gabarit affiché : la photo de la cible apparaît **sous** le gabarit cyan,
   et la vue brute en haut à gauche rappelle où les 4 points ont été pris. Sinon, **Recommencer**.
4. **Photo de référence** : retirer toutes les fléchettes, puis appuyer sur
   « Prendre la photo de référence ». Attendre la confirmation.
5. **Nouvelle partie** : choisir le mode, le nombre de joueurs et les noms.
6. **Lancer une fléchette**, puis appuyer sur **« Lancer détection »**.
   - La fléchette doit apparaître avec son score (ex. `T20`).
   - Sinon : ajuster la **sensibilité** dans les réglages, ou corriger à la main.
7. **Corriger** si besoin, puis **Valider le tour**.

### 4.2 Mode voix

1. **Réglages → Saisie des fléchettes → Voix**.
2. **Nouvelle partie**, puis **Activer la voix** (un seul appui) et autoriser le micro.
3. Annoncer les trois fléchettes : « 20, 18, triple 12 ».
4. Vérifier la relecture, répondre « oui » ou appuyer sur **Valider le tour**.
5. Tester « non » (le tour doit être effacé et redemandé), **Redire**, **Ajouter**,
   **Corriger**, **Annuler**, puis **Nouvelle partie**.

---

## 5. Vocabulaire compris (mode voix)

| On dit | Résultat |
|---|---|
| `20`, `18`, `5`… ou `vingt`, `dix-huit`… | simple : 20, 18, 5 points |
| `double 16`, `double seize` | double : 32 points |
| `triple 20`, `triple vingt` | triple : 60 points |
| `bull`, `bull's eye`, `cinquante` | bull central : 50 points |
| `demi-bull`, `demie-bulle`, `25` | petit bull : 25 points |
| `zéro`, `raté`, `manqué`, `refus`, `hors cible`, `à côté` | fléchette sans point : 0 |
| `oui`, `correct`, `ok`, `yes`, `exact` | confirmation du tour |
| `non`, `recommence`, `erreur` | efface le tour et redemande |

- Les nombres peuvent être dits en chiffres ou en mots. Les mots parasites (« j'ai marqué »,
  « et puis ») sont ignorés.
- **Limite connue :** « vingt et un » est entendu comme deux fléchettes (20 puis 1). Pour 21,
  dites « vingt-un » ou saisissez la fléchette avec « Ajouter ».
- Si une fléchette manque, l'application demande la suite : la dernière n'est **pas**
  comptée 0 d'office.

```
Joueur : « triple 20, 5 et double 18 »
App     : « Vous avez annoncé triple 20, 5 et double 18. 101 points. C'est correct ? »
Joueur : « oui »
App     : « Au tour de Joueur 2. J'écoute : annoncez vos fléchettes. »
```

---

## 6. Règles des modes de jeu

### 6.1 501

- Chaque joueur part de **501** (valeur réglable), retire les points de ses fléchettes.
- **Double-out obligatoire par défaut** (option pour le désactiver) : la dernière fléchette
  doit être un **double** ou le **bull central (50)**.
- **Dépassement** (score < 0) ou arrivée à **1** avec double-out → **tour annulé**.
- Le tour s'arrête dès qu'un joueur termine ou fait un dépassement.

### 6.2 Cricket (mode par défaut)

Numéros : **15, 16, 17, 18, 19, 20 et le bull**.

- Trois marques ferment un numéro : simple = 1, double = 2, triple = 3.
- Bull : petit bull (25) = 1 marque, bull central (50) = 2 marques.
- Un numéro fermé rapporte des points à chaque marque supplémentaire **tant qu'au moins un
  adversaire ne l'a pas fermé**.
- **Victoire :** tous les numéros fermés **et** score supérieur ou égal à tous les autres.

Variantes : **Cut-throat** (les points vont aux adversaires, le plus bas gagne) et
**No Score** (premier à tout fermer).

### 6.3 Around the clock

- Il faut atteindre **1, 2, 3, … 20 puis le bull**, dans l'ordre.
- N'importe quelle zone du numéro compte ; le bull final est accepté en petit ou grand bull.
- Un même tour peut faire avancer plusieurs fois.

### 6.4 Zones sans score

Une fléchette hors de la cible vaut **0 point** et consomme un lancer du tour.

---

## 7. Calibration et géométrie (mode caméra)

La cible est modélisée dans un repère **normalisé** :

- centre `(0, 0)`, rayon du **double extérieur** = `1` ;
- rayons officiels (mm) : double ext. 170, double int. 162, triple ext. 107, triple int. 99,
  petit bull 15,9, bull central 6,35 ;
- secteurs de 18°, le **20 en haut**, sens **horaire** :
  `20 1 18 4 13 6 10 15 2 17 3 19 7 16 8 11 14 9 12 5`.

Les 4 points touchés (haut, bas, gauche, droite du double extérieur) déterminent une
**homographie** (8 inconnues, 8 équations) qui redresse la vue en un carré de 640 × 640 px où
la cible est un cercle centré.

Trois réglages absorbent une calibration légèrement décalée : **échelle des rayons** (± 10 %),
**décalage du centre** en X et Y (± 40 px dans le repère 1000 × 1000) et **sensibilité de
détection** (seuil de différence, 10 à 80).

La taille de l'image est **relue à chaque capture**. Tourner l'iPhone (portrait ↔ paysage)
après le démarrage de la caméra ne fausse donc plus la calibration, et l'aperçu se recalcule
à chaque image.

---

## 8. Architecture

```
index.html                 interface (Accueil / Caméra / Partie)
manifest.webmanifest       manifeste PWA
sw.js                      service worker (cache hors-ligne)
css/style.css              styles (portrait + paysage, safe-area iOS)
js/app.js                  orchestration, interface, état de la partie
js/camera.js               accès caméra (getUserMedia)
js/calibration.js          homographie, redressement, sauvegarde
js/detection.js            différence d'images, composantes, pointes
js/opencv-worker.js        chargement d'OpenCV.js hors du thread principal
js/scoring.js              secteurs et conversion pixels → score
js/voice-parse.js          analyseur de phrase (français + anglais), pur et testable
js/voice-session.js        enveloppe webkitSpeechRecognition + synthèse vocale
js/games/501.js            moteur 501
js/games/cricket.js        moteur Cricket (+ Cut-throat, No Score)
js/games/aroundtheclock.js moteur Around the clock
tests/scoring.test.html    tests navigateur
tests/harness.js           mini-harnais de test (navigateur + Node)
tests/cases.js             cas de test partagés navigateur / Node
tests/run-node.js          exécution des tests sans navigateur
tools/make-icons.js        génération des icônes PNG (une fois, hors runtime)
tools/serve.js             petit serveur statique local (développement)
assets/icons/              icônes 180 / 192 / 512 px
```

**Aucune étape de build** : les fichiers sont servis tels quels par GitHub Pages. Les modules
sont des scripts classiques (pas de bundler) exposant un objet global (`Scoring`,
`Calibration`, `Detection`, `Camera`, `VoiceParse`, `VoiceSession`, `Games`). Ils sont aussi
exportables en CommonJS pour les tests Node.

Le mode de saisie est stocké dans les réglages (`inputMode`: `camera` ou `voice`). Il ne
change ni les règles ni l'état de la partie : seules les commandes de saisie changent.

### Bibliothèque de vision

**OpenCV.js** est chargé depuis un CDN officiel (`https://docs.opencv.org/4.x/opencv.js`),
**à la demande** et **dans un Web Worker** (~9 Mo). Si le CDN est indisponible, un pipeline
**JavaScript pur** équivalent prend le relais.

---

## 9. Développement et tests

```bash
npx serve .
# ou
python -m http.server 8080
# ou, sans dépendance :
node tools/serve.js
```

Puis ouvrir `http://localhost:8080/`.

Tests :

- **Node :** `node tests/run-node.js` (aucune dépendance) — **66 tests** : scoring, calibration,
  analyse vocale et moteurs de jeu.
- **Navigateur :** ouvrir `tests/scoring.test.html`.

Ni la caméra ni le micro ne sont nécessaires pour les tests.

---

## 10. Limites connues

### Détection (caméra)

- La détection compare chaque image à la **photo de référence** : elle est sensible aux
  **variations d'éclairage**, aux reflets et à une cible peu contrastée.
- Les **fléchettes fines et sombres**, les **pointes très courtes** ou les fléchettes
  **groupées** peuvent être fusionnées ou manquées. Sensibilité et correction manuelle
  servent de rattrapage.
- La détection renvoie les fléchettes **présentes dans l'image**, pas leur ordre d'arrivée.
- La précision dépend de la calibration : vérifier le gabarit avant de valider.
- L'image est analysée en **640 × 640** après redressement.
- Si la première image capturée est **noire** (caméra qui démarre), l'aperçu l'indique et
  réessaie automatiquement ; il suffit d'attendre ou de toucher **Recommencer**.

### Caméra et navigateur

- La caméra exige **HTTPS** et **Safari sur iOS**.
- Si la caméra ne répond pas, l'écran « Démarrage… » propose **Annuler** ; un watchdog coupe
  au bout de 25 s.

### Reconnaissance vocale

- **Connexion requise sur iPhone.** Safari envoie l'audio à Apple pour le transcrire.
- **Application installée :** le comportement du micro en PWA iOS peut varier selon les
  versions. Le bouton **Activer la voix** redémarre l'écoute ; si rien ne démarre, ouvrir la
  page dans Safari.
- La reconnaissance est **mono-locuteur** et sensible au bruit : parler distinctement, à
  30–50 cm.
- L'écoute s'arrête pendant les annonces de l'application, puis reprend automatiquement.
- Après **deux incompréhensions de suite**, la grille de saisie manuelle s'ouvre.

### Modes de jeu

- **501** : double-out activé par défaut, bull central accepté pour finir. Pas de double-in,
  pas de master-out, pas de manches multiples.
- **Cricket** : numéros 15 à 20 et bull. Variantes classique, **Cut-throat**, **No Score**.
- **Around the clock** : ordre 1 → 20 puis bull, toute zone compte.
- Une seule partie à la fois, conservée dans `localStorage` (reprise possible).
- L'annulation remonte jusqu'à **30 tours** en arrière.

### PWA

- L'application fonctionne hors-ligne après le premier chargement (app shell en cache).
- Sur iOS, l'installation passe par **Partager → Sur l'écran d'accueil**.
- La mise à jour du service worker est immédiate (`skipWaiting`) ; fermer puis rouvrir l'app
  en cas de doute.
- **Publication :** une seule branche, `principal`, source de GitHub Pages
  (`Deploy from a branch` → `principal` / `(root)`). Pousser `principal` suffit.
