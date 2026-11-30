import { createFileRoute } from '@tanstack/react-router'
import { getMessages } from '../i18n/messages'
import type { RootContext } from '../i18n/request-locale'
import { PatientIntake } from '../features/patient-intake/PatientIntake'

export const Route = createFileRoute('/experience')({
  head: ({ match }) => {
    const messages = getMessages((match.context as RootContext).locale)
    return {
      meta: [
        { title: messages['meta.experienceTitle'] },
        {
          name: 'description',
          content: messages['meta.experienceDescription'],
        },
      ],
    }
  },
  component: ExperiencePage,
})

function ExperiencePage() {
  return (
    <main id="main" className="page shell page--journey">
      <PatientIntake />
    </main>
  )
}
