# Luminus

Les prix de votre fournisseur d’énergie belge Luminus dans Gladys : le prix heure par heure d’un contrat **dynamique**, et les tarifs des contrats **fixes** et **variables** (électricité et gaz).

## Installation

1. Dans Gladys, ouvrez **Intégrations**, puis le store des intégrations externes.
2. Cherchez **Luminus** et cliquez sur **Installer**.
3. Attendez que le conteneur démarre : l’intégration apparaît dans la liste.

## Configuration

Ouvrez l’onglet **Configuration** de l’intégration :

- **Adresse e-mail** et **Mot de passe** : ceux de votre espace client [My Luminus](https://www.luminus.be/myluminus/). L’intégration se connecte comme votre navigateur ; le mot de passe reste dans Gladys et n’apparaît jamais dans les logs.
- **Tarification de l’électricité** : _Automatique_ reconnaît un contrat dynamique à son nom de produit (« Dynamic »). Choisissez _Dynamique_ ou _Fixe ou variable_ pour l’imposer.
- **Formule dynamique** (facultative) : seulement si My Luminus ne donne pas de formule pour votre contrat dynamique. Recopiez celle de votre fiche tarifaire, par exemple `0.00102 x Belpex + 0.0145` (€/kWh hors TVA, appliqués au prix Belpex en €/MWh).
- **Relecture des contrats** : toutes les combien d’heures les contrats sont relus sur My Luminus (6 h par défaut).

Enregistrez, puis cliquez sur **Tester la connexion** : le nombre de compteurs trouvés et leurs produits s’affichent sous le bouton.

## Appareils

Chaque compteur (EAN) du compte devient un appareil dans l’onglet **Découverte** : _Luminus electricity 5414…_ ou _Luminus gas 5414…_. Ajoutez-le pour obtenir :

- un prix par tarif du contrat, en €/kWh TVA comprise : tarif unique, jour, nuit, exclusif nuit, pointe / creuses / super creuses (SmartFlex), et les tarifs d’injection ;
- la redevance fixe annuelle, en €.

Sur un **contrat fixe ou variable**, les prix sont ceux du mois en cours, tels que My Luminus les affiche. Sur un **contrat dynamique**, le prix change chaque heure : l’intégration applique la formule de votre contrat au prix belge day-ahead (Belpex) de l’heure, puis ajoute la TVA de 6 %. Les prix du marché viennent de l’API publique [Energy-Charts](https://energy-charts.info) (Fraunhofer ISE, données EPEX SPOT) ; ceux du lendemain sont connus vers 13 h.

Les appareils gardent l’historique des prix : vous pouvez les afficher dans un graphique de Gladys.

## Scènes et tableaux de bord

### Déclencheurs

- **Nouveau prix horaire** (contrat dynamique) : au début de chaque heure. Filtrez par compteur et par niveau de prix : _négatif_, _bas_ (le tiers le moins cher de la journée), _normal_, _élevé_ (le tiers le plus cher). Variables : `price`, `level`, `next_price`.
- **Prix de demain publiés** (contrat dynamique) : vers 13 h, quand les prix horaires du lendemain sont connus. Variables : `min_price`, `max_price`, `average_price`, `cheapest_hour` (HH:MM).
- **Prix du contrat modifiés** (contrat fixe ou variable) : quand un tarif change sur My Luminus (nouveau mois, nouveau produit). Variables : `product`, `price`, `previous_price`.

Exemple : « quand le prix horaire est _négatif_ ou _bas_, allumer le chauffe-eau ».

### Actions

- **Actualiser les prix Luminus** : relit les contrats et le marché. Résultats : `meters`, `dynamic_meters`.
- **Lire le prix actuel** : prix d’un compteur en ce moment. Résultats : `available`, `price`, `level`, `next_price`, `dynamic`.
- **Trouver les heures les moins chères** : le créneau de N heures consécutives le moins cher à venir (contrat dynamique). Résultats : `found`, `start_time`, `end_time`, `start_date`, `average_price`. Exemple : programmer le lave-vaisselle à `start_time`.

### Widget « Prix Luminus »

Choisissez un compteur dans les réglages du widget (sinon le premier contrat dynamique, ou le premier compteur). Pour un contrat dynamique : le prix de l’heure en direct, l’heure suivante, le minimum et le maximum du jour, la courbe des prix d’aujourd’hui et de demain, le niveau de l’heure et l’heure la moins chère. Pour un contrat fixe ou variable : chaque tarif et la redevance fixe. Le bouton **Actualiser** relit My Luminus.

## Limites

- Luminus ne publie pas d’API : l’intégration lit l’espace client web My Luminus. Si Luminus change son site, la lecture peut échouer ; l’état de connexion l’indique dans l’écran de configuration.
- La consommation du compte n’est pas encore lue : l’espace client ne documente pas de point d’accès pour elle.
- Les comptes avec plusieurs partenaires commerciaux (plusieurs adresses) ne lisent que le partenaire actif.

## Aide

Une question ou un problème ? Posez-la sur le [forum de la communauté Gladys](https://community.gladysassistant.com) ou ouvrez une issue sur le [dépôt GitHub](https://github.com/prohand/gladys-luminus/issues).
