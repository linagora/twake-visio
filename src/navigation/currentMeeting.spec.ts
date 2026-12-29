import { renderHook } from '@testing-library/react-native';

import { deferToCurrentMeeting, useCurrentMeeting } from 'src/navigation/currentMeeting';

const HERE = '/room/ici/prejoin';
const ELSEWHERE = '/room/ailleurs/prejoin';

describe('la réunion où l’on est', () => {
  it('laisse ouvrir une réunion quand on n’est dans aucune', () => {
    expect(deferToCurrentMeeting(ELSEWHERE, jest.fn())).toBe(false);
  });

  it.each([
    { route: ELSEWHERE, isSame: false },
    { route: HERE, isSame: true },
  ])('reçoit la demande de $route, sans l’ouvrir', async ({ route, isSame }) => {
    const onMeetingAsked = jest.fn();
    const open = jest.fn();
    await renderHook(() => useCurrentMeeting('ici', onMeetingAsked));

    expect(deferToCurrentMeeting(route, open)).toBe(true);

    expect(onMeetingAsked.mock.calls).toEqual([[open, isSame]]);
    expect(open).not.toHaveBeenCalled();
  });

  it('ne retient plus rien une fois quittée', async () => {
    const view = await renderHook(() => useCurrentMeeting('ici', jest.fn()));
    await view.unmount();

    expect(deferToCurrentMeeting(ELSEWHERE, jest.fn())).toBe(false);
  });

  // La séance remplace la salle d'attente, et peut être montée avant que
  // celle-ci ne soit démontée.
  it('survit au démontage de l’écran qu’elle a remplacé', async () => {
    const lobby = await renderHook(() => useCurrentMeeting('ici', jest.fn()));
    const onMeetingAsked = jest.fn();
    await renderHook(() => useCurrentMeeting('ici', onMeetingAsked));
    await lobby.unmount();

    expect(deferToCurrentMeeting(ELSEWHERE, jest.fn())).toBe(true);
    expect(onMeetingAsked).toHaveBeenCalledTimes(1);
  });
});
