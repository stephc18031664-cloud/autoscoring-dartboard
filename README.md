# Autoscoring Vocale — comptage des fléchettes à la voix

Application web (PWA) qui compte les points d'une partie de fléchettes en **annonçant ses
fléchettes à voix haute** : plus de caméra, plus de calibration, plus de photo de référence.
L'application répète ce qu'elle a compris, on confirme d'un mot, le tour est enregistré.

- **Site publié :** <https://stephc18031664-cloud.github.io/autoscoring-dartboard/>
- **Dépôt :** <https://github.com/stephc18031664-cloud/autoscoring-dartboard> (branche `principal`, branche par défaut et source GitHub Pages)
- **Coût :** zéro (GitHub Pages + code statique, aucun serveur, aucune clé d'API).
- **Public visé :** iPhone 13 / Safari iOS 16+, installation sur l'écran d'accueil.

> Les parties, les réglages et les noms des joueurs restent **sur l'appareil**, dans le
> `localStorage` du navigateur. L'application n'envoie aucune donnée. La **reconnaissance
> vocale** est celle du navigateur : sur iPhone, c'est Apple qui transcrit l'audio, ce qui
> demande une connexion Internet (voir « Limites connues »).

> La version caméra est conservée sur la branche `camera-version` du dépôt.

---

## 1. Ce que fait l'application

1. **Écoute** — après un appui unique (obligatoire : Safari exige un geste pour autoriser le
   micro), l'application écoute en continu à chaque tour, avec la reconnaissance vocale du
   navigateur (`webkitSpeechRecognition`, langue `fr-FR`).
2. **Compréhension** — on annonce les fléchettes dans l'ordre : « 20, 18, triple 12 ».
   Les mots français et anglais sont acceptés (voir le vocabulaire, section 5).
3. **Relecture** — dès que les 3 fléchettes sont comprises, l'application les répète :
   « Vous avez annoncé 20, 18 et triple 12. 74 points. C'est correct ? »
4. **Confirmation** — répondre « oui » (ou « correct », « ok », « exact »), ou appuyer sur
   **Valider le tour**. Répondre « non » efface le tour et redemande les fléchettes.
5. **Repli** — si la phrase n'est pas comprise deux fois de suite, la grille de saisie
   manuelle s'ouvre automatiquement. Les boutons **Ajouter**, **Corriger** et **Annuler**
   restent disponibles à tout moment.
6. **Joueurs** — 1 à 8 joueurs, noms, ordre de jeu, tour par tour. Le joueur courant est
   connu : **pas besoin de dire son nom**.
7. **Modes de jeu** — 501 (double-out par défaut), Cricket (classique, Cut-throat, No Score),
   Around the clock.
8. **Interface** — portrait et paysage, sans défilement horizontal, adaptée à l'iPhone 13.
9. **PWA** — `manifest.webmanifest` + icônes, ajout à l'écran d'accueil depuis Safari.

---

## 2. Vocabulaire compris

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

Exemple complet :

```
Joueur : « triple 20, 5 et double 18 »
App     : « Vous avez annoncé triple 20, 5 et double 18. 101 points. C'est correct ? »
Joueur : « oui »
App     : « Au tour de Joueur 2. J'écoute : annoncez vos fléchettes. »
```

---

## 3. Installation sur l'iPhone

1. Ouvrir <https://stephc18031664-cloud.github.io/autoscoring-dartboard/> dans **Safari**.
2. Bouton **Partager** → **Sur l'écran d'accueil** → **Ajouter**.
3. Lancer l'app depuis l'icône : elle s'ouvre en plein écran.
4. Démarrer une partie, puis appuyer une fois sur **Activer la voix** et accepter le micro.
   - Le micro exige **HTTPS** (c'est le cas sur GitHub Pages) et une **action de
     l'utilisateur** : c'est pour cela que l'écoute démarre sur un appui.
   - Ensuite, l'application relance l'écoute toute seule à chaque tour.
5. Parler à **30–50 cm** de l'iPhone, en direction du micro, sans couvrir le bas de l'appareil.

> Si, dans l'application installée, le micro ne démarre pas, ouvrir la page dans un onglet
> Safari classique : tout y fonctionne aussi.

---

## 4. Procédure de test

1. **Installer** l'app (section 3) et démarrer une partie de 501 à 2 joueurs.
2. Appuyer sur **Activer la voix**, autoriser le micro.
3. Annoncer « 20, 18, triple 12 ». Vérifier que les trois fléchettes apparaissent
   (`20`, `18`, `T12`) et que la relecture annonce **74 points**.
4. Répondre « oui ». Vérifier que le score du joueur passe de 501 à 427 et que le tour
   passe au joueur suivant, annoncé à voix haute.
5. Tester « non » : annoncer des fléchettes, dire « non », vérifier que le tour est effacé.
6. Tester le repli : enchaîner deux phrases incompréhensibles ; la grille de saisie
   manuelle doit s'ouvrir.
7. Tester **Redire**, **Annuler**, **Corriger**, **Ajouter**.
8. Passer l'iPhone en **paysage** : pas de défilement horizontal, boutons accessibles.
9. Utiliser le bouton **Valider le tour** à la place de la voix : il doit fonctionner aussi.

---

## 5. Règles des modes de jeu

Les règles ci-dessous sont celles implémentées (inchangées par rapport à la version caméra).
En cas d'ambiguïté, l'option la plus courante a été retenue.

### 5.1 501

- Chaque joueur part de **501** (valeur réglable : 301, 501, 701), retire les points de ses
  fléchettes.
- **Double-out obligatoire par défaut** (option pour le désactiver) : la dernière fléchette
  doit être un **double** ou le **bull central (50)**.
- **Dépassement** (score < 0) ou arrivée à **1** avec double-out → **tour annulé** : le score
  revient à sa valeur d'avant le tour.
- Le tour s'arrête dès qu'un joueur termine ou fait un dépassement.
- **Choix retenu :** arriver exactement à 0 sans double alors que le double-out est actif
  est un **dépassement** (tour annulé), conformément à la règle standard.

### 5.2 Cricket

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

Une fléchette annoncée « zéro », « raté », « manqué » ou « refus » vaut **0 point**. Elle
compte comme une fléchette lancée (elle consomme un lancer du tour).

---

## 6. Architecture

```
index.html                 interface (vues Accueil / Partie)
manifest.webmanifest       manifeste PWA
sw.js                      service worker (cache hors-ligne)
css/style.css              styles (portrait + paysage, safe-area iOS)
js/app.js                  orchestration, interface, état de la partie
js/voice-parse.js          analyse de la phrase dite (pur, testable)
js/voice-session.js        reconnaissance vocale + synthèse (navigateur)
js/scoring.js              fléchettes, libellés, totaux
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

**Aucune étape de build** : les fichiers sont servis tels quels par GitHub Pages.
Les modules sont des scripts classiques (pas de bundler) exposant un objet global
(`Scoring`, `VoiceParse`, `VoiceSession`, `Games`). Ils sont aussi exportables en CommonJS
pour les tests Node.

### Analyse vocale

`js/voice-parse.js` ne dépend d'aucune API du navigateur : il transforme un texte en
fléchettes, produit la phrase de relecture et reconnaît « oui » / « non ». C'est ce module
qui est couvert par les tests automatiques.

`js/voice-session.js` enveloppe `webkitSpeechRecognition` et `speechSynthesis` :
- démarrage uniquement après un geste (exigence Safari) ;
- relance automatique de l'écoute à chaque tour ;
- micro coupé pendant les annonces vocales (sinon l'app s'entend elle-même) ;
- messages lisibles pour les erreurs (`not-allowed`, `no-speech`, `network`, etc.).

---

## 7. Développement et tests

Servir le dossier avec n'importe quel serveur statique :

```bash
npx serve .
# ou
python -m http.server 8080
# ou, sans dépendance :
node tools/serve.js
```

Puis ouvrir `http://localhost:8080/`.

Tests :

- **Navigateur :** ouvrir `tests/scoring.test.html`.
- **Node :** `node tests/run-node.js` (aucune dépendance, 61 tests).

La reconnaissance vocale n'est **pas** nécessaire pour les tests : l'analyseur et les
moteurs de jeu sont indépendants du micro.

Régénérer les icônes (facultatif, une seule fois) :

```bash
node tools/make-icons.js
```

---

## 8. Limites connues

### Reconnaissance vocale

- **Connexion requise sur iPhone.** Safari envoie l'audio à Apple pour le transcrire. Sans
  réseau, la voix ne fonctionne pas : utiliser **Ajouter**.
- **Application installée :** le comportement du micro en PWA iOS peut varier selon les
  versions. Le bouton **Activer la voix** redémarre l'écoute ; si rien ne démarre, ouvrir la
  page dans Safari.
- La reconnaissance est **mono-locuteur** et sensible au bruit : un bar bruyant, une TV ou
  de la musique dégradent la compréhension. Parler distinctement, à 30–50 cm.
- Les mots sont interprétés **dans l'ordre annoncé** : c'est cet ordre qui est enregistré
  (une fléchette annoncée en dernier compte comme la dernière du tour, utile pour le
  double-out).
- L'écoute s'arrête pendant les annonces de l'application (relecture, joueur suivant), puis
  reprend automatiquement.
- Après **deux incompréhensions de suite**, la grille de saisie manuelle s'ouvre.
- Pas de nom à annoncer : l'application sait quel joueur est en cours.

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

- L'application fonctionne hors-ligne après le premier chargement (app shell en cache),
  **sauf la reconnaissance vocale** qui dépend du service d'Apple.
- Sur iOS, l'installation passe obligatoirement par **Partager → Sur l'écran d'accueil** ;
  il n'y a pas d'invite automatique.
- La mise à jour du service worker est immédiate (`skipWaiting`), mais Safari peut conserver
  l'ancienne version quelques instants : fermer puis rouvrir l'app en cas de doute.
- **Publication :** une seule branche, `principal`. Elle est à la fois la branche par défaut
  du dépôt et la source de GitHub Pages (`Deploy from a branch` → `principal` / `(root)`).
  Il suffit donc de pousser `principal` : le site se reconstruit tout seul, sans étape build.
