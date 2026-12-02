# Gadgetbridge

Amène dans Gladys les données de votre montre ou bracelet via
[Gadgetbridge](https://gadgetbridge.org), l'application Android libre qui
parle aux montres sans le cloud de leur fabricant : pas du jour, fréquence
cardiaque, fréquence cardiaque au repos, sommeil de la nuit, batterie et date
des dernières données, pour chaque montre.

Gadgetbridge n'a pas d'interface réseau : l'intégration lit l'**export de la
base** que Gadgetbridge écrit à intervalle régulier, synchronisé vers la
machine de Gladys par Syncthing, Nextcloud ou tout autre outil. Tout reste à
la maison.

> Développée sans le matériel : vos retours sont les bienvenus. Le lecteur a
> été testé sur des bases construites d'après le schéma de Gadgetbridge (Mi
> Band et Amazfit, Xiaomi, Bangle.js, Pebble), pas sur votre montre.

## Prérequis

- Gladys Assistant 5.1 ou plus récent.
- Gadgetbridge sur un téléphone Android, appairé à votre montre ou bracelet.
- Un moyen de copier régulièrement un fichier du téléphone vers la machine de
  Gladys : [Syncthing](https://syncthing.net) (recommandé), Nextcloud, un
  partage Samba…
- Un accès à la machine de Gladys, pour mettre en place le dossier
  synchronisé.

## Configuration

### 1. Activer l'export automatique dans Gadgetbridge

Dans Gadgetbridge, ouvrez le menu latéral, puis **Paramètres →
Automatisations**, et activez l'**export de la base de données** (pas
l'export ZIP : l'intégration lit la base SQLite). Choisissez un dossier du
téléphone partagé par votre outil de synchronisation, et un intervalle :
toutes les heures est un bon compromis. Le bouton **Run AutoExport now**
(selon la traduction de l'application) écrit un premier export tout de suite. Le fichier
s'appelle `Gadgetbridge`, sans extension. Voir la
[documentation de Gadgetbridge](https://gadgetbridge.org/internals/automations/auto-export/).

### 2. Amener l'export dans le dossier de l'intégration

Gladys donne à chaque intégration **un seul dossier de sa machine**, et
l'intégration ne peut en ouvrir aucun autre. Avec une installation standard,
l'export va dans :

```
/var/lib/gladysassistant/external-integrations/ext-guim31-gladys-gadgetbridge/gadgetbridge
```

Il est créé au premier démarrage de l'intégration. Faites-y pointer la
réception de la synchronisation (un dossier Syncthing dont le chemin est
celui-ci), ou montez-y en lecture seule le dossier où votre outil dépose le
fichier :
`mount --bind -o ro /srv/sync/phone /var/lib/gladysassistant/external-integrations/ext-guim31-gladys-gadgetbridge/gadgetbridge`,
puis redémarrez l'intégration. Un lien symbolique vers un dossier extérieur ne
fonctionne pas. L'intégration tourne sous l'utilisateur 1000 : le fichier
doit lui être lisible.

### 3. Configurer l'intégration

- **Fichier d'export** : vide, le fichier SQLite le plus récent du dossier
  (et de ses sous-dossiers, un niveau plus bas) est lu. Nommez un fichier
  (`Gadgetbridge`, `telephone/Gadgetbridge`) quand plusieurs téléphones y
  exportent.
- **Objectif de pas quotidien** : utilisé par le déclencheur de scène et le
  widget.
- **Export en retard après** : sans nouvel export depuis ce délai, le widget
  prévient et le déclencheur « Export en retard » se lance.
- **Langue des noms de fonctionnalités** : les noms donnés aux
  fonctionnalités quand une montre est ajoutée, et la langue des dates.

Cliquez ensuite sur **Vérifier l'export** : la réponse indique le fichier lu,
le nombre de montres qu'il contient et la date des données les plus récentes.

## Les appareils

Chaque montre ou bracelet de l'export apparaît dans **Découverte**, sous le
nom donné dans Gadgetbridge. Ajoutez ceux que vous voulez. Les appareils sans
données de santé (casques, lampes…) sont écartés. Chaque montre a :

| Fonctionnalité                     | Valeur                                          |
| ---------------------------------- | ----------------------------------------------- |
| Pas du jour                        | depuis minuit, dans le fuseau horaire de Gladys |
| Fréquence cardiaque (bpm)          | la dernière mesure valide, de moins de 24 h     |
| Fréquence cardiaque au repos (bpm) | calculée par la montre, trois derniers jours    |
| Sommeil de la nuit                 | heures dormies, de 18 h la veille à midi        |
| Batterie                           | pourcentage                                     |
| Dernières données reçues           | date des données les plus récentes de la montre |

Une valeur absente de l'export (pas de capteur cardiaque, sommeil illisible
pour cette famille) reste vide : jamais un faux zéro. L'export est regardé
chaque minute et relu seulement quand il a changé, et à minuit.

## Widget

**Résumé de la montre** : pas (en vert une fois l'objectif atteint), sommeil
de la nuit et fréquence cardiaque en tuiles, puis la montre et sa batterie,
la progression vers l'objectif, la fréquence au repos et la date des
dernières données. Réglages : la montre à afficher (vide : la première), et
un interrupteur pour masquer les lignes de détail. Une ligne d'alerte
signale un export en retard ou illisible.

## Déclencheurs de scène

- **Gadgetbridge : objectif de pas atteint** : les pas du jour d'une montre
  ont atteint l'objectif. Une fois par jour et par montre, connu au prochain
  export. Filtre : la montre. Variables : montre, pas du jour, objectif de
  pas.
- **Gadgetbridge : export en retard** : aucun nouvel export depuis le délai
  de la configuration (le téléphone ne synchronise peut-être plus). Une fois
  par export. Variables : heures depuis l'export, date du dernier export.

## Action de configuration

**Vérifier l'export** lit l'export tout de suite et répond avec le fichier,
le nombre de montres et la date des données les plus récentes, ou en rouge
avec la raison (aucun fichier, pas une base SQLite, pas celle de
Gadgetbridge, illisible).

## Exemples de scènes

- « Objectif de pas atteint » → envoyer « Bravo {{watch}} : {{steps}} pas
  aujourd'hui » sur Telegram.
- « Export en retard » → envoyer un message : « Aucun export Gadgetbridge
  depuis {{hours}} h, vérifiez le téléphone ».
- Chaque matin à 9 h, si « Sommeil de la nuit » de la montre est sous 6 h →
  tamiser les lumières le soir.

## Dépannage

- **« Aucun export Gadgetbridge dans le dossier d'export »** : le dossier est
  vide, ou le fichier porte encore le nom temporaire caché de l'outil de
  synchronisation. Vérifiez le chemin ci-dessus et lancez un export
  tout de suite depuis Gadgetbridge.
- **« Pas une base SQLite »** : l'export ZIP a été choisi, ou un autre
  fichier. Activez l'export de la base de données.
- **« L'intégration ne peut pas lire le fichier d'export »** : donnez les
  droits de lecture à l'utilisateur 1000.
- **Une montre manque** : elle n'a encore ni pas, ni fréquence cardiaque, ni
  sommeil dans l'export ; synchronisez-la d'abord dans Gadgetbridge.
- **Pas de durée de sommeil** : l'intégration lit le sommeil des Xiaomi
  (nouveau protocole), Mi Band 2 et suivants, Amazfit, Bangle.js et PineTime.
  Les autres familles gardent la fonctionnalité vide.
- **Les pas sont en retard sur la montre** : ce sont ceux du dernier export,
  qui ne contient que ce que la montre a synchronisé avec le téléphone.

## Limites

- Les données sont aussi fraîches que l'export : un export par heure donne
  des chiffres jusqu'à une heure de retard, plus le temps de synchronisation
  de la montre avec le téléphone.
- Les pas et la fréquence cardiaque sont lus pour toutes les familles qui
  enregistrent des échantillons d'activité (Mi Band, Amazfit, Xiaomi, Huawei,
  Garmin, Pebble, Bangle.js, PineTime, Fossil…). Le sommeil n'est lu que pour
  les Xiaomi (nouveau protocole), Mi Band 2 et suivants, Amazfit, Bangle.js
  et PineTime : Gadgetbridge calcule celui des autres avec sa propre analyse,
  que l'intégration ne reproduit pas. Le chiffre peut différer un peu de
  celui de l'application, qui affine les phases de sommeil.
- Le sommeil de la nuit compte le temps endormi de 18 h la veille à midi :
  une sieste l'après-midi n'est pas comptée. Avant midi, la nuit compte une fois son dernier sommeil fini après 4 h ; jusque-là, la nuit précédente reste.
- Les grosses bases (des centaines de Mo) sont copiées à chaque nouvel
  export : surveillez le disque de Gladys.

## Vie privée et données

- Les données de santé restent à la maison : téléphone, outil de
  synchronisation, Gladys. Ni cloud, ni compte.
- L'export est seulement lu, jamais modifié. L'intégration en lit une copie
  privée, gardée dans son propre dossier (`cache/export-copy.db`) et
  remplacée à chaque nouvel export ; désinstaller l'intégration la supprime.
- Les journaux ne contiennent jamais de chiffre de santé ni l'adresse d'une
  montre.
- Gadgetbridge, Syncthing et Nextcloud sont des marques de leurs
  propriétaires ; cette intégration n'est pas affiliée au projet
  Gadgetbridge.
