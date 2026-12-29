# Règles de confidentialité de Twake Visio

**Dernière mise à jour : 29 décembre 2026.** Version de l'application concernée :
1.0.0 et suivantes.

Twake Visio est une application de visioconférence éditée par **LINAGORA**. Elle
est **cliente** : elle ne possède aucun serveur propre. Vous la connectez à une
instance de votre choix, et c'est cette instance qui héberge vos salons, vos
comptes et vos réunions.

Ce document dit ce que l'application fait de vos données. Il est vérifiable :
[le code est public](https://github.com/linagora/twake-visio), sous licence
AGPL-3.0.

## En une phrase

**L'application ne collecte rien pour son éditeur** : ni publicité, ni mesure
d'audience, ni rapport de plantage. Ce qu'elle transmet va aux services de
l'instance à laquelle vous vous connectez.

Une seule exception, sur Android : le composant de Google qui calcule
l'arrière-plan lui envoie des données techniques, jamais vos images. Le détail
est plus bas.

## Ce qui reste sur votre appareil

L'application garde ces informations sur votre téléphone. Si la sauvegarde de
celui-ci (iCloud ou Google) est activée, elle peut les inclure.

| donnée                                                                                              | où                                                            |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| jetons de connexion                                                                                 | trousseau du système : Keychain sur iOS, Keystore sur Android |
| votre adresse e-mail, votre nom affiché et l'adresse de votre instance                              | stockage privé de l'application                               |
| le nom saisi pour entrer en invité                                                                  | stockage privé de l'application                               |
| historique de vos réunions : identifiant du salon, titre, heure d'arrivée et de fin, 200 max        | stockage privé de l'application                               |
| préférences : langue, micro et caméra coupés à l'entrée, niveau d'accès par défaut, délai de rappel | stockage privé de l'application                               |
| rappels de réunion, si vous les activez : titre et heure                                            | notifications programmées du système                          |

Se déconnecter efface les jetons et le compte. Désinstaller l'application efface
le reste. Sur iPhone, déconnectez-vous avant de désinstaller : le trousseau du
système peut sinon garder les jetons.

## Ce qui part sur le réseau, et vers qui

L'application parle aux services de **l'instance que vous choisissez**.

**Votre fournisseur d'identité**, pour vous connecter. L'application utilise
OpenID Connect avec PKCE. Elle n'affiche jamais de formulaire de mot de passe :
c'est le navigateur du système qui ouvre la page de votre organisation, et
l'application ne voit jamais votre mot de passe. Si vous avez saisi votre adresse
e-mail pour trouver votre serveur, elle est transmise à cette page pour la
préremplir.

**Le serveur meet de votre instance**, pour créer et rejoindre des salons, lire
la liste des participants et modérer. Le nom sous lequel vous entrez est visible
des autres participants.

**Le serveur temps réel LiveKit de votre instance**, pour le son, l'image, le
partage d'écran, la discussion, les réactions et la main levée pendant une
réunion. Ces flux sont chiffrés en transit.

**L'agenda de votre organisation**, s'il existe, pour afficher vos prochaines
réunions. Si vous activez les rappels, l'application le consulte aussi en
arrière-plan. Les rappels sont préparés sur l'appareil et ne passent par aucun
serveur de notification.

Le contenu de vos réunions est donc traité par **l'organisation qui exploite
l'instance**, selon ses propres règles. Si vous utilisez `meet.linagora.com`,
c'est LINAGORA ; si votre employeur héberge la sienne, c'est lui. En cas de
doute, demandez à votre administrateur quelle instance vous utilisez.

Si quelqu'un lance un **enregistrement** ou une **transcription** de la réunion,
c'est le serveur de l'instance qui les réalise et les conserve, jamais votre
téléphone. L'application le signale à l'écran, à tous les participants.

**L'assistance de Twake**, seulement si vous signalez un participant.
L'application prépare un e-mail dans votre messagerie, avec le nom affiché de
cette personne, le lien de la réunion et une référence technique. Rien ne part
tant que vous ne l'envoyez pas.

## Arrière-plan : ce que Google reçoit sur Android

**Le calcul du flou et des images d'arrière-plan est entièrement local**, par ML
Kit de Google sur Android et par Vision d'Apple sur iPhone. **Aucune image de
votre caméra n'est envoyée à qui que ce soit pour être analysée**, ni à LINAGORA,
ni à Google, ni à Apple.

Sur Android, ML Kit envoie en revanche à Google des données techniques, par une
connexion chiffrée : modèle et version de l'appareil, nom et version de
l'application, identifiant d'installation, mesures de performance et codes
d'erreur. Google s'en sert pour le diagnostic et la mesure d'usage, et déclare ne
pas les transmettre à des tiers
([détail chez Google](https://developers.google.com/ml-kit/android-data-disclosure)).

L'application iPhone n'utilise pas ML Kit.

## Autorisations demandées, et pourquoi

| autorisation                            | usage                                                                                       |
| --------------------------------------- | ------------------------------------------------------------------------------------------- |
| Caméra                                  | publier votre vidéo, et calculer l'arrière-plan sur l'appareil                              |
| Micro                                   | publier votre voix                                                                          |
| Bluetooth                               | détecter un casque et y router le son                                                       |
| Réglages audio                          | basculer entre écouteur, haut-parleur et casque                                             |
| Service de premier plan (caméra, micro) | garder la capture vivante quand vous quittez l'application pendant une réunion, sur Android |
| Notifications                           | vous signaler une réunion en cours, et vous rappeler les prochaines si vous l'avez demandé  |

Aucune de ces autorisations ne sert à autre chose. L'application n'accède ni à
vos contacts, ni à vos photos, ni à votre position.

## Enfants

L'application n'est pas destinée aux enfants de moins de 13 ans et ne leur est
pas adressée. Elle ne collecte sciemment aucune donnée les concernant.

## Vos droits

Les données de vos réunions étant détenues par l'exploitant de votre instance,
c'est à lui que s'adressent les demandes d'accès, de rectification, d'effacement
et de portabilité. Pour une instance exploitée par LINAGORA, écrivez à
**info@linagora.com**.

Les données locales décrites plus haut vous appartiennent et sont sous votre seul
contrôle.

## Modifications

Toute modification de ce document est publiée dans ce dépôt et visible dans son
historique git, avec sa date et sa raison. Un changement substantiel sera
signalé dans les notes de version.

## Contact

**info@linagora.com**. LINAGORA, 100 Terrasse Boieldieu, 92800 Puteaux, France.

Pour signaler une faille de sécurité, suivez plutôt
[SECURITY.md](SECURITY.md).

---

# Twake Visio Privacy Policy

**Last updated: 29 December 2026.** Applies to version 1.0.0 and later.

Twake Visio is a video conferencing app published by **LINAGORA**. It is a
**client**: it runs no server of its own. You connect it to an instance of your
choosing, and that instance hosts your rooms, accounts and meetings.

This document states what the app does with your data. It is verifiable: the
[source code is public](https://github.com/linagora/twake-visio) under AGPL-3.0.

## In one sentence

**The app collects nothing for its publisher**: no advertising, no analytics, no
crash reporting. What it transmits goes to the services of the instance you
connect to.

There is one exception, on Android: the Google component that computes your
background sends Google technical data, never your images. Details are below.

## What stays on your device

The app keeps this on your phone. If the phone's backup (iCloud or Google) is
turned on, it may include it.

| data                                                                                     | where                                                 |
| ---------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| sign-in tokens                                                                           | system keystore: Keychain on iOS, Keystore on Android |
| your e-mail address, display name and instance address                                   | app-private storage                                   |
| the name you enter to join as a guest                                                    | app-private storage                                   |
| meeting history: room identifier, title, join and end time, capped at 200                | app-private storage                                   |
| preferences: language, mic and camera off on join, default access level, reminder timing | app-private storage                                   |
| meeting reminders, if you turn them on: title and time                                   | the system's scheduled notifications                  |

Signing out erases the tokens and the account. Uninstalling the app erases the
rest. On iPhone, sign out before you uninstall: the system keychain may otherwise
keep the tokens.

## What goes over the network, and to whom

The app talks to the services of **the instance you choose**.

**Your identity provider**, to sign you in, using OpenID Connect with PKCE. The
app never shows a password form: the system browser opens your organisation's
page, and the app never sees your password. If you entered your e-mail address to
find your server, it is passed to that page to fill it in for you.

**Your instance's meet server**, to create and join rooms, list participants and
moderate. The name you join under is visible to the other participants.

**Your instance's LiveKit real-time server**, for audio, video, screen sharing,
chat, reactions and raised hands during a meeting. These streams are encrypted
in transit.

**Your organisation's calendar**, if there is one, to show your upcoming
meetings. If you turn reminders on, the app also checks it in the background.
Reminders are prepared on the device and go through no notification server.

Your meeting content is therefore processed by **the organisation running the
instance**, under its own policy. On `meet.linagora.com` that is LINAGORA; on a
self-hosted instance it is whoever runs it. If unsure, ask your administrator
which instance you use.

If someone starts a **recording** or a **transcription** of the meeting, the
instance's server makes it and keeps it, never your phone. The app says so on
screen, to every participant.

**Twake support**, only if you report a participant. The app drafts an e-mail in
your own mail app, with that person's display name, the meeting link and a
technical reference. Nothing leaves until you send it.

## Background: what Google receives on Android

**Blur and background images are computed entirely on the device**, with Google's
ML Kit on Android and Apple's Vision framework on iPhone. **No camera frame is
sent anywhere to be analysed**, not to LINAGORA, not to Google, not to Apple.

On Android, however, ML Kit sends Google technical data over an encrypted
connection: device model and version, app name and version, an installation
identifier, performance measurements and error codes. Google uses it for
diagnostics and usage analytics, and states that it does not transfer it to third
parties
([details from Google](https://developers.google.com/ml-kit/android-data-disclosure)).

The iPhone app does not use ML Kit.

## Permissions, and why

| permission                              | purpose                                                                                |
| --------------------------------------- | -------------------------------------------------------------------------------------- |
| Camera                                  | publish your video, and compute the background on the device                           |
| Microphone                              | publish your voice                                                                     |
| Bluetooth                               | detect a headset and route audio to it                                                 |
| Audio settings                          | switch between earpiece, speaker and headset                                           |
| Foreground service (camera, microphone) | keep capture alive when you leave the app during a meeting, on Android                 |
| Notifications                           | tell you a meeting is in progress, and remind you of upcoming ones if you asked for it |

None of these serve any other purpose. The app does not access your contacts,
your photos or your location.

## Children

The app is not directed to children under 13 and knowingly collects no data
about them.

## Your rights

Because your meeting data is held by whoever runs your instance, requests for
access, correction, erasure and portability go to them. For an instance run by
LINAGORA, write to **info@linagora.com**.

The local data described above is yours alone and under your control.

## Changes

Any change to this document is published in this repository and visible in its
git history, with its date and reason. A substantial change will be called out
in the release notes.

## Contact

**info@linagora.com**. LINAGORA, 100 Terrasse Boieldieu, 92800 Puteaux, France.

To report a security vulnerability, follow [SECURITY.md](SECURITY.md) instead.
