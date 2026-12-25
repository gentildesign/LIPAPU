# Kinshasa dans le jeu

Ce document dit ce qui existe dans la ville, ce qui est réel, ce qui est inventé et ce qui manque encore. Les niveaux de
confiance valent pour la ressemblance avec le lieu réel : ÉLEVÉ, MOYEN ou FAIBLE.

## A. État de la ville

### Pouvoirs publics et grands équipements

| Lieu | Position et contour | Forme | Confiance |
|---|---|---|---|
| Palais de la Nation, avec ses jardins et sa clôture | OpenStreetMap | d'après une photo libre | ÉLEVÉ |
| Mausolée de Laurent-Désiré Kabila | OpenStreetMap | d'après une photo libre | ÉLEVÉ |
| Palais du Peuple, Stade des Martyrs, Échangeur de Limete | OpenStreetMap | modèles déjà présents dans le jeu | MOYEN |
| Cité de l'Union africaine (OUA) et Théâtre de Verdure | OpenStreetMap | bâtiments sur leurs contours, orientation du théâtre inventée | MOYEN |
| Résidence du président | comprise dans la cité de l'OUA | aucun détail au-delà de ce qui est public | MOYEN |
| Marché central (Zando) | OpenStreetMap | d'après la description des architectes | MOYEN |
| Université de Kinshasa (UNIKIN), Cliniques universitaires | position sur le campus approchée | bâtiment principal d'après photo | MOYEN |
| Hôtel de ville, Hôtel du Gouvernement, Primature | OpenStreetMap | façade composée | FAIBLE |
| Ministères : Budget, Défense, Finances, Santé, Agriculture, Plan, Affaires étrangères, Enseignement supérieur, Intérieur | OpenStreetMap | façade composée | FAIBLE |
| Palais de Justice, Cour constitutionnelle, Cour suprême, Assemblée provinciale | OpenStreetMap | façade composée | FAIBLE |
| Banque centrale, SNEL, INRB, ISC, ISAU, Musée national, Hôpital général, Clinique Ngaliema | OpenStreetMap | façade composée | FAIBLE |
| Hôpital du Cinquantenaire | position réelle | forme inventée | FAIBLE |
| Hôtels Fleuve Congo, Memling, Hilton | OpenStreetMap | façade composée | FAIBLE |
| Camps Kokolo, Colonel Tshatshi, Kabila (Lemba), Ceta | position et casernes réelles | place d'armes, portail et château d'eau génériques, **inventés volontairement** | FAIBLE |

### Ronds-points et carrefours

Mandela, Socimat, Pompage, Safricas, Kintambo-Magasin, Ngaba, Victoire, Bongolo, Gambela, Huilerie, Kimpwanza, UPN (IPN),
Brikin, Moulaert, Super Lemba, Place du 17 Mai, Ezo, Afrique Centrale, Sentiment, Mont Amba, Zinnias, Kabambare, Kingabwa,
Papa Ileo, Désespoir.

- Les rues viennent d'OpenStreetMap. La forme de l'îlot central suit une photo quand il y en avait une (Victoire,
  Huilerie, Kimpwanza) ; ailleurs elle est composée (confiance FAIBLE), y compris à Magasin, UPN et Brikin.
- « Bongabi » a été compris comme le **rond-point Henri Bongolo** et « Ipene » comme **IPN / UPN**.

### Sauts-de-mouton

Mandela, Socimat, Pompage, Débonhomme, Marché de la Liberté et Pascal. La position des rampes vient d'OpenStreetMap ; les
noms viennent d'articles de presse (mediacongo.net, actualite.cd). Les affiches collées sur les rampes sont fictives.

### Ville ordinaire

- Environ 396 000 maisons ont été **ajoutées** là où la carte n'en montre pas (`fictional: true`) : leur position est
  inventée, leur densité suit le quartier. Il n'y en a aucune dans les parcs, les camps, les campus et les palais.
- 350 noms de lieux, d'arrêts, de marchés, de quartiers et de communes s'affichent quand on les survole. Ils viennent
  d'OpenStreetMap, avec quelques noms d'usage ajoutés dans `src/world/spots.ts`.

- **Circulation** : autour du joueur, la plupart des véhicules cherchent les grands boulevards. Un sens de chaque avenue
  est embouteillé et l'autre roule, pour que les deux se voient d'avion. Véhicules poussiéreux, plaques inventées.
- **Sol** : les toits et les arbres peints dans les images du sol donnent une ville dense au loin. À moins de 1,7 km,
  les arbres peints s'effacent (`terrain` dans `src/engine/Materials.ts`), car les arbres en volume prennent leur place.
- **Mises à jour** : les fichiers de la ville portent une empreinte dans leur adresse (`src/world/data.ts`). Un joueur
  qui revient reçoit la nouvelle ville sans vider son navigateur.

### Ce qui manque

- **Les cités de l'ONATRA** : aucune carte ni source publique consultée ne donne leur emplacement. Seuls « Cité Onatra »
  à Mont-Ngafula et l'avenue Onatra à Masina y figurent ; ils sont nommés dans le jeu, sans modèle particulier.
- Les façades exactes des ministères : il faudrait une photo de chaque bâtiment.
- L'intérieur des bâtiments, et les vraies enseignes, laissées de côté à cause des marques.

### Sources

OpenStreetMap (© contributeurs, ODbL 1.0) pour les positions et contours ; Wikimedia Commons et les photos fournies pour
la seule observation, aucune image n'est reprise. Articles consultés :
[Palais de la Nation](https://en.wikipedia.org/wiki/Palais_de_la_Nation_(Kinshasa)),
[Cité de l'OUA](https://en.wikipedia.org/wiki/African_Union_City),
[marché Zando](https://www.designboom.com/architecture/concrete-canopies-porous-brick-walls-central-market-redevelopment-kinshasa-congo-think-tank/),
[rond-point Bongolo](https://www.mediacongo.net/article-actualite-53298_kinshasa_reprise_de_la_circulation_sur_l_avenue_de_l_universite.html),
[sauts-de-mouton](https://actualite.cd/2020/12/31/kinshasa-felix-tshisekedi-ouvert-la-circulation-4-sauts-de-mouton-ce-jeudi).

Vues pour vérifier : `node tools/qa/city.mjs <image> <vues>` avec `etat1` à `etat4`, `etatA` à `etatD` (institutions),
`rp1` à `rp3` et `ronds` (ronds-points), `ponts` (sauts-de-mouton), `lieux1` à `lieux3`.

## B. Lieux repris du module Blender

Cette partie décrit ce qui a été repris du module Blender KINSHASA 3D (dossier `kinshasa_3d`), à quel endroit du
code, avec quelles hypothèses, et comment le vérifier.

### B1. Ce qui a été transposé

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

### B2. Ce qui n'a pas été transposé

| Élément du module | Raison |
|---|---|
| Palais du Peuple, Stade des Martyrs, tour de l'Échangeur | Déjà modélisés dans le jeu (`monuments.ts`, `echangeur.ts`) ; modèles du jeu conservés. |
| Aéroport de N'Djili | Le jeu a son propre aéroport (pistes, postes, aérogare) relié au pilotage et au contrôle. |
| Lieux non localisés (P17, P37) | Pas de position connue. |
| Lettres « EQUITY » et enseigne « KINSHASA MALL » | Pas de logo ni de marque dessinés sur les façades ; les noms restent dans les étiquettes du jeu. |

### B3. Hypothèses et écarts avec le module

| Hypothèse | Confiance |
|---|---|
| Entrée et auvent de la tour Equity côté boulevard (le module les plaçait sur l'autre grande face). | FAIBLE |
| Balises rouges au sommet de la tour Equity et des antennes de Sozacom (proximité de l'aéroport de Ndolo). | FAIBLE |
| Pavillons de l'Académie de forme irrégulière : toit plat au lieu d'un toit à croupes posé sur le rectangle englobant. | MOYEN |
| Fers d'attente sur 35 à 40 % des toits plats bas des quartiers populaires, 4 % à la Gombe. | FAIBLE |

### B4. Modifications des systèmes existants

| Fichier | Modification |
|---|---|
| `src/world/landmarks/sites.ts` | `build(k, ground)` reçoit la hauteur du terrain en un point local (bâtiments sur pente) ; une boîte de collision peut être tournée (6e valeur) ; champ `trees` ; les lieux de Kinshasa s'ajoutent à la liste. Les lieux existants ne changent pas. |
| `src/world/CityWorld.ts` | Passe `ground` aux lieux, tient compte de la rotation des boîtes (collisions et retrait des bâtiments cartographiés), plante les arbres d'un lieu, construit les ajouts du Boulevard du 30 Juin. |
| `src/world/landmarks/materials.ts` | Un nom de matériau inconnu est d'abord cherché dans les matériaux de Kinshasa. |
| `src/world/emit.ts`, `src/world/cityStyles.ts` | Fers d'attente et paraboles ; parts `rebar` et `dishes` par quartier. |

Aucun changement du vol, des commandes ni des avions.

### B5. Vérifications

- Type et build : `npx tsc --noEmit -p .`, `npm run build`.
- Captures, serveur de développement lancé : `node tools/qa/city.mjs <nom de l'image> <vues> [heure]`. Vues :
  `kin3d` (ensemble), `kin3dnear` (rapprochées), `bd30` et `bd30near` (boulevard), `toits` (toits ordinaires) ;
  heure `night` pour la nuit. Les images vont dans `tools/qa/out/`.
- Mémoire : entrer à Kinshasa puis la quitter deux fois ; textures et matériaux retrouvent leur niveau (56 → 54
  textures, 151 matériaux), les mises à jour par image aussi (20 → 39 → 20).
- Test de bout en bout (`npm run test:smoke`) : les essais de décollage du jet et du vol libre échouent ici comme sur
  `main`, faute de carte graphique (rendu logiciel trop lent) ; le cycle mémoire passe.

### B6. Coût

| Ajout | Maillages | Triangles |
|---|---|---|
| Sept lieux | 46 | 13 800 |
| Boulevard du 30 Juin | 5 | 24 000 |
| Total | 51 | 37 800 |

À comparer au million de triangles de la scène vue au-dessus de la Gombe. Les poteaux et fers ajoutent environ 220
sommets à un bâtiment concerné, une parabole 36, en détail proche seulement.

Données : © contributeurs OpenStreetMap, licence ODbL 1.0.
