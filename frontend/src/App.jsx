import { useEffect, useState } from 'react'
import { AuthPage, useAuth } from './auth.jsx'
import Dashboard from './Dashboard.jsx'
import Editor from './Editor.jsx'

export default function App() {
  const { user, ready } = useAuth()
  const [project, setProject] = useState(null) // the open project, or null for the dashboard

  useEffect(() => { if (!user) setProject(null) }, [user])

  if (!ready) return <div className="splash">Loading…</div>
  if (!user) return <AuthPage />
  if (project) return <Editor key={project.id} project={project} onClose={() => setProject(null)} />
  return <Dashboard onOpen={setProject} />
}
