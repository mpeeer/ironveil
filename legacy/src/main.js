import '@fontsource/barlow-condensed/400.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import '@fontsource/ibm-plex-mono/600.css';
import './style.css';
import { Game } from './game.js';

function boot() {
  try {
    new Game();
  } catch (err) {
    console.error(err);
    const box = document.createElement('pre');
    box.style.cssText = 'position:fixed;inset:24px;z-index:999;background:#0b1012;color:#ffb09e;padding:24px;overflow:auto;font:13px/1.5 monospace;border:1px solid #e0523f;white-space:pre-wrap;';
    box.textContent = 'IRONVEIL failed to start. WebGL2 is required.\n\n' + (err && err.stack ? err.stack : String(err));
    document.body.appendChild(box);
  }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
else boot();
