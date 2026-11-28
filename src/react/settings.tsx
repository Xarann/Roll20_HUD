
/**
 * First React island. Existing delegated HUD events remain the sole action
 * dispatcher during the migration; data-* contracts are intentional.
 */
export function SettingsPanel() {
  return (
    <div className="tm-settings-col" data-hud-react="settings">
      <div className="tm-cell"><button type="button" className="tm-scale-btn" data-scale="up" data-label="Augmenter la taille" aria-label="Augmenter la taille">+</button></div>
      <div className="tm-cell"><button type="button" className="tm-scale-btn" data-scale="down" data-label="Réduire la taille" aria-label="Réduire la taille">-</button></div>
      <div className="tm-cell"><button type="button" className="tm-scale-btn tm-move-btn" data-hud-drag-handle="1" data-label="Maintenir et glisser pour déplacer le HUD" aria-label="Déplacer le HUD">⌖</button></div>
      <div className="tm-cell"><button type="button" className="tm-scale-btn" data-hud-reset="1" data-label="Réinitialiser la position (Ctrl+Alt+H)" aria-label="Réinitialiser la position">↺</button></div>
    </div>
  );
}

