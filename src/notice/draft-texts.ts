// The words of the draft for the privacy notice. `{...}` is filled in. What nobody knows is asked for, never invented.
export interface DraftTexts {
  title: string;
  intro: string;
  empty: string;
  /** Stands in front of everything a person has to add. */
  open: string;
  stored: string;
  lifetime: string;
  purposeMissing: string;
  purposeUnknown: string;
  vendor: string;
  vendorOpen: string;
  vendorUnknown: string;
  own: string;
  consent: string;
  asked: string;
  askedOpen: string;
  necessary: string;
  unclassified: string;
  basis: string;
  basisOpen: string;
  transfer: string;
  transferOpen: string;
  source: string;
  confidence: string;
  confirmed: string;
  proposed: string;
  firstSeen: string;
}

export const DRAFT_TEXTS: Record<'de' | 'en', DraftTexts> = {
  de: {
    title: 'Entwurf für die Datenschutzerklärung',
    intro:
      'Geschrieben von `keksdose notice --write`, nur aus dem Cookie-Register. Ein Mensch liest den Text, ergänzt jede Stelle mit {open} und übernimmt ihn dann in die Datenschutzerklärung. Er ist keine Rechtsberatung. Er beschreibt die Website so, wie sie ist, wenn der Bericht kein `LEAK` mehr nennt.',
    empty: 'Im Register steht nichts, also gibt es hier nichts zu beschreiben.',
    open: 'OFFEN:',
    stored: 'Was gespeichert wird und wofür',
    lifetime: 'Speicherdauer: {value}.',
    purposeMissing: 'Der Zweck fehlt in dieser Sprache. In einer anderen steht: {value}',
    purposeUnknown: 'Wofür ist das?',
    vendor: 'Anbieter',
    vendorOpen: 'Voller Name und Anschrift des Anbieters.',
    vendorUnknown: 'Welcher Anbieter ist das? Voller Name und Anschrift.',
    own: 'Das schreibt das Zustimmungsfenster dieser Website selbst. Es überträgt nichts an andere.',
    consent: 'Einwilligung und Widerruf',
    asked:
      'Das geschieht nur, wenn Sie der Kategorie „{category}“ zustimmen. Sie können Ihre Auswahl jederzeit mit Wirkung für die Zukunft ändern, über den Link „Cookie-Einstellungen“ auf jeder Seite.',
    askedOpen: 'Kategorie „{category}“: Wie wird die Einwilligung eingeholt, und wie lässt sie sich widerrufen?',
    necessary: 'Ohne diese Einträge funktioniert die Website nicht. Deshalb fragen wir dafür nicht nach Ihrer Einwilligung.',
    unclassified: 'Braucht das eine Einwilligung? Noch hat niemand entschieden, wofür diese Einträge sind.',
    basis: 'Rechtsgrundlage',
    basisOpen: 'Auf welche Rechtsgrundlage stützen Sie das?',
    transfer: 'Verarbeitung in anderen Ländern',
    transferOpen: 'Werden Daten außerhalb des Europäischen Wirtschaftsraums verarbeitet, und auf welcher Grundlage?',
    source: 'Quelle, nicht zum Veröffentlichen',
    confidence: 'Sicherheit {value} von 1.',
    confirmed: 'Von einem Menschen bestätigt.',
    proposed: 'Noch von niemandem bestätigt.',
    firstSeen: 'Zuerst gefunden am {value}.',
  },
  en: {
    title: 'Draft for the privacy notice',
    intro:
      'Written by `keksdose notice --write`, from the cookie register alone. A person reads the text, adds what is missing at every {open} and then takes it over into the privacy notice. It is not legal advice. It describes the website as it is once the report names no `LEAK` any more.',
    empty: 'The register is empty, so there is nothing to describe.',
    open: 'OPEN:',
    stored: 'What is stored, and what for',
    lifetime: 'Lifetime: {value}.',
    purposeMissing: 'The purpose is missing in this language. In another one it says: {value}',
    purposeUnknown: 'What is this for?',
    vendor: 'Provider',
    vendorOpen: 'Full name and address of the provider.',
    vendorUnknown: 'Which provider is this? Full name and address.',
    own: 'This is written by the consent window of this website itself. It sends nothing to anybody else.',
    consent: 'Consent and withdrawal',
    asked: 'This only happens if you agree to the category "{category}". You can change your choice at any time, with effect for the future, through the link "Cookie settings" on every page.',
    askedOpen: 'Category "{category}": How is consent asked for, and how can it be withdrawn?',
    necessary: 'The website does not work without these entries. That is why we do not ask for your consent to them.',
    unclassified: 'Does this need consent? Nobody has decided yet what these entries are for.',
    basis: 'Legal basis',
    basisOpen: 'Which legal basis do you rely on for this?',
    transfer: 'Processing in other countries',
    transferOpen: 'Is data processed outside the European Economic Area, and on what ground?',
    source: 'Source, not for publication',
    confidence: 'The confidence is {value} of 1.',
    confirmed: 'Confirmed by a person.',
    proposed: 'Not yet confirmed by anybody.',
    firstSeen: 'First found on {value}.',
  },
};
