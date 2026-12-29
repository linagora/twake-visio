import { Platform, Share } from 'react-native';

/**
 * iOS ajoute à `url` tout lien qu'il lit dans `message` : donner les deux envoie
 * le lien deux fois. Android ne connaît que `message`.
 */
export async function shareMeetingLink(url: string): Promise<void> {
  try {
    await Share.share(Platform.OS === 'ios' ? { url } : { message: url });
  } catch {
    // Le partage annulé n'est pas une erreur, et rien à dire de plus.
  }
}
