# UI Style Guide (Modern SaaS)

This project uses a unified Modern SaaS visual language inspired by Linear/Vercel.
When updating UI, follow these rules to keep consistency.

## 1) Color and Surface

- App background: `bg-[#F9FAFB]` (or `bg-slate-50`)
- Primary surface card/panel:
  - `bg-white`
  - `border border-gray-100/80`
  - `shadow-sm`
  - `rounded-2xl`
- Avoid heavy shadows and saturated borders unless for explicit emphasis.

## 2) Typography Tokens

- Main interactive text/body: `text-sm`
- Supporting/meta/help text: `text-xs text-gray-500`
- Section labels: `text-sm font-semibold text-gray-800`
- Page/major title: `text-xl font-semibold text-gray-800`

Do not use arbitrary font sizes like `text-[11px]`, `text-[13px]`, etc. unless absolutely necessary.

## 3) Radius Tokens

- Page card/container: `rounded-2xl`
- Inputs/buttons/common controls: `rounded-lg`
- Use `rounded-full` only for chips, avatar-like items, or intentional pill UI.

## 4) Spacing and Layout Rhythm

- Prefer 4/8pt rhythm (`p-4`, `p-6`, `gap-2`, `gap-3`, `gap-4`, `gap-6`)
- Form groups: default `space-y-4` or `space-y-6`
- Related inline controls: `gap-2` or `gap-3`
- Avoid dense, touching controls.

## 5) Input and Select Standards

Use this baseline for all `input`, `select`, `textarea`:

- `bg-white border border-gray-200 rounded-lg`
- `px-3 py-2 text-sm text-gray-800`
- `shadow-sm`
- `focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500`
- `transition-all duration-150`

## 6) Button Hierarchy

### Primary

- `bg-blue-600 text-white`
- `hover:bg-blue-700`
- `rounded-lg shadow-sm`
- `transition-colors duration-150`
- `focus:outline-none focus:ring-2 focus:ring-blue-500/20`

### Secondary

- `bg-white border border-gray-200 text-gray-700`
- `hover:bg-gray-50`
- `rounded-lg shadow-sm`
- `transition-colors duration-150`
- `focus:outline-none focus:ring-2 focus:ring-blue-500/20`

### Danger

- `bg-white border border-rose-200 text-rose-600`
- `hover:bg-rose-50`
- `rounded-lg shadow-sm`
- `transition-colors duration-150`
- `focus:outline-none focus:ring-2 focus:ring-rose-500/20`

### Ghost / Icon

- Neutral text (`text-gray-500` / `text-gray-600`)
- Hover surface only (`hover:bg-gray-100`)
- Keep rounded and focus ring consistent

## 7) Sidebar Interaction Pattern

- Item default: `bg-transparent text-gray-600`
- Item hover: `hover:bg-gray-100 hover:text-gray-900`
- Item active: `bg-gray-100 text-gray-900`
- Item spacing: `px-4 py-2.5`
- Avoid outlined list items for normal navigation state.

## 8) Dropzone Pattern

- `border-2 border-dashed border-gray-200`
- `bg-gray-50/50`
- `rounded-xl p-8`
- `hover:bg-blue-50 hover:border-blue-300`
- `transition-all duration-200`

## 9) Motion and Transitions

- Micro-interactions: `duration-150`
- Slightly larger panel/shape transitions: `duration-200`
- Prefer `transition-colors` for buttons and nav items
- Use `transition-all` only when needed (input focus, complex state changes)

## 10) Dos and Don'ts

### Do

- Reuse tokenized classes from this guide
- Keep contrast soft but readable
- Keep controls breathable with consistent gaps

### Don't

- Reintroduce default browser-like black borders
- Mix arbitrary color hex values for common UI states
- Use inconsistent radii/typography within the same region

---

If introducing a new UI pattern, update this file first, then implement.
