# Kynos Operations Design System

A Meta-inspired console for running a WhatsApp agent. Keep the canvas neutral, reserve cobalt for the primary action, and use status colors only for live state.

## Color and surfaces

- Cobalt `#0064e0` marks primary actions; `#0457cb` is the hover tone. Use the accent surface and contrasting accent ink for selected navigation and links.
- Light mode uses a `#f3f5f7` canvas and white panels. Dark mode uses a `#101418` canvas and `#191e24` panels. Use the semantic tokens in `apps/web/src/styles.css`, not local hex values.
- Keep panel borders quiet and input borders distinct. Use the blue focus ring for keyboard interaction. Pair every colored status dot with a readable label.

## Type and controls

- Inter for interface text; system monospace for pairing codes, identifiers, and commands. Use tabular digits for counts and codes.
- Use the fluid `text-page` and `text-display` roles for page titles and connection prompts, respectively. Body text uses natural spacing. Keep labels in sentence case and phone fields at 16 px on small screens.
- Controls use a 10 px radius and panels an 18 px radius. Reserve pill shapes for statuses, badges, and switches. Reserve shadows for overlays.

## Workspace

- Keep the operation in the main column and reference information in a narrower column. On small screens, show the operation first and expose all sections through one native picker.
- Show the current connection state once. Pairing is the primary action while linking. Show the secondary save action alongside access rules only when there are unsaved changes.
