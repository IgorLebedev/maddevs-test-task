import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './index.css';

async function startMocks() {
  if (import.meta.env.VITE_ENABLE_MOCKS !== 'true') return;
  const { startWorker } = await import('./mocks/browser');
  await startWorker();
}

function renderApp() {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

startMocks()
  .catch((error: unknown) => console.error('Mock API не запустился', error))
  .finally(renderApp);
