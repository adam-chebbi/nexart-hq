# Navigation components

| Part | Code | Notes |
|---|---|---|
| Sidebar item | `.nav` (in `Shell.tsx`) | Icon + label + `Count`; `aria-current="page"`; folds to icon |
| Place tabs | `.place-bar` + `Tabs` | Screens of a place; tab look joined to the page |
| Tabs | `<Tabs<T> items value onChange label>` | Arrow keys, Home, End; counts with tone `needs` or `quiet` |
| Menu | `<Menu items onClose label>` | Arrow keys, Enter, Esc; `hint`, `shortcut`, `danger`, `separated` per item |
| Context menu | `useContextMenu(() => items, label)` | Right-click and Shift+F10; mirrors visible buttons |
| Palette | `CommandPalette` in `Shell.tsx` | Combobox with listbox; anything typed can become a request |
| Status bar | `StatusBar` in `Shell.tsx` | What needs you next, with Open |

Hand-made tab strips (`.tabs` with buttons) were replaced by `Tabs` in Money,
Skills and Social; the company menu now uses `Menu`.
