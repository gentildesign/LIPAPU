# Ultimate Simulator: World in Motion

Simulateur d'aviation civile en 3D, qui se joue directement dans le navigateur. On part de **Kinshasa**, reconstruite à partir de sa vraie carte, et on vole jusqu'à Brazzaville, Paris, Addis-Abeba, Kigali, Nairobi ou les autres villes du Congo.

*English: a browser-based civil aviation simulator centred on Kinshasa. The game is in French by default; choose English in Réglages > Jeu.*

- 13 avions civils, du Sessna 172 au Boeyng 747-400F, chacun avec un **cockpit interactif** ; le joueur peut les renommer
- 3 jets rapides sans arme, à débloquer pour le vol libre
- Kinshasa avec ses institutions, ses ronds-points et ses sauts-de-mouton, nommés quand on les survole ([le détail](docs/kinshasa/README.md))
- Vols courts par défaut : environ 2 minutes pour Brazzaville, une dizaine pour Paris ; durée réelle au choix dans les réglages
- 102 pays survolés, avec leur drapeau, et 1 331 villes visibles au sol, éclairées la nuit
- 13 aéroports réels dans 9 villes modélisées, et 4 régions imaginaires
- 15 missions de ligne, toutes ouvertes dès le départ, sans formation obligatoire
- Vol libre : départ, arrivée, avion, livrée, heure et météo au choix sur une carte du monde
- Radio du contrôle aérien avec des voix enregistrées, pilote automatique, carte de navigation
- Clavier, souris, écran tactile et manette, avec les symboles Xbox ou PlayStation selon la manette branchée ; sur téléphone, le jeu est toujours en paysage
- Aucun compte, aucune clé, aucun service payant, aucune publicité

**Jouer en ligne : https://ultimate-simulator.vercel.app**

![Un ATK 72 au-dessus de Lingwala, avec le fleuve Congo et Brazzaville au fond](docs/captures/vol.jpg)

![Le cockpit de l'ATK 72 au-dessus de Kinshasa](docs/captures/cockpit.jpg)

![Le menu, avec la tour de l'Échangeur de Limete](docs/captures/menu.jpg)

## Lancer le jeu

Il faut [Node.js](https://nodejs.org) 20 ou plus récent.

```powershell
npm install
```

```powershell
npm run dev
```

Puis ouvrir http://localhost:5173.

## Construire la version finale

```powershell
npm run build
```

Le dossier `dist/` contient alors le jeu complet. Les villes se chargent au fur et à mesure : une partie à Kinshasa ne télécharge pas Paris. Pour l'essayer sur l'ordinateur :

```powershell
npm run preview
```

Puis ouvrir http://localhost:4173. Le jeu ne s'ouvre pas en double-cliquant sur `index.html` : il lui faut un serveur, même local.

## Mettre en ligne sur Vercel

Tout est prêt dans `vercel.json` (compilation, cache, en-têtes de sécurité). Il faut un compte Vercel. La commande demande de se connecter, puis donne l'adresse du site :

```powershell
npx vercel --prod
```

Tout autre hébergeur de fichiers statiques convient aussi : il suffit d'y déposer le contenu de `dist/`. Il n'y a aucune variable d'environnement à remplir (voir `.env.example`).

## Commandes

Les lettres affichées dans le jeu suivent le clavier branché. Le tableau donne les touches d'un clavier QWERTY ; sur un clavier AZERTY, les touches sont **aux mêmes emplacements** (W devient Z, A devient Q, Q devient A, Z devient W). Tout se change dans Réglages.

| Piloter | Clavier | Manette |
|---|---|---|
| Piquer / cabrer | W / S | stick gauche |
| Incliner | A / D | stick gauche |
| Palonnier, roulette de nez | Q / E | LB / RB |
| Gaz plus / moins | Maj / Ctrl | RT / LT |
| Poussée de décollage | Tab | clic stick droit |
| Freins de roue | Espace | croix bas |
| Frein de parking | P | clic stick gauche |
| Train | G | X |
| Volets sortis / rentrés | F / V | A / B |
| Aérofreins | B | croix droite |
| Moteurs | I | View |
| Feux | L | |
| Niveau d'aide | Y | |

| Naviguer | Clavier | Manette |
|---|---|---|
| Pilote automatique | Z | croix gauche |
| Approche automatique | X | |
| Parler au contrôle aérien | T | croix haut |
| Panneau radio | K | |
| Carte de navigation | M | |
| Temps plus rapide / plus lent en croisière | . / , | |
| Passer directement à la descente | J | |

| Voir | Clavier | Manette |
|---|---|---|
| Caméra suivante | C | Y |
| Cockpit, extérieur, aile, train, cinéma, libre | 1 à 6 | |
| Masquer l'affichage | U | |
| Revenir à la piste | R | |
| Pause | Échap | Menu |

### Sur téléphone et tablette

Le jeu s'affiche toujours en paysage. Sur Android, le premier toucher passe en plein écran et bloque l'écran dans ce sens. Un iPhone n'autorise pas un site à bloquer la rotation : si le téléphone est tenu droit, c'est le jeu qui se tourne, et les doigts suivent. Pour jouer sans les barres du navigateur, ajouter le jeu à l'écran d'accueil (Partager, puis Sur l'écran d'accueil) et l'ouvrir par son icône.

| Où | Commandes |
|---|---|
| À gauche | manche |
| À droite | manette des gaz avec son pourcentage, volets, train, aérofreins, frein de roue au sol, postcombustion sur les jets rapides |
| En haut à droite | pilote automatique, caméra, plus de commandes, pause |
| En bas au centre | l'action attendue à ce moment du vol, seulement quand il y en a une |
| Rond en haut à gauche | toucher pour ouvrir la carte |

Dans le cockpit, presque tout se clique à la souris : voir [docs/cockpits](docs/cockpits/README.md).

## Trois profils de pilotage

- **Débutant** : l'avion se stabilise seul et refuse les attitudes dangereuses. Le copilote sort le train et les volets, et répond à la radio.
- **Réaliste** : stabilité naturelle, vous gérez la configuration.
- **Avancé** : aucune aide.

Le profil se change à tout moment, dans Réglages ou en vol. La sensibilité, la courbe de réponse et la zone morte des commandes se règlent séparément.

## Réglages graphiques

Au premier lancement, le jeu choisit un niveau selon l'appareil, puis s'ajuste en cours de partie si la fluidité baisse (« qualité adaptative », désactivable).

Images par seconde mesurées en 1920 × 1080 dans Chrome, sur un PC portable avec une carte RTX 5060, qualité adaptative coupée :

| Situation | Basse | Moyenne | Élevée | Ultra |
|---|---|---|---|---|
| Décollage de N'Djili | 127 | 109 | 90 | 91 |
| Vol au-dessus de Gombe | 129 | 112 | 93 | 85 |
| Vol au-dessus de Paris | 204 | 168 | 136 | 137 |
| Nuit de pluie à Ndolo | – | – | 90 | 77 |

Sur le même PC, un vol se charge en 7 à 16 secondes selon la ville.

Ces mesures datent d'avant l'ajout des maisons, des lieux et de la nouvelle circulation de Kinshasa : elles sont à refaire.

Les ordinateurs plus modestes et les téléphones utilisent la qualité Basse ou Moyenne, choisie selon la puce graphique. Ces machines n'ont pas été mesurées.

Sur un petit écran très fin, le jeu garantit un nombre minimal de points dessinés, pour que l'image reste nette ; la vue cockpit en demande davantage, à cause des petites écritures. En qualité Basse au-dessus de Gombe, les images gardées par la carte graphique sont passées de 494 à 349 Mo (dessins partagés, réduits de moitié et sans double en mémoire).

## Organisation du code

```
src/
  game/       enchaînement des écrans, session de vol, Terre et villes
  nav/        aéroports, routes, plan de vol, géographie
  atc/        contrôle aérien : dialogue, phraséologie, voix
  sim/        modèle de vol, pilote automatique
  physics/    Rapier, pas fixe de 1/120 s avec interpolation
  vehicles/   catalogue, livrées, modèles 3D et cockpits
  world/      villes, régions générées, routes, bâtiments, monuments, aéroports
  traffic/    circulation et piétons
  weather/    ciel, nuages, météo, heure
  engine/     rendu Babylon.js, matériaux, effets d'image
  camera/ input/ audio/ effects/
  missions/   les 15 missions
  save/ settings/
  ui/         menus, planification, tableau de bord, commandes tactiles (React)
  core/       types, traduction (fr.ts), outils
public/       cartes, textures et images servies telles quelles
tools/        préparation des données et tests
dev/          pages de contrôle des modèles, absentes de la version finale
docs/         sources et part de fiction
```

**Ajouter un texte** : l'écrire en anglais dans `T('…')`, puis donner sa traduction dans `src/core/fr.ts`. La commande `node tools/i18n-wrap.mjs` signale les textes oubliés.

## Tests

```powershell
npm run typecheck
```

```powershell
npm run build
```

```powershell
npm run test:smoke
```

Le dernier pilote la version finale dans Chrome, par les vrais boutons : il ouvre chaque section, lance la première mission, prépare un vol libre vers Kigali et décolle au clavier, met en pause, recharge la page, enchaîne plusieurs parties, et vérifie qu'aucun fichier ne manque et qu'aucun site extérieur n'est contacté. Avec Edge : `node tools/qa/smoke.mjs msedge`.

D'autres contrôles se trouvent dans `tools/qa/` et demandent que `npm run dev` tourne : `flight.mjs` mesure le décollage, la montée et les virages de chaque avion, `missions.mjs` joue les missions de parking à parking avec un pilote d'essai, `gamepad.mjs` simule une manette, `touch.mjs` l'écran tactile, `phone.mjs` vérifie le paysage et la place des commandes sur six tailles de téléphone, `resilience.mjs` la sauvegarde, la perte de la carte graphique, le son et une connexion instable (`save`, `context`, `audio`, `network`), `lang.mjs` la traduction, `city.mjs` photographie les villes, `ramp.mjs` les aéroports, `cams.mjs` toutes les caméras d'un avion, `perf.mjs` mesure la fluidité et `loads.mjs` le temps de chargement de chaque départ.

## Dépannage

- **Écran noir ou message WebGL** : activer l'accélération matérielle du navigateur et mettre à jour le pilote graphique. Le jeu a besoin de WebGL 2.
- **« Chargement interrompu »** : la connexion a coupé trop longtemps. Le jeu redemande de lui-même ce qui manque ; au bout de plusieurs essais, il propose de réessayer.
- **Pas de son** : les navigateurs l'autorisent seulement après un premier clic ou une première touche.
- **Radio sans voix** : les voix enregistrées se chargent au début du vol ; en attendant, ou pour un mot qui manque, le jeu prend la voix de l'appareil. Les sous-titres restent affichés dans tous les cas.
- **Manette non reconnue** : appuyer sur un de ses boutons pour la réveiller, le jeu étant au premier plan.
- **Sauvegarde** : elle reste dans le navigateur. La navigation privée ou l'effacement des données du site la supprime.

## Sources et part de fiction

Voir [docs/SOURCES.md](docs/SOURCES.md) : données, textures, polices, licences, et ce qui est réel, approché ou inventé.
