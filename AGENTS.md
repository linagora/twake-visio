# Agent rules — twake-visio

Instructions for any AI coding agent working in this repository. Read this before
writing code.

This file is the **single source of truth**. `CLAUDE.md` only points back here.

## Two levels of rules

1. **Generic Twake / Cozy conventions** live in
   [linagora/twake-guidelines](https://github.com/linagora/twake-guidelines).
   Claude Code: `/plugin install twake-guidelines@twake-guidelines`.
2. **This repo's own decisions** are below. On conflict, **this file wins here**.

## This app is an OIDC app, not a Cozy Stack app

`meet` authenticates through `lasuite.oidc_login`. There is no Cozy Stack behind it,
so **do not add `cozy-client`, `cozy-pouch-link` or any `cozy-*` dependency**. The
cozy-client query rules in twake-guidelines do not apply here.

## Never a WebView for credentials

Sign-in goes through `expo-web-browser`'s `openAuthSessionAsync`. The app is a public
OIDC client: PKCE only, **never a client_secret**. Redirect scheme is `twakevisio://`,
never `cozy://`.

## Design system: home-grown RN components on transcribed tokens

`twake-mui` and `cozy-ui` are **web (MUI) libraries — do not import them in React
Native**. Use them as a **token reference only**. `src/ui/tokens` is the single source
of style; `react-native-paper` covers standard chrome and is themed from those same
tokens.

No inline styles: never a `style={{…}}` literal, always `StyleSheet.create` fed by the
tokens.

### Le fond de la séance est sombre dans les deux schémas. Paper ne le sait pas.

`call.tsx` force `backgroundDark` quel que soit le schéma système — c'est la convention de
toute la visioconférence, et c'est délibéré. Mais `react-native-paper` fait retomber la
couleur de son texte sur `theme.colors.onSurface`, que `src/ui/theme.ts` fixe à
`textLight` (`#1A1A1A`) en schéma **clair**, lequel est le défaut de la plupart des
appareils.

**Tout composant posé sur cet écran doit donc poser une couleur explicite issue de
`src/ui/tokens`.** Le périmètre B a livré deux composants sans le faire : **1,08:1** de
contraste, du noir sur du noir, un bandeau d'admission dont on ne pouvait pas lire le nom
de la personne qui frappait. Le précédent correct est `stage.tsx:73`.

Cela vaut pour `Text`, pour le `titleStyle` d'un `List.Item` — sa prop `style` ne colore
pas le titre —, pour le `textColor` d'un `Button` en mode `text` ou `outlined`, pour
l'`iconColor` d'un `IconButton`, et pour le `contentContainerStyle` d'un `Modal` — qui
porte le fond de la feuille, sinon **transparent** (`Modal.tsx:243-246`), donc pas seulement
une précaution mais une obligation.

_(Ce paragraphe citait le `contentStyle` d'un `Menu` et le `titleStyle` d'un `Menu.Item`.
Plus aucun `Menu` de Paper ne survit dans `src/` : les trois menus de la barre sont devenus
des feuilles inférieures. La règle est la même, le composant a changé.)_

**Et pour le `rippleColor` de tout `IconButton` ou `TouchableRipple`.** Sans lui, Paper
calcule l'ondulation depuis `theme.colors.onSurface` — le même quasi-noir en schéma clair,
sur le même fond forcé sombre. Le périmètre A a livré ce défaut avec tous ses tests au
vert : **1,13:1** sur `backgroundDark`, le fond de la barre, et **1,08:1** sur
`surfaceDark`, celui d'une feuille. Deux fonds, deux ratios : les confondre est une erreur
que ce dépôt a déjà commise et corrigée. Invisible dans les deux cas — et ce n'est pas de
l'illisibilité, c'est une affordance perdue : aucun retour visuel à l'appui. Voir `controlBar.ts` → `BAR_RIPPLE_COLOR`, et son commentaire pour
le détail : une couleur fournie ici est utilisée telle quelle par Paper (`IconButton/utils.ts`,
`Menu/utils.ts`), sans l'alpha qu'il applique à sa valeur par défaut.

**Et jamais de bouton `disabled` sur cet écran.** `IconButton/utils.ts:88-93` teste
`disabled` **avant** `customIconColor` et rend `theme.colors.onSurfaceDisabled`, un
quasi-noir en thème clair : aucune couleur explicite ne peut le rattraper. Masquer une
commande indisponible, ne pas la griser — le précédent est `participantsPanel.tsx`, qui ne
rend pas les actions de modération plutôt que de les désactiver.

**Aucun test ne peut prouver qu'un texte est lisible** : RNTL ne rastérise rien, donc un
contraste perçu ne se mesure qu'en lisant le thème, le fond et le composant ensemble — ou
sur un appareil.

**Mais un test peut prouver que la couleur explicite n'a pas été retirée**, et celui-là
vaut d'être écrit : `expect(screen.getByTestId(…)).toHaveStyle({ color: tokens.color.textDark })`.
Sans `PaperProvider` ancêtre, un `Text` dépouillé de son style retombe sur
`rgba(28, 27, 31, 1)` — le `neutral10` du thème clair par défaut de Paper. Ce n'est pas la
valeur qu'afficherait l'application réelle, qui retomberait sur son propre `onSurface` ;
mais l'assertion étant une égalité stricte, **n'importe quel repli la fait échouer**. C'est
la cause qu'on garde, pas le symptôme. Précédents : `participantsPanel.spec.tsx` (cinq, le
plus du dépôt), `waitingBanner.spec.tsx`, `cameraMenu.spec.tsx`,
`recordingIndicator.spec.tsx`, `recordingControl.spec.tsx`.

**Deux paquets déclarent ces matchers sous les mêmes noms, et ce n'est pas celui qu'on
croit qui reste en place.** `jest.setup.ts` importe `@testing-library/jest-native/extend-expect`,
chargé par `setupFilesAfterEnv` — donc avant le module de test. Chaque spec importe ensuite
`@testing-library/react-native`, dont `dist/index.js:6` fait lui-même
`require('./matchers/extend-expect')` : un second `expect.extend`, plus tardif, qui
remplace le premier pour tout nom commun. Sur les douze matchers de `jest-native`
(`extend-expect.js`), dix sont ainsi repris par RNTL 14 — `toHaveStyle`,
`toHaveTextContent`, `toBeVisible`, `toBeDisabled`, `toBeEnabled`, `toHaveProp`,
`toContainElement`, `toBeOnTheScreen`, `toBeEmptyElement`, `toHaveAccessibilityValue` — ;
seuls `toHaveAccessibilityState` et `toBeEmpty` restent ceux de `jest-native`, absents du
paquet qui charge en second. Ce n'est pas cosmétique : toute la doctrine ci-dessus tient
sur `toHaveStyle`, et `toHaveTextContent` en hérite la même rigueur dès qu'on lui passe une
chaîne — RNTL compare la chaîne **entière** (`matches()`, `dist/matches.js:8-19`,
`exact = true` par défaut → `normalizedText === normalizedMatcher`), quand `jest-native`
(`dist/utils.js:114-119`) aurait cherché une sous-chaîne par `includes()`. Seule une
**regex** cherche un fragment sous RNTL 14.

**Elle vaut aussi pour la surface**, pas seulement pour le texte posé dessus : un `Modal`
expose sa `Surface` sous le `testID` `` `${testID}-surface` `` (`Modal.tsx:220`), donc
`toHaveStyle({ backgroundColor: tokens.color.surfaceDark })` s'y applique. Précédents :
`bottomSheet.spec.tsx`, `moreMenu.spec.tsx`, `audioOutputControl.spec.tsx`. On force la surface **et** le texte, ou ni l'un ni l'autre — une
surface forcée sous un texte laissé au thème est le pire des trois cas.

**Cette garde vaut pour le texte. Pour une icône, elle dépend de la façon dont l'icône
atteint l'écran, pas de sa nature.** Un glyphe rendu directement avec son propre `testID`
— le précédent est la coche de `sheetCheck.tsx`, gardée par `cameraMenu.spec.tsx` et
`audioOutputControl.spec.tsx` — est un `Text` comme un autre, donc joignable. L'`iconColor`
d'un `IconButton` à icône-chaîne (`icon="dots-vertical"`, le cas par défaut) ne l'est
**jamais** : `IconButton.tsx:211` rend `<IconComponent color={iconColor} source={icon} />`
**sans lui transmettre de `testID`**, et le chemin par défaut pose en plus
`accessibilityElementsHidden`. Aucun des six `IconButton` de la barre ne garde son
`iconColor`, `leave-btn` compris ; n'en fabrique pas un. Passer `icon` en fonction rendrait
la garde possible, mais c'est un changement d'architecture, pas une correction de test.

**`Button` fait un autre choix que `IconButton` pour son propre contenu — un composant
différent, pas une exception à la borne qui précède.** `Button.tsx:405` (react-native-paper
5.15.3) pose ``testID={`${testID}-text`}`` sur son `Text` interne, donc
`toHaveStyle({ color: … })` s'y applique bien — `textColor` compris, pour ses variantes
`text` et `outlined`. Précédents : `handBanner.spec.tsx:72` et `waitingBanner.spec.tsx:107`.
L'absence de ce fait a produit une affirmation fausse dans un plan d'implémentation,
rattrapée seulement parce qu'un implémenteur a refusé de la croire et l'a vérifiée à la
source. `` `${testID}-text` `` reste une convention **interne** à Paper, pas un contrat
d'API : une montée de version peut la renommer sans préavis, et le rouge de la suite serait
alors le seul signal.

_(Ce paragraphe citait aussi les trois boutons de modération de `participantsPanel.spec.tsx`.
Ils sont devenus des `SheetRow` dans une feuille, qui expose `` `${testID}-title` `` : la
règle est la même, le composant a changé.)_

### La borne de l'`IconButton` n'est pas une bizarrerie de ce composant. C'est la règle.

Généralisation de ce qui précède, et **la seule chose à retenir** de tout ce passage :

> **Une prop qu'un composant CONSOMME lui-même n'atteint jamais l'élément hôte.** Il la
> déstructure avant de répandre le reste, donc `props.<nom>` sur le nœud que rend une
> requête vaut `undefined` — et une assertion dessus est **verte dans les deux états**.

Trois instances mesurées le 2026-08-01, dans les sources, sur trois composants sans rapport
entre eux :

| Composant                             | Déstructure             | Vu sur l'élément hôte |
| ------------------------------------- | ----------------------- | --------------------- |
| `Badge` (Paper)                       | `visible = true, …rest` | `undefined`           |
| `Snackbar` (Paper)                    | `visible, …rest`        | `undefined`           |
| `KeyboardAvoidingView` (react-native) | `behavior, …props`      | `undefined`           |

Deux implémenteurs l'ont rencontrée le même jour sans se parler, sur `Badge` et sur
`Snackbar`. Un plan s'appuyait sur `props.visible` **quatre fois** ; les quatre assertions
auraient été vertes contre une implémentation nulle.

**Ce qu'il faut faire à la place** : assertir sur une conséquence OBSERVABLE — rendu ou non
rendu (`queryByTestId(…)).toBe(null)`), un style composé, un texte. « Rendu ou pas rendu »
a en plus l'avantage de sortir un « 0 » parasite de l'arbre d'accessibilité.

**Comment le détecter avant d'écrire le test** : ouvrir le composant et lire sa
déstructuration. Si le nom y figure, il n'ira pas plus loin. C'est deux lignes à lire, et
c'est la seule façon — le test, lui, ne le dira jamais.

**Et jamais pour `rippleColor`** — ne la cherche pas là non plus, elle est hors de portée
pour une autre raison. Le préréglage Jest fixe `Platform.OS` à `'ios'`,
donc `TouchableRipple.supported` (`TouchableRipple.native.tsx:130`) est faux et la branche
empruntée n'expose la couleur que dans une vue d'ondulation **transitoire**, conditionnée
par `pressed`. `jest.replaceProperty(Platform, 'OS', 'android')` — l'idiome pourtant en
usage dans `audioRoute.spec.ts` — **ne suffit pas** : cette constante est calculée une fois
au chargement du module, avant qu'aucun corps de test ne s'exécute. Il faudrait
`jest.resetModules()` et un ré-import isolé. Aucun des composants de la barre n'a un tel
test ; n'en fabrique pas un.

## Instance discovery has a deliberate fallback

`/api/v1.0/config/` is the contract. `resolveOidcFromRedirect()` is a non-contractual
fallback reading the `Location` header of `/api/v1.0/authenticate/`. Delete it once
every target instance exposes `config.oidc`. WebFinger is **not** served by meet
instances, so the twake-mobile-login discovery path does not apply.

## Room access level is a product requirement, not a detail

A room creator must not need to be present for the meeting to start. `restricted`
breaks this outright and `trusted` breaks it for external guests. The creation screen
always states the consequence in plain language, never just the raw level name.
`perform_create` grants `owner` to the creator alone, so co-organizers must be added
via `POST /resource-accesses/`.

## Expo SDK: this app runs ahead of twake-drive-mobile, deliberately

This app is on **Expo SDK 57 / RN 0.86**, `twake-drive-mobile` is on SDK 54 / RN 0.81.
That is a chosen divergence, not drift: a greenfield app starting three majors behind
would begin its life already needing an upgrade. Do not "align" the two by downgrading
this repo.

## `.npmrc` carries `legacy-peer-deps=true` for one bounded reason

`@livekit/components-react` pulls `react-dom` — a **web** package never executed in a
native build — whose peer wants a newer React patch than Expo pins. The alternative,
`overrides` / `resolutions`, is explicitly forbidden by `twake-package-manager-audit`.
**Do not widen this setting to paper over any other conflict**, and revisit it whenever
LiveKit or Expo bumps React.

### The reason is bounded. The effect is not.

`legacy-peer-deps=true` makes npm behave like npm v6: it installs **no peer dependency
at all, ever**. Not just `react-dom` — every peer of every package. A missing peer stays
invisible until something reaches for it, so it surfaces as an unrelated failure, far
from its cause. It has bitten three times:

| Missing peer                                              | Wanted by                                           | How it surfaced                                 |
| --------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------------- |
| `test-renderer`                                           | `@testing-library/react-native` 14                  | the first screen spec could not load the module |
| `react-native-nitro-modules`                              | `react-native-mmkv` 4                               | the first native build failed in Gradle         |
| `react-native-gesture-handler`, `react-native-reanimated` | `react-native-drawer-layout`, pulled by expo-router | found by sweeping, before they could bite       |

Adding the last two pulled in `react-native-worklets`, and that one pulled in
`@react-native/metro-config` — each absent for the same reason, each revealed only by
installing the one before it.

**So when something fails in a way that makes no sense — a module that cannot be found,
a Gradle project that does not exist, a native crash on a screen that used to work —
suspect a missing peer before suspecting your own code.** Sweep the tree rather than
guessing: walk `node_modules/*/package.json`, collect every non-optional
`peerDependencies` key, and report the ones with no directory of their own. Ignore the
web-only hits (`react-dom`, `@testing-library/dom`, `@types/dom-mediacapture-record`) —
those are the bounded reason above, and they are never executed in a native build.

Install with `npx expo install`, never `npm install`, so the version matches the Expo
SDK instead of being whatever was published last.

## `patches/` carries fixes that upstream has not released yet

`patch-package` applies them after every install. On Android an Expo module ships
already compiled, in its `local-maven-repo`: a patch to its sources then changes
**nothing, silently**, unless `package.json` also lists the module under
`expo.autolinking.android.buildFromSource`. `patches/prebuiltModules.spec.ts` guards it.

| Patch              | Without it                                                                                                                                       | Drop it when                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `expo-web-browser` | after an update or a kill of the app while a sign-in page is open, the next sign-in comes back at once as cancelled, or shows the page left open | [expo#53580](https://github.com/expo/expo/pull/53580) is installed |

## Commit subject case

`@commitlint/config-conventional` forbids sentence-case subjects by default, which
contradicts `twake-git-conventions` ("imperative mood with sentence-case"). The repo
overrides `subject-case` to permit it. The guideline wins; the default is wrong for us.

## Native build

Continuous native generation: `android/` and `ios/` are gitignored and produced by
`expo prebuild`. All native config goes through config plugins. **Do not commit the
native directories.** Note this diverges from `twake-drive-mobile`, which maintains
them by hand.

The iOS Simulator cannot publish camera or microphone — iOS testing needs a device.

### Deux JDK sont installés, et le défaut CASSE la compilation Android

Mesuré le 2026-08-02. `java -version` rend **24.0.2**, et Temurin **21** est
présent à côté. Compiler avec le 24 fait échouer la configuration CMake sur :

```
Execution failed for task ':react-native-nitro-modules:configureCMakeDebug[arm64-v8a]'.
> WARNING: A restricted method in java.lang.System has been called
Caused by: java.lang.IllegalStateException
```

**Le message ne nomme ni Java ni le JDK.** Le 24 émet cet avertissement sur la
sortie que l'AGP parse pour configurer CMake ; le parseur ne sait qu'en faire et
lève. Rien dans la trace ne mène à la version de Java, et rien dans le code n'est
en cause.

    export JAVA_HOME=/Library/Java/JavaVirtualMachines/temurin-21.jdk/Contents/Home

**Et un code de sortie 143 n'est PAS un échec de compilation** : c'est 128 + 15,
donc `SIGTERM` — la compilation a été tuée. Lu trop vite, il envoie chercher un
bug dans du C++ qui compilait très bien. Une compilation Android longue doit être
détachée (`nohup … & disown`) de tout ordonnanceur susceptible de la faucher.

**Enfin, la bâtisse CMake vit DANS `node_modules`**
(`node_modules/react-native-nitro-modules/android/.cxx`). Un worktree dont
`node_modules` est un lien symbolique vers le dépôt principal — la convention de
ce dépôt — la PARTAGE donc avec lui. Le lien est sûr pour du JavaScript ; deux
compilations natives simultanées se disputeraient le même répertoire.

## Mesurer sur appareil : une sonde muette n'est pas une mesure

Trois fausses conclusions en une journée, le 2026-08-02, toutes de la même forme — **la sonde
n'avait rien rendu, ou le stimulus n'avait pas eu lieu, et le vide a été lu comme une
valeur.**

| ce qui a été « mesuré »                           | ce qui s'était réellement passé                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `dumpsys audio` lisant `mode (internal) = NORMAL` | cette chaîne **n'existe pas** dans `dumpsys audio` sur cet appareil ; les lignes réelles sont `Requested mode` et `Actual mode`, et elles disaient l'inverse |
| une demi-journée de débogage Bluetooth            | le casque n'était pas connecté — la tentative avait échoué (`CONNECTING → DISCONNECTED`) sans rien signaler                                                  |
| une sonde du journal caméra                       | son motif de `grep` ne pouvait pas correspondre au format réel (`15:09:29 :`) : elle rendait vide **avant comme après** le stimulus                          |

La première a été écrite dans une mémoire, un commentaire de code **et** une spécification.
Il a fallu corriger les trois.

**Deux vérifications, dans cet ordre, avant de lire une réponse :**

- **L'instrument rend-il quelque chose quand la réponse est connue ?** Un contrôle positif.
  Le détecteur de tuile figée n'a valu qu'une fois qu'une animation garantie lui a fait dire
  « vivante ».
- **Le stimulus a-t-il eu lieu ?** Le lire dans une source **indépendante** de celle qu'on
  mesure : `topResumedActivity` pour un passage en arrière-plan, `STATE_CONNECTED` du journal
  Bluetooth pour un casque, le `pid` du processus pour distinguer un retour d'un
  redémarrage.

**Et une mesure éparse ne vaut pas une série.** Trois cycles avaient donné deux reprises, de
quoi croire à une intermittence et chercher une cause de course. À conditions fixées, c'était
**0 sur 6**.

### Des signaux qui mentent, et qu'on a payés

Chacun a l'air juste, se lit sans alerte, et ne dit pas ce qu'on croit. Tous mesurés sur
appareil le 2026-08-02 ; le détail est dans
`docs/superpowers/specs/2026-08-02-interruption-recovery.md` et
`…-audio-output-by-device-design.md`.

| le signal                                           | ce qu'il a l'air de dire             | ce qu'il dit vraiment                                                                                                                                      |
| --------------------------------------------------- | ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mediaStreamTrack.readyState` / `muted` / `enabled` | la capture est vivante               | **rien** : les trois gardent leurs valeurs saines APRÈS qu'une autre application a évincé le client caméra. Toute garde de reprise bâtie dessus est inerte |
| `setCameraEnabled(true)`, `restartTrack()`          | rallume la caméra                    | LiveKit ouvre SA caméra, **sans l'effet d'arrière-plan** : le flou part en silence. Un seul chemin, `src/call/camera.ts`                                   |
| `LocalTrack.handleAppVisibilityChanged()`           | LiveKit reprend la capture au retour | du **code mort** en React Native : `addAppVisibilityListener()` le câble sur `document.visibilitychange`, sous une garde `isWeb()`                         |
| `addOnCommunicationDeviceChangedListener`           | un appareil a été branché            | un changement de **route**, et rien d'autre. Pour un branchement, c'est `registerAudioDeviceCallback`                                                      |
| tout `AppState` autre que `'active'`                | l'application est partie             | `'inactive'` n'est émis **que par iOS**, pour des interactions passagères qui ne retirent aucune capture                                                   |
| `import { t } from 'i18next'` — que le lint SUGGÈRE | équivalent à `i18next.t(…)`          | une méthode **non liée** (`const t = instance.t`, sans `.bind`) : `this` vaut `undefined` en ESM, et l'appel jette                                         |
| `new URL(…)` dans un `try`/`catch`                  | valide l'entrée                      | **sous Jest seulement.** L'application exécute un autre `URL` que Node — voir la section ci-dessous, c'est le piège le plus cher de ce dépôt               |

### Jest et l'application n'exécutent PAS le même `URL`

Mesuré le 2026-08-05, et il a coûté quatre défauts d'un coup — dont une
régression sur le chemin **authentifié**, trouvée seulement par la revue finale.

Jest tourne sur le `URL` de Node, conforme WHATWG. L'application tourne sur celui
de React Native (`Libraries/Blob/URL.js`), **posé en global** par
`Libraries/Core/setUpXHR.js:35` (`polyfillGlobal('URL', …)`). Ce dernier est bâti
sur des expressions régulières, et ses accesseurs valent
`/^https?:\/\/(?:[^@]+@)?([^:\/?#]+)/` — donc **http(s) uniquement**, et une
classe de caractères qui **accepte les espaces**.

| entrée                           | Node (ce que Jest teste) | React Native (ce que la personne exécute) |
| -------------------------------- | ------------------------ | ----------------------------------------- |
| `https://mon serveur`            | **jette**                | `hostname = "mon serveur"`                |
| `twakevisio://room/abc-defg-hij` | `host = "room"`          | `host = ""`                               |
| `https://MEET.ACME.com/x`        | `hostname` MINUSCULÉ     | `hostname = "MEET.ACME.com"`              |

Trois conséquences, toutes constatées :

- **Un `try`/`catch` autour de `new URL` ne refuse presque rien sur appareil.** Une
  adresse saisie à la main était acceptée avec ses espaces, la session s'ouvrait
  sur `https://mon serveur`, et l'écran annonçait ensuite une panne **réseau**
  là où c'était l'adresse qui était fausse. Valider un hôte demande un **prédicat
  explicite**, jamais l'espoir que `new URL` jette.
- **Un `.toLowerCase()` sur un hôte est PORTEUR**, alors qu'il paraît redondant
  sous Node. Un test qui le gardait a été supprimé ici comme « vide » : il l'était
  sous Node, il ne l'est pas sur appareil. La mesure était juste, le moteur
  mesuré était le mauvais.
- **`URL` ne sait rien lire d'un schéma non-http sur appareil** — ni l'hôte, ni le
  CHEMIN. Pour `twakevisio://room/abc-defg-hij`, React Native rend `protocol`
  correctement, mais `host = ''` et `pathname = '/'` : le slug lui-même est
  irrécupérable. Une branche bâtie dessus est morte, et son test unitaire vert.
  C'était le cas de `twakevisio://` dans `deepLinks.ts` jusqu'au 2026-08-05.
  **Corrigé** en n'utilisant plus `URL` du tout pour ce cas : `slugFromAppLink`
  lit la chaîne brute par une regex, seule façon que les deux moteurs se
  comportent pareil. `protocol` est le seul accesseur de ce polyfill qui ne soit
  pas ancré sur `^https?://`, donc le seul auquel on puisse se fier.

> **Donc : quand une logique dépend de `URL`, teste-la contre le moteur de
> React Native.** Il se charge sous Jest —
> `const { URL: RNURL } = require('react-native/Libraries/Blob/URL')` — et se
> substitue à `globalThis.URL` le temps d'un `describe`, à **restaurer** ensuite,
> faute de quoi la substitution fuit vers les suites voisines. Précédents :
> `joinSheet.spec.tsx` et `pasted.spec.ts`.

**Et le `PID` du journal caméra distingue trois choses qu'il faut distinguer :**

| ce qu'on lit dans `dumpsys media.camera`                            | ce que c'est                                                      |
| ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `DISCONNECT … (PID 0)`                                              | le **système** retire — arrière-plan sans service de premier plan |
| `DISCONNECT … (PID <le nôtre>)`                                     | **nous** relâchons — caméra coupée, départ, ou reprise au retour  |
| `DISCONNECT … (le nôtre)` puis un `CONNECT` d'une autre application | une autre application **évince**                                  |

Confondre les deux premiers a failli faire conclure qu'un service de premier plan tout neuf
ne servait à rien.

### Le Pixel 10 Pro Fold a TROIS écrans, et l'application n'est pas toujours sur celui qu'on capture

Mesuré le 2026-08-03, six allers-retours perdus. `screencap` et `uiautomator dump` rendaient
une page **blanche** — un seul bouton flottant « Tools » dans tout l'arbre d'accessibilité —
alors que l'application tournait, que `topResumedActivity` la nommait, que le journal
montrait MMKV chargeant ses comptes, et que le paquet servait un bundle de 12 Mo en `200`.
Rien ne mentait ; je regardais le mauvais écran.

`adb shell dumpsys display | grep mUniqueId` les énumère. Sur cet appareil :

| écran                            | `-d` à passer          | quand                                                            |
| -------------------------------- | ---------------------- | ---------------------------------------------------------------- |
| Outer Display (1080×2364)        | `4619827677550801153`  | téléphone plié — `mState=ON`                                     |
| Inner Display (2076×2152)        | `4619827677550801152`  | téléphone déplié                                                 |
| **virtuel `scrcpy`** (1080×2360) | `11529215049685854924` | **quand `scrcpy --new-display` tourne : c'est là que l'app vit** |

L'identifiant du virtuel **change à chaque lancement de `scrcpy`** : ne le code jamais en
dur, relis-le. Et `am force-stop` + `monkey` relance l'activité sur l'écran **par défaut**,
donc déplace l'application hors de la fenêtre que la personne regarde — préférer le
rechargement à chaud de Metro, qui ne déplace rien.

**Le signe qui distingue « écran vide » de « mauvais écran » :** un arbre d'accessibilité
qui contient les vues de l'application (`package=com.linagora.twakevisio`, un `ComposeView`)
mais **aucun texte**. Une application réellement plantée n'a pas d'arbre du tout ; une
application qui rend ailleurs en a un, vide.

## Internationalisation

Seven locales (`en fr es it de vi ru`), all filled before merge. No hardcoded
user-facing string. `src/i18n/index.spec.ts` fails if a key is missing anywhere.

Les textes que le **système** affiche, comme les demandes d'accès à la caméra et au
micro de l'iPhone, vivent dans `src/i18n/native`, un fichier par langue. `app.json`
déclare les sept langues aux deux systèmes, et `src/i18n/native.spec.ts` échoue si une
langue ou un texte y manque.

## Ce qui est versionné, et ce qui ne l'est pas

`docs/superpowers/` **est versionné** : les spécifications et les plans d'implémentation
sont des documents de conception, au même titre que ce fichier. Ils portent des faits
mesurés — motifs d'URL relevés dans un bundle, versions de serveur lues dans une réponse,
limites de débit lues dans une configuration — que rien d'autre ne consigne, et un
implémenteur travaille depuis eux.

`.superpowers/` **est ignoré** : ledgers, briefs, rapports et paquets de revue d'une
exécution. Éphémère par nature, régénérable, sans valeur une fois la branche fusionnée.

La distinction a été payée. Sortir `docs/superpowers/` du suivi a coûté, en une journée :
les prérequis d'enregistrement OIDC disparus du dépôt et rapatriés dans le `README` en
catastrophe, une spécification qu'un relecteur ne pouvait pas ouvrir depuis GitHub, un plan
à recopier à la main dans chaque worktree — et la **perte effective** du plan du socle et
de son document de conception, 5363 lignes effacées du disque par une fusion, récupérées
depuis l'historique.

Un document qu'aucune branche ne porte ne suit pas les worktrees, ne survit pas à un clone,
et disparaît sans bruit à la première fusion qui le supprime.

### Le code de test qu'un plan prescrit doit avoir été EXÉCUTÉ, pas seulement relu

Le plan du partage d'écran s'est révélé faux **sept fois** en six tâches. Cinq de ces
erreurs ont la même cause : **du code de test cité sans avoir été ouvert ni exécuté** —
noms d'aides inventés, forme de retour d'une aide mal lue, relevé de constructeurs faux,
commentaire d'ordre d'insertion recopié à l'envers, et un `jest.spyOn` qui n'atteignait pas
le composant.

Un extrait qui jette un `TypeError`, qui espionne le mauvais objet ou qui appelle une aide
avec la mauvaise forme est **indiscernable par lecture** d'un extrait qui marche. Et le
pire des cinq — le `spyOn` — produisait une suite **à moitié verte**, donc _plus_
convaincante qu'une suite rouge.

> **Avant d'écrire un extrait de test dans un plan : `npx jest <fichier>` sur une copie
> jetable, contre HEAD. Il doit échouer, et échouer de la bonne façon.** Quelques secondes
> par tâche.

### Un plan versionné se corrige à la FIN, une fois, contre le code livré

Les deux dernières erreurs du même plan — une contradiction entre son Step 1 et son Step 3,
et cinq comptes de tests périmés — viennent d'un plan **jamais relu comme un tout**. La
correction faite **au milieu** du lot en donne la preuve involontaire : elle a été périmée
deux tâches plus loin par une décision de la tâche 4, et il a fallu la refaire.

Et un errata placé en tête de document **n'atteint personne** : `scripts/task-brief PLAN N`
n'extrait que le texte d'une seule tâche. La correction qui compte est celle qu'on pose
**dans la tâche**, à l'endroit du code fautif.

### Une règle écrite dans un commentaire crée une dette à CHAQUE endroit qui la cite

Quatre fois en deux jours, sur la même règle — celle qui dit ce qui survit au plein écran.
Chaque fois, le commentaire était faux le lendemain, et chaque fois la cause était la même.

| #   | Ce qui était écrit                                                                                | Pourquoi c'était faux                                                             |
| --- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | « survit ce qui n'offre aucune COMMANDE »                                                         | `RecordingIndicator` n'en offre aucune et il est masqué                           |
| 2   | « survit ce dont l'absence rendrait l'écran TROMPEUR »                                            | une main levée est _manquée_, pas trompeuse, et elle survit                       |
| 3   | « à l'inverse des trois bandeaux » (commentaire de la reconnexion)                                | le garde-fou n'en contient plus que deux                                          |
| 4   | « pour la même raison que les trois bandeaux : une tuile et rien d'autre » (calque des réactions) | cite **verbatim la règle abrogée**, vingt lignes sous le commentaire qui l'abroge |

Les deux premières viennent d'un critère **déduit d'un seul cas** au lieu d'être vérifié
contre l'ensemble. Un critère est une affirmation universelle : il ne s'écrit qu'après avoir
été confronté à **toutes** les surfaces, y compris celles qu'on ne touche pas.

Les deux suivantes viennent d'ailleurs, et c'est la vraie leçon :

> **Un site qui CITE la règle en dépend autant qu'un site qui l'applique.** Le calque des
> réactions ne bougeait pas — c'est précisément pour ça que personne ne l'a relu.

Le réflexe qui les aurait toutes attrapées est mécanique, et il ne demande aucun jugement :
**avant de livrer un changement de règle, `grep` la formulation abrogée dans tout `src/`**, et
traiter chaque occurrence comme un site à corriger. Ici, chercher « une tuile et rien
d'autre » ou « trois bandeaux » suffisait.

## Tests

`*.spec.ts` / `*.spec.tsx`, colocated. No snapshots. Bar: `npm test`,
`npm run typecheck`, `npm run lint` green.

### Un test par conditionnelle, dont la fixture rend la condition vraie ET fausse

Le lot du partage d'écran a produit **huit trous de couverture**, tous invisibles à la
lecture et tous trouvés par mutation. Ce ne sont pas huit erreurs : c'est **une erreur
répétée huit fois**, et elle a toujours la même forme.

> **Le test assertait un RÉSULTAT sans jamais faire varier la valeur sur laquelle le code
> BRANCHE.**

`sinceFor` sans horloge qui avance, `forgetAbsent` sans sid qui revienne, `mirror` et
`Tile.source` sans fixture jamais `'screen'`, le départage à égalité avec deux instants
toujours distincts, le cadrage avec des fixtures homogènes, et trois des cinq bascules de
`landscape`. Chaque fois, la même chose : l'implémentation aurait pu être une constante.

C'est détectable **à l'écriture**, pas seulement par mutation : **compter les
conditionnelles, exiger un test par conditionnelle dont la fixture rend la condition vraie
_et_ fausse, et dont l'assertion observe la valeur que cette condition sélectionne.**
`stage.tsx` fait dépendre **cinq** endroits de `landscape` ; le plan proposait **une**
mutation et deux tests. Le compte était faisable avant d'écrire la tâche.

### Recenser aussi les EFFETS, pas seulement les branches

Le recensement ci-dessus indexe les **décisions**. Le lot des panneaux a produit trois trous
qu'il n'a pas vus, tous dans des **effets** : `onPress={() => { setVisible(false); onSelect(x); }}`
ne contient aucune conditionnelle — ce sont deux instructions, et les tests n'en observaient
qu'une. La feuille ne se refermait donc pas, et rien ne rougissait.

> **Pour chaque rappel passé à un élément pressable, énumérer les INSTRUCTIONS de son corps :
> chacune est une cible de mutation qui veut sa propre assertion. Si le nombre d'instructions
> d'un gestionnaire dépasse le nombre d'assertions qui le nomment, il y a un trou par
> construction.** Le test est mécanique, il ne demande aucun jugement.

**Et une conditionnelle qui choisit entre des RAPPELS veut une ligne par fournisseur.** C'est
le cas que le recensement rate le plus sûrement, parce qu'il a l'air couvert : le troisième
trou vivait sous une conditionnelle marquée « gardée, et exemplairement » — et cette marque
était juste. `recordingControl.spec.tsx` prouve que le bon _emplacement_ est appelé, avec des
`jest.fn()`. Cela ne peut pas prouver ce que fait la fonction **fournie**. Le vrai `onStop`
est une fermeture de `moreMenu.tsx`, et la fixture par défaut de ce fichier ne sélectionnait
que `onStart`. Donc : une ligne par site d'appel, **nommant la fixture qui l'atteint**
(`IDLE` → `onStart`, `STARTING` → `onStop`).

**Enfin, écrire les tableaux de mutations par MOTIF, puis les multiplier par les fichiers qui
l'instancient.** Écrits par fichier, ils omettent : la même mutation figurait au tableau d'une
tâche et était purement absente de celui de la suivante, pour un code structurellement
identique. Deux implémenteurs l'ont retrouvée par analogie ; le troisième trou, personne
n'aurait pu.

### Muter la branche, jamais le prédicat qui l'alimente

C'est ce qui distingue une mutation qui prouve d'une mutation qui rassure. Figer
`landscape` rougit dès qu'**une seule** des cinq branches est observée — d'où la fausse
assurance : trois branches sur cinq n'étaient gardées par rien et la mutation passait
quand même au rouge. Muter `styles.filmstripColumn → styles.filmstrip` ne rougissait
**rien**, et c'est cette mutation-là qui disait la vérité.

Une mutation en amont du branchement teste la **somme** des gardes. Une mutation sur la
branche teste **cette** garde. Seule la seconde localise un trou.

### Un composant à toi ne doit JAMAIS nommer une prop comme l'événement d'un composant hôte

Mesuré sur ce dépôt, et invisible autrement. `fireEvent.press` de RNTL 14 ne se contente pas
de chercher un gestionnaire sur l'élément visé : il **remonte l'arbre de fibres React**
(`findEventHandlerFromFiber`) et ne s'arrête qu'au premier ancêtre **hôte** rencontré. Or ni
`Pressable` ni un composant à nous ne sont des composants hôtes.

Conséquence : un `VideoTile` qui recevait une prop nommée `onPress` — le même nom que celui
de `Pressable` — voyait `fireEvent.press` trouver et appeler la fermeture **sur sa propre
fibre**, sans jamais traverser son corps. Le test passait donc que le composant transmette
la prop ou non.

**Mesuré : la mutation « ne pas câbler `onPress` au `Pressable` » donnait ZÉRO rouge.**
Renommer la prop en `onTilePress` a restauré la détection — **quatre rouges** sur la même
mutation. La même cécité frappait `onLongPress`, et serait restée invisible jusqu'à ce
qu'un consommateur en dépende.

> **Donc : préfixe les props de geste de tes propres composants** (`onTilePress`,
> `onRowPress`), et ne reprends jamais tels quels `onPress`, `onLongPress`, `onChangeText`.
> Un nom repris rend le test **vert par accident**, et aucune relecture ne le voit.

### Espionner un export de module : `import * as X` ne suffit pas, et c'est indétectable

`jest.spyOn(RN, 'useWindowDimensions')` posé sur `import * as RN from 'react-native'`
**n'atteint pas le composant**. Le `_interopRequireWildcard` de Babel copie les
**descripteurs d'accesseur** du module dans un objet de namespace distinct : avant tout
espion, les deux objets exposent donc la même fonction — `raw.fn === ns.fn` rend `true`,
et rien n'a l'air anormal. La divergence naît **au moment du `spyOn`** : la propriété étant
`configurable`, jest la redéfinit **sur la copie seule**, et l'objet brut que lit l'import
nommé du composant garde son getter d'origine. L'espion est réel, il fonctionne, et il est
posé sur un objet que le composant ne touche jamais.

**Le piège ne rend pas la suite verte. Il rend définitivement vertes les assertions qui
tombent sur la valeur par défaut.** Mesuré : sur six tests d'orientation écrits ainsi, les
trois qui attendaient le paysage échouaient bruyamment, et les trois qui attendaient le
portrait passaient **à vide** — ils auraient passé contre une implémentation nulle, la prop
valant déjà `true`. Un copier-coller se fait donc attraper, mais par le mauvais test, et la
moitié de la suite reste du poids mort à jamais.

La forme qui marche est `const RN: typeof import('react-native') = require('react-native');`
— précédents : `src/auth/accounts.spec.ts:162-165` et `src/screens/room/stage.spec.tsx`. Elle
demande un `eslint-disable-next-line @typescript-eslint/no-require-imports`, ciblé sur la
seule ligne, avec son motif écrit au-dessus.

**Mais le titre de cette section est trop large, et le prendre au pied de la lettre ferait
réécrire des specs qui marchent.** Le piège tient à la forme du module espionné, pas au
`import * as` :

| module espionné                                | `__esModule`                                                                           | `jest.spyOn` atteint-il le sujet ?     |
| ---------------------------------------------- | -------------------------------------------------------------------------------------- | -------------------------------------- |
| `react-native`                                 | **non**, et ses exports sont des accesseurs (`get ActivityIndicator()`, `index.js:34`) | **non** — l'interop fabrique une copie |
| nos propres modules (`src/call/audioRoute`, …) | oui                                                                                    | **oui**                                |

`src/screens/room/call.spec.tsx` fait `import * as audioRoute` et espionne une douzaine de
ses fonctions ; ces assertions attrapent bien les mutations — vérifié le 2026-08-02 en
mutant `callControlBar.tsx`, elles rougissent. Ne les convertis pas en `require`.

**Le départage ne se raisonne pas, il se mesure : mute l'implémentation et regarde si
l'espion l'attrape.** C'est la seule façon de savoir de quel côté de la table on est, et
c'est deux minutes.

**Et un fichier qui espionne un objet de module partagé doit appeler `jest.restoreAllMocks()`
dans son `beforeEach`.** Dix-huit fichiers de spec le font déjà ; celui qui l'oublie laisse
son dernier bouchon fuir vers les tests suivants, qui lisent alors une dimension qu'ils n'ont
pas posée. Inoffensif tant que personne n'ajoute un test de disposition à la suite — et
invisible le jour où quelqu'un le fait.

**`@testing-library/react-native` 14 is asynchronous.** `render`, `fireEvent` and its
`.press` / `.changeText` shorthands, `renderHook` and `cleanup` all return promises
since RNTL moved onto the `test-renderer` package. Every call needs `await`. Forget it
and `render` never binds `screen`, so the next query throws ``render` function has not
been called` — and `tsc` will not warn you, because an unawaited promise is a valid
expression statement. RNTL 14 also needs `test-renderer` as an explicit devDependency:
`legacy-peer-deps=true` means npm never installs a peer on its own.

## The `unknown` double-assertion ban has one exception: spec files

The project bans `x as unknown as T`, and `eslint.config.js` enforces that ban — but
**`*.spec.ts` / `*.spec.tsx` files are exempt**. The reason: mocking `global.fetch` in
tests requires `as unknown as typeof fetch`, and the project's own test suite uses that
pattern throughout. The exemption is scoped to test files only and has been verified
not to leak into application code; the `enum` and `export default` bans still apply
inside test files. Anyone tempted to widen the exemption beyond spec files should
instead type the mock properly.

## The `export default` ban has one exception: route files under `app/`

The project rule is named exports only, never `export default` — and
`eslint.config.js` enforces it. The one exception is files under `app/`, where
**expo-router requires a default export** to discover a route. The exception is
enforced by a scoped eslint block matching `app/**/*.ts(x)` and extends to nothing in
`src/`. A file that moves out of `app/` must lose its default export on the way.

## Screens live in `src/screens`; `app/` holds thin routes only

expo-router's `require.context` pulls **every** `.tsx` under `app/` into the bundle and
excludes only `+api`, `+html` and `+middleware` — there is no test-file convention it
honours. A spec colocated under `app/` therefore becomes a route _and_ drags
`@testing-library/react-native` into the production graph, where Metro dies on its
`require("console")`. This is a build failure, not a warning.

So an `app/` route file contains one line and no logic:

```tsx
export { WelcomeScreen as default } from 'src/screens/welcome';
```

The screen itself is a named export in `src/screens/`, mirroring the route path
(`app/room/create.tsx` → `src/screens/room/create.tsx`), with its spec beside it.
Colocation is preserved; the sweep never sees it. `_layout.tsx` and pure redirects like
`index.tsx` are genuine routing and stay in `app/`.

## Agent skills

### Issue tracker

GitHub Issues on `linagora/twake-visio`, through `gh`. A spec lives in its issue
during the work; the implementation PR versions its final text in
`docs/superpowers/specs/`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels, each named after its role. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the repo root, created when first
needed. See `docs/agents/domain.md`.
