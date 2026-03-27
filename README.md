# Spreadsheet App — WorkElate Assignment

## Overview

This project is a lightweight spreadsheet application built to replicate core Excel-like behaviors with a focus on correctness, performance, and clean architecture.

The implementation is centered around a **separation between the data layer (engine)** and the **view layer (UI)**, which allows features like sorting, filtering, and persistence to work without breaking formula references or user expectations.

---

## Key Design Decisions

### 1. Engine vs View Separation

- The spreadsheet engine manages:
  - cell values (raw + computed)
  - formula parsing and evaluation
  - dependency graph and recalculation
  - undo/redo history

- The UI layer derives state (e.g. `visibleRows`) without mutating engine data.

This separation enables:

- stable formula references
- reversible sorting/filtering
- predictable undo/redo behavior

---

# Task 1 — Column Sort & Filter

## Implementation

### Sorting

- Sorting is implemented using a derived `visibleRows` array.
- Instead of mutating data, row indices are reordered based on selected column values.
- Sorting supports:
  - ascending → descending → none cycling
  - numeric and string comparison
  - computed values (formula results)
  - empty values pushed to bottom

### Filtering

- Filters are stored as:

  ```ts
  Record<number, Set<string>>;
  ```

- Each column maintains a set of allowed values.
- Rows are filtered by matching **display values** (computed or raw).
- Multiple filters combine using AND logic.

### UI Features

- Excel-like dropdown in column headers
- Search within filter values
- Select all / deselect all
- Visual indicators for active sort/filter
- Clear all sort/filter button

---

# Task 2 — Multi-Cell Copy & Paste

## Implementation

### Clipboard Integration

- Native browser clipboard events (`copy`, `paste`) are used.
- Ensures compatibility with:
  - Excel
  - Google Sheets
  - internal copy-paste

### Copy (Ctrl + C)

- Copies **computed value**, not formula
- Falls back to raw value or error if present
- Writes plain text to clipboard

### Paste (Ctrl + V)

- Reads clipboard as plain text
- Parses into 2D grid using:
  - `\n` → rows
  - `\t` → columns (TSV format)

- Maps values onto grid starting from selected cell

### Multi-Cell Support

- Supports arbitrary rectangular pastes
- Handles multi-row and multi-column input
- Ignores out-of-bounds cells safely

### Undo Support

- Uses `engine.beginBatch()` / `endBatch()`
- Entire paste operation is treated as a single undo step

---

# Task 3 — Local Storage Persistence

## Implementation

### What is Persisted

- Only minimal required state:
  - non-empty cell values (`raw`)
  - cell styles
  - grid dimensions

Computed values and undo history are intentionally excluded.

### Restore Logic

- On app load:
  - safely parse stored data
  - validate structure
  - restore cells and styles

- Corrupted data is discarded safely

### Auto-Save

- Debounced saving (500ms)
- Triggered on:
  - cell updates
  - style changes

- Prevents excessive writes

### Edge Case Handling

- Storage size check (~5MB limit)
- Skips saving if limit is approached
- Prevents saving during restore phase

---

# How to Run

```bash
npm install
```

Installs all dependencies.

```bash
npm dev
```

Starts the development server.
