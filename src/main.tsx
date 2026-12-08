import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { FeatureFlagsProvider } from './contexts/FeatureFlagsContext';
import { VaultProvider } from './contexts/VaultContext';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <FeatureFlagsProvider>
    <VaultProvider>
      <App />
    </VaultProvider>
  </FeatureFlagsProvider>
);
