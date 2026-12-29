import React from 'react';
import { useTranslation } from 'react-i18next';

import { BottomSheet } from 'src/screens/room/bottomSheet';
import { sheetStyles } from 'src/screens/room/controlBar';
import { SheetRow } from 'src/screens/room/sheetRow';

type Props = {
  readonly visible: boolean;
  readonly onLeave: () => void;
  readonly onSheetDismiss: () => void;
};

/**
 * La question posée avant de sortir par le bouton retour d'Android, ou pour une
 * autre réunion dont on vient de toucher le lien ou le rappel.
 *
 * Le bouton rouge de la barre, lui, ne demande rien : on ne le touche pas par
 * réflexe.
 */
export function LeaveSheet({ visible, onLeave, onSheetDismiss }: Props): React.ReactElement {
  const { t } = useTranslation();

  return (
    <BottomSheet
      testID="leave-sheet"
      visible={visible}
      title={t('call.leaveQuestion')}
      onDismiss={onSheetDismiss}
    >
      <SheetRow
        testID="leave-confirm"
        title={t('call.leave')}
        titleStyle={sheetStyles.rowTitleDanger}
        onPress={onLeave}
      />
      <SheetRow testID="leave-cancel" title={t('call.stay')} onPress={onSheetDismiss} />
    </BottomSheet>
  );
}
