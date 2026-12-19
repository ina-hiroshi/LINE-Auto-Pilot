import './isolation'
import { createRoot } from 'react-dom/client'
import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from '../components/Layout'
import { UserFeaturesProvider } from '../hooks/useUserFeatures'
import { TutorialProvider } from '../features/tutorial/TutorialProvider'
import { storeRoutes } from '../storeRoutes'
import css from '../index.css?inline'

const style = document.createElement('style')
style.textContent = css
document.head.appendChild(style)
createRoot(document.getElementById('root')!).render(
  <MemoryRouter>
    <UserFeaturesProvider>
      <Routes>
        <Route element={<TutorialProvider><Layout onExit={() => window.parent.postMessage('demo:exit', '*')} /></TutorialProvider>}>
          {storeRoutes()}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </UserFeaturesProvider>
  </MemoryRouter>,
)
