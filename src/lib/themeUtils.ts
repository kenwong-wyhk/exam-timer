/**
 * Synchronizes root `<html data-theme>`, native CSS `color-scheme`, and `<meta name="theme-color">`
 * directly from the active `--ui-canvas` CSS custom property (single source of truth).
 */
export function syncDocumentTheme(theme: 'dark' | 'light'): void {
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.colorScheme = theme;

  const meta = document.querySelector('meta[name="theme-color"]');
  if (!meta) return;

  const canvasColor = window.getComputedStyle(root).getPropertyValue('--ui-canvas').trim();
  if (canvasColor) {
    meta.setAttribute('content', canvasColor);
  }
}
