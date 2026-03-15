# SpreadsheetApp — WorkElate AI-Native Office Intern Assignment

A production-grade spreadsheet built on top of the provided React + Vite starter, implementing all three required tasks with careful attention to edge cases, UX, and code structure.

## 🎥 Video Walkthrough

[https://www.loom.com/share/1969906cfe1c47b6aaa5d8a12b28efd1](https://www.loom.com/share/1969906cfe1c47b6aaa5d8a12b28efd1)

---

## What Was Built

- **10,000 rows × 100 columns** with virtual scrolling (only ~30 rows in DOM at any time)
- Column sorting (asc → desc → none) with Excel-like filter dropdowns
- Multi-cell copy/paste fully compatible with Excel and Google Sheets
- Auto-save to localStorage with 500ms debounce, full restore on page reload
- Drag-to-select, Shift+Click, Shift+Arrow range selection
- Marching-ants border on copied range
- Toast notifications for all key actions
- Save status indicator next to the app title

---

## Prerequisites

Before you begin, ensure you have the following installed:

- **Node.js** (version 18 or higher) — [Download](https://nodejs.org/)
- **npm** (comes with Node.js) or **yarn**
- **Git** — [Download](https://git-scm.com/)

---

## Getting Started

### 1. Clone the Repository

```bash
git clone <your-fork-url>
cd SpreadsheetApp
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Run Development Server

```bash
npm run dev
```

The application will be available at `http://localhost:5173`

### 4. Build for Production

```bash
npm run build
```

### 5. Preview Production Build

```bash
npm run preview
```

### 6. Lint Code

```bash
npm run lint
```

---

## Project Structure

```
SpreadsheetApp/
├── src/
│   ├── App.jsx                      # Main component — integrates all 3 hooks
│   ├── App.css                      # Styles (untouched from starter)
│   ├── main.jsx                     # Entry point
│   ├── index.css                    # Global styles
│   ├── hooks/                       # Three feature hooks (new)
│   │   ├── useColumnSortFilter.js   # Task 1 — Sort & Filter
│   │   ├── useClipboard.js          # Task 2 — Copy & Paste
│   │   └── useLocalStorage.js       # Task 3 — Persistence
│   └── engine/
│       └── core.js                  # Engine (untouched from starter)
├── public/
├── package.json
├── vite.config.js
└── README.md
```

---

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start development server with hot reload |
| `npm run build` | Build for production |
| `npm run preview` | Preview production build |
| `npm run lint` | Run ESLint |

---

## Implementation — Key Decisions

### Task 1 — Column Sort & Filter

**View-layer only sorting.** `displayOrder` is a reordered array of row indices — the engine's cell Map is never mutated. Formulas referencing `A1` still read row index 0 regardless of where that row appears visually. Getting this wrong would silently break every formula in a sorted sheet.

**Sort on computed values, not raw strings.** `engine.getCell()` returns `{ raw, computed, error }`. Sorting reads `computed` so a cell with `=A1+B1` sorts by its numeric result, not the literal string `"=A1+B1"`.

**Sort order matches Excel:** numbers first (numeric sort), then text (locale-aware, case-insensitive), then errors, then blanks always last — regardless of direction.

**Filter stores hidden values, not visible ones.** Empty filter state = all visible, which is the correct default with no extra initialisation.

**Stale state pruning.** A `useEffect` watches `engine.rows` / `engine.cols`. When a column is deleted, its filter entry is removed and sort state clears if that column was being sorted.

---

### Task 2 — Multi-Cell Copy & Paste

**Native `copy`/`paste` events, not `navigator.clipboard`.** The Clipboard API requires HTTPS and a permission grant — silently fails on `localhost`. Instead:
- **Copy:** sets `pendingCopyText.current`, calls `document.execCommand('copy')` which fires the native `copy` event, intercepted to write tab-separated data via `e.clipboardData.setData()`. No hidden textarea, no focus stealing.
- **Paste:** the native `paste` event delivers `e.clipboardData.getData('text/plain')` directly — no permission, works from Excel and Google Sheets.

**Two clipboards in one.** Ctrl+C writes *computed values* to the OS clipboard (paste into Excel gives numbers) but stores *raw values* internally. Internal Ctrl+V uses the raw store to preserve formulas.

**RFC-4180 streaming parser.** Processes the full clipboard string as a character stream, not line by line. Correctly handles Excel multiline cells (quoted fields with embedded newlines), trailing tabs (empty last cell), consecutive tabs, and all three line ending styles (`\r\n`, `\r`, `\n`).

**Undo is automatic.** Each pasted cell goes through `engine.setCell()` individually. The engine's existing undo stack captures every write — Ctrl+Z works with no extra code.

**Paste destination is always correct.** `syncSelectedCell()` updates a ref *synchronously* inside `handleCellMouseDown` before any React state update. The paste event reads this ref at fire time, so paste always lands in the cell you clicked.

---

### Task 3 — Local Storage Persistence

**Only non-empty cells serialised.** Format: `[[row, col, rawValue], ...]`. A 10,000-row sheet with 50 filled cells stores 50 entries, not 1,000,000.

**Schema versioning.** Every payload includes `version: 1`. On restore, a version mismatch discards the data and starts fresh — prevents silent corruption when the format changes.

**Three-layer corruption handling:**
1. `JSON.parse` in try/catch — bad JSON → clear, fresh start, toast
2. `isValidSavedData()` — wrong shape → clear, fresh start, toast
3. Individual cell entries validated before writing — bad entries silently skipped

**500ms debounce.** A `useEffect` watches `version` (bumped on every engine mutation) and `cellStyles`. Rapid typing never hammers localStorage — only the final state after 500ms of inactivity is written.

**`saveStatus` is `useState`, not `useRef`.** A ref never triggers re-renders — the status pill would show stale data forever. `useState` means the UI always reflects the real save state.

**Undo/redo not persisted.** Only `cells` (raw values) and `styles` are serialised. The engine's undo stack lives in memory and is intentionally discarded on reload.

**Quota handling.** `localStorage.setItem()` is in try/catch. `QuotaExceededError` → toast, status pill turns red, app keeps running. Payload size is estimated before writing and warns at 4.5MB.

---

### Virtual Scrolling (Bonus)

10,000 rows × 100 columns cannot all be in the DOM at once. The grid renders only the visible window:

- Row height is fixed at 24px
- `startIdx = floor(scrollTop / 24) - 20` and `endIdx = ceil((scrollTop + viewportHeight) / 24) + 20`
- Two invisible spacer `<tr>` elements hold the remaining height so the scrollbar behaves correctly
- Scroll listener is `passive: true` — never blocks the main thread

Scrolling 10,000 rows has identical performance to scrolling 30.

---

## Edge Cases Covered

| Scenario | Handling |
|---|---|
| Sort a formula column | Sorts by computed value, not raw string |
| Empty cells during sort | Always sink to bottom regardless of direction |
| Delete sorted column | Sort state auto-clears |
| Filter 300+ unique values | Capped to prevent browser freeze |
| Excel multiline cell paste | RFC-4180 parser handles quoted embedded newlines |
| Paste beyond grid edge | Silently clipped, toast warns user |
| Paste with no changes | Undo stack not polluted |
| localStorage corrupted | Detected, cleared, fresh start with toast |
| localStorage full | QuotaExceededError caught, toast shown |
| Copy/paste on http:// | Works via native events, no permissions needed |
| Undo after multi-cell paste | Each cell undone individually |
| Page reload | Full state restored from localStorage |
| Insert/delete row while filtered | Stale filter entries pruned automatically |

---

## Browser Support

Chrome, Firefox, Safari, Edge (all latest versions).

---

## What I Would Add With More Time

- **`engine.clearHistory()`** — one line in `core.js` public API to clear the undo stack after restore, so Ctrl+Z after reload doesn't undo the restore itself
- **Batch undo for paste** — group all paste writes into a single undo entry
- **Column resizing** — drag column header borders
- **CSV import/export** — read/write `.csv` files
- **Cell merge** — span cells across rows/cols

---

## Technologies Used

- **React** — UI
- **Vite** — Build tool
- **ESLint** — Linting
- No external libraries added — everything built from scratch