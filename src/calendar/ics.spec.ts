import { readEvents, type CalendarEvent } from 'src/calendar/ics';

// La plupart des cas ci-dessous ne portent qu'un évènement.
function readEvent(ics: string): CalendarEvent | null {
  return readEvents(ics)[0] ?? null;
}

// Relevé le 2026-08-03 sur `tcalendar-side-service.twake-dev.maudet.cloud`, par
// un REPORT CalDAV réel. Copié tel quel, jamais réécrit à la main : c'est la
// seule façon de savoir que le parseur lit ce que le serveur envoie.
const REAL = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Linagora//Twake-Calendar//EN
BEGIN:VTIMEZONE
TZID:Europe/Paris
BEGIN:DAYLIGHT
TZOFFSETFROM:+0100
TZOFFSETTO:+0200
TZNAME:CEST
DTSTART:19700329T020000
RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU
END:DAYLIGHT
BEGIN:STANDARD
TZOFFSETFROM:+0200
TZOFFSETTO:+0100
TZNAME:CET
DTSTART:19701025T030000
RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:3fd6d933-6337-41d0-a84b-b6df22146c82
TRANSP:OPAQUE
DTSTART;TZID=Europe/Paris:20260803T093000
CLASS:PUBLIC
SEQUENCE:1
X-OPENPAAS-VIDEOCONFERENCE:https://meet.twake-dev.maudet.cloud/mjj-beyv-zai
SUMMARY:COCO
DTSTAMP:20260802T215056Z
DTEND;TZID=Europe/Paris:20260803T110000
ORGANIZER;CN=michel.maudet@linagora.com michel.maudet@linagora.com:mailto:michel.maudet@linagora.com
DESCRIPTION:Join Visio : https://meet.twake-dev.maudet.cloud/mjj-beyv-zai
CONFERENCE;VALUE=URI;FEATURE=AUDIO,VIDEO;LABEL=Join video call:https://meet.twake-dev.maudet.cloud/mjj-beyv-zai
END:VEVENT
END:VCALENDAR`;

// 2026-08-03 09:30 à Paris, c'est-à-dire 07:30 UTC — l'été, décalage +02:00.
const COCO_START_UTC = Date.UTC(2026, 7, 3, 7, 30, 0);
const COCO_END_UTC = Date.UTC(2026, 7, 3, 9, 0, 0);

// Une réunion quotidienne telle que le serveur la rend sous `<c:expand>` : un
// VEVENT par date, en UTC, sans RRULE ni VTIMEZONE (`VCalendar::expand` de
// sabre/vobject). La seconde date a été déplacée d'une heure : `RECURRENCE-ID`
// garde l'heure d'origine.
const EXPANDED = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Sabre//Sabre VObject 4.5.4//EN
BEGIN:VEVENT
UID:point-quotidien
DTSTART:20260803T080000Z
DTEND:20260803T083000Z
SUMMARY:Point quotidien
STATUS:CONFIRMED
X-OPENPAAS-VIDEOCONFERENCE:https://meet.twake-dev.maudet.cloud/aaa-bbb-ccc
RECURRENCE-ID:20260803T080000Z
END:VEVENT
BEGIN:VEVENT
UID:point-quotidien
DTSTART:20260804T090000Z
DTEND:20260804T093000Z
SUMMARY:Point déplacé
STATUS:TENTATIVE
X-OPENPAAS-VIDEOCONFERENCE:https://meet.twake-dev.maudet.cloud/aaa-bbb-ccc
RECURRENCE-ID:20260804T080000Z
END:VEVENT
END:VCALENDAR`;

describe('readEvents', () => {
  it('rend une réunion par date quand le serveur déplie une série', () => {
    expect(readEvents(EXPANDED).map((e) => [e.uid, e.summary, e.startMs, e.recurrenceId])).toEqual([
      ['point-quotidien', 'Point quotidien', Date.UTC(2026, 7, 3, 8), '20260803T080000Z'],
      ['point-quotidien', 'Point déplacé', Date.UTC(2026, 7, 4, 9), '20260804T080000Z'],
    ]);
  });

  it('ne donne aucune date de série à une réunion unique', () => {
    expect(readEvents(REAL).map((e) => e.recurrenceId)).toEqual([null]);
  });

  it('écarte une date annulée, et garde les autres', () => {
    // Un agenda garde les réunions annulées par leur organisateur : les montrer
    // enverrait quelqu'un dans un salon vide.
    const cancelled = EXPANDED.replace('STATUS:TENTATIVE', 'STATUS:CANCELLED');

    expect(readEvents(cancelled).map((e) => e.summary)).toEqual(['Point quotidien']);
  });

  describe('la réponse de la personne', () => {
    const MINE = ['alice@example.org', 'am@example.org'];
    // La seconde date seulement porte des invités.
    const titlesWith = (...guests: readonly string[]): readonly string[] =>
      readEvents(
        EXPANDED.replace('STATUS:TENTATIVE', ['STATUS:TENTATIVE', ...guests].join('\n')),
        MINE,
      ).map((e) => e.summary);

    it.each([
      ['à son adresse', 'ATTENDEE;PARTSTAT=DECLINED;CN=Alice:mailto:alice@example.org'],
      ['à une autre de ses adresses', 'ATTENDEE;PARTSTAT=DECLINED:mailto:am@example.org'],
      ['quelle que soit la casse', 'ATTENDEE;PARTSTAT=declined:MAILTO:Alice@Example.org'],
      [
        'même si son nom contient un deux-points',
        'ATTENDEE;CN="Martin: Alice";PARTSTAT=DECLINED:mailto:alice@example.org',
      ],
    ])('écarte la date refusée %s, et garde les autres', (_label, declined) => {
      expect(titlesWith('ATTENDEE;PARTSTAT=ACCEPTED:mailto:bob@example.org', declined)).toEqual([
        'Point quotidien',
      ]);
    });

    it.each([
      ['acceptée', 'ATTENDEE;PARTSTAT=ACCEPTED:mailto:alice@example.org'],
      ['restée sans réponse', 'ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:alice@example.org'],
      ["refusée par quelqu'un d'autre", 'ATTENDEE;PARTSTAT=DECLINED:mailto:bob@example.org'],
    ])('garde une réunion %s', (_label, guest) => {
      expect(titlesWith(guest)).toEqual(['Point quotidien', 'Point déplacé']);
    });
  });

  it("ne prend pas le texte d'un rappel pour celui de la réunion", () => {
    // Un VALARM vit DANS le VEVENT, avec ses propres SUMMARY, DESCRIPTION et
    // DURATION. Placé ici avant la description de la réunion : ce qui le suit
    // doit encore être lu.
    const withAlarm = REAL.split('\n')
      .filter(
        (line) =>
          !line.startsWith('X-OPENPAAS-VIDEOCONFERENCE') &&
          !line.startsWith('CONFERENCE') &&
          !line.startsWith('DTEND'),
      )
      .join('\n')
      .replace(
        'DESCRIPTION:Join',
        'BEGIN:VALARM\nTRIGGER:-PT15M\nDURATION:PT5M\nSUMMARY:Rappel\nEND:VALARM\nDESCRIPTION:Join',
      )
      .replace(
        'END:VEVENT',
        'BEGIN:VALARM\nTRIGGER:-PT5M\nDESCRIPTION:Rappel automatique\nEND:VALARM\nEND:VEVENT',
      );

    expect(readEvent(withAlarm)).toMatchObject({
      summary: 'COCO',
      endMs: COCO_START_UTC + 3600000,
      meetUrl: 'https://meet.twake-dev.maudet.cloud/mjj-beyv-zai',
    });
  });

  it('lit un évènement réel du serveur, fuseau nommé compris', () => {
    const event = readEvent(REAL);

    expect(event).not.toBeNull();
    expect(event?.summary).toBe('COCO');
    expect(event?.uid).toBe('3fd6d933-6337-41d0-a84b-b6df22146c82');
    expect(event?.meetUrl).toBe('https://meet.twake-dev.maudet.cloud/mjj-beyv-zai');
  });

  it("convertit DTSTART;TZID=Europe/Paris en instant, sans le prendre pour de l'UTC", () => {
    // Le piège : `20260803T093000` lu comme UTC donnerait 09:30 UTC, soit deux
    // heures trop tôt. La conversion doit passer par le fuseau nommé.
    expect(readEvent(REAL)?.startMs).toBe(COCO_START_UTC);
    expect(readEvent(REAL)?.endMs).toBe(COCO_END_UTC);
  });

  // Le VTIMEZONE de cet ICS porte ses propres `DTSTART`, ancrés en 1970. Pas de
  // test à part : celui-ci épingle l'instant exact, et un parseur qui lirait
  // `19700329T020000` le fait échouer.

  it('préfère X-OPENPAAS-VIDEOCONFERENCE aux autres porteurs du lien', () => {
    // L'ICS réel porte le même lien à TROIS endroits : la propriété dédiée,
    // `CONFERENCE`, et `DESCRIPTION`. La propriété dédiée est la seule qui soit
    // structurée ; les deux autres sont des replis.
    const other = REAL.replace(
      'X-OPENPAAS-VIDEOCONFERENCE:https://meet.twake-dev.maudet.cloud/mjj-beyv-zai',
      'X-OPENPAAS-VIDEOCONFERENCE:https://meet.twake-dev.maudet.cloud/aaa-bbb-ccc',
    );

    expect(readEvent(other)?.meetUrl).toBe('https://meet.twake-dev.maudet.cloud/aaa-bbb-ccc');
  });

  it('retombe sur CONFERENCE quand la propriété dédiée manque', () => {
    const without = REAL.split('\n')
      .filter((line) => !line.startsWith('X-OPENPAAS-VIDEOCONFERENCE'))
      .join('\n');

    expect(readEvent(without)?.meetUrl).toBe('https://meet.twake-dev.maudet.cloud/mjj-beyv-zai');
  });

  it('retombe sur DESCRIPTION quand les deux premières manquent', () => {
    const without = REAL.split('\n')
      .filter(
        (line) => !line.startsWith('X-OPENPAAS-VIDEOCONFERENCE') && !line.startsWith('CONFERENCE'),
      )
      .join('\n');

    expect(readEvent(without)?.meetUrl).toBe('https://meet.twake-dev.maudet.cloud/mjj-beyv-zai');
  });

  describe('le lieu', () => {
    // Des réunions réelles de la production ne portent leur lien que là.
    const withLocation = (location: string): string =>
      REAL.split('\n')
        .filter(
          (line) =>
            !line.startsWith('X-OPENPAAS-VIDEOCONFERENCE') && !line.startsWith('CONFERENCE'),
        )
        .join('\n')
        .replace('SUMMARY:COCO', `SUMMARY:COCO\nLOCATION:${location}`);

    it('porte le lien, et passe avant une URL citée dans la description', () => {
      const event = readEvent(withLocation('https://meet.twake-dev.maudet.cloud/ddd-eeee-fff'));

      expect(event?.meetUrl).toBe('https://meet.twake-dev.maudet.cloud/ddd-eeee-fff');
    });

    it('est ignoré quand il nomme une salle', () => {
      const event = readEvent(withLocation('Salle Ada\\, 2e étage'));

      expect(event?.meetUrl).toBe('https://meet.twake-dev.maudet.cloud/mjj-beyv-zai');
    });

    it("cède la place à la description quand il ne porte qu'un plan d'accès", () => {
      const event = readEvent(withLocation('https://plan.example/?q=Paris'));

      expect(event?.meetUrl).toBe('https://meet.twake-dev.maudet.cloud/mjj-beyv-zai');
    });
  });

  describe('une description qui cite plusieurs liens', () => {
    const withDescription = (description: string): string =>
      REAL.split('\n')
        .filter(
          (line) =>
            !line.startsWith('X-OPENPAAS-VIDEOCONFERENCE') && !line.startsWith('CONFERENCE'),
        )
        .map((line) => (line.startsWith('DESCRIPTION') ? `DESCRIPTION:${description}` : line))
        .join('\n');

    // Relevé sur un agenda réel : une invitation Teams sur dix cite un autre lien
    // avant celui de la réunion, sa page d'aide ou un document. Le dernier de
    // ceux-ci commence comme un code de réunion, sans en être un.
    const OTHERS = [
      'https://aka.ms/JoinTeamsMeeting',
      'https://teams.microsoft.com/meetingOptions/?id=1',
      'https://example.org/les-amis-des-arts',
    ].join('\\n');

    it.each([
      ['Teams', 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0'],
      ['Teams, forme courte', 'https://teams.microsoft.com/meet/123456789012?p=abc'],
      ['Zoom', 'https://acme.zoom.us/j/12345678901?pwd=abc.1'],
      ['Google Meet', 'https://meet.google.com/abc-defg-hij'],
      ['une autre instance de Meet', 'https://visio.example.org/abc-defg-hij?lang=fr'],
    ])('donne celui de la réunion : %s', (_service, link) => {
      expect(readEvent(withDescription(`${OTHERS}\\n${link}`))?.meetUrl).toBe(link);
    });

    it("donne le premier quand aucun service n'est reconnu", () => {
      // Webex, BigBlueButton et bien d'autres : aucune liste ne serait complète.
      const event = readEvent(withDescription(`http://bbb.example/b/ada\\n${OTHERS}`));

      expect(event?.meetUrl).toBe('http://bbb.example/b/ada');
    });

    it('garde entier un lien qui contient une virgule', () => {
      // RFC 5545 : dans un texte, une virgule est échappée.
      const event = readEvent(withDescription('https://bbb.example/b/ada\\,lovelace'));

      expect(event?.meetUrl).toBe('https://bbb.example/b/ada,lovelace');
    });
  });

  describe("une propriété dédiée qui n'est pas un lien web", () => {
    // « Rejoindre » ouvre ce lien dans le système : sans ce filtre, une
    // invitation pourrait lancer n'importe quelle app du téléphone.
    it('laisse la place à CONFERENCE', () => {
      const event = readEvent(
        REAL.replace(/^X-OPENPAAS-VIDEOCONFERENCE:.*$/m, 'X-OPENPAAS-VIDEOCONFERENCE:intent://x'),
      );

      expect(event?.meetUrl).toBe('https://meet.twake-dev.maudet.cloud/mjj-beyv-zai');
    });

    // RFC 7986 : `CONFERENCE` peut se répéter, une fois par moyen d'accès.
    const VIDEO = 'CONFERENCE;FEATURE=VIDEO:https://meet.twake-dev.maudet.cloud/eee-ffff-ggg';
    const PHONE = 'CONFERENCE;FEATURE=PHONE:tel:+33100000000';

    it.each([
      ['avant', [PHONE, VIDEO]],
      ['après', [VIDEO, PHONE]],
    ])('ne masque pas le lien quand un numéro de téléphone est donné %s lui', (_place, lines) => {
      const event = readEvent(
        REAL.replace(/^X-OPENPAAS-VIDEOCONFERENCE:.*\n/m, '').replace(
          /^CONFERENCE.*$/m,
          lines.join('\n'),
        ),
      );

      expect(event?.meetUrl).toBe('https://meet.twake-dev.maudet.cloud/eee-ffff-ggg');
    });
  });

  it('rend null quand aucun lien de visioconférence ne figure', () => {
    // Un rendez-vous d'agenda ordinaire. Il n'a rien à faire dans un panneau
    // qui annonce des visioconférences.
    const plain = REAL.split('\n')
      .filter(
        (line) =>
          !line.startsWith('X-OPENPAAS-VIDEOCONFERENCE') &&
          !line.startsWith('CONFERENCE') &&
          !line.startsWith('DESCRIPTION'),
      )
      .join('\n');

    expect(readEvent(plain)).toBeNull();
  });

  it('déplie les lignes continuées, comme l’exige la RFC 5545', () => {
    // Le serveur peut replier à 75 octets. Sans dépliage, le lien est tronqué
    // au milieu et le salon devient introuvable.
    const folded = REAL.replace(
      'X-OPENPAAS-VIDEOCONFERENCE:https://meet.twake-dev.maudet.cloud/mjj-beyv-zai',
      'X-OPENPAAS-VIDEOCONFERENCE:https://meet.twake-dev.mau\r\n det.cloud/mjj-beyv-zai',
    );

    expect(readEvent(folded)?.meetUrl).toBe('https://meet.twake-dev.maudet.cloud/mjj-beyv-zai');
  });

  it('accepte un DTSTART en UTC, suffixé Z', () => {
    const utc = REAL.replace(
      'DTSTART;TZID=Europe/Paris:20260803T093000',
      'DTSTART:20260803T073000Z',
    ).replace('DTEND;TZID=Europe/Paris:20260803T110000', 'DTEND:20260803T090000Z');

    expect(readEvent(utc)?.startMs).toBe(COCO_START_UTC);
    expect(readEvent(utc)?.endMs).toBe(COCO_END_UTC);
  });

  it('déduit la fin depuis DURATION quand DTEND manque', () => {
    const duration = REAL.replace('DTEND;TZID=Europe/Paris:20260803T110000', 'DURATION:PT1H30M');

    expect(readEvent(duration)?.endMs).toBe(COCO_END_UTC);
  });

  it('donne à un évènement sans fin ni durée une heure, plutôt que de le jeter', () => {
    // Le jeter le ferait disparaître du panneau ; lui donner une fin arbitraire
    // le garde visible le temps qu'il commence. Une heure est la durée par
    // défaut d'un rendez-vous dans la plupart des agendas.
    const none = REAL.split('\n')
      .filter((line) => !line.startsWith('DTEND'))
      .join('\n');

    expect(readEvent(none)?.endMs).toBe(COCO_START_UTC + 3600000);
  });

  it('rend null sur un contenu qui ne porte aucun VEVENT', () => {
    expect(readEvent('BEGIN:VCALENDAR\nVERSION:2.0\nEND:VCALENDAR')).toBeNull();
  });

  it('rend null sur une chaîne vide', () => {
    expect(readEvent('')).toBeNull();
  });
});
