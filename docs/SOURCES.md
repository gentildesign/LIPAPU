# Sources, licences et part de fiction

## Données et ressources extérieures

| Élément | Source | Licence |
|---|---|---|
| Rues, bâtiments, pistes, voies de circulation, parkings et lieux des neuf villes | [OpenStreetMap](https://www.openstreetmap.org/copyright), extraits Geofabrik et serveurs Overpass, décembre 2026 | ODbL 1.0, mention « © les contributeurs d'OpenStreetMap » affichée dans le menu |
| Relief des villes et du globe | [Terrain Tiles sur AWS](https://registry.opendata.aws/terrain-tiles/) (données SRTM et autres) | Données ouvertes, mention des sources demandée |
| Codes, positions, altitudes et fréquences des aéroports, radiobalises | [OurAirports](https://ourairports.com/data/) | Domaine public |
| Frontières, côtes, pays survolés et villes entre les destinations (nom, position, population) | [Natural Earth](https://www.naturalearthdata.com) | Domaine public |
| Image du sol vue de très haut, pendant la croisière | [Blue Marble, NASA GIBS](https://www.earthdata.nasa.gov/engage/open-data-services-software/earthdata-developer-portal/gibs-api) | Libre, mention de la NASA demandée |
| Textures de sol, murs, toits et routes | [Poly Haven](https://polyhaven.com) | CC0 |
| Police B612 (tableaux de bord) | Airbus, via Fontsource | OFL 1.1 |
| Police Sofia Sans Extra Condensed (titres) | Lettersoup, via Fontsource | OFL 1.1 |
| Tour de l'Échangeur de Limete | Modèle décrit par l'auteur du projet dans `tour_echangeur_kinshasa.py`, transposé dans `src/world/landmarks/echangeur.ts` | Appartient à l'auteur du projet |
| Voix de la radio | Voix de synthèse [elevenlabs.io](https://elevenlabs.io), enregistrées une fois (`tools/record-voices.mjs`) ; voix de l'appareil en secours | **Offre gratuite : usage non commercial et mention du site obligatoires.** Une offre payante donne la licence commerciale |

Textures Poly Haven utilisées : `asphalt_02`, `clean_asphalt`, `leafy_grass`, `sparse_grass`, `red_laterite_soil_stones`, `aerial_sand`, `rock_face_03`, `worn_corrugated_iron`, `rusty_corrugated_iron`, `clay_roof_tiles_02`, `beige_wall_001`, `concrete_wall_008`, `concrete_pavement_02`, `concrete_block_wall`, `palm_bark`.

Les cartes dérivées d'OpenStreetMap (`public/data/`) restent soumises à l'ODbL : qui les redistribue doit garder la mention et la même licence.

**Bibliothèques** : Babylon.js (Apache 2.0), Rapier (Apache 2.0), React (MIT), Vite (MIT).

## Images consultées, sans rien en copier

Ces images ont servi à régler les formes et les couleurs. Aucune n'est dans le jeu.

- La vue satellite de Kinshasa, pour l'allure des toits, des parcelles et de la végétation. Les bâtiments du jeu viennent d'OpenStreetMap.
- Le jeu Bike NYC, pour l'ambiance de la lumière et la sobriété de l'affichage.
- Des photographies de cockpits d'avions de ligne, pour la disposition des écrans, des cadrans et des volants.
- Une photographie d'un avion de Congo Airways, pour l'esprit des couleurs. Le nom et le léopard de la compagnie lui appartiennent : ils ne sont pas utilisés.

## Créé pour ce jeu

- Tous les avions, cockpits, personnages, arbres, monuments et bâtiments : modèles 3D construits par le code, sans fichier extérieur.
- Tous les sons sauf les voix : moteurs, hélices, vent, train, volets, alarmes et bruits de radio sont synthétisés en direct.
- Le ciel, les nuages et les mondes fictifs.
- Les images des menus : photographies du jeu lui-même.
- Le logo : un losange tressé, d'après la géométrie des velours kuba.

## Ce qui est réel

- Le tracé des rues, l'emprise au sol des bâtiments cartographiés, le relief et les plans d'eau des neuf villes : Kinshasa avec Brazzaville, Paris, Addis-Abeba, Kigali, Nairobi, Lubumbashi, Goma, Mbuji-Mayi et Matadi.
- Les 13 aéroports : pistes à leur vraie place, dans leur vraie orientation et à leur vraie longueur, voies de circulation et parkings tels que la carte les donne.
- Les distances et les routes, calculées sur la sphère terrestre entre les vraies coordonnées.
- L'emplacement et la hauteur publiée des monuments.

## Ce qui est approché

- **Monuments** : interprétations ressemblantes aux détails simplifiés. Ils n'ont pas été relevés sur place.
- **Hauteurs et façades** des bâtiments ordinaires : la carte donne rarement ces informations, le jeu les déduit de la taille, de l'usage et du quartier.
- **Quartiers mal cartographiés** : là où la carte est incomplète, des maisons ont été ajoutées par calcul le long des rues.
- **Aérogares, hangars et tours de contrôle** : placés d'après la carte, dessinés librement. À **Ndolo**, la carte ne donne ni aérogare ni tour : leur emplacement est une estimation.
- **Façades de Kinshasa** : loggias, balcons, climatiseurs et tôles s'inspirent de l'architecture de la ville, sans copier un immeuble précis.
- **Performances des avions** : inspirées des chiffres publics de leur catégorie, ajustées pour rester agréables.
- **Entre les villes**, le sol est une image de la Terre et un relief à grande maille. Les villes sont à leur vraie place et à leur vraie taille, mais leur plan est inventé ; les rivières, les pistes de terre, les clairières et les hameaux le sont aussi.
- **Route de Paris** : l'aller passe par le Gabon et le Cameroun, le retour par la Côte d'Ivoire, pour montrer plus de pays. Une compagnie suivrait un trajet plus direct.

## Ce qui est inventé

- **Compagnies et avions** : noms connus dont une lettre est changée, à la demande de l'auteur du projet. Les livrées évoquent des couleurs nationales et ne copient aucun logo. Changer une lettre ne garantit pas l'absence de problème de marque.
- **Drapeaux** : dessinés par le code, simplifiés pour les plus détaillés.
- **Points de route intermédiaires** : calculés le long du plus court chemin et nommés d'après leur position. Les radiobalises rencontrées sont réelles.
- **Consignes de la radio** : phraséologie simplifiée. Les fréquences sont celles publiées ; là où aucune ne l'est, le jeu utilise 122,8 MHz.
- **Enseignes** des boutiques : toutes imaginaires.
- **Circulation, passants, arbres et mobilier urbain** : placés par calcul.
- **Avions garés, véhicules de piste et voitures des parkings** : placés par calcul autour des vrais emplacements.
- **Jacinthes d'eau du fleuve Congo** : elles existent bien, mais leur position est inventée.
- **Hauteurs des Virunga, Côte Turquoise, Désert des Dunes Rouges, Archipel des Nuages** : quatre régions de vol libre entièrement imaginaires.

Le jeu ne convient ni à une formation, ni à une navigation réelle.

## Jets à débloquer

Les trois jets rapides **ne portent aucune arme**. Ils servent uniquement au vol libre.
