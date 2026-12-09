import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const storageKey = 'cookmaster_chunk_reload_at';
  const now = Date.now();
  try {
    const last = Number(window.sessionStorage.getItem(storageKey) || '0');
    if (last && now - last < 15000) return;
    window.sessionStorage.setItem(storageKey, String(now));
  } catch {
    // sessionStorage unavailable
  }
  try {
    const url = new URL(window.location.href);
    url.searchParams.set('v', String(now));
    window.location.replace(url.toString());
  } catch {
    window.location.reload();
  }
});

createRoot(document.getElementById('root')!).render(<App />);
