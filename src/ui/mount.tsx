import { createRoot } from 'react-dom/client';
import { UiApp } from './UiApp';

let mounted = false;

/** Mounts the React UI once into #ui-root. Safe to call from every facade. */
export function mountUi(): void {
  if (mounted) return;
  const root = document.getElementById('ui-root');
  if (!root) return;
  mounted = true;
  createRoot(root).render(<UiApp />);
}
