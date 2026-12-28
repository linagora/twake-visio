// Importé pour son EFFET DE BORD, et ICI plutôt que dans `app/_layout.tsx` :
// expo-router ne charge les écrans qu'au premier affichage. Or Android réveille
// l'application fermée sans en afficher aucun : la tâche de fond démarrait, et
// rien ne l'exécutait. Mesuré sur appareil le 2026-12-28.
import 'src/notifications/backgroundTask';
import 'expo-router/entry';
