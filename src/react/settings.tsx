import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';

/**
 * First React island. Existing delegated HUD events remain the sole action
 * dispatcher during the migration; data-* contracts are intentional.
 */
function SettingsPanel() {
  return (
    <div className="tm-settings-col" data-hud-react="settings">
      <div className="tm-cell"><button type="button" className="tm-scale-btn" data-scale="up" data-label="Augmenter la taille" aria-label="Augmenter la taille">+</button></div>
      <div className="tm-cell"><button type="button" className="tm-scale-btn" data-scale="down" data-label="Réduire la taille" aria-label="Réduire la taille">-</button></div>
      <div className="tm-cell"><button type="button" className="tm-scale-btn tm-move-btn" data-hud-drag-handle="1" data-label="Maintenir et glisser pour déplacer le HUD" aria-label="Déplacer le HUD">⌖</button></div>
      <div className="tm-cell"><button type="button" className="tm-scale-btn" data-hud-reset="1" data-label="Réinitialiser la position (Ctrl+Alt+H)" aria-label="Réinitialiser la position">↺</button></div>
    </div>
  );
}

const roots = new WeakMap<HTMLElement, Root>();

export function mountSettings(element: HTMLElement): void {
  if (roots.has(element)) return;
  const root = createRoot(element);
  roots.set(element, root);
  // The legacy controller measures the popup immediately after mounting.
  flushSync(() => root.render(<SettingsPanel />));
}

export function unmountSettings(element: HTMLElement): void {
  const root = roots.get(element);
  if (!root) return;
  root.unmount();
  roots.delete(element);
}
