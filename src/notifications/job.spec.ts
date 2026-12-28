import type { Reminder } from 'src/notifications/reminders';
import { runReminderSync } from './job';

jest.mock('src/auth/accounts', () => ({
  getActiveAccount: () => ({ instance: { serverUrl: 'https://meet.linagora.com' } }),
}));
jest.mock('src/settings/preferences', () => ({
  readPreferences: () => ({ language: 'fr', reminderLeadMinutes: 5 }),
}));
jest.mock('src/calendar/load', () => ({ loadUpcoming: jest.fn() }));
jest.mock('src/notifications/schedule', () => ({
  cancelReminders: jest.fn(async () => undefined),
  syncReminders: jest.fn(async () => undefined),
}));

const calendar = jest.requireMock('src/calendar/load') as { loadUpcoming: jest.Mock };
const schedule = jest.requireMock('src/notifications/schedule') as { syncReminders: jest.Mock };

describe('runReminderSync', () => {
  // `i18next` n'est PAS doublé, et rien ici ne l'initialise : c'est la situation
  // de la tâche de fond, qui tourne sans qu'aucun écran n'ait chargé les
  // traductions. `i18next.t()` y rendait `undefined`, donc un rappel sans texte.
  it('écrit le texte du rappel sans qu’aucun écran n’ait chargé les traductions', async () => {
    const now = new Date(2026, 11, 28, 9, 0).getTime();
    calendar.loadUpcoming.mockResolvedValue({
      ok: true,
      now,
      events: [
        {
          uid: 'a',
          recurrenceId: null,
          summary: 'Point d’équipe',
          startMs: new Date(2026, 11, 28, 10, 30).getTime(),
          endMs: new Date(2026, 11, 28, 11, 0).getTime(),
          meetUrl: 'https://meet.linagora.com/abc-defg-hij',
        },
      ],
    });

    expect(await runReminderSync()).toEqual({ kind: 'scheduled', count: 1 });

    const [plan, body] = schedule.syncReminders.mock.calls[0] as [
      readonly Reminder[],
      (reminder: Reminder) => string,
    ];
    expect(plan.map(body)).toEqual(['Commence à 10:30']);
  });
});
