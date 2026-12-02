// -----------------------------------------------------------------------------
// Every text the container produces, in the four languages of the Gladys
// interface: English, French, German (informal "du") and Spanish (formal
// "usted"). Brand names (Gadgetbridge, Syncthing, Nextcloud) never change.
// -----------------------------------------------------------------------------

export const LOCALES = { en: 'en-GB', fr: 'fr-FR', de: 'de-DE', es: 'es-ES' };

/** Pick one language of a multi-language object (French, then English, as fallback). */
export function pick(text, language) {
  return text[language] ?? text.fr ?? text.en;
}

/** Same text in every language, from a function of the language. */
export function everyLanguage(make) {
  return Object.fromEntries(Object.keys(LOCALES).map((lang) => [lang, make(lang)]));
}

// Feature names, fixed when the user adds the device (Gladys never renames).
export const NAMES = {
  en: {
    steps: 'Steps today',
    heartRate: 'Heart rate (bpm)',
    restingHeartRate: 'Resting heart rate (bpm)',
    sleepDuration: 'Sleep last night',
    battery: 'Battery',
    lastSync: 'Last data received',
  },
  fr: {
    steps: 'Pas du jour',
    heartRate: 'Fréquence cardiaque (bpm)',
    restingHeartRate: 'Fréquence cardiaque au repos (bpm)',
    sleepDuration: 'Sommeil de la nuit',
    battery: 'Batterie',
    lastSync: 'Dernières données reçues',
  },
  de: {
    steps: 'Schritte heute',
    heartRate: 'Herzfrequenz (bpm)',
    restingHeartRate: 'Ruhepuls (bpm)',
    sleepDuration: 'Schlaf letzte Nacht',
    battery: 'Akku',
    lastSync: 'Letzte empfangene Daten',
  },
  es: {
    steps: 'Pasos de hoy',
    heartRate: 'Frecuencia cardíaca (ppm)',
    restingHeartRate: 'Frecuencia cardíaca en reposo (ppm)',
    sleepDuration: 'Sueño de anoche',
    battery: 'Batería',
    lastSync: 'Últimos datos recibidos',
  },
};

// Connection status shown on the integration page, one per problem.
export const STATUS = {
  noFile: {
    en: 'No Gadgetbridge export in the export folder yet: set up the auto export (see the documentation).',
    fr: 'Aucun export Gadgetbridge dans le dossier d’export pour l’instant : réglez l’export automatique (voir la documentation).',
    de: 'Noch kein Gadgetbridge-Export im Exportordner: Richte den automatischen Export ein (siehe Dokumentation).',
    es: 'Todavía no hay ninguna exportación de Gadgetbridge en la carpeta de exportación: configure la exportación automática (vea la documentación).',
  },
  fileMissing: {
    en: 'The file named in the configuration is not in the export folder: check its name, or leave the field empty.',
    fr: 'Le fichier indiqué dans la configuration n’est pas dans le dossier d’export : vérifiez son nom, ou laissez le champ vide.',
    de: 'Die in der Konfiguration genannte Datei ist nicht im Exportordner: Prüfe ihren Namen oder lass das Feld leer.',
    es: 'El archivo indicado en la configuración no está en la carpeta de exportación: compruebe su nombre o deje el campo vacío.',
  },
  unreadable: {
    en: 'The export file cannot be read by the integration: check its permissions (it runs as user 1000).',
    fr: 'L’intégration ne peut pas lire le fichier d’export : vérifiez ses droits (elle tourne sous l’utilisateur 1000).',
    de: 'Die Integration kann die Exportdatei nicht lesen: Prüfe ihre Rechte (sie läuft als Benutzer 1000).',
    es: 'La integración no puede leer el archivo de exportación: compruebe sus permisos (se ejecuta como usuario 1000).',
  },
  notSqlite: {
    en: 'The export file is not an SQLite database: choose the database export of Gadgetbridge, not a ZIP or a GPX file.',
    fr: 'Le fichier d’export n’est pas une base SQLite : choisissez l’export de la base de Gadgetbridge, pas un ZIP ni un GPX.',
    de: 'Die Exportdatei ist keine SQLite-Datenbank: Wähle den Datenbank-Export von Gadgetbridge, keine ZIP- oder GPX-Datei.',
    es: 'El archivo de exportación no es una base SQLite: elija la exportación de la base de Gadgetbridge, no un ZIP ni un GPX.',
  },
  notGadgetbridge: {
    en: 'The export file is an SQLite database, but not the one of Gadgetbridge.',
    fr: 'Le fichier d’export est bien une base SQLite, mais pas celle de Gadgetbridge.',
    de: 'Die Exportdatei ist eine SQLite-Datenbank, aber nicht die von Gadgetbridge.',
    es: 'El archivo de exportación es una base SQLite, pero no la de Gadgetbridge.',
  },
  corrupt: {
    en: 'The export file is damaged or still being synced: the integration reads it again when it changes.',
    fr: 'Le fichier d’export est abîmé ou encore en cours de synchronisation : l’intégration le relit dès qu’il change.',
    de: 'Die Exportdatei ist beschädigt oder wird noch synchronisiert: Die Integration liest sie erneut, sobald sie sich ändert.',
    es: 'El archivo de exportación está dañado o aún se está sincronizando: la integración lo vuelve a leer en cuanto cambie.',
  },
  failed: {
    en: 'Reading the export failed, check the integration logs.',
    fr: 'La lecture de l’export a échoué, consultez les journaux de l’intégration.',
    de: 'Das Lesen des Exports ist fehlgeschlagen, sieh dir die Protokolle der Integration an.',
    es: 'La lectura de la exportación ha fallado, consulte los registros de la integración.',
  },
  initFailed: {
    en: 'Initialization failed, check the integration logs.',
    fr: 'L’initialisation a échoué, consultez les journaux de l’intégration.',
    de: 'Initialisierung fehlgeschlagen, sieh dir die Protokolle der Integration an.',
    es: 'La inicialización ha fallado, consulte los registros de la integración.',
  },
};

// Messages of the configuration action.
export const MESSAGES = {
  checked: {
    en: (file, count, date) => `Export ${file} read: ${count} watch(es), newest data ${date}.`,
    fr: (file, count, date) =>
      `Export ${file} lu : ${count} montre(s), données les plus récentes du ${date}.`,
    de: (file, count, date) =>
      `Export ${file} gelesen: ${count} Uhr(en), neueste Daten vom ${date}.`,
    es: (file, count, date) =>
      `Exportación ${file} leída: ${count} reloj(es), datos más recientes del ${date}.`,
  },
  noWatch: {
    en: (file) => `Export ${file} read, but it holds no watch or band with health data.`,
    fr: (file) =>
      `Export ${file} lu, mais il ne contient aucune montre ni bracelet avec des données de santé.`,
    de: (file) =>
      `Export ${file} gelesen, aber er enthält keine Uhr und kein Armband mit Gesundheitsdaten.`,
    es: (file) =>
      `Exportación ${file} leída, pero no contiene ningún reloj ni pulsera con datos de salud.`,
  },
  unknown: { en: 'unknown', fr: 'inconnue', de: 'unbekannt', es: 'desconocida' },
};

/** "15 Oct, 07:42" in the language given, in the time zone of Gladys (TZ). */
export function formatDateTime(instant, language) {
  if (typeof instant !== 'number' || !Number.isFinite(instant)) {
    return null;
  }
  return new Intl.DateTimeFormat(LOCALES[language] ?? LOCALES.fr, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(instant));
}

/** 8432 → "8 432" / "8,432" / "8.432". */
export function formatInteger(value, language) {
  return new Intl.NumberFormat(LOCALES[language] ?? LOCALES.fr, {
    maximumFractionDigits: 0,
  }).format(value);
}

/** 7.25 → "7,3" / "7.3". */
export function formatDecimal(value, language, digits = 1) {
  return new Intl.NumberFormat(LOCALES[language] ?? LOCALES.fr, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);
}
