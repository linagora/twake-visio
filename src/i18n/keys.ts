import type en from 'src/i18n/locales/en.json';

// Pour une clé qui voyage dans une table ou un résultat avant d'atteindre `t`.
export type TextKey = keyof typeof en;
