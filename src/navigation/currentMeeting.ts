import { useEffect, useEffectEvent } from 'react';

type MeetingHandler = (open: () => void, isSame: boolean) => void;

type CurrentMeeting = {
  readonly entryRoute: string;
  readonly ask: MeetingHandler;
};

let current: CurrentMeeting | null = null;

/**
 * Déclare la réunion où l'on est, tant que l'écran appelant est monté : on n'est
 * que dans une à la fois.
 *
 * Un lien ou un rappel touché en pleine réunion posait l'entrée de l'autre
 * par-dessus. La première continuait dessous, micro compris, et rejoindre la
 * seconde mettait dans les deux, mesuré le 2026-12-29.
 *
 * `onMeetingAsked` reçoit chaque réunion demandée entre-temps, `isSame` disant si
 * c'est déjà celle-ci. À l'écran d'y rester, ou de la quitter puis d'appeler
 * `open`.
 */
export function useCurrentMeeting(slug: string, onMeetingAsked: MeetingHandler): void {
  const ask = useEffectEvent(onMeetingAsked);

  useEffect(() => {
    const meeting: CurrentMeeting = {
      entryRoute: `/room/${slug}/prejoin`,
      ask: (open, isSame) => ask(open, isSame),
    };
    current = meeting;
    return () => {
      // La séance a pu se déclarer avant que la salle d'attente ne se démonte.
      if (current === meeting) current = null;
    };
  }, [slug]);
}

/** Vrai quand on est déjà en réunion : c'est alors son écran qui décide de la suite. */
export function deferToCurrentMeeting(entryRoute: string, open: () => void): boolean {
  if (current === null) return false;
  current.ask(open, current.entryRoute === entryRoute);
  return true;
}
