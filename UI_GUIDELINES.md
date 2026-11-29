# UI Guidelines

## Existing platform

The main platform is rendered with EJS and game-specific JavaScript/CSS. Preserve each game's visual identity while sharing accessible controls, spacing, typography, focus states, and responsive behavior. `public/css/style.css` remains the legacy component source; `public/css/modernization.css` layers cross-platform accessibility and hub improvements without rewriting individual game layouts.

## Responsive and accessible behavior

- Keep layouts within the viewport from 320 px upward; use fluid grids and allow long names/content to wrap.
- Keep primary touch targets comfortably tappable and provide visible `:focus-visible` outlines.
- Do not disable browser zoom. Respect `prefers-reduced-motion` and never communicate state by color alone.
- Give clickable non-button elements keyboard activation and an accessible role; prefer native buttons and links when changing markup.
- Keep text selectable by default; disable selection only on individual game controls where it serves the interaction.
- Render untrusted names, chat, and API values as text nodes or through the shared `window.escapeHtml` when an HTML template is unavoidable. Current escape coverage includes fourteen legacy game clients plus text-node renderers in Consejo, Contexto, and Feedback; other pages remain under review.
- Maintain readable contrast, labels for form controls, and clear loading/error/empty states.
- Test mobile, tablet, and desktop in a real browser before claiming visual validation.

## Current work and limits

The hub now uses a one-column mobile grid, two-column tablet grid, and three-column desktop grid; card descriptions remain visible, keyboard activation is added, the viewport allows pinch zoom, and global text selection is enabled. These changes passed EJS compilation and static checks but have not been visually tested in a browser. The rest of the game's screens still need an individual UX/accessibility audit.
