import app from '../../app.json';
import de from 'src/i18n/native/de.json';
import en from 'src/i18n/native/en.json';
import es from 'src/i18n/native/es.json';
import fr from 'src/i18n/native/fr.json';
import itNative from 'src/i18n/native/it.json';
import ru from 'src/i18n/native/ru.json';
import vi from 'src/i18n/native/vi.json';
import { SUPPORTED_LOCALES } from 'src/i18n/supported';

const native = { de, en, es, fr, it: itNative, ru, vi };

// Ce que le SYSTÈME affiche ou décide à partir de `app.json` : aucun écran ne
// le montre, donc aucun autre test ne verrait une langue oubliée ici.
describe('textes et langues déclarés au système', () => {
  it('déclare les sept langues à iOS et à Android', () => {
    const localization = app.expo.plugins.find(
      (plugin) => Array.isArray(plugin) && plugin[0] === 'expo-localization',
    );

    expect(localization?.[1]).toEqual({ supportedLocales: [...SUPPORTED_LOCALES] });
    expect(app.expo.locales).toEqual(
      Object.fromEntries(
        SUPPORTED_LOCALES.map((locale) => [locale, `./src/i18n/native/${locale}.json`]),
      ),
    );
  });

  it('traduit chaque demande d’accès de l’iPhone dans les sept langues', () => {
    const { NSCameraUsageDescription, NSMicrophoneUsageDescription } = app.expo.ios.infoPlist;

    expect(en.ios).toEqual({ NSCameraUsageDescription, NSMicrophoneUsageDescription });
    for (const locale of SUPPORTED_LOCALES) {
      const texts = Object.values(native[locale].ios);
      expect({ [locale]: Object.keys(native[locale].ios) }).toEqual({
        [locale]: Object.keys(en.ios),
      });
      expect({ [locale]: new Set(texts).size }).toEqual({ [locale]: texts.length });
      if (locale !== 'en') expect(texts).not.toEqual(Object.values(en.ios));
    }
  });
});
