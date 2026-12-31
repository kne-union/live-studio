import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './clipboard-bridge';
import './kne-styles';
import './index.css';
import { AppSettingsProvider } from './app-settings';
import App from './App.tsx';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AppSettingsProvider>
      <App />
    </AppSettingsProvider>
  </StrictMode>,
);
