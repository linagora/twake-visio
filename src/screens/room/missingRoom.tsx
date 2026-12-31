import { StatusBar } from 'expo-status-bar';
import React, { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, Text, View } from 'react-native';
import { Button } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { createRoomWithCode } from 'src/api/rooms';
import type { ApiError, ApiResult } from 'src/api/types';
import type { Account } from 'src/auth/accounts';
import type { Room } from 'src/call/types';
import type { TextKey } from 'src/i18n/keys';
import { ACCESS_COPY, WAIT_COPY } from 'src/screens/room/create';
import { readPreferences } from 'src/settings/preferences';
import { tokens } from 'src/ui/tokens';

const styles = StyleSheet.create({
  // Pas `muted` : 3,9:1 sur ce fond, et cette ligne dit qui entrera.
  access: {
    ...tokens.typography.caption,
    color: tokens.color.textDark,
    fontFamily: tokens.font.medium,
  },
  button: { borderRadius: tokens.radius.lg },
  error: {
    ...tokens.typography.caption,
    color: tokens.color.textDark,
    fontFamily: tokens.font.semiBold,
  },
  root: {
    backgroundColor: tokens.color.backgroundDark,
    flex: 1,
    gap: tokens.spacing.md,
    justifyContent: 'center',
    padding: tokens.spacing.md,
  },
  text: {
    ...tokens.typography.body,
    color: tokens.color.textDark,
    fontFamily: tokens.font.bold,
  },
});

function toFailure(error: ApiError): TextKey {
  switch (error.kind) {
    case 'network':
      return 'error.network';
    case 'unauthorized':
      return 'error.unauthorized';
    case 'forbidden':
      return 'error.forbidden';
    default:
      return 'room.createFailed';
  }
}

type MissingRoomProps = {
  readonly account: Account;
  readonly code: string;
  readonly onExit: () => void;
  readonly onRoomReady: (room: Room) => void;
};

/**
 * Ce que le pré-join montre à une personne connectée quand son lien mène à une
 * réunion qui n'existe pas : le lien d'un rendez-vous que personne n'a encore
 * ouvert, ou un code mal recopié.
 *
 * Le client web crée la réunion sans rien demander. Ici c'est un geste : un code
 * mal recopié ouvrirait sinon une réunion vide, où l'on attendrait seul.
 */
export function MissingRoom({
  account,
  code,
  onExit,
  onRoomReady,
}: MissingRoomProps): React.ReactElement {
  const { t } = useTranslation();
  // Un littéral de style plus bas, INÉVITABLE : une encoche n'est connue qu'à
  // l'exécution. Même raison que dans `prejoin.tsx`.
  const insets = useSafeAreaInsets();
  // L'accès que cette personne donne à ses nouvelles réunions.
  const [accessLevel] = useState(() => readPreferences().defaultAccessLevel);
  const [failure, setFailure] = useState<TextKey | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  // La garde du second appui : une ref, parce que l'état n'a changé qu'au rendu
  // suivant, et jamais `disabled`, interdit sur un fond sombre.
  const creatingRef = useRef(false);

  const handleCreate = async (): Promise<void> => {
    if (creatingRef.current) return;
    creatingRef.current = true;
    setFailure(null);
    setIsCreating(true);

    let result: ApiResult<Room>;
    try {
      result = await createRoomWithCode(account, { code, accessLevel });
    } catch {
      result = { ok: false, error: { kind: 'network' } };
    }

    creatingRef.current = false;
    setIsCreating(false);
    if (result.ok) {
      onRoomReady(result.value);
    } else {
      setFailure(toFailure(result.error));
    }
  };

  return (
    <View
      style={[styles.root, { paddingBottom: insets.bottom, paddingTop: insets.top }]}
      testID="missing-room"
    >
      <StatusBar style="light" />
      <Text style={styles.text} testID="missing-room-text">
        {t('prejoin.missing')}
      </Text>
      <Text style={styles.access} testID="missing-room-access">
        {t(ACCESS_COPY[accessLevel])}
      </Text>
      {accessLevel === 'public' ? null : (
        <Text style={styles.access} testID="missing-room-wait">
          {t(WAIT_COPY)}
        </Text>
      )}
      <Button
        buttonColor={tokens.color.brandStrong}
        loading={isCreating}
        mode="contained"
        onPress={() => void handleCreate()}
        style={styles.button}
        testID="missing-room-create-btn"
        textColor={tokens.color.onBrand}
      >
        {t('prejoin.createMissing')}
      </Button>
      {failure === null ? null : (
        <Text style={styles.error} testID="missing-room-error">
          {t(failure)}
        </Text>
      )}
      <Button
        mode="text"
        onPress={onExit}
        testID="missing-room-leave-btn"
        textColor={tokens.color.textDark}
      >
        {t('call.leave')}
      </Button>
    </View>
  );
}
