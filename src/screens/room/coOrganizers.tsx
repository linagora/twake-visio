import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ActivityIndicator, Button, HelperText, TextInput } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  addCoOrganizer,
  fetchRoomRoles,
  removeCoOrganizer,
  type RoomRoles,
} from 'src/api/roomAccesses';
import type { ApiError, ApiResult } from 'src/api/types';
import { searchUsers, type Me } from 'src/api/users';
import { getActiveAccount, type Account } from 'src/auth/accounts';
import type { TextKey } from 'src/i18n/keys';
import { InitialsAvatar } from 'src/ui/initialsAvatar';
import { ScreenHeader } from 'src/ui/screenHeader';
import { SectionLabel } from 'src/ui/sectionLabel';
import { SurfaceCard } from 'src/ui/surfaceCard';
import { tokens } from 'src/ui/tokens';

const FAILURES: Readonly<Record<ApiError['kind'], TextKey>> = {
  forbidden: 'error.forbidden',
  gone: 'error.roomDeleted',
  'missing-route': 'error.serverTooOld',
  network: 'error.network',
  'not-found': 'error.notFound',
  server: 'error.serverError',
  unauthorized: 'error.unauthorized',
  validation: 'error.badRequest',
};

/**
 * Donner le rôle d'administrateur AVANT la réunion.
 *
 * Meet ne le permet qu'à une personne présente, donc pendant. Sans cet écran,
 * une réunion que son organisateur manque n'a personne pour expulser quelqu'un
 * ni changer les réglages.
 */
export function CoOrganizersScreen(): React.ReactElement {
  const { t } = useTranslation();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { slug, title } = useLocalSearchParams<{ slug: string; title?: string }>();
  const [account] = useState(() => getActiveAccount());
  const [roles, setRoles] = useState<RoomRoles | null>(null);
  const [failure, setFailure] = useState<TextKey | null>(
    account === null ? 'error.unauthorized' : null,
  );

  const showRoles = useCallback((result: ApiResult<RoomRoles | null>): void => {
    if (!result.ok) setFailure(FAILURES[result.error.kind]);
    else if (result.value === null) setFailure('error.forbidden');
    else setRoles(result.value);
  }, []);

  useEffect(() => {
    if (account === null) return;
    void fetchRoomRoles(account, slug).then(showRoles);
  }, [account, showRoles, slug]);

  // L'encart BAS est posé sur la racine, qui peint le fond : voir `create.tsx`.
  return (
    <View style={[styles.screen, { paddingBottom: insets.bottom }]}>
      <ScreenHeader
        backLabel={t('common.back')}
        onBackPress={() => router.dismissTo('/home')}
        testID="co-organizers-header"
        title={t('room.coOwners')}
      />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {title === undefined ? null : (
          <Text style={styles.meeting} testID="co-organizers-meeting">
            {title}
          </Text>
        )}
        <Text style={styles.note} testID="co-organizers-help">
          {t('coOrganizers.help')}
        </Text>

        {roles === null && failure === null ? (
          <ActivityIndicator testID="co-organizers-loading" />
        ) : null}
        {/* Au-dessus des listes : dessous, une longue liste le pousserait hors de l'écran. */}
        {failure === null ? null : (
          <HelperText testID="co-organizers-error" type="error">
            {t(failure)}
          </HelperText>
        )}
        {account === null || roles === null ? null : (
          <RoleEditor
            account={account}
            onFailure={setFailure}
            onRolesRead={showRoles}
            roles={roles}
            slug={slug}
          />
        )}
      </ScrollView>
    </View>
  );
}

type RoleEditorProps = {
  readonly account: Account;
  readonly slug: string;
  readonly roles: RoomRoles;
  readonly onFailure: (failure: TextKey | null) => void;
  readonly onRolesRead: (result: ApiResult<RoomRoles | null>) => void;
};

// Les gestes partent en `() => void …` : voir `handleJoin` dans `prejoin.tsx`.
function RoleEditor({
  account,
  slug,
  roles,
  onFailure,
  onRolesRead,
}: RoleEditorProps): React.ReactElement {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  // `null` tant que rien n'a été cherché : une liste vide dit, elle, que le
  // serveur ne connaît personne.
  const [found, setFound] = useState<readonly Me[] | null>(null);
  const [busy, setBusy] = useState(false);

  const isMe = (user: Me): boolean => user.email.toLowerCase() === account.email.toLowerCase();
  const coOrganizers = roles.members.filter(({ role, user }) => role !== 'member' && !isMe(user));
  const candidates = (found ?? []).filter(
    (user) => !isMe(user) && !coOrganizers.some((member) => member.user.id === user.id),
  );

  const run = async <T,>(request: Promise<ApiResult<T>>): Promise<ApiResult<T>> => {
    setBusy(true);
    onFailure(null);
    const result = await request;
    if (!result.ok) onFailure(FAILURES[result.error.kind]);
    return result;
  };

  const handleSearch = async (): Promise<void> => {
    const wanted = query.trim();
    if (wanted.length === 0) return;
    const result = await run(searchUsers(account, wanted));
    setFound(result.ok ? result.value : null);
    setBusy(false);
  };

  // La liste est relue même après un refus : seul le serveur sait qui a le rôle.
  const applyChange = async (request: Promise<ApiResult<void>>): Promise<void> => {
    await run(request);
    onRolesRead(await fetchRoomRoles(account, slug));
    setBusy(false);
  };

  const handleAdd = async (user: Me): Promise<void> => {
    setQuery('');
    setFound(null);
    await applyChange(addCoOrganizer(account, roles, user));
  };

  return (
    <>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        label={t('room.coOwnerSearch')}
        onChangeText={setQuery}
        onSubmitEditing={() => void handleSearch()}
        returnKeyType="search"
        testID="co-organizers-search"
        value={query}
      />
      {busy ? <ActivityIndicator testID="co-organizers-busy" /> : null}

      {found !== null && found.length === 0 ? (
        <Text style={styles.note} testID="co-organizers-no-account">
          {t('coOrganizers.noAccount')}
        </Text>
      ) : null}
      {candidates.length === 0 ? null : (
        <SurfaceCard testID="co-organizers-candidates">
          {candidates.map((user) => (
            <Pressable
              accessibilityRole="button"
              key={user.id}
              onPress={() => void handleAdd(user)}
              style={styles.row}
              testID={`co-organizers-add-${user.id}`}
            >
              <Person testID={`co-organizers-add-${user.id}`} user={user} />
              <MaterialCommunityIcons color={tokens.color.brandStrong} name="plus" size={22} />
            </Pressable>
          ))}
        </SurfaceCard>
      )}

      {coOrganizers.length === 0 ? null : (
        <View style={styles.group}>
          <SectionLabel label={t('room.coOwners')} />
          <SurfaceCard testID="co-organizers-list">
            {coOrganizers.map(({ accessId, role, user }) => (
              <View key={accessId} style={styles.row} testID={`co-organizers-row-${user.id}`}>
                <Person testID={`co-organizers-row-${user.id}`} user={user} />
                {/* Un propriétaire ne peut être retiré que par lui-même. */}
                {role === 'administrator' ? (
                  <Button
                    accessibilityLabel={`${t('coOrganizers.remove')}, ${user.displayName}`}
                    compact
                    disabled={busy}
                    mode="text"
                    onPress={() => void applyChange(removeCoOrganizer(account, accessId))}
                    testID={`co-organizers-remove-${user.id}`}
                    textColor={tokens.color.brandStrong}
                  >
                    {t('coOrganizers.remove')}
                  </Button>
                ) : null}
              </View>
            ))}
          </SurfaceCard>
        </View>
      )}
    </>
  );
}

function Person({
  user,
  testID,
}: {
  readonly user: Me;
  readonly testID: string;
}): React.ReactElement {
  return (
    <>
      <InitialsAvatar name={user.displayName} size="md" />
      <View style={styles.person}>
        <Text numberOfLines={1} style={styles.name} testID={`${testID}-name`}>
          {user.displayName}
        </Text>
        {/* Un compte sans nom porte déjà son adresse comme nom. */}
        {user.email === user.displayName ? null : (
          <Text numberOfLines={1} style={styles.email} testID={`${testID}-email`}>
            {user.email}
          </Text>
        )}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  content: { gap: tokens.spacing.md, padding: 18 },
  email: { color: tokens.color.textMeta, fontFamily: tokens.font.medium, fontSize: 12.5 },
  group: { gap: tokens.spacing.sm },
  meeting: { color: tokens.color.textPrimary, fontFamily: tokens.font.extraBold, fontSize: 18 },
  name: {
    color: tokens.color.textPrimary,
    fontFamily: tokens.font.bold,
    fontSize: tokens.typography.rowTitle.fontSize,
  },
  note: {
    color: tokens.color.textSecondary,
    fontFamily: tokens.font.medium,
    fontSize: 13.5,
    lineHeight: 19,
  },
  person: { flex: 1, gap: 2 },
  row: { alignItems: 'center', flexDirection: 'row', gap: 13, padding: 14 },
  screen: { backgroundColor: tokens.color.appBackground, flex: 1 },
});
