import { PermissionsAndroid, Platform } from 'react-native';

// Android exige de demander le micro à l'exécution. Demandé avant d'entrer, même
// micro coupé : le service de premier plan (`src/call/callService.ts`), qui garde
// la réunion vivante en arrière-plan, n'a le droit d'exister qu'avec un accès au
// micro ou à la caméra.
//
// Un refus n'empêche JAMAIS d'entrer : on vient aussi pour écouter. La caméra se
// demande au moment de l'ouvrir (`src/call/camera.ts`).
//
// iOS ne passe pas par ici : les invites y sont déclenchées par le premier accès
// réel au matériel, à partir des descriptions du Info.plist.
export async function ensureMicrophonePermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;

  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

// Le manifeste déclare BLUETOOTH et BLUETOOTH_ADMIN — permissions d'avant
// Android 12, héritées d'AudioSwitch — et désormais BLUETOOTH_CONNECT, ajoutée
// par `app.json`. Sur l'API 31 et au-delà, cette dernière est une permission
// d'EXÉCUTION : sans cette demande, AudioSwitch retire silencieusement
// 'bluetooth' de son énumération (`PermissionsCheckStrategy`, dont le jar porte
// la chaîne « Bluetooth unsupported, permissions not granted »). Aucun plantage,
// aucun message : la route manque, sans se signaler — et
// `audioOutputControl.tsx` ne rend qu'une ligne par catégorie PRÉSENTE, donc pas
// même une ligne grisée pour la signaler.
//
// Le résultat est facultatif pour l'appelant : un refus ne prive que d'une entrée
// du menu de sortie audio, la séance se tient au haut-parleur.
export async function ensureBluetoothPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  // BLUETOOTH_CONNECT n'existe comme permission d'exécution qu'à partir de
  // l'API 31 : en dessous, BLUETOOTH/BLUETOOTH_ADMIN — déjà déclarées, jamais à
  // demander — suffisent.
  if (Platform.Version < 31) return true;

  const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT);
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

// Le service de premier plan (`src/call/callService.ts`) pose une notification
// « Réunion en cours ». Sans cette demande, elle est SUPPRIMÉE — et le silence
// est total.
//
// MESURÉ sur appareil le 2026-08-02, service en marche :
// `dumpsys activity services` montrait la notification bien attachée
// (`isForeground=true foregroundId=1 types=0x000000C0`) pendant qu'aucune ligne
// n'apparaissait dans le volet, `POST_NOTIFICATIONS: granted=false`. Le service
// tournait quand même — la capture survivait à l'arrière-plan —, mais personne
// ne pouvait voir que l'application tenait caméra et micro, ni toucher la
// notification pour revenir dans la séance.
//
// C'est précisément parce que le service survit au refus que ce résultat est
// facultatif pour l'appelant.
export async function ensureNotificationPermission(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  // POST_NOTIFICATIONS n'est une permission d'exécution qu'à partir de l'API 33
  // (Android 13). En dessous, une notification part sans rien demander.
  if (Platform.Version < 33) return true;

  const result = await PermissionsAndroid.request(
    PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS,
  );
  return result === PermissionsAndroid.RESULTS.GRANTED;
}
