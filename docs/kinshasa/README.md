# Kinshasa : lieux du module Blender dans le jeu

Ce document décrit ce qui a été repris du module Blender KINSHASA 3D (dossier `kinshasa_3d`), à quel endroit du
code, avec quelles hypothèses, et comment le vérifier.

## 1. Ce qui a été transposé

Chaque lieu est placé à sa position réelle. Les empreintes et orientations viennent des données OpenStreetMap du
module, converties dans le repère du jeu (`src/world/landmarks/kinshasaData.ts`, produit par un script à partir de
`donnees/empreintes_lieux.json` et `donnees/routes.json`).

| Lieu | Identifiant | Modèle | Confiance |
|---|---|---|---|
| Monument du Soldat Congolais | `soldat` | îlot à bordures rouges et blanches, plate-forme octogonale sombre, deux blocs de granit, soldat debout tenant le drapeau de la RDC, soldat accroupi, éclairage au sol | MOYEN (statues interprétées, orientation estimée vers le sud) |
| Place de la Victoire | `victoire` | rond-point avec dallage quadrillé bleu, couronne de gazon, obélisque à bandes sombres, sculpture des deux mains levées, huit lampadaires | ÉLEVÉ pour l'emplacement, MOYEN pour la forme |
| Tour Equity BCDC | `equity` | socle de deux niveaux à vitrines, niveau sombre en retrait, 15 étages de mur-rideau, ailettes blanches tous les 1,15 m, couronne claire et sombre, mâts | MOYEN |
| Immeuble ex-Sozacom | `sozacom` | volumes ocre en gradins jusqu'à 86 m, nervures, couronne gris-vert en gradins, antennes jusqu'à 119 m, auvent en voile, palmiers | MOYEN (22 niveaux et 103 m d'après les sources publiques) |
| Kinshasa Mall | `mall` | deux volumes arrondis : rez-de-chaussée vitré, écran de métal perforé, acrotère, groupes de toiture | FAIBLE (pas d'empreinte OSM, dimensions estimées) |
| Centre financier de Kinshasa | `cfk` | cinq bâtiments sur leurs empreintes OSM (20 à 48 m), ailettes verticales, tambour vitré de 56 m | FAIBLE (hauteurs estimées) |
| Académie des Beaux-Arts | `aba` | neuf pavillons turquoise sur leurs empreintes, bandeaux blancs, toits de tôle à croupes, galeries, sculptures dans les jardins | MOYEN |
| Boulevard du 30 Juin | — | terre-plein central à bordures peintes rouge et blanc, lampadaires à double crosse tous les 40 m, palmiers d'alignement | MOYEN (largeur du terre-plein et espacements estimés) |

Surfaces : façades procédurales (grille de fenêtres, cadres, coulures sous les appuis, stores, un tiers des pièces
éclairées la nuit), métal perforé, dallage quadrillé bleu, pierre à bandes. Elles sont dessinées une fois sur des
canevas (`kinMaterials.ts`) ; leurs coordonnées de texture sont en mètres.

Les toits plats des maisons et petits immeubles de Kinshasa reçoivent aussi, dans une part réglée par quartier, des
poteaux d'étage inachevé avec leurs fers d'attente et des paraboles tournées vers l'arc géostationnaire (`emit.ts`,
`cityStyles.ts`).

## 2. Ce qui n'a pas été transposé

| Élément du module | Raison |
|---|---|
| Palais du Peuple, Stade des Martyrs, tour de l'Échangeur | Déjà modélisés dans le jeu (`monuments.ts`, `echangeur.ts`) ; modèles du jeu conservés. |
| Aéroport de N'Djili | Le jeu a son propre aéroport (pistes, postes, aérogare) relié au pilotage et au contrôle. |
| Lieux non localisés (P17, P37) | Pas de position connue. |
| Lettres « EQUITY » et enseigne « KINSHASA MALL » | Pas de logo ni de marque dessinés sur les façades ; les noms restent dans les étiquettes du jeu. |

## 3. Hypothèses et écarts avec le module

| Hypothèse | Confiance |
|---|---|
| Entrée et auvent de la tour Equity côté boulevard (le module les plaçait sur l'autre grande face). | FAIBLE |
| Balises rouges au sommet de la tour Equity et des antennes de Sozacom (proximité de l'aéroport de Ndolo). | FAIBLE |
| Pavillons de l'Académie de forme irrégulière : toit plat au lieu d'un toit à croupes posé sur le rectangle englobant. | MOYEN |
| Fers d'attente sur 35 à 40 % des toits plats bas des quartiers populaires, 4 % à la Gombe. | FAIBLE |

## 4. Modifications des systèmes existants

| Fichier | Modification |
|---|---|
| `src/world/landmarks/sites.ts` | `build(k, ground)` reçoit la hauteur du terrain en un point local (bâtiments sur pente) ; une boîte de collision peut être tournée (6e valeur) ; champ `trees` ; les lieux de Kinshasa s'ajoutent à la liste. Les lieux existants ne changent pas. |
| `src/world/CityWorld.ts` | Passe `ground` aux lieux, tient compte de la rotation des boîtes (collisions et retrait des bâtiments cartographiés), plante les arbres d'un lieu, construit les ajouts du Boulevard du 30 Juin. |
| `src/world/landmarks/materials.ts` | Un nom de matériau inconnu est d'abord cherché dans les matériaux de Kinshasa. |
| `src/world/emit.ts`, `src/world/cityStyles.ts` | Fers d'attente et paraboles ; parts `rebar` et `dishes` par quartier. |

Aucun changement du vol, des commandes ni des avions.

## 5. Vérifications

- Type et build : `npx tsc --noEmit -p .`, `npm run build`.
- Captures, serveur de développement lancé : `node tools/qa/city.mjs <nom de l'image> <vues> [heure]`. Vues :
  `kin3d` (ensemble), `kin3dnear` (rapprochées), `bd30` et `bd30near` (boulevard), `toits` (toits ordinaires) ;
  heure `night` pour la nuit. Les images vont dans `tools/qa/out/`.
- Mémoire : entrer à Kinshasa puis la quitter deux fois ; textures et matériaux retrouvent leur niveau (56 → 54
  textures, 151 matériaux), les mises à jour par image aussi (20 → 39 → 20).
- Test de bout en bout (`npm run test:smoke`) : les essais de décollage du jet et du vol libre échouent ici comme sur
  `main`, faute de carte graphique (rendu logiciel trop lent) ; le cycle mémoire passe.

## 6. Coût

| Ajout | Maillages | Triangles |
|---|---|---|
| Sept lieux | 46 | 13 800 |
| Boulevard du 30 Juin | 5 | 24 000 |
| Total | 51 | 37 800 |

À comparer au million de triangles de la scène vue au-dessus de la Gombe. Les poteaux et fers ajoutent environ 220
sommets à un bâtiment concerné, une parabole 36, en détail proche seulement.

Données : © contributeurs OpenStreetMap, licence ODbL 1.0.
