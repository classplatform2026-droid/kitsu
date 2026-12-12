import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

if (typeof document !== 'undefined' && window.location.hash === '#companion') {
  document.documentElement.classList.add('transparent-companion');
}

if (typeof window !== 'undefined' && !window.kitsuDesktop?.isElectron && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
  });
}

createRoot(document.getElementById('root')!).render(<App />);
