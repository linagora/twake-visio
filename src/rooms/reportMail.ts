import { Linking } from 'react-native';

import { SUPPORT_EMAIL } from 'src/constants';

export type ReportMail = {
  readonly subject: string;
  readonly body: string;
};

/**
 * Ouvre la messagerie du téléphone sur un e-mail au support, que la personne
 * relit, complète et envoie elle-même. Rend `false` quand aucune application ne
 * sait l'ouvrir.
 */
export async function openReportMail({ subject, body }: ReportMail): Promise<boolean> {
  const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  try {
    await Linking.openURL(`mailto:${SUPPORT_EMAIL}?${query}`);
    return true;
  } catch {
    return false;
  }
}
