import { act, renderHook } from '@testing-library/react-native';
import i18next from 'i18next';

import { useReminders } from 'src/notifications/useReminders';

jest.mock('src/notifications/schedule', () => ({
  registerCategory: jest.fn(async () => undefined),
}));
jest.mock('src/notifications/job', () => ({ runReminderSync: jest.fn(async () => undefined) }));
jest.mock('expo-notifications', () => ({
  DEFAULT_ACTION_IDENTIFIER: 'expo.modules.notifications.actions.DEFAULT',
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  clearLastNotificationResponse: jest.fn(),
  getLastNotificationResponseAsync: jest.fn(async () => null),
  setNotificationHandler: jest.fn(),
}));

const schedule = jest.requireMock('src/notifications/schedule') as {
  registerCategory: jest.Mock;
};
const notifications = jest.requireMock('expo-notifications') as {
  setNotificationHandler: jest.Mock;
  addNotificationResponseReceivedListener: jest.Mock;
  clearLastNotificationResponse: jest.Mock;
  getLastNotificationResponseAsync: jest.Mock;
};

const tapOn = (slug: string): unknown => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { request: { content: { data: { slug } } } },
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useReminders', () => {
  describe("l'enregistrement de la catégorie", () => {
    /**
     * LE test de ce fichier, et celui qui manquait.
     *
     * `registerCategory` reçoit un libellé TRADUIT, et `i18next.t()` sur une
     * instance non initialisée rend `undefined` — mesuré. Le module natif
     * refuse alors la catégorie entière :
     *
     *   Value for field 'buttonTitle' is required, got nil
     *
     * La conséquence dépasse le rejet : sans catégorie, le bouton
     * « Rejoindre » du rappel n'apparaît JAMAIS, et `schedule.ts:6-8` dit
     * précisément que cela se produit « sans erreur, sans avertissement ».
     */
    it("n'enregistre RIEN tant que l'i18n n'est pas prête", async () => {
      await renderHook(() => useReminders(jest.fn(), false));

      expect(schedule.registerCategory).not.toHaveBeenCalled();
    });

    it("enregistre le libellé traduit une fois l'i18n prête", async () => {
      jest.spyOn(i18next, 't').mockReturnValue('Rejoindre' as never);

      await renderHook(() => useReminders(jest.fn(), true));

      expect(schedule.registerCategory).toHaveBeenCalledWith('Rejoindre');
    });

    // La bascule elle-même : le crochet est monté AVANT que l'i18n soit prête,
    // exactement comme `app/_layout.tsx` le fait, puis elle le devient.
    it("enregistre au moment où l'i18n devient prête, sans remontage", async () => {
      jest.spyOn(i18next, 't').mockReturnValue('Rejoindre' as never);

      const { rerender } = await renderHook(
        ({ ready }: { ready: boolean }) => useReminders(jest.fn(), ready),
        { initialProps: { ready: false } },
      );
      expect(schedule.registerCategory).not.toHaveBeenCalled();

      await rerender({ ready: true });

      expect(schedule.registerCategory).toHaveBeenCalledWith('Rejoindre');
    });
  });

  it('pose le gestionnaire de notification immédiatement', async () => {
    await renderHook(() => useReminders(jest.fn(), false));

    expect(notifications.setNotificationHandler).toHaveBeenCalled();
  });

  /**
   * Un test a exigé ici l'inverse, « écoute les réponses immédiatement », au
   * motif que l'appui réveille l'application. C'est justement pour cela qu'il
   * faut attendre : au réveil, il n'y a pas encore de pile où naviguer. Voir
   * `coldStart.spec.tsx`, qui rejoue ce démarrage avec la vraie coque.
   *
   * Et la réponse s'oublie une fois servie : sans cela, l'application quittée
   * puis rouverte par son icône retournait à la réunion du rappel.
   */
  describe("l'appui sur un rappel", () => {
    it("attend que l'application soit prête, puis ouvre la réunion une fois", async () => {
      notifications.getLastNotificationResponseAsync.mockResolvedValueOnce(tapOn('abc-defg-hij'));
      const navigate = jest.fn();

      const { rerender } = await renderHook(
        ({ ready }: { ready: boolean }) => useReminders(navigate, ready),
        { initialProps: { ready: false } },
      );
      expect(navigate).not.toHaveBeenCalled();

      await rerender({ ready: true });

      expect(navigate.mock.calls).toEqual([['/room/abc-defg-hij/prejoin']]);
      expect(notifications.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
    });

    it("ouvre la réunion quand l'application tournait déjà", async () => {
      const navigate = jest.fn();
      await renderHook(() => useReminders(navigate, true));
      const [respond] = notifications.addNotificationResponseReceivedListener.mock.calls[0] ?? [];

      await act(async () => respond(tapOn('abc-defg-hij')));

      expect(navigate.mock.calls).toEqual([['/room/abc-defg-hij/prejoin']]);
      expect(notifications.clearLastNotificationResponse).toHaveBeenCalledTimes(1);
    });
  });
});
