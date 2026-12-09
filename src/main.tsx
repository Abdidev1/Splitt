import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import {isNativeApp} from './utils/apiBase.ts';

if (isNativeApp() || import.meta.env.DEV) {
  try {
    if ('serviceWorker' in navigator) {
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => {});
    }
    if ('caches' in window) {
      void caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .catch(() => {});
    }
    if (isNativeApp() && 'indexedDB' in window && typeof indexedDB.databases === 'function') {
      void indexedDB
        .databases()
        .then((dbs) => {
          dbs.forEach((db) => {
            if (db.name && /tesseract|keyvaluepairs|localforage|workbox/i.test(db.name)) {
              indexedDB.deleteDatabase(db.name);
            }
          });
        })
        .catch(() => {});
    }
  } catch {
    // Ignore storage cleanup errors
  }
} else {
  registerSW({immediate: true});
}

createRoot(document.getElementById('root')!).render(<App />);
