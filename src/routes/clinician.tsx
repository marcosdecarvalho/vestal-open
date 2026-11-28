import { createFileRoute } from '@tanstack/react-router'
import { ClinicianWorkspace } from '../features/clinician-workspace/ClinicianWorkspace'
import { getMessages } from '../i18n/messages'
import type { RootContext } from '../i18n/request-locale'

export const Route = createFileRoute('/clinician')({
  head: ({ match }) => {
    const messages = getMessages((match.context as RootContext).locale)
    return {
      meta: [
        { title: messages['meta.clinicianTitle'] },
        {
          name: 'description',
          content: messages['meta.clinicianDescription'],
        },
      ],
    }
  },
  component: ClinicianPage,
})

function ClinicianPage() {
  return <ClinicianWorkspace />
}
