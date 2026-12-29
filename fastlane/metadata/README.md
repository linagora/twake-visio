# Fiches des magasins

La source des fiches Google Play et App Store de Twake Visio, textes et images.
C'est ici qu'on les modifie, pas dans les consoles : l'envoi suivant remplacerait
ce qu'on y aurait saisi.

```
fastlane/metadata/android/<langue>/
  title.txt              30 caractères au plus
  short_description.txt  80
  full_description.txt   4000
fastlane/metadata/android/<langue par défaut>/images/
  icon.png               512x512
  featureGraphic.png     1024x500
  phoneScreenshots/

fastlane/metadata/ios/<langue>/
  name.txt               30
  subtitle.txt           30
  promotional_text.txt   170
  keywords.txt           100
  description.txt        4000
fastlane/screenshots/<langue>/
fastlane/age_rating.json
```

Les sept langues de l'application : `en-US`, `fr-FR`, `de-DE`, `es-ES`, `it-IT`,
`ru-RU`, `vi` pour Google Play ; `it` et `ru` remplacent `it-IT` et `ru-RU` pour
l'App Store. Le français s'écrit d'abord, les autres en sont traduites.

La structure et le vocabulaire sont ceux de Twake Drive, dans
[`linagora/twake-drive-mobile`](https://github.com/linagora/twake-drive-mobile) :
une phrase d'ouverture, des titres en capitales, des puces qui commencent par un
verbe, puis « Vos données restent les vôtres ». N'y annoncer que ce que
l'application fait : elle affiche un partage d'écran, elle n'en émet pas, et elle
n'a pas de thème sombre hors réunion.

## Captures d'écran

Elles montrent la vraie application avec un compte, des réunions et des visages
inventés : jamais une vraie personne ni un vrai agenda. Elles existent en français
et en anglais ; les autres langues reprennent celles de la langue par défaut.

- App Store : 1206x2622 pour l'iPhone, 2048x2732 pour l'iPad (`ipad_*.png`). Ce
  sont les tailles qu'Apple exige, sans couche de transparence, qu'il refuse. Sur
  l'iPad, choisir « Apps en plein écran » dans « Multitâche et gestes » : sinon
  le nom de l'application et la poignée de fenêtre se voient sur l'image.
- Google Play : 1080x2220, sans les barres du système.

## Envoyer

Une version ne touche jamais aux fiches.

**App Store** : lancer le workflow « Fiches des magasins ». Il ne construit rien
et ne soumet rien à la validation. Il s'arrête si un texte est vide, contient
`TODO` ou dépasse la limite du magasin.

**Google Play** : à la main, dans la console. L'API de Google soumet à la
validation tout ce qu'elle reçoit, avec ce qui attend déjà dans la console. Le
workflow l'interdit, et Google refuse alors l'envoi.

1. Textes : « Importez des traductions avec l'IA » lit les sept langues dans un
   seul fichier. Comparer ensuite le résultat aux fichiers d'ici.
2. Images : une par une. La console les range dans l'ordre où elles finissent
   d'arriver, pas dans celui des noms.
3. « Enregistrer comme brouillon ».

## Ce qui reste dans les consoles

Le compte de démonstration et le contact pour les examinateurs, la
confidentialité des données, les pays, le prix, et la classification de Google
Play. `age_rating.json` ne couvre que celle d'Apple.

L'adresse de la politique de confidentialité s'y saisit aussi pour Google Play.
Elle doit rester celle que l'application ouvre depuis ses réglages :
[`PRIVACY.md`](../../PRIVACY.md).
