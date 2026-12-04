# Bibliothèque de séances : conception

## Principe
Un **modèle** décrit une séance sans allure absolue : étapes en temps ou en distance, avec une intensité relative.
Les allures sont fixées **à la planification**, d'après la configuration d'allure en vigueur. Un même modèle peut
être planifié autant de fois que voulu, avec des allures différentes selon l'objectif et la préparation.

## Décisions

| Sujet | Décision |
|---|---|
| Cibles d'un modèle | Toute cible relative : zone, RPE, allure spécifique ± écart (AM, AS10…), % VMA, zone FC. Aucune allure fixe en min/km |
| Zones | Identifiants Z1 à Z7 et leur sens communs à tous ; chaque coureur règle pourcentages, VMA, FC et objectifs |
| Étape en RPE | Allure estimée d'après les séances continues au même RPE des 6 derniers mois (au moins 5) ; sinon table RPE → zone réglable par coureur. La source est affichée, la cible reste le RPE |
| Zone | La cible reste une fourchette ; durées et distances calculées au milieu et signalées par « ~ » |
| Trail | Pilotage en durée, D+ et RPE ou FC ; distance indicative, avec km-effort (km + D+ / 100) |
| Sports | Course et trail structurés ; renforcement, vélo et natation en durée + RPE + texte |
| Ajustement à la planification | Tout est modifiable sans toucher au modèle ; la séance est marquée « ajustée » et peut devenir un nouveau modèle |
| Changement de configuration d'allure | La séance planifiée est figée ; les séances futures concernées sont signalées et le recalcul proposé. Le passé ne change jamais |
| Modification d'un modèle | Nouvelle version ; chaque séance garde la sienne ; application aux séances futures choisies |
| Catalogue existant | Conversion automatique en cibles relatives, regroupement des déclinaisons, validation à l'écran ; les séances sans structure restent en brouillon |
| Envoi sur la montre | Cible du modèle : zone ou allure → fourchette d'allure ; FC → fourchette FC ; RPE → consigne en texte. Ajustable à la planification |

## Objets

| Objet | Contenu principal |
|---|---|
| Modèle | propriétaire, visibilité (personnel, partagé), sport, catégorie, état (brouillon, validé) |
| Version de modèle | structure (répétitions, étapes, durée ou distance, cible relative, D+, consignes) ; jamais modifiée |
| Configuration d'allure | par coureur : 7 zones, allures spécifiques, table RPE → zone ; par période : VMA, FC max, objectif marathon |
| Séance planifiée | version d'origine, date, période appliquée, structure ajustée, copie des références utilisées, cibles résolues, durée et distance estimées avec leur source, états « ajustée », « à recalculer », « envoyée » |
| Séance réalisée | origine de la donnée, mesures, tours, RPE, séance planifiée liée |

## Conséquences pour l'architecture
- Un seul moteur de calcul, en PHP, avec un aperçu par l'API : l'interface ne recalcule pas de son côté. Il reprend
  la logique actuelle de `assets/app.js` et doit être vérifié sur l'ensemble du catalogue avant remplacement.
- La séance planifiée conserve les références utilisées : elle reste lisible si la période est modifiée ou supprimée.
- Une séance envoyée puis recalculée doit être renvoyée.
- Appliquer une nouvelle version à une séance ajustée demande une confirmation, les ajustements étant remplacés.
- Les modèles partagés ne contiennent ni commentaire personnel ni contenu de coach sans accord.
- Une proposition de l'IA est contrôlée contre le même format qu'un modèle saisi.

## Décisions de la phase 1

| Sujet | Décision |
|---|---|
| Bascule | Progressive : les nouvelles tables deviennent la référence, l'API reconstruit le format actuel, les archives restent en secours jusqu'à la phase 3 (voir `MODELE.md`) |
| Réimport | Fusion : les éléments importés sont mis à jour par identifiant ; créations et ajustements de l'utilisateur ne sont jamais touchés |
| Table RPE → zone par défaut | RPE 1-2 = Z1, 3-4 = Z2, 5-6 = Z3, 7 = Z4, 8 = Z5, 9 = Z6, 10 = Z7 ; réglable par coureur |
| Période appliquée à la planification | Celle qui contient la date, avec choix manuel possible ; hors période, les références actuelles |

## À préciser pendant le développement
- Définition d'une séance « continue » pour l'estimation du RPE (à partir des tours), et usage de la médiane.
- Cibles en texte libre du catalogue actuel : conservées en consigne ; allures fixes converties en zone, à revoir.
