/**
 * Presentation-only labels for the authored synthetic people.
 *
 * The domain aggregate keeps stable identifiers, entered names, source
 * quotations and facts unchanged. These placeholders were authored in English;
 * the UI replaces only the exact authored placeholder for a known demo id so
 * that a person renamed by the user keeps their own text in either language.
 */

import type { Locale } from '../../i18n/locale'

const AUTHORED_NAMES = {
  person_proband: 'Proband',
  person_mother: 'Mother',
  person_father: 'Father',
  person_maternal_gf: 'Maternal grandfather',
  person_maternal_gm: 'Maternal grandmother',
  person_paternal_gf: 'Paternal grandfather',
  person_paternal_gm: 'Paternal grandmother',
  person_possible_aunt: 'Possible maternal aunt',
  person_wp05_maternal_aunt: 'Possible maternal aunt',
  person_wp05_paternal_cousin: 'Possible paternal cousin',
} as const

const LOCALIZED_NAMES: Record<keyof typeof AUTHORED_NAMES, Record<Locale, string>> = {
  person_proband: { 'pt-BR': 'Probanda', 'en-US': 'Proband' },
  person_mother: { 'pt-BR': 'Mãe', 'en-US': 'Mother' },
  person_father: { 'pt-BR': 'Pai', 'en-US': 'Father' },
  person_maternal_gf: { 'pt-BR': 'Avô materno', 'en-US': 'Maternal grandfather' },
  person_maternal_gm: { 'pt-BR': 'Avó materna', 'en-US': 'Maternal grandmother' },
  person_paternal_gf: { 'pt-BR': 'Avô paterno', 'en-US': 'Paternal grandfather' },
  person_paternal_gm: { 'pt-BR': 'Avó paterna', 'en-US': 'Paternal grandmother' },
  person_possible_aunt: { 'pt-BR': 'Tia materna possível', 'en-US': 'Possible maternal aunt' },
  person_wp05_maternal_aunt: { 'pt-BR': 'Tia materna possível', 'en-US': 'Possible maternal aunt' },
  person_wp05_paternal_cousin: {
    'pt-BR': 'Primo paterno possível',
    'en-US': 'Possible paternal cousin',
  },
}

/** Resolve the name shown for a person without changing the stored aggregate. */
export function personLabel(
  person: { readonly id: string; readonly displayName?: string },
  locale: Locale,
): string {
  const authored = AUTHORED_NAMES[person.id as keyof typeof AUTHORED_NAMES]
  if (authored !== undefined && person.displayName === authored) {
    return LOCALIZED_NAMES[person.id as keyof typeof AUTHORED_NAMES][locale]
  }
  return person.displayName ?? person.id
}
