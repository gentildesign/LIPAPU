# Végétation au vent et accidents

## 1. Arbres et herbe

### Espèces

| Espèce | Où | Détail |
|---|---|---|
| Manguier | partout (37 % en climat tropical) | couronne dense en dôme |
| Arbre d'ombrage (type fromager) | partout | grand, couronne étagée |
| Cocotier | partout | tronc incliné, palmes, noix de coco sous la couronne |
| Palmier à huile | climat tropical | tronc épais hérissé de bases de palmes, couronne ronde, palmes sèches pendantes |
| Flamboyant | climat tropical, de préférence le long des rues | couronne en parasol sur des branches basses et étalées, fleurs rouges en grappes sur le dessus (six arbres sur dix en fleurs) |
| Jacaranda | Nairobi, Addis-Abeba (à la place du flamboyant) | plus haut, fleurs violettes |
| Bananier | climats tropical et d'altitude, de préférence dans les cours | touffe de trois pieds, grandes feuilles déchirées, régime de bananes |
| Buisson | partout | inchangé |

Paris garde tilleuls, platanes et peupliers ; les hauts plateaux gardent eucalyptus et acacias.

### Vent

Un seul calcul (`SWAY` dans `src/engine/Materials.ts`) fait bouger tout ce qui pousse :
- l'arbre entier penche sous le vent et oscille à sa propre fréquence ; tronc, branches et feuilles bougent ensemble ;
- les branches montent et descendent, les feuilles frémissent, les palmes et les feuilles de bananier battent depuis la pointe ;
- l'herbe ondule en vagues courtes ;
- des rafales balaient le paysage dans le sens du vent, si bien que les arbres voisins bougent ensemble.

La force suit la météo du jeu : environ 2,7 m/s par beau temps (frémissement, balancement de quelques centimètres), 8 m/s sous la pluie (couronnes qui penchent et oscillent de 20 à 50 cm). Au sol, des bandes plus claires courent sur l'herbe dans le sens du vent ; on les voit d'avion.

Chaque arbre a sa propre nuance de vert, avec quelques jaunis de saison sèche. Les feuilles s'éclairent à contre-jour.

### Herbe

Touffes d'herbe en 3D sur les terrains libres : cours, bas-côtés, friches, abords des pistes au-delà de 34 m des surfaces revêtues. Elles sont dessinées par carrés de 64 m dans un rayon d'environ 140 m autour de la caméra, et cachées au-dessus de 160 m de hauteur.

## 2. Accidents

| Cas | Ce qui se passe |
|---|---|
| Impact contre le sol, un bâtiment, ou à plus de 25 m/s | éclair, boule de feu, 8 à 31 débris qui volent en fumant puis retombent, incendie de carburant de 35 à 75 s, fumée noire en colonne poussée par le vent, trace brûlée au sol ; l'avion disparaît et la caméra reste sur le lieu jusqu'à la reprise (6 s en vol libre) |
| Impact lent (train rentré, atterrissage trop dur) | l'avion reste entier et fume |
| Amerrissage | inchangé : gerbe d'eau |
| Bâtiment ordinaire touché, énergie suffisante | il s'affaisse étage par étage en penchant vers l'impact, dans un nuage de poussière qui roule dans la rue ; il reste un tas de gravats (béton, morceaux de mur, pièces brûlées, fers tordus) qui brûle une minute |
| Bâtiment touché, énergie insuffisante, tour de plus de 12 niveaux ou monument | feu et fumée au point d'impact ; le bâtiment reste debout |

Un bâtiment détruit le reste tant qu'on ne quitte pas la ville, même si son quartier est déchargé puis rechargé. Son obstacle physique disparaît aussi.

Aucune victime n'est montrée. Le modèle de vol ne change pas : seule l'image change.

### Hypothèses

| Hypothèse | Confiance |
|---|---|
| Seuil d'effondrement : énergie de l'avion (½ m v²) supérieure à 0,25 MJ × (surface au sol / 50 m²) × niveaux^1,6. Exemples : un avion léger abat une maison basse ; un moyen-courrier abat un immeuble de 4 à 6 niveaux. | FAIBLE (ordre de grandeur de jeu, pas un calcul de structure) |
| Les tours de plus de 12 niveaux et les monuments ne s'effondrent pas sous l'impact. | MOYEN |
| Le bâtiment touché est celui dont l'emprise est la plus proche, à portée des ailes (demi-envergure + 4 m). | MOYEN |
| Proportions des espèces et préférence des bananiers pour les cours, des flamboyants pour les rues. | MOYEN |
| Vent au sol égal aux deux tiers du vent en altitude du jeu. | MOYEN |

## 3. Modifications des systèmes existants

| Fichier | Modification |
|---|---|
| `src/engine/Materials.ts` | `foliage()` reçoit le type de mouvement et la part d'arbres en fleurs ; nouveau `bark()` (tronc qui bouge avec ses feuilles) ; vent sur l'herbe du sol |
| `src/world/Flora.ts` | nouvelles espèces et textures, touffes d'herbe, tableau `TREE_MIX` |
| `src/world/Scatter.ts`, `InstancePool.ts` | nouvelles espèces, herbe par carrés de 64 m, herbe cachée en altitude (`show`) |
| `src/engine/Stage.ts` | les nouvelles espèces projettent une ombre |
| `src/effects/Effects.ts` | mode feu lumineux pour les particules |
| `src/effects/Crash.ts` | nouveau : explosion, incendie, fumée, débris, trace au sol, effondrement, gravats |
| `src/world/Buildings.ts` | `destroy()` : retire un bâtiment, reconstruit son îlot sans lui et le garde détruit |
| `src/physics/Physics.ts` | `drop()` : retire l'obstacle d'un bâtiment détruit |
| `src/game/AircraftSession.ts` | déclenche l'explosion et l'effondrement, caméra sur le lieu, avion réaffiché à la reprise |
| `src/game/Session.ts` | crochet `aim()` : une session peut retenir la cible de la caméra (ici sur le lieu de l'explosion) |

## 4. Vérifications et coût

- `npx tsc --noEmit -p .` et `npm run build` passent.
- `npm run test:smoke` (menus, première mission, cycle mémoire) : tout passe ; la mémoire revient au même niveau entre deux sessions.
- `node tools/qa/crash.mjs <nom>` (serveur de développement lancé) : un moyen-courrier percute un immeuble de 4 niveaux près de N'Djili ; captures à 0,15 / 0,8 / 1,6 / 2,6 s puis à la fin (variable `LAST`).
- Végétation, vue à hauteur d'homme dans Kinshasa : 30 maillages au lieu de 14, 0,62 M sommets au lieu de 0,50 M. À 400 m : 0,24 M au lieu de 0,21 M.
- Accident : deux maillages de particules (520 feux, 640 fumées au plus ; 220 et 260 en qualité basse), deux maillages de débris, quatre maillages de gravats par bâtiment détruit.

Cette machine de test n'a pas de carte graphique ; le rendu logiciel tourne à environ 1 image par seconde. Je n'ai donc pas pu mesurer la fréquence d'images réelle : le coût est donné en maillages et en sommets.

## 5. Limites

- Les ombres des arbres ne bougent pas avec le vent.
- L'herbe ne dépend pas de la couleur de l'image du sol : une touffe peut pousser sur de la latérite nue.
- Le feu ne se propage pas aux bâtiments voisins.
- Les lieux emblématiques (monuments, tours de la Gombe…) brûlent mais ne s'effondrent pas.
