import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { AuthGate } from './features/auth/AuthGate';
import { requestPersistence } from './services/storage';
import '@fontsource/noto-sans-kr/600.css';
import './styles/app.css';

void requestPersistence();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthGate>
      <App />
    </AuthGate>
  </StrictMode>,
);
