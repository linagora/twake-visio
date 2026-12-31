// Les instances qui nomment un hôte autrement que la règle ci-dessous, par hôte
// de meet puis par étiquette attendue.
//
// Mesuré le 2026-12-28 : `tcalendar-side-service.linagora.com` ne résout pas, et
// le site de l'agenda annonce `twcalendar.linagora.com` (`CALENDAR_BASE_URL` de
// son `.env.js`). `calendar-ng.linagora.com`, lui, suit la règle : c'est pourquoi
// l'exception porte sur une étiquette, et non sur l'instance entière.
const RENAMED_LABELS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  'meet.linagora.com': { 'tcalendar-side-service': 'twcalendar' },
};

/**
 * Les hôtes voisins d'une instance, déduits de celui de meet.
 *
 * `https://meet.<domaine>` → `https://<étiquette>.<domaine>`, en remplaçant le
 * PREMIER label. C'est la règle du widget web (`BASE_DOMAIN`), reprise telle
 * quelle et validée avec Michel-Marie.
 *
 * **C'est une HYPOTHÈSE sur les autres instances**, et la production la dément
 * déjà : voir `RENAMED_LABELS`. Ce fichier est le seul endroit à corriger si une
 * autre fait de même — c'est précisément pourquoi les deux appelants passent par
 * ici plutôt que de recopier chacun les cinq mêmes lignes.
 *
 * Rien dans `/api/v1.0/config/` n'annonce ces hôtes : mesuré le 2026-08-03, la
 * réponse de `meet.twake-dev.maudet.cloud` ne porte aucune clé de calendrier.
 * La déduction n'est donc pas un raccourci, c'est le seul signal disponible.
 */
export function siblingHost(serverUrl: string, label: string): string | null {
  let host: string;
  try {
    // `toLowerCase` est porteur : l'`URL` de React Native garde la casse de
    // l'adresse, et `RENAMED_LABELS` se lit en minuscules.
    host = new URL(serverUrl).hostname.toLowerCase();
  } catch {
    return null;
  }
  const domain = host.split('.').slice(1);
  // Le premier label ne se remplace que devant un domaine complet. Le voisin
  // d'`exemple.org` serait `<étiquette>.org`, que n'importe qui peut prendre, et
  // qui recevrait le jeton de la personne.
  if (domain.length < 2) return null;
  const actualLabel = RENAMED_LABELS[host]?.[label] ?? label;
  return `https://${actualLabel}.${domain.join('.')}`;
}
