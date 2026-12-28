import * as TaskManager from 'expo-task-manager';

import { main } from './package.json';
import './index';

jest.mock('expo-router/entry', () => ({}));
jest.mock('expo-task-manager', () => ({ defineTask: jest.fn() }));
jest.mock('expo-background-task', () => ({}));
jest.mock('src/notifications/job', () => ({ runReminderSync: jest.fn() }));

describe('le point d’entrée', () => {
  // Android réveille l'application fermée sans afficher d'écran, donc sans
  // jamais charger `app/_layout.tsx` : une tâche déclarée là-bas ne s'exécute
  // pas.
  it('déclare la tâche des rappels sans attendre un écran', () => {
    expect(main).toBe('index.ts');
    expect(TaskManager.defineTask).toHaveBeenCalledWith(
      'twake-visio-meeting-reminders',
      expect.any(Function),
    );
  });
});
