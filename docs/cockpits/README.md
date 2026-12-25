# Cockpits interactifs

Ce document décrit les cockpits interactifs du simulateur : ce qui est livré, comment ils sont construits, comment ils
parlent à la simulation, ce qui a été testé, les hypothèses retenues et les limites connues.

Tout est construit en code TypeScript (Babylon.js), sans fichier 3D ni image externe, comme le reste du jeu
(voir `docs/SOURCES.md`). Les noms d'avions sont ceux d'avions connus dont **une lettre est changée** ; aucun logo n'est
dessiné. Changer une lettre ne garantit pas l'absence de problème de marque : à vérifier avant une exploitation
commerciale.

## 1. Cockpits livrés

**Chaque avion a son cockpit interactif.** Il n'y a plus de cabine passagers ni de pilote visible : seules les commandes
bougent.

| Avion | Identifiant | Inspiration | Module | Adaptation |
|---|---|---|---|---|
| Sessna 172 | `trainer` | monomoteur école, planche « glass » | `light172/Moineau172.ts`, `lx1000.ts` | — |
| Beechkraft Baron | `twin` | bimoteur léger | même module | six manettes : gaz, hélices, mélange |
| Pilatos PC-12 | `utility` | monoturbine | `atr72/Lokele72.ts` | teinte et échelle propres |
| ATK 72 | `atr` | biturbopropulseur régional | `atr72/Lokele72.ts`, `displays.ts` | — |
| Embrair Praetor | `bizjet` | jet d'affaires | `airbus/SideStickLiner.ts` | style et échelle propres |
| Bonbardier CRJ900 | `regional` | jet régional | `n800/LikasiN800.ts` | style et échelle propres |
| Airbuz A320 | `narrow` | biréacteur à mini-manches | `airbus/SideStickLiner.ts`, `ecam.ts` | — |
| Boeyng 737-800 | `n800` | biréacteur à manches classiques | `n800/LikasiN800.ts`, `displays.ts` | — |
| Airbuz A330 | `wide` | long-courrier à mini-manches | `airbus/SideStickLiner.ts` | cabine plus large, troisième MCDU |
| Airbuz A350 | `x900` | long-courrier récent | `airbus/SideStickLiner.ts` | grands écrans |
| Boeyng 787-9 | `d9` | long-courrier récent | `n800/LikasiN800.ts` | grands écrans |
| Boeyng 777-300 | `t300` | gros-porteur | `n800/LikasiN800.ts` | style et échelle propres |
| Boeyng 747-400F | `cargo` | quadriréacteur cargo | `n800/LikasiN800.ts` | quatre manettes de poussée |
| Griben JAS 39, Raptar F-22, Grumnan X-29 | `falcon`, `raptor`, `viper` | jets rapides sans arme | `fighter/FighterPit.ts`, `hud.ts` | un poste différent chacun |

Les noms des fichiers et des classes (`Moineau172`, `Lokele72`, `LikasiN800`) datent d'avant le changement de nom : ils ne
sont jamais affichés.

Particularités à connaître (confiance FAIBLE) : sur le quadriréacteur, un interrupteur ou un levier de démarrage commande
les deux moteurs d'une même aile et les quatre manettes bougent ensemble ; sur le bimoteur léger, les manettes d'hélice
changent le régime, la consommation et la mise en drapeau affichés, et les deux manettes des gaz bougent ensemble.

## 2. Utilisation en jeu

- Vues du jeu : 1 cockpit, 2 poursuite, 3 aile, 4 train, 5 cinéma, 6 libre.
- Touche **1** (vue cockpit) : la première pression entre dans le cockpit, les suivantes passent d'une vue à l'autre
  (pilote, copilote, planche, PFD, auvent, pylône, panneau supérieur...). Le nom de la vue s'affiche.
- **Clic gauche** : interrupteur suivant, bouton enfoncé, sélecteur d'un cran à droite, levier d'un cran vers l'avant.
  **Clic droit** : l'inverse. Sur les boutons du FCU : gauche = pousser (géré), droit = tirer (sélecté).
- **Molette** sur un bouton rotatif : le tourner. Ailleurs, la molette zoome pour lire les instruments.
- **Glisser** un levier (manettes, volets, aérofreins) : le déplacer en continu.
- Le survol d'une commande affiche son nom et son état, en français (inscriptions du panneau en anglais
  aéronautique, comme sur un vrai avion).
- Les touches du jeu restent valables : un appui sur la touche du train bouge aussi le levier du cockpit, etc.

## 3. Architecture

```
src/vehicles/cockpits/
  core/types.ts        CockpitBus (COCKPIT_CONTROLS), Ctl (une commande), View, CockpitApi
  core/Cockpit.ts      classe de base : panneaux imprimés, atlas, commandes à pivot, voyants, écrans,
                       éclairage, vues, souris (clic, clic droit, glisser, molette)
  core/controls.ts     Deck : formes des commandes (interrupteurs, boutons-poussoirs, rotacteurs, leviers...)
  liner/Liner.ts       base des avions de ligne : coque intérieure, sièges, manches, palonniers, panneaux
  liner/efis.ts        PFD, ND, horloge, radios, en style « boeing », « airbus » ou « atr »
  liner/fms.ts         MCDU/CDU : pages, touches, plan de vol
  light172/            Sessna 172 et sa suite LX 1000
  atr72/               ATK 72
  n800/                Boeyng 737-800
  airbus/              Airbuz A320 et Airbuz A330 (SideStickLiner), écrans ECAM (ecam.ts)
  fighter/             Griben JAS 39, Raptar F-22, Grumnan X-29 (FighterPit), viseur tête haute et écrans (hud.ts)
  index.ts             registre : identifiant d'avion -> fabrique du cockpit
src/sim/systems/Systems.ts   systèmes de bord simplifiés (électricité, APU, prélèvements, carburant,
                             hydraulique, démarrage, feux, alarmes), par famille d'avion
```

### Panneaux et commandes

- Un `Panel` est un plan repéré (centre, axes u et v, largeur, hauteur). Les inscriptions, traits et vis sont
  peints dans un atlas partagé (albédo 2048² et émissif 1024²) : un panneau entier coûte un seul maillage.
- Chaque commande (`Ctl`) a un **identifiant unique** (`ovh.elec.bat1`, `fcu.alt`, `tl1`...), un libellé traduit,
  un point de sélection, des crans, une fonction `get()` qui lit l'état réel et une fonction `set()` qui agit.
- Les pièces mobiles répétées (interrupteurs, boutons, capuchons) sont des **instances** groupées par forme ; chaque
  instance a son propre **pivot** (matrice de repos + pose fonction de la valeur). Les leviers uniques sont des
  pièces à part, avec leur pivot.
- Les légendes lumineuses des boutons-poussoirs sont peintes dans un atlas dédié, redessiné seulement quand un état
  change.
- Les écrans sont des textures dynamiques redessinées à leur propre fréquence (10 à 30 Hz), et seulement quand le
  cockpit est visible.
- Règle suivie : aucune commande décorative. Chaque commande agit sur un système, un levier de la simulation ou un
  affichage. Quand la simulation ne permet pas une fonction, la commande dit pourquoi (message) au lieu de feindre.

### Éclairage réglable

Dans chaque cockpit : éclairage intégré des panneaux (inscriptions), projecteurs d'ambiance (flood), plafonnier
(dome), test des voyants, luminosité de chaque écran. Les lumières du cockpit n'éclairent que les maillages du cockpit.

## 4. API cockpit ↔ simulation

Le cockpit ne touche jamais directement au modèle de vol. Il passe par deux interfaces :

- **Lecture (FLIGHT_DATA)** : la télémétrie du jeu (`Telemetry`) et l'état des systèmes (`AircraftSystems`).
- **Écriture (COCKPIT_CONTROLS)** : l'objet `CockpitBus` que fournit la session de vol, par les mêmes chemins que les
  touches du clavier.

| Membre | Rôle |
|---|---|
| `sys` | systèmes de bord : interrupteurs (`sys.set('bat1', 1)`), tensions, APU, moteurs, alarmes |
| `press(action)` | une action du jeu, exactement comme sa touche |
| `knob(k, d)` | cible du pilote automatique, un cran à la fois |
| `throttle(v)` | manettes 0..1 (désengage l'automanette, comme sur l'avion) |
| `reheat(on)` | postcombustion allumée ou éteinte (avions qui en ont une), comme la touche du jeu |
| `flaps(i)`, `gear(down)`, `speedBrake(out)`, `parkingBrake(on)`, `trim(d)` | leviers |
| `ap.toggle`, `ap.bug`, `ap.lateral`, `ap.vertical`, `ap.approach`, `ap.disconnect`, `ap.autothrust`, `ap.managed` | pilote automatique et automanette |
| `route.direct(i)` | direct vers un point du plan de vol |
| `com.tuned()`, `com.tune(mhz)` | radio COM reliée aux contrôleurs du jeu |
| `sound(name)`, `say(text)` | retours sonores et messages courts |

### Modifications des systèmes existants

Toutes sont additives.

| Fichier | Changement | Pourquoi |
|---|---|---|
| `game/AircraftSession.ts` | crée les systèmes et le cockpit quand l'avion en a un ; fournit le bus ; volets refusés sans énergie ; frein automatique ; feux un par un | relier le cockpit à la simulation |
| `game/AircraftSession.ts` | `managed(k?)` accepte `'spd'` ou `'alt'` pour ne rendre gérée que la vitesse ou l'altitude | boutons poussés du FCU (sans argument : comportement d'avant, inchangé) |
| `game/Session.ts` | la touche de vue cockpit, pressée à nouveau, passe à la vue suivante | plusieurs places et vues d'instruments |
| `input/InputManager.ts` | une commande sous la souris prend le clic, le glisser et la molette | manipuler les commandes |
| `camera/CameraRig.ts` | lacet et champ de vision propres à chaque vue ; zoom à la molette | vues d'instruments |
| `sim/AircraftSim.ts` | `trim(d)` décale la trajectoire tenue | volants de compensation |
| `core/types.ts` | `lamps` facultatif dans la télémétrie | feux extérieurs un par un |
| `vehicles/models/*` | l'avion expose son cockpit interactif et la vue de chaque place | intégration au modèle |
| `game/AircraftSession.ts` | `reheat(on)` dans le bus | cran AB de la manette des chasseurs |
| `vehicles/models/fighter.ts` | cockpit interactif pour l'avion piloté (les avions garés gardent l'ancien) ; la formule de la verrière est mise en fonction (`canopyK`, même résultat) et donne sa largeur au cockpit ; feux extérieurs suivant les interrupteurs quand l'avion a ses systèmes ; cockpit masqué hors de la vue cockpit | intégration au modèle ; les interrupteurs de feux doivent agir |
| `sim/systems/Systems.ts` | le démarreur à turbine des chasseurs demande la barre continue sous tension (`dcV`), et non la seule tension de la batterie | batterie coupée, il tournait quand même ; les autres familles testaient déjà la barre |
| `vehicles/cockpits/core/Cockpit.ts` | option `hud` des écrans : le noir du dessin est transparent, la lumière s'ajoute au paysage | verre du viseur tête haute |

## 5. Détail par cockpit

Niveau de confiance des hypothèses : **ÉLEVÉ** (conforme au fonctionnement réel), **MOYEN** (simplifié mais fidèle
dans l'esprit), **FAIBLE** (choix pour la simulation, différent du réel).

### Airbuz A320 et Airbuz A330 (mini-manches)

Panneaux et commandes : planche à six écrans (PFD, ND, E/WD, SD), transfert PFD/ND, relief sur ND, horloge et
chronomètre, ISIS avec calage, indicateur de pression de freins, freinage automatique LO/MED/MAX, levier de train
avec voyants ; auvent avec FCU complet (vitesse/Mach, cap/route, altitude et pas de 100 ou 1000 ft, V/S ou FPA,
AP1, AP2, A/THR, LOC, APPR, EXPED), deux panneaux EFIS (calage STD/QNH, FD, LS, filtres de carte, mode et échelle,
VOR/ADF), alarmes générales, priorité des mini-manches ; panneau supérieur (ADIRS et alignement, feu moteurs et
APU avec cache et agents, hydraulique, carburant, électricité, conditionnement d'air et prélèvements, antigivrage,
feux extérieurs, APU, consignes passagers, éclairage intérieur) ; pylône (deux MCDU, trois sur l’A330, panneau
ECAM avec pages, CLR, RCL, ALL, EMER CANC, T.O CONFIG, manettes à crans REV/IDLE/CL/MCT/TOGA avec déconnexion
d'automanette, interrupteurs moteurs, sélecteur de mode, aérofreins, volets, frein de parking, volants de trim,
deux RMP, radar météo, éclairage du pylône) ; mini-manches avec déconnexion du pilote automatique et alternat.

Fonctions testées (clics réels dans le navigateur) :

- au sol : sélecteur IGN START, interrupteur moteur 1 puis 2 → démarrage automatique des deux moteurs par l'air de
  l'APU ; frein de parking ; manettes de 10 en 10 % ; inversion de poussée au sol ; aérofreins ARMED / RET / 1/2 /
  FULL ; volets 0 → 2 ; pages ECAM, test T.O CONFIG, CLR ; volant de trim ; centrale inertielle OFF → NAV
  (alignement) ; bouton feu moteur 1 (cache, bouton, agent) → moteur 1 coupé ; feux, consignes ; freinage
  automatique MAX ; transfert d'écrans ; relief ; filtres et modes EFIS ; calage ;
- en vol : AP1 → maintien du cap présent ; bouton de cap tourné puis tiré → HDG 243 ; bouton d'altitude tourné
  puis tiré → montée ouverte (FLCH) ; vitesse tirée et réglée ; V/S tiré et réglé → 3500 ft/min ; TRK-FPA → pente
  en degrés convertie en vitesse verticale ; vitesse poussée → gérée ; A/THR ; AP1 désengagé.

Hypothèses :

| Hypothèse | Confiance |
|---|---|
| Les boutons poussés rendent la vitesse ou l'altitude « gérées » : la vitesse et l'altitude du plan de vol du jeu | MOYEN |
| Le bouton feu sorti coupe l'interrupteur moteur (carburant) ; l'agent n'est utilisable qu'après | ÉLEVÉ |
| Aérofreins 1/2 et FULL : la simulation n'a qu'une position sortie, les deux crans font la même chose | FAIBLE |
| Automanette : manettes laissées au cran CL ; une seule poussée pour les deux moteurs (modèle de vol) | MOYEN |
| Alignement des centrales inertielles ramené à 60 secondes (environ 7 à 10 minutes en réalité) | FAIBLE |
| TRK affiche le cap : la télémétrie ne donne pas la dérive | FAIBLE |
| FPA converti en vitesse verticale par la vitesse vraie | MOYEN |
| EXPED : montée ou descente ouverte immédiate | FAIBLE |
| Page SD automatique : ENG par défaut (au lieu de DOOR / CRUISE), APU pendant son démarrage, WHEEL train sorti | MOYEN |
| RMP 2 : VHF 2 en simple veille, la simulation n'a qu'une radio COM utile | FAIBLE |
| Pas de trim de direction, de transpondeur ni de sortie du train par gravité : aucune fonction de la simulation derrière | — |
| Feu moteur : la simulation ne déclenche jamais de feu ; seul le test le montre | — |

### Boeyng 737-800 (manches classiques)

Panneaux : MCP (vitesse, cap, altitude, V/S, N1, LVL CHG, HDG SEL, VOR LOC, APP, CMD A/B, A/T), EFIS, six écrans,
panneau de démarrage (GRD/OFF/CONT/FLT), carburant, hydraulique, électricité, prélèvements, feux, pylône avec CDU,
manettes de poussée et leviers de démarrage IDLE/CUTOFF, poignées feu, radios VHF.

Fonctions testées : démarrage des deux moteurs (GRD + IDLE, air de l'APU) ; manettes par pas de 5 % ; aérofreins
armés ; volets ; frein de parking ; trim ; poignées feu tirées (moteur et APU coupés, redémarrage refusé) ; COM et
NAV1 ; en vol : CMD A, HDG SEL, altitude, V/S, LVL CHG et N1, A/T, déconnexion.

| Hypothèse | Confiance |
|---|---|
| L'automanette demande le pilote automatique engagé | FAIBLE |
| Une seule poussée pour les deux moteurs (modèle de vol) ; inversion simplifiée | MOYEN |
| Volets : 6 crans du levier ramenés aux 5 positions de la simulation | MOYEN |
| VOR LOC = mode approche de la simulation | FAIBLE |
| CMD B fait la même chose que CMD A | FAIBLE |
| Poignées feu : coupent le carburant dans la logique du cockpit seulement | MOYEN |
| Jauges moteurs synthétiques (N1, EGT, N2, débit) issues des systèmes simplifiés | MOYEN |

### Griben JAS 39, Raptar F-22, Grumnan X-29 (chasseurs de démonstration)

Le cockpit prend ses mesures sur l'avion extérieur : la largeur de la verrière à chaque hauteur et la coque à chaque
station. Rien ne dépasse de la verrière, l'auvent suit sa courbe, la cloison avant ferme le puits des jambes.

Panneaux et commandes :

- **Auvent** : viseur tête haute sur son projecteur (échelle d'assiette conforme au paysage, vecteur vitesse, cap,
  vitesse, altitude, Mach, G, incidence, vitesse verticale, hauteur radio, mode du pilote automatique, PC, train,
  alarmes « PULL UP » et décrochage) ; poste de commande avant avec clavier et écran (COM, HDG, ALT, A/P, BARO),
  luminosité du viseur ; alarmes générales rouge et orange.
- **Planche** : JAS 39, trois écrans de 14,5 cm ; X-29, deux écrans et anémomètre, horizon et altimètre à aiguilles
  (calage, appui : standard) ; F-22, un écran panoramique de 60 cm en deux fenêtres, onglets tactiles (pages, échelle,
  échange des fenêtres). Chaque écran a ses touches de page (HSI, ENG, FUEL, SYS, CHK), d'échelle et sa luminosité.
- **Panneau gauche avant** : levier de train et ses trois voyants, voyant de transit, volets à trois positions, frein
  de parking, test des voyants. **Panneau droit avant** : horizon de secours (JAS 39 et F-22) et voyants d'alarme
  (GEN, FUEL LOW, SEAT, CANOPY, JFS RUN, PARK BRK, SPD BRK, AP).
- **Console gauche** : manette des gaz à crans OFF (coupure carburant), IDLE, 20 à 80 %, MIL (plein sec), AB
  (postcombustion) ; deux manettes liées sur le F-22 ; démarreur à turbine, interrupteurs moteur et carburant sous
  cache, allumage, aérofrein, trim ; feux NAV, ANTI-COLL, STROBE, roulage/atterrissage.
- **Console droite** : batterie, génératrice, éclairage de planche et d'ambiance, verrière, sécurité du siège
  éjectable ; mini-manche du F-22 avec déconnexion du pilote automatique et alternat radio.
- **Manche central** (JAS 39, X-29) avec déconnexion du pilote automatique et alternat ; palonnier ; siège éjectable.

Vues : place pilote, viseur tête haute, planche, console gauche, console droite.

Fonctions testées (Griben JAS 39, Raptar F-22 et Grumnan X-29) : démarrage au démarreur à turbine puis manette sur IDLE
(régime 60 %), arrêt du démarreur, coupure par OFF ; crans de la manette jusqu'à MIL et AB, postcombustion allumée
puis éteinte en revenant à MIL, en vol et au sol ; les deux manettes du F-22 ensemble ; train verrouillé au sol (le
levier refuse et le dit), sorti puis rentré en vol ; volets ; aérofrein ; frein de parking ; feux extérieurs (lampes
de l'avion) ; verrière et sécurité du siège ; pages et échelles des écrans ; clavier avant : fréquence (message si
aucune station), pression en hPa, cap et altitude affichés au pilote automatique, A/P engagé sur le cap et l'altitude
actuels, virage vers le cap tapé, montée vers l'altitude tapée ; calage STD de l'altimètre à aiguilles.

| Hypothèse | Confiance |
|---|---|
| Les trois postes sont inventés (avions imaginaires) ; l'organisation suit les chasseurs modernes (HUD, UFC, écrans à touches, consoles latérales) | MOYEN |
| Viseur tête haute dessiné sur le verre, conforme depuis l'œil du pilote seulement (pas de collimation à l'infini) | MOYEN |
| Pilote automatique de la simulation (cap et altitude, montée à vitesse) commandé par le clavier avant | FAIBLE |
| Volets à trois positions ramenées aux crans de la simulation | MOYEN |
| Les manettes du F-22 bougent ensemble (une poussée dans le modèle de vol) | MOYEN |
| Le crochet d'appontage, les contre-mesures et tout armement sont absents : aucune fonction derrière, et ces avions n'en ont pas | — |
| Poignée d'éjection : géométrie seulement (aucune fonction de la simulation) | — |

### ATK 72 (biturbopropulseur) et Sessna 172

Livrés et testés dans les étapes précédentes (manettes de puissance et de condition, inversion, train verrouillé
au sol, pilote automatique, suite LX 1000 du Sessna avec PFD/MFD, disjoncteurs, sélecteur carburant, magnétos).
Le banc d'essai ci-dessous les reprend à chaque passage.

## 6. Banc d'essai

```bash
npm run dev
```

```bash
node tools/qa/cockpits.mjs trainer,twin,utility,atr,bizjet,regional,narrow,n800 chrome
```

Le banc ouvre chaque cockpit au parking et :

1. vérifie que chaque texte des cockpits a sa traduction, que les identifiants sont uniques et que chaque commande
   a un libellé ;
2. prend une image par vue et relève les appels de dessin, les maillages actifs, les triangles et les images/s ;
3. trouve, pour chaque commande, une vue où la souris l'atteint ;
4. clique chaque commande (gauche puis droit, pour la remettre en place) et note si elle a répondu (valeur,
   affichage ou message), ainsi que toute erreur.

Il écrit `tools/qa/out/cockpits/report.md` et les images à côté. Sans carte graphique (serveur), ajouter
`bundled` à la place de `chrome` : les images/s n'ont alors pas de sens, le reste oui.

Une commande « sans réponse visible » au parking n'est pas forcément inerte : un bouton de déconnexion du pilote
automatique ne fait rien quand il n'est pas engagé, un bouton d'agent extincteur refuse tant que le bouton feu n'est
pas sorti (il le dit alors par un message), etc. Les essais fonctionnels en vol sont décrits plus haut.

## 7. Performances

Chaque cockpit coûte peu d'appels de dessin, parce que les panneaux d'un même atlas forment un seul maillage, que
les commandes répétées sont des instances et que les écrans se redessinent à leur propre rythme. Le cockpit
entier est masqué hors des vues intérieures.

Relevés du banc (qualité basse, navigateur sans carte graphique : les images/s n'ont pas de sens ici, les comptes
oui). « Maillages du cockpit » : ceux du cockpit qui sont dessinés, de la vue la plus légère à la plus chargée.
« Appels de dessin » : la scène entière (aéroport, ville, avion), vue pilote. « Réponses » : commandes qui ont
répondu au clic, avion au parking et moteurs arrêtés (les autres attendent un état : pilote automatique engagé,
alarme active, bouton à maintenir...).

| Cockpit | Commandes | Vues | Maillages du cockpit | Appels de dessin (vue pilote) | Réponses au parking |
|---|---|---|---|---|---|
| Airbuz A320 | 160 | 9 | 53 à 95 | 804 | 132 sur 150 |
| Airbuz A330 | 161 | 9 | 53 à 95 | 777 | 131 sur 150 |
| Boeyng 737-800 | 160 | 8 | 59 à 111 | 860 | 126 sur 151 |
| ATK 72 | 116 | 7 | 53 à 88 | 784 | 95 sur 109 |
| Sessna 172 | 86 | 7 | 50 à 89 | 772 | 56 sur 68 |
| Griben JAS 39 | 59 | 5 | 29 à 46 | 641 | 52 sur 59 |
| Raptar F-22 | 38 | 5 | 27 à 39 | 638 | 31 sur 38 |
| Grumnan X-29 | 51 | 5 | 29 à 47 | 649 | 44 sur 51 |

Une commande compte une fois même si elle a plusieurs positions ; les claviers (MCDU, radios, clavier avant)
comptent pour une commande chacun. Les images/s se mesurent avec `chrome` sur une machine avec carte graphique.

## 8. Limites connues

- Le tableau du chapitre 7 date de la première version ; les cockpits ajoutés ensuite (Baron, PC-12, Praetor, CRJ900, A350,
  787-9, 777-300, 747-400F) sont vérifiés par le même banc mais n'y figurent pas.
- Le modèle de vol n'a qu'une poussée pour tous les moteurs : les deux manettes bougent ensemble.
- Une seule radio COM a un effet (les contrôleurs du jeu) ; les autres radios sont réglables et affichées.
- Les pannes ne sont pas simulées (feu moteur, perte hydraulique) : les systèmes réagissent aux interrupteurs du
  pilote, pas à des pannes aléatoires.
- Les chasseurs n'ont qu'une radio utile (les contrôleurs du jeu) : sans contrôleur dans la partie, le clavier avant
  le dit en réglant une fréquence.

## 9. Recommandation : grands mondes

Le jeu change de repère en passant d'une ville à l'autre (`game/Earth.ts`) : l'avion reste à moins d'une centaine de
kilomètres de l'origine du repère courant. À 100 km, un nombre flottant 32 bits (celui de la carte graphique) a un pas
d'environ 8 mm. C'est sans effet visible pour la ville, mais c'est de l'ordre des plus fins détails d'un cockpit
(traits des inscriptions, aiguilles), qui pourraient trembler légèrement loin du centre de la ville.

Recommandation (non appliquée, à valider) : essayer l'option de rendu « grand monde » de Babylon.js
(`useLargeWorldRendering` à la création du moteur), qui calcule l'affichage par rapport à la caméra. Elle touche tout
le rendu du jeu : à tester sur l'ensemble des vues et des performances avant de l'activer. Confiance : FAIBLE tant que
l'essai n'est pas fait.
