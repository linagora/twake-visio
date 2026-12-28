import 'i18next';

import type en from 'src/i18n/locales/en.json';

// Une clé absente des traductions s'affiche telle quelle, et aucun test ne le
// voit : `t` y est doublé. Le compilateur, lui, refuse toute clé inconnue.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation';
    resources: { translation: typeof en };
  }
}
