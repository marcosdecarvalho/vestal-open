import { createFileRoute } from '@tanstack/react-router'
import { ScopeNotices } from '../components/ScopeNotices'
import { PatientWorkspace } from '../features/patient-workspace/PatientWorkspace'
import { PedigreeStudio } from '../features/pedigree-studio/PedigreeStudio'
import { useStudioState } from '../features/pedigree-studio/state'
import { getMessages } from '../i18n/messages'
import type { RootContext } from '../i18n/request-locale'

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
  const studio = useStudioState()
  return (
    <main id="main" className="page shell page--studio">
      <PedigreeStudio state={studio} />
      <PatientWorkspace studio={studio} />
      <ScopeNotices />
    </main>
  )
}
