import { REQUEST_TIMEOUT_MS } from 'src/constants';
import { siblingHost } from 'src/calendar/hosts';
import { readEvents, type CalendarEvent } from 'src/calendar/ics';
import { WINDOW_AHEAD_MS, WINDOW_BEHIND_MS } from 'src/calendar/upcoming';

/**
 * L'hôte du service d'agenda, déduit de celui de meet.
 *
 * La règle de déduction et sa fragilité vivent dans `hosts.ts`, avec l'autre
 * appelant : c'est là qu'on corrige si une instance nomme ses hôtes autrement.
 */
export function sideServiceUrl(serverUrl: string): string | null {
  return siblingHost(serverUrl, 'tcalendar-side-service');
}

// `YYYYMMDDTHHMMSSZ`, sans tirets ni deux-points. Un horodatage ISO passé tel
// quel fait rendre 400 par Sabre.
function caldavTime(ms: number): string {
  return new Date(ms)
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}Z$/, 'Z');
}

/**
 * `expand` fait déplier les séries par le SERVEUR, sur la même fenêtre. Sans lui,
 * le filtre retient bien une réunion hebdomadaire, mais elle revient avec la date
 * de sa toute première occurrence, et l'accueil l'écarte comme passée.
 */
export function calendarQueryBody(startMs: number, endMs: number): string {
  const range = `start="${caldavTime(startMs)}" end="${caldavTime(endMs)}"`;
  return (
    '<?xml version="1.0" encoding="utf-8" ?>' +
    '<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">' +
    `<d:prop><d:getetag/><c:calendar-data><c:expand ${range}/></c:calendar-data></d:prop>` +
    '<c:filter><c:comp-filter name="VCALENDAR">' +
    '<c:comp-filter name="VEVENT">' +
    `<c:time-range ${range}/>` +
    '</c:comp-filter></c:comp-filter></c:filter>' +
    '</c:calendar-query>'
  );
}

function authHeaders(token: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, Accept: 'application/json' };
}

/**
 * Le code HTTP porté par une erreur jetée ici, s'il y en a un.
 *
 * Un `Error` ne transporte qu'un message, et l'appelant a besoin de distinguer
 * un `401` — rattrapable en renouvelant le jeton — de tout le reste. Une
 * sous-classe d'`Error` serait plus naturelle, mais son `instanceof` ne
 * survit pas de façon fiable à la transpilation des classes ; une propriété
 * lue par `in`, si. C'est la même prudence que `readAudioDevices` face aux
 * formes venues du pont natif.
 */
export function httpStatusOf(error: unknown): number | null {
  if (typeof error !== 'object' || error === null || !('status' in error)) return null;
  const status = (error as { readonly status: unknown }).status;
  return typeof status === 'number' ? status : null;
}

function httpError(url: string, status: number): Error {
  return Object.assign(new Error(`${url}: ${status}`), { status });
}

async function getJson(url: string, token: string): Promise<unknown> {
  const response = await fetch(url, {
    headers: authHeaders(token),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw httpError(url, response.status);
  return (await response.json()) as unknown;
}

// Le pont ne porte aucun contrat : ces formes sont regardées sans assertion de
// type, par `typeof` et par l'opérateur `in`, comme `readAudioDevices`.
function readUserId(raw: unknown): string | null {
  if (typeof raw !== 'object' || raw === null) return null;
  if (!('_id' in raw) || typeof raw._id !== 'string') return null;
  return raw._id;
}

// Toutes les adresses de la personne, en minuscules : une invitation refusée
// porte celle où elle l'a reçue.
function readAddresses(raw: unknown): readonly string[] {
  if (typeof raw !== 'object' || raw === null) return [];
  const preferred: unknown = 'preferredEmail' in raw ? raw.preferredEmail : null;
  const emails: unknown = 'emails' in raw ? raw.emails : null;
  return [preferred, ...(Array.isArray(emails) ? (emails as readonly unknown[]) : [])]
    .filter((address) => typeof address === 'string')
    .map((address) => address.toLowerCase());
}

function readCalendarPaths(raw: unknown): readonly string[] {
  if (typeof raw !== 'object' || raw === null || !('_embedded' in raw)) return [];
  const embedded = raw._embedded;
  if (typeof embedded !== 'object' || embedded === null || !('dav:calendar' in embedded)) return [];
  const list = embedded['dav:calendar'];
  if (!Array.isArray(list)) return [];

  const paths: string[] = [];
  for (const entry of list as readonly unknown[]) {
    if (typeof entry !== 'object' || entry === null || !('_links' in entry)) continue;
    const links = entry._links;
    if (typeof links !== 'object' || links === null || !('self' in links)) continue;
    const self = links.self;
    if (typeof self !== 'object' || self === null || !('href' in self)) continue;
    if (typeof self.href !== 'string') continue;

    // Le serveur rend `/calendars/…`, l'appel se fait sur `/dav/calendars/…`,
    // et sans le suffixe `.json` — qui donne la représentation JSON de la
    // collection, pas la cible d'un REPORT.
    const relative = self.href.startsWith('/') ? self.href : `/${self.href}`;
    const prefixed = relative.startsWith('/dav/') ? relative : `/dav${relative}`;
    paths.push(prefixed.replace(/\.json$/, ''));
  }
  return paths;
}

// La réponse d'un REPORT est un `multistatus` XML qui embarque des blocs ICS.
// On ne parse pas le XML : on découpe sur la balise, parce que la seule chose
// qui nous intéresse est le contenu de `calendar-data`, et qu'aucun analyseur
// DOM n'est disponible en React Native sans dépendance supplémentaire.
const CALENDAR_DATA = /<[^>]*calendar-data[^>]*>([\s\S]*?)<\/[^>]*calendar-data>/g;

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&amp;/g, '&');
}

function readReport(xml: string, mine: readonly string[]): readonly CalendarEvent[] {
  const events: CalendarEvent[] = [];
  CALENDAR_DATA.lastIndex = 0;
  let match = CALENDAR_DATA.exec(xml);
  while (match !== null) {
    events.push(...readEvents(unescapeXml(match[1] ?? ''), mine));
    match = CALENDAR_DATA.exec(xml);
  }
  return events;
}

async function fetchReport(
  url: string,
  token: string,
  body: string,
  mine: readonly string[],
): Promise<readonly CalendarEvent[]> {
  const response = await fetch(url, {
    method: 'REPORT',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/xml; charset=utf-8',
      Depth: '1',
    },
    body,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw httpError(url, response.status);
  return readReport(await response.text(), mine);
}

/**
 * Les évènements de la fenêtre, tous agendas confondus.
 *
 * Trois appels enchaînés, comme le widget web : l'identifiant de l'utilisateur,
 * la liste de ses agendas, puis un REPORT par agenda. La méthode `REPORT` et
 * l'en-tête `Depth` font partie du contrat CalDAV — un `GET` sur la même URL
 * rend la collection, pas les évènements.
 *
 * Jette sur l'échec des DEUX premiers appels : sans identifiant ni agenda il
 * n'y a rien à montrer, et l'appelant traduit cela en « pas de calendrier ici ».
 * Un agenda qui refuse son REPORT est en revanche ignoré — un agenda partagé
 * peut être illisible sans que les autres le soient. S'ils échouent TOUS, on
 * jette aussi : une liste vide dirait « rien de prévu » là où rien n'a été lu,
 * et ferait retirer les rappels déjà posés (`src/notifications/job.ts`).
 */
export async function fetchUpcoming(
  base: string,
  token: string,
  now: number,
): Promise<readonly CalendarEvent[]> {
  const user = await getJson(`${base}/api/user`, token);
  const userId = readUserId(user);
  if (userId === null) throw new Error(`${base}/api/user: aucun identifiant`);
  const mine = readAddresses(user);

  const paths = readCalendarPaths(
    await getJson(`${base}/dav/calendars/${userId}.json?personal=true`, token),
  );
  if (paths.length === 0) return [];

  const body = calendarQueryBody(now - WINDOW_BEHIND_MS, now + WINDOW_AHEAD_MS);

  const failures: unknown[] = [];
  const perCalendar = await Promise.all(
    paths.map(async (path) => {
      try {
        return await fetchReport(`${base}${path}`, token, body, mine);
      } catch (error: unknown) {
        failures.push(error);
        return [];
      }
    }),
  );
  if (failures.length === paths.length) throw failures[0];

  return perCalendar.flat();
}
