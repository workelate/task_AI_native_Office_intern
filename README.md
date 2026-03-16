# SpreadsheetApp

A modern web application built with React and Vite for creating and managing spreadsheets.

## Prerequisites

Before you begin, ensure you have the following installed on your system:

- **Node.js** (version 18 or higher) - [Download](https://nodejs.org/)
- **npm** (comes with Node.js) or **yarn**
- **Git** - [Download](https://git-scm.com/)

## Getting Started

### 1. Clone the Repository

```bash
git clone https://github.com/tauhidst07/spreadhsheet.git
cd SpreadsheetApp
```

### 2. Install Dependencies

Install all required project dependencies:

```bash
npm install
```

Or if you prefer yarn:

```bash
yarn install
```

### 3. Run Development Server

Start the development server with hot module replacement (HMR):

```bash
npm run dev
```

The application will be available at `http://localhost:5173`

### 4. Build for Production

Create an optimized production build:

```bash
npm run build
```

The build output will be in the `dist/` directory.

### 5. Preview Production Build

Preview the production build locally:

```bash
npm run preview
```

### 6. Lint Code

Run ESLint to check for code quality issues:

```bash
npm run lint
```

## Project Structure

```
SpreadsheetApp/
├── src/
│   ├── App.jsx           # Main React component
│   ├── App.css           # Application styles
│   ├── main.jsx          # Application entry point
│   ├── index.css         # Global styles
│   ├── assets/           # Static assets (images, icons, etc.)
│   └── engine/           # Core application logic
│       └── core.js       # Engine core functionality
├── public/               # Static files served as-is
├── package.json          # Project dependencies and scripts
├── vite.config.js        # Vite configuration
├── eslint.config.js      # ESLint configuration
├── index.html            # HTML entry point
└── README.md             # This file
```

## Technologies Used

- **React** - A JavaScript library for building user interfaces
- **Vite** - A next-generation frontend build tool
- **ESLint** - JavaScript linting utility
- **CSS** - Styling and layout

## Available Scripts

| Command | Description |
|---------|-------------|
| `npm run dev` | Start the development server with hot reload |
| `npm run build` | Build the application for production |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run ESLint to check code quality |

## Development Workflow

1. Create a new branch for your feature:
   ```bash
   git checkout -b feature/your-feature-name
   ```

2. Make your changes and ensure the code passes linting:
   ```bash
   npm run lint
   ```

3. Commit your changes:
   ```bash
   git commit -m "Add description of your changes"
   ```

4. Push to your fork and create a Pull Request

## Browser Support

This application works on all modern browsers that support ES2020+ JavaScript:

- Chrome (latest)
- Firefox (latest)
- Safari (latest)
- Edge (latest)

## Troubleshooting

### Dependencies won't install
- Clear npm cache: `npm cache clean --force`
- Delete `node_modules` and `package-lock.json`, then reinstall: `rm -rf node_modules package-lock.json && npm install`

### Port 5173 already in use
- The dev server will automatically try the next available port
- Or specify a custom port: `npm run dev -- --port 3000`

### Build fails
- Ensure all dependencies are installed: `npm install`
- Clear any build cache: `rm -rf dist`
- Try rebuilding: `npm run build`

## Solution Overview (WorkElate Assignment)

This implementation adds three major feature areas on top of the existing spreadsheet app:

- **Task 1**: Column sorting and filtering on computed values, implemented purely at the view layer so formulas keep referencing original cells.
- **Task 2**: Multi-cell copy/paste with clipboard integration, supporting internal copy/paste and pasting tab-separated data from Excel/Google Sheets with undo.
- **Task 3**: Local storage persistence for cell data, formulas, styles, and grid dimensions with debounced saving and safe recovery from corrupted data.

### Task 1 – Column Sort & Filter

**Key decisions**

- **View-layer only sorting**:  
  The engine in `src/engine/core.js` remains the single source of truth for cell data and formulas. In `src/App.jsx` the UI maintains:
  - `rowOrder: number[]` – visual order of engine row indices.
  - `hiddenRows: Set<number>` – which engine rows are currently filtered out.
  - `columnSorts` and `columnFilters` – per-column sort direction and filter configuration.

  Sorting updates `rowOrder` but never changes the engine’s row/column indices, so formulas continue to refer to the same logical cells, regardless of sort order.

- **Sorting on computed values**:  
  A helper `getCellDisplayValue(row, col)` wraps `engine.getCell` and uses:
  - error text if present (for example `#VALUE!`),
  - otherwise the computed value,
  - otherwise the raw string.

  The sort comparator first tries numeric comparison when both sides are numeric, otherwise falls back to string comparison. Each header click cycles the column between **asc → desc → none**.

- **Excel-like filtering**:  
  Next to each column label is a filter button that opens a dropdown with:
  - “Select All” / “Clear” shortcuts,
  - a checkbox list of unique values in that column,
  - “Apply” and “Close”.

  Applying a filter updates `columnFilters` and recomputes `hiddenRows`, which simply omits those rows from rendering. Data is never deleted.

- **Reversibility & UX**:  
  - Per-column sorting is toggled by clicking the header, with ▲/▼ indicators.  
  - Global “Clear Sorts” and “Clear Filters” toolbar buttons restore the default view.  
  - Sorting and filtering are independent; whenever either changes, the app recomputes `rowOrder` and `hiddenRows` from the canonical engine rows.

### Task 2 – Multi-Cell Copy & Paste

**Selection model**

- In addition to `selectedCell`, the app tracks `selectionRange` as `{ start: { r, c }, end: { r, c } }`.
- Clicking a cell selects it; **Shift+click** extends to a rectangular range.
- The selected rectangle is highlighted in the grid.

**Copy (Ctrl/Cmd + C)**

- A global key handler intercepts Ctrl/Cmd+C.
- If there is a range, the app:
  - builds a 2D matrix of **display values** using the same logic as the grid (errors or computed values, falling back to raw),
  - converts it to TSV (columns joined with `\t`, rows with `\n`),
  - writes that TSV to the clipboard (either via `clipboardData` during the key event or `navigator.clipboard.writeText` as a fallback).
- This works both for internal paste and for pasting into Excel/Google Sheets.

**Paste (Ctrl/Cmd + V)**

- A global `paste` listener reads `text/plain`, splits by newline and tab into a 2D array, and starts pasting at the current `selectedCell`.
- Values are written row by row until the grid bounds are reached; extra rows/columns are ignored rather than causing errors.
- Strings starting with `=` are passed straight into the engine so formulas and relative references work as expected.

**Undoable in a single step**

- The engine exposes a `setCellsBatch(changes)` method, which:
  - records one `batchset` entry on the undo stack with all changed cells,
  - applies the changes and triggers recalculation,
  - supports symmetric undo/redo for the entire batch.
- The key handler maps:
  - **Ctrl/Cmd + Z** to `engine.undo()` (undo batch),
  - **Ctrl/Cmd + Shift + Z** to `engine.redo()`.

This makes multi-cell pastes predictable to undo and redo.

### Task 3 – Local Storage Persistence

**What is persisted**

- Raw cell contents and grid size via the engine:
  - `exportState()` returns `{ rows, cols, data[][] }`.
  - `importState(state)` restores rows/cols and raw values and rebuilds dependencies.
- UI data:
  - `cellStyles` (bold/italic/underline, colors, alignment, font size).

Undo/redo history is **explicitly not persisted**.

**Autosave with debounce**

- `App.jsx` maintains a `version` state that increments on any grid mutation, via a `forceRerender` callback.
- A debounced `useEffect` watches `[engine, version, cellStyles]`:
  - after 500 ms of inactivity, it serializes:

    ```js
    {
      engine: engine.exportState(),
      ui: { cellStyles },
    }
    ```

  - and saves it under the key `spreadsheet-state-v1` in `localStorage`.
- All storage interactions are wrapped in `try/catch` so quota or serialization errors fail silently instead of crashing the UI.

**Restore on reload**

- On initial render, the engine is created and then, if `spreadsheet-state-v1` exists and parses, `eng.importState(parsed.engine)` is called.
- `cellStyles` is also initialized from `parsed.ui.cellStyles` when available.
- `importState` clears undo/redo stacks and recomputes all formulas, so history starts fresh on reload but the visible sheet state is preserved.

**Handling corrupted data**

- If JSON parsing or `importState` fails, the app falls back to a clean engine and empty styles, effectively resetting the sheet while continuing to work.

## Assignment Branch

All of the above changes were implemented on a single feature branch:

```bash
git checkout -b feature/sort-filter-clipboard-localstorage
```

This groups the sorting/filtering, clipboard, and persistence work into one clearly named branch.
