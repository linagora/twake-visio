import { act, render, renderHook } from '@testing-library/react-native';
import React from 'react';
import { Text } from 'react-native';

import * as participants from 'src/api/participants';
import type { WaitingParticipant } from 'src/api/participants';
import type { ApiResult } from 'src/api/types';
import type { Account } from 'src/auth/accounts';
import { useWaitingParticipants } from 'src/rooms/useWaitingParticipants';

type WaitingResult = ApiResult<readonly WaitingParticipant[]>;

const ACCOUNT = { id: 'a', displayName: 'Ada' } as Account;

function Probe({ enabled }: { enabled: boolean }): React.ReactElement {
  const { waiting } = useWaitingParticipants(ACCOUNT, 'r-1', enabled);
  return <Text testID="count">{String(waiting.length)}</Text>;
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.restoreAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
});

async function tick(): Promise<void> {
  await act(async () => {
    jest.advanceTimersByTime(5000);
  });
}

describe('useWaitingParticipants', () => {
  it("n'interroge rien quand la garde est fermée", async () => {
    const list = jest.spyOn(participants, 'listWaitingParticipants');

    await render(<Probe enabled={false} />);
    await tick();

    // Un salon public n'a pas de salle d'attente, et le serveur refuserait qui
    // n'a pas le droit d'admettre : interroger serait du bruit garanti.
    expect(list).not.toHaveBeenCalled();
  });

  it('interroge quand la garde est ouverte', async () => {
    const list = jest
      .spyOn(participants, 'listWaitingParticipants')
      .mockResolvedValue({ ok: true, value: [{ id: 'p-1', username: 'Ada' }] });

    await render(<Probe enabled />);
    await tick();

    expect(list).toHaveBeenCalledWith(ACCOUNT, 'r-1');
  });

  it('arrête de scruter au démontage', async () => {
    const list = jest
      .spyOn(participants, 'listWaitingParticipants')
      .mockResolvedValue({ ok: true, value: [] });

    const view = await render(<Probe enabled />);
    await tick();
    const before = list.mock.calls.length;

    await view.unmount();
    await tick();
    await tick();

    // Un intervalle non nettoyé interroge le serveur pour un écran que plus
    // personne ne regarde, et fuit un timer par visite.
    expect(list.mock.calls.length).toBe(before);
  });

  it('scrute pile toutes les cinq secondes, et pas seulement une fois', async () => {
    // Un `tick()` unique de 5000 ms passerait tout aussi bien avec une
    // cadence plus courte : seule une borne juste avant l'échéance, puis des
    // tours répétés, distingue vraiment 5000 ms d'une autre valeur.
    const list = jest
      .spyOn(participants, 'listWaitingParticipants')
      .mockResolvedValue({ ok: true, value: [] });

    await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true));

    await act(async () => {
      jest.advanceTimersByTime(4999);
    });
    expect(list).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(1);
    });
    expect(list).toHaveBeenCalledTimes(1);

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(list).toHaveBeenCalledTimes(2);

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(list).toHaveBeenCalledTimes(3);
  });

  it("ignore une réponse qui arrive après que la garde s'est refermée", async () => {
    // Une réponse partie avant que `enabled` ne repasse à faux peut arriver
    // après coup. L'appliquer ferait réapparaître une file d'attente sur un
    // salon qu'on ne modère plus.
    let resolveFetch: (result: WaitingResult) => void = () => undefined;
    jest.spyOn(participants, 'listWaitingParticipants').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const { result, rerender } = await renderHook(
      ({ enabled }: { enabled: boolean }) => useWaitingParticipants(ACCOUNT, 'r-1', enabled),
      { initialProps: { enabled: true } },
    );

    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    await rerender({ enabled: false });

    await act(async () => {
      resolveFetch({ ok: true, value: [{ id: 'p-1', username: 'Ada' }] });
    });

    expect(result.current.waiting).toEqual([]);
  });

  it('ne vide pas la file sur une erreur passagère', async () => {
    const list = jest.spyOn(participants, 'listWaitingParticipants');
    list.mockResolvedValueOnce({ ok: true, value: [{ id: 'p-1', username: 'Ada' }] });

    const { result } = await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true));
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(result.current.waiting).toEqual([{ id: 'p-1', username: 'Ada' }]);

    list.mockResolvedValueOnce({ ok: false, error: { kind: 'network' } });
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    // Une coupure passagère ne doit pas faire disparaître, aux yeux du
    // modérateur, une personne qui patiente toujours devant la porte.
    expect(result.current.waiting).toEqual([{ id: 'p-1', username: 'Ada' }]);
  });

  it('fusionne les nouvelles arrivées sans réordonner ce qui est déjà affiché', async () => {
    const ada = { id: 'p-1', username: 'Ada' };
    const bob = { id: 'p-2', username: 'Bob' };
    const cid = { id: 'p-3', username: 'Cid' };
    const list = jest.spyOn(participants, 'listWaitingParticipants');
    list.mockResolvedValueOnce({ ok: true, value: [ada, bob] });

    const { result } = await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true));
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(result.current.waiting).toEqual([ada, bob]);

    // Le serveur rend un ordre différent et une arrivée : réordonner ferait
    // changer de personne sous le doigt qui s'apprête à répondre.
    list.mockResolvedValueOnce({ ok: true, value: [bob, ada, cid] });
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });

    expect(result.current.waiting).toEqual([ada, bob, cid]);
  });

  it("ignore la réponse d'un tour plus ancien qui arrive après un tour plus récent", async () => {
    // Réseau mobile lent : le tour 1 est encore en vol quand le tour 2 part,
    // et c'est le tour 2 — pas le tour 1 — qui répond en premier.
    const ada = { id: 'p-1', username: 'Ada' };
    const bob = { id: 'p-2', username: 'Bob' };
    const resolvers: ((result: WaitingResult) => void)[] = [];
    jest.spyOn(participants, 'listWaitingParticipants').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    );

    const { result } = await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true));

    // Tour 1 : émis, ne répond pas tout de suite.
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    // Tour 2 : émis avant que le tour 1 n'ait répondu. Les deux sont en vol.
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(resolvers).toHaveLength(2);

    // Le tour 2 répond en premier : un autre modérateur a admis Ada entre
    // les deux tours, le serveur ne la liste donc plus.
    await act(async () => {
      resolvers[1]?.({ ok: true, value: [bob] });
    });
    expect(result.current.waiting).toEqual([bob]);

    // Le tour 1, émis avant son admission, répond en dernier — avec Ada
    // encore dans sa réponse, désormais périmée.
    await act(async () => {
      resolvers[0]?.({ ok: true, value: [ada, bob] });
    });

    // Une réponse plus ancienne qui arrive après une plus récente ne doit
    // pas ressusciter quelqu'un qu'un tour plus frais a déjà retiré : le
    // modérateur la reverrait et pourrait l'admettre une deuxième fois.
    expect(result.current.waiting).toEqual([bob]);
  });

  // Un droit retiré en séance : la file affichée n'est plus la sienne.
  it.each(['forbidden', 'unauthorized'] as const)(
    'vide la file quand le serveur refuse de la donner (%s)',
    async (kind) => {
      const list = jest.spyOn(participants, 'listWaitingParticipants');
      list.mockResolvedValueOnce({ ok: true, value: [{ id: 'p-1', username: 'Ada' }] });
      const { result } = await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true));
      await tick();
      expect(result.current.waiting).toHaveLength(1);

      list.mockResolvedValueOnce({ ok: false, error: { kind } });
      await tick();

      expect(result.current.waiting).toEqual([]);
    },
  );
});

// Tout le salon peut admettre dans un salon `trusted`. Interroger toutes les
// cinq secondes, comme pour qui modère, multiplierait les requêtes par le nombre
// de personnes : on attend que le serveur annonce quelqu'un.
describe('useWaitingParticipants, à l’écoute des arrivées', () => {
  const ADA = { id: 'p-1', username: 'Ada' };
  const NOBODY: WaitingResult = { ok: true, value: [] };

  function knocks(): { source: (listener: () => void) => () => void; knock: () => void } {
    const listeners = new Set<() => void>();
    return {
      source: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
      knock: () => listeners.forEach((listener) => listener()),
    };
  }

  it('demande une fois à l’entrée, puis attend qu’on frappe', async () => {
    const list = jest.spyOn(participants, 'listWaitingParticipants').mockResolvedValue(NOBODY);
    const { source, knock } = knocks();
    await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true, source));

    await tick();
    await tick();
    await tick();
    expect(list).toHaveBeenCalledTimes(1);

    knock();
    await tick();
    expect(list).toHaveBeenCalledTimes(2);
  });

  // Un paquet se forge : le premier venu ne doit pas pouvoir faire partir une
  // requête par paquet depuis chaque téléphone du salon.
  it('ne fait qu’une requête par tour, même si l’on frappe dix fois', async () => {
    const list = jest.spyOn(participants, 'listWaitingParticipants').mockResolvedValue(NOBODY);
    const { source, knock } = knocks();
    await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true, source));
    await tick();

    for (let i = 0; i < 10; i += 1) knock();
    expect(list).toHaveBeenCalledTimes(1);
    await tick();

    expect(list).toHaveBeenCalledTimes(2);
  });

  it('continue tant que quelqu’un attend, et s’arrête ensuite', async () => {
    const list = jest.spyOn(participants, 'listWaitingParticipants');
    list
      .mockResolvedValueOnce({ ok: true, value: [ADA] })
      .mockResolvedValueOnce({ ok: true, value: [ADA] })
      .mockResolvedValue(NOBODY);
    const { source } = knocks();
    const { result } = await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true, source));

    await tick();
    await tick();
    expect(result.current.waiting).toEqual([ADA]);
    await tick();
    expect(result.current.waiting).toEqual([]);

    await tick();
    await tick();
    expect(list).toHaveBeenCalledTimes(3);
  });

  it('redemande après une panne de réseau', async () => {
    const list = jest
      .spyOn(participants, 'listWaitingParticipants')
      .mockResolvedValue({ ok: false, error: { kind: 'network' } });
    const { source } = knocks();
    await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true, source));

    await tick();
    await tick();

    expect(list).toHaveBeenCalledTimes(2);
  });

  // Meet refuse aussi quand il n'a pas pu vérifier que l'on est dans la réunion,
  // et n'annonce chaque personne qu'une fois : s'arrêter là la laisserait à la
  // porte sans que personne le sache.
  it('redemande après un refus isolé', async () => {
    jest
      .spyOn(participants, 'listWaitingParticipants')
      .mockResolvedValueOnce({ ok: false, error: { kind: 'forbidden' } })
      .mockResolvedValue({ ok: true, value: [ADA] });
    const { source } = knocks();
    const { result } = await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true, source));

    await tick();
    await tick();

    expect(result.current.waiting).toEqual([ADA]);
  });

  // Un Meet qui réserve l'admission aux organisateurs refuse à chaque fois.
  it('cesse d’insister au troisième refus de suite, sauf si l’on frappe', async () => {
    const list = jest
      .spyOn(participants, 'listWaitingParticipants')
      .mockResolvedValue({ ok: false, error: { kind: 'forbidden' } });
    const { source, knock } = knocks();
    await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true, source));

    for (let i = 0; i < 5; i += 1) await tick();
    expect(list).toHaveBeenCalledTimes(3);

    knock();
    for (let i = 0; i < 3; i += 1) await tick();
    expect(list).toHaveBeenCalledTimes(4);
  });

  it('oublie les refus dès que le serveur répond', async () => {
    const refusal: WaitingResult = { ok: false, error: { kind: 'forbidden' } };
    const list = jest.spyOn(participants, 'listWaitingParticipants');
    list
      .mockResolvedValueOnce(refusal)
      .mockResolvedValueOnce(refusal)
      .mockResolvedValueOnce({ ok: true, value: [ADA] })
      .mockResolvedValueOnce(refusal)
      .mockResolvedValueOnce(refusal)
      .mockResolvedValue({ ok: true, value: [ADA] });
    const { source } = knocks();
    const { result } = await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true, source));

    for (let i = 0; i < 6; i += 1) await tick();

    expect(result.current.waiting).toEqual([ADA]);
  });

  // La réponse partie AVANT le coup frappé ne sait rien de cette personne.
  it('garde un coup frappé pendant qu’une réponse est en route', async () => {
    const resolvers: ((result: WaitingResult) => void)[] = [];
    const list = jest
      .spyOn(participants, 'listWaitingParticipants')
      .mockImplementation(() => new Promise((resolve) => resolvers.push(resolve)));
    const { source, knock } = knocks();
    await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true, source));
    await tick();

    knock();
    await act(async () => resolvers[0]?.(NOBODY));
    await tick();

    expect(list).toHaveBeenCalledTimes(2);
  });

  it('cesse d’écouter quand la garde se referme', async () => {
    jest.spyOn(participants, 'listWaitingParticipants').mockResolvedValue(NOBODY);
    const stop = jest.fn();
    const source = jest.fn(() => stop);
    const { rerender } = await renderHook(
      ({ enabled }: { enabled: boolean }) =>
        useWaitingParticipants(ACCOUNT, 'r-1', enabled, source),
      { initialProps: { enabled: true } },
    );
    expect(source).toHaveBeenCalledTimes(1);
    expect(stop).not.toHaveBeenCalled();

    await rerender({ enabled: false });

    expect(stop).toHaveBeenCalledTimes(1);
  });
});

describe('useWaitingParticipants, answer', () => {
  it('retire immédiatement la personne de la file, avant la réponse du serveur', async () => {
    jest
      .spyOn(participants, 'listWaitingParticipants')
      .mockResolvedValue({ ok: true, value: [{ id: 'p-1', username: 'Ada' }] });
    const answerEntrySpy = jest
      .spyOn(participants, 'answerEntry')
      .mockResolvedValue({ ok: true, value: undefined });

    const { result } = await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true));
    await act(async () => {
      jest.advanceTimersByTime(5000);
    });
    expect(result.current.waiting).toEqual([{ id: 'p-1', username: 'Ada' }]);

    await act(async () => {
      result.current.answer('p-1', true);
    });

    // Retiré tout de suite : attendre la réponse du serveur laisserait le
    // bandeau proposer une décision déjà prise.
    expect(result.current.waiting).toEqual([]);
    expect(answerEntrySpy).toHaveBeenCalledWith(ACCOUNT, 'r-1', 'p-1', true);
  });

  it('refuse par le même mécanisme, sans inverser le sens du booléen', async () => {
    // Admettre et refuser partent vers le même endpoint : inverser le
    // booléen laisserait entrer qui on voulait écarter.
    jest.spyOn(participants, 'listWaitingParticipants').mockResolvedValue({ ok: true, value: [] });
    const answerEntrySpy = jest
      .spyOn(participants, 'answerEntry')
      .mockResolvedValue({ ok: true, value: undefined });

    const { result } = await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true));

    await act(async () => {
      result.current.answer('p-1', false);
    });

    expect(answerEntrySpy).toHaveBeenCalledWith(ACCOUNT, 'r-1', 'p-1', false);
  });

  // I1 : `answer` avalait l'échec (`.catch(() => undefined)`), invisible
  // puisque `ApiResult` rend un échec ordinaire comme une valeur résolue,
  // jamais un rejet. Sans ce test, un `answer` qui reviendrait à cette forme
  // — ou qui rendrait `undefined` au lieu du résultat — laisserait les deux
  // tests ci-dessus verts tout en redevenant muet sur l'échec.
  it("rend le résultat d'answerEntry à l'appelant, sans l'avaler", async () => {
    jest.spyOn(participants, 'listWaitingParticipants').mockResolvedValue({ ok: true, value: [] });
    jest
      .spyOn(participants, 'answerEntry')
      .mockResolvedValue({ ok: false, error: { kind: 'forbidden' } });

    const { result } = await renderHook(() => useWaitingParticipants(ACCOUNT, 'r-1', true));

    let outcome: ApiResult<void> | undefined;
    await act(async () => {
      outcome = await result.current.answer('p-1', true);
    });

    expect(outcome).toEqual({ ok: false, error: { kind: 'forbidden' } });
  });
});
