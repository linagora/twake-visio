// Un évènement d'agenda réduit à ce que le panneau montre. Les instants sont
// des millisecondes epoch et non des `Date` : une valeur comparable, sérialisable,
// et qui ne porte aucun fuseau — celui de l'affichage est décidé au rendu.
export type CalendarEvent = {
  readonly uid: string;
  // La date d'origine dans une série, `null` pour une réunion unique. Toutes les
  // dates d'une série partagent le même `uid`.
  readonly recurrenceId: string | null;
  readonly summary: string;
  readonly startMs: number;
  readonly endMs: number;
  // Toujours un lien web : « Rejoindre » peut le confier au système, qui
  // ouvrirait tout autre schéma dans l'app qui le réclame.
  readonly meetUrl: string;
};

/**
 * Ce qui distingue une réunion de toutes les autres : son `uid`, plus sa date
 * quand elle appartient à une série (RFC 5545 §3.8.4.4).
 */
export function occurrenceKey(event: CalendarEvent): string {
  return event.recurrenceId === null ? event.uid : `${event.uid}:${event.recurrenceId}`;
}

// Une heure. La durée par défaut d'un rendez-vous dans la plupart des agendas,
// et ce qu'on donne à un évènement qui n'annonce ni fin ni durée.
const DEFAULT_DURATION_MS = 3600000;

// RFC 5545 §3.1 : une ligne repliée reprend après un saut suivi d'un ESPACE ou
// d'une TABULATION. Sans ce dépliage, une URL repliée à 75 octets est tronquée
// en son milieu et le salon devient introuvable.
function unfold(ics: string): readonly string[] {
  return ics
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '')
    .split(/\r?\n/);
}

type Property = { readonly name: string; readonly params: string; readonly value: string };

// Le premier deux-points HORS GUILLEMETS sépare le nom et ses paramètres de la
// valeur. Un découpage plus naïf casserait sur `ORGANIZER;CN=…:mailto:…`, présent
// dans tous les évènements réels, dont la valeur contient elle-même un
// deux-points, et sur un invité dont le nom en porte un, que la RFC 5545 §3.2
// oblige à mettre entre guillemets.
const PROPERTY = /^([^:;]*)(?:;((?:"[^"]*"|[^":])*))?:([\s\S]*)$/;

function readProperty(line: string): Property | null {
  const match = PROPERTY.exec(line);
  if (match === null) return null;
  const [, name = '', params = '', value = ''] = match;
  return { name: name.toUpperCase(), params, value };
}

// Le décalage d'un fuseau NOMMÉ à un instant donné, en seconde.
//
// `Intl` est la seule source de la base de fuseaux disponible à l'exécution ;
// aucune table n'est embarquée. Sur un moteur qui ne la porte pas, la fonction
// rend `null` et l'appelant retombe sur l'heure locale de l'appareil — faux
// pour qui voyage, juste pour tout le monde à son bureau, et surtout jamais un
// plantage.
function zoneOffsetSeconds(timeZone: string, atMs: number): number | null {
  try {
    const format = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const parts = format.formatToParts(new Date(atMs));
    const read = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? '0');
    // `formatToParts` rend 24 pour minuit sur certains moteurs ; `Date.UTC` le
    // reporte au jour suivant, ce qui est exactement le résultat voulu.
    const wallMs = Date.UTC(
      read('year'),
      read('month') - 1,
      read('day'),
      read('hour'),
      read('minute'),
      read('second'),
    );
    return (wallMs - atMs) / 1000;
  } catch {
    return null;
  }
}

// `20260803T093000`, `20260803T073000Z`, ou `20260803` pour une journée entière.
function readStamp(value: string): { readonly utcMs: number; readonly isUtc: boolean } | null {
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(value.trim());
  if (match === null) return null;
  const [, y, mo, d, h, mi, s, z] = match;
  return {
    utcMs: Date.UTC(
      Number(y),
      Number(mo) - 1,
      Number(d),
      Number(h ?? '0'),
      Number(mi ?? '0'),
      Number(s ?? '0'),
    ),
    isUtc: z === 'Z',
  };
}

// Un horodatage ICS vers un instant.
//
// Trois formes, et elles ne se traitent pas pareil : suffixé `Z` c'est déjà de
// l'UTC ; porteur d'un `TZID` c'est une heure MURALE dans ce fuseau, qu'il faut
// décaler ; sans rien c'est l'heure locale de l'appareil.
function toInstant(property: Property): number | null {
  const stamp = readStamp(property.value);
  if (stamp === null) return null;
  if (stamp.isUtc) return stamp.utcMs;

  const tzid = /TZID=([^;]+)/.exec(property.params)?.[1];
  if (tzid === undefined) {
    // Heure locale : `Date.UTC` a lu les composants comme de l'UTC, on retire
    // donc le décalage de l'appareil pour retomber sur le bon instant.
    return stamp.utcMs + new Date(stamp.utcMs).getTimezoneOffset() * 60000;
  }

  const guess = zoneOffsetSeconds(tzid, stamp.utcMs);
  if (guess === null) return stamp.utcMs + new Date(stamp.utcMs).getTimezoneOffset() * 60000;

  // Deux passes, et la seconde n'est pas une précaution de style : à la bascule
  // d'heure d'été, le décalage lu À l'instant approché diffère de celui qui
  // s'applique à l'instant vrai. La première passe approche, la seconde corrige.
  const first = stamp.utcMs - guess * 1000;
  const refined = zoneOffsetSeconds(tzid, first);
  return refined === null ? first : stamp.utcMs - refined * 1000;
}

// `PT1H30M`, `P1DT2H`, `PT45M`. Les semaines sont acceptées : un agenda peut
// les produire, et les ignorer donnerait une durée nulle sans le dire.
function readDuration(value: string): number | null {
  const match = /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(
    value.trim(),
  );
  if (match === null) return null;
  const [, w, d, h, mi, s] = match;
  const total =
    Number(w ?? 0) * 604800 +
    Number(d ?? 0) * 86400 +
    Number(h ?? 0) * 3600 +
    Number(mi ?? 0) * 60 +
    Number(s ?? 0);
  return total === 0 ? null : total * 1000;
}

// RFC 5545 §3.3.11 : dans un texte, `\n`, `\,`, `\;` et `\\` sont échappés.
function unescapeText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

function urlsIn(text: string): readonly string[] {
  return text.match(/https?:\/\/[^\s"'<>\\]+/g) ?? [];
}

// Le lien d'entrée des services les plus courants, à distinguer de l'aide, des
// options ou des documents que la même invitation cite aussi. Le dernier motif
// est le code 3-4-3 de Google Meet et de toute instance de La Suite Meet.
const MEETING_LINK =
  /^https:\/\/(?:teams\.microsoft\.com\/(?:l\/meetup-join|meet)\/|[^/]*zoom\.us\/j\/|[^/]+\/[a-z]{3}-[a-z]{4}-[a-z]{3}(?:[?#]|$))/;

// Un invité et sa réponse : `ATTENDEE;PARTSTAT=DECLINED;CN=…:mailto:alice@…`.
function isDeclinedBy(guest: Property, mine: readonly string[]): boolean {
  if (!/(?:^|;)PARTSTAT=DECLINED(?:;|$)/i.test(guest.params)) return false;
  return mine.includes(guest.value.replace(/^mailto:/i, '').toLowerCase());
}

/**
 * Les réunions d'un contenu iCalendar : une par `VEVENT` qui porte un lien de
 * visioconférence, n'est pas annulé, et que la personne n'a pas refusé. `mine`
 * porte ses adresses, en minuscules : l'agenda garde une réunion refusée.
 *
 * Une série dépliée par le serveur arrive en PLUSIEURS `VEVENT`, un par date.
 *
 * Seules les lignes propres au `VEVENT` sont lues, jamais celles des composants
 * voisins ou imbriqués, qui réutilisent les mêmes noms : un `VTIMEZONE` porte ses
 * `DTSTART`, ancrés en 1970, et un rappel (`VALARM`) ses `SUMMARY`,
 * `DESCRIPTION` et `DURATION`.
 */
export function readEvents(ics: string, mine: readonly string[] = []): readonly CalendarEvent[] {
  const events: CalendarEvent[] = [];
  // Les propriétés du `VEVENT` en cours, `null` en dehors.
  let properties: Property[] | null = null;
  let nested = 0;

  for (const line of unfold(ics)) {
    const property = readProperty(line.trim());
    if (property === null) continue;

    if (properties === null) {
      if (property.name === 'BEGIN' && property.value === 'VEVENT') properties = [];
    } else if (property.name === 'BEGIN') {
      nested += 1;
    } else if (property.name === 'END' && nested > 0) {
      nested -= 1;
    } else if (property.name === 'END') {
      const event = toEvent(properties, mine);
      if (event !== null) events.push(event);
      properties = null;
    } else if (nested === 0) {
      properties.push(property);
    }
  }

  return events;
}

function toEvent(properties: readonly Property[], mine: readonly string[]): CalendarEvent | null {
  let uid = '';
  let recurrenceId: string | null = null;
  let summary = '';
  let start: Property | null = null;
  let end: Property | null = null;
  let duration: number | null = null;
  let dedicated: readonly string[] = [];
  let conference: readonly string[] = [];
  let location: readonly string[] = [];
  let description: readonly string[] = [];

  for (const property of properties) {
    switch (property.name) {
      case 'STATUS':
        if (property.value === 'CANCELLED') return null;
        break;
      case 'ATTENDEE':
        if (isDeclinedBy(property, mine)) return null;
        break;
      case 'UID':
        uid = property.value;
        break;
      case 'RECURRENCE-ID':
        recurrenceId = property.value;
        break;
      case 'SUMMARY':
        summary = unescapeText(property.value);
        break;
      case 'DTSTART':
        start = property;
        break;
      case 'DTEND':
        end = property;
        break;
      case 'DURATION':
        duration = readDuration(property.value);
        break;
      case 'X-OPENPAAS-VIDEOCONFERENCE':
        dedicated = urlsIn(property.value);
        break;
      case 'CONFERENCE':
        conference = [...conference, ...urlsIn(property.value)];
        break;
      case 'LOCATION':
        location = urlsIn(unescapeText(property.value));
        break;
      case 'DESCRIPTION':
        description = urlsIn(unescapeText(property.value));
        break;
      default:
        break;
    }
  }

  if (start === null) return null;
  const startMs = toInstant(start);
  if (startMs === null) return null;

  // Quatre porteurs du lien dans un ICS réel. Les deux premiers ne portent que
  // lui. `LOCATION` et `DESCRIPTION` sont de la prose, où d'autres liens peuvent
  // le précéder : un service connu passe donc avant l'ordre du texte.
  const prose = [...location, ...description];
  const meetUrl =
    dedicated[0] ?? conference[0] ?? prose.find((url) => MEETING_LINK.test(url)) ?? prose[0];
  if (meetUrl === undefined) return null;

  const endMs =
    end !== null
      ? (toInstant(end) ?? startMs + DEFAULT_DURATION_MS)
      : startMs + (duration ?? DEFAULT_DURATION_MS);

  return { uid, recurrenceId, summary, startMs, endMs, meetUrl };
}
