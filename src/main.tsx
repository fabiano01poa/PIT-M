import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { AuthProvider } from './auth/AuthContext.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { ThemeProvider } from './theme/ThemeContext.tsx';
// CSS do react-day-picker fica aqui, no ponto de entrada, e não nos componentes
// de calendário: importado dentro deles, quebrava os testes em Node (que não
// carrega .css) de qualquer tela que usasse um campo de data.
import 'react-day-picker/style.css';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <ThemeProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ThemeProvider>
    </ErrorBoundary>
  </StrictMode>,
);
