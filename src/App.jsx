import { useState, useRef, useCallback, useMemo, useEffect } from "react";
import "./App.css";
import { createEngine } from "./engine/core.js";

function ColumnFilterDropdown({
  columnIndex,
  getUniqueValues,
  onApply,
  onClose,
  existingFilter,
}) {
  const allValues = getUniqueValues(columnIndex);
  const initialSelected = existingFilter?.allowed || new Set(allValues);
  const [selected, setSelected] = useState(new Set(initialSelected));

  const toggleValue = (value) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(value)) {
        next.delete(value);
      } else {
        next.add(value);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    setSelected(new Set(allValues));
  };

  const handleClear = () => {
    setSelected(new Set());
  };

  const handleApplyClick = () => {
    onApply(columnIndex, selected);
  };

  return (
    <div className="filter-dropdown">
      <div className="filter-actions">
        <button type="button" onClick={handleSelectAll}>
          Select All
        </button>
        <button type="button" onClick={handleClear}>
          Clear
        </button>
      </div>
      <div className="filter-values">
        {allValues.map((v) => (
          <label key={v} className="filter-value-item">
            <input
              type="checkbox"
              checked={selected.has(v)}
              onChange={() => toggleValue(v)}
            />
            <span>{v === "" ? "(blank)" : v}</span>
          </label>
        ))}
      </div>
      <div className="filter-footer">
        <button type="button" onClick={handleApplyClick}>
          Apply
        </button>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

const TOTAL_ROWS = 50;
const TOTAL_COLS = 50;

export default function App() {
  // Engine instance is created once and reused across renders
  // Note: The engine maintains its own internal state, so React state is only used for UI updates
  const [engine] = useState(() => {
    const eng = createEngine(TOTAL_ROWS, TOTAL_COLS);
    try {
      const saved = localStorage.getItem("spreadsheet-state-v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && parsed.engine) {
          eng.importState(parsed.engine);
        }
      }
    } catch {
      // ignore corrupted or unavailable storage
    }
    return eng;
  });
  const [version, setVersion] = useState(0);
  const [selectedCell, setSelectedCell] = useState(null);
  const [editingCell, setEditingCell] = useState(null);
  const [editValue, setEditValue] = useState("");
  // Cell styles are stored separately from engine data
  // Format: { "row,col": { bold: bool, italic: bool, ... } }
  const [cellStyles, setCellStyles] = useState(() => {
    try {
      const saved = localStorage.getItem("spreadsheet-state-v1");
      if (!saved) return {};
      const parsed = JSON.parse(saved);
      return parsed?.ui?.cellStyles || {};
    } catch {
      return {};
    }
  });
  // View-layer sorting & filtering state
  const [rowOrder, setRowOrder] = useState(() =>
    Array.from({ length: TOTAL_ROWS }, (_, i) => i),
  );
  const [hiddenRows, setHiddenRows] = useState(() => new Set());
  const [columnSorts, setColumnSorts] = useState({});
  const [columnFilters, setColumnFilters] = useState({});
  const [openFilterCol, setOpenFilterCol] = useState(null);
  const [selectionRange, setSelectionRange] = useState(null);
  const cellInputRef = useRef(null);

  const forceRerender = useCallback(() => setVersion((v) => v + 1), []);

  // ────── Cell style helpers ──────

  const getCellStyle = useCallback(
    (row, col) => {
      const key = `${row},${col}`;
      return (
        cellStyles[key] || {
          bold: false,
          italic: false,
          underline: false,
          bg: "white",
          color: "#202124",
          align: "left",
          fontSize: 13,
        }
      );
    },
    [cellStyles],
  );

  const updateCellStyle = useCallback(
    (row, col, updates) => {
      const key = `${row},${col}`;
      setCellStyles((prev) => ({
        ...prev,
        [key]: { ...getCellStyle(row, col), ...updates },
      }));
    },
    [getCellStyle],
  );

  // ────── Cell editing ──────

  const startEditing = useCallback(
    (row, col) => {
      setSelectedCell({ r: row, c: col });
      setEditingCell({ r: row, c: col });
      const cellData = engine.getCell(row, col);
      setEditValue(cellData.raw);
      setTimeout(() => cellInputRef.current?.focus(), 0);
    },
    [engine],
  );

  const commitEdit = useCallback(
    (row, col) => {
      // Only commit if the value actually changed to avoid unnecessary recalculations
      const currentCell = engine.getCell(row, col);
      if (currentCell.raw !== editValue) {
        engine.setCell(row, col, editValue);
        forceRerender();
      }
      setEditingCell(null);
    },
    [engine, editValue, forceRerender],
  );

  const handleCellClick = useCallback(
    (row, col, { extendRange } = { extendRange: false }) => {
      if (extendRange && selectedCell) {
        setSelectionRange({
          start: { r: selectedCell.r, c: selectedCell.c },
          end: { r: row, c: col },
        });
      } else {
        setSelectionRange(null);
      }
      if (editingCell && (editingCell.r !== row || editingCell.c !== col)) {
        commitEdit(editingCell.r, editingCell.c);
      }
      if (!editingCell || editingCell.r !== row || editingCell.c !== col) {
        startEditing(row, col);
      }
    },
    [editingCell, commitEdit, startEditing, selectedCell],
  );

  // ────── Keyboard navigation ──────

  const handleKeyDown = useCallback(
    (event, row, col) => {
      if (event.key === "Enter") {
        event.preventDefault();
        commitEdit(row, col);
        startEditing(Math.min(row + 1, engine.rows - 1), col);
      } else if (event.key === "Tab") {
        event.preventDefault();
        commitEdit(row, col);
        startEditing(row, Math.min(col + 1, engine.cols - 1));
      } else if (event.key === "Escape") {
        setEditValue(engine.getCell(row, col).raw);
        setEditingCell(null);
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        commitEdit(row, col);
        startEditing(Math.min(row + 1, engine.rows - 1), col);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        commitEdit(row, col);
        startEditing(Math.max(row - 1, 0), col);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        commitEdit(row, col);
        if (col > 0) {
          startEditing(row, col - 1);
        } else if (row > 0) {
          startEditing(row - 1, engine.cols - 1);
        }
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        commitEdit(row, col);
        startEditing(row, Math.min(col + 1, engine.cols - 1));
      }
    },
    [engine, commitEdit, startEditing],
  );

  // ────── Undo / Redo ──────

  const handleUndo = useCallback(() => {
    if (engine.undo()) forceRerender();
  }, [engine, forceRerender]);
  const handleRedo = useCallback(() => {
    if (engine.redo()) forceRerender();
  }, [engine, forceRerender]);

  // ────── Persistence (localStorage) ──────

  useEffect(() => {
    const timeout = setTimeout(() => {
      try {
        const payload = {
          engine: engine.exportState(),
          ui: {
            cellStyles,
          },
        };
        localStorage.setItem("spreadsheet-state-v1", JSON.stringify(payload));
      } catch {
        // ignore storage errors
      }
    }, 500);
    return () => clearTimeout(timeout);
  }, [engine, version, cellStyles]);

  // ────── Clipboard handlers ──────

  const handleCopy = useCallback(
    async (event) => {
      if (!selectionRange && !selectedCell) return;
      const norm = selectionRange ?? {
        start: selectedCell,
        end: selectedCell,
      };
      if (!norm || !norm.start || !norm.end) return;
      const top = Math.min(norm.start.r, norm.end.r);
      const bottom = Math.max(norm.start.r, norm.end.r);
      const left = Math.min(norm.start.c, norm.end.c);
      const right = Math.max(norm.start.c, norm.end.c);

      const rows = [];
      const rawRows = [];
      for (let r = top; r <= bottom; r++) {
        const rowVals = [];
        const rawVals = [];
        for (let c = left; c <= right; c++) {
          const cell = engine.getCell(r, c);
          const display =
            cell.error ??
            (cell.computed !== null && cell.computed !== ""
              ? String(cell.computed)
              : cell.raw);
          rowVals.push(display ?? "");
          rawVals.push(cell.raw ?? "");
        }
        rows.push(rowVals.join("\t"));
        rawRows.push(rawVals);
      }
      const tsv = rows.join("\n");
      try {
        if (event.clipboardData) {
          event.clipboardData.setData("text/plain", tsv);
          event.preventDefault();
        } else if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(tsv);
        }
      } catch {
        // ignore clipboard errors
      }
      // Internal raw clipboard data is currently unused but can be wired for future internal-only paste logic
    },
    [engine, selectionRange, selectedCell],
  );

  const applyPasteData = useCallback(
    (startRow, startCol, matrix) => {
      if (!matrix || matrix.length === 0) return;
      const changes = [];
      let maxRow = startRow;
      let maxCol = startCol;
      for (let r = 0; r < matrix.length; r++) {
        for (let c = 0; c < matrix[r].length; c++) {
          const tr = startRow + r;
          const tc = startCol + c;
          if (tr >= engine.rows || tc >= engine.cols) continue;
          const value = matrix[r][c];
          changes.push({ row: tr, col: tc, value });
          if (tr > maxRow) maxRow = tr;
          if (tc > maxCol) maxCol = tc;
        }
      }
      if (changes.length === 0) return;
      if (engine.setCellsBatch) {
        engine.setCellsBatch(changes);
      } else {
        changes.forEach((ch) => {
          engine.setCell(ch.row, ch.col, ch.value);
        });
      }
      forceRerender();
      setSelectionRange({
        start: { r: startRow, c: startCol },
        end: { r: maxRow, c: maxCol },
      });
      setSelectedCell({ r: startRow, c: startCol });
    },
    [engine, forceRerender],
  );

  const handlePaste = useCallback(
    (event) => {
      if (!selectedCell) return;
      const text = event.clipboardData?.getData("text/plain");
      if (!text) return;
      event.preventDefault();
      const rows = text.split(/\r?\n/).filter((line) => line.length > 0);
      const matrix = rows.map((line) => line.split("\t"));
      applyPasteData(selectedCell.r, selectedCell.c, matrix);
    },
    [selectedCell, applyPasteData],
  );

  useEffect(() => {
    const handleKey = (e) => {
      if (e.metaKey || e.ctrlKey) {
        const key = e.key.toLowerCase();
        if (key === "c") {
          handleCopy(e);
        } else if (key === "z") {
          e.preventDefault();
          if (e.shiftKey) {
            handleRedo();
          } else {
            handleUndo();
          }
        }
      }
    };
    window.addEventListener("keydown", handleKey);
    window.addEventListener("paste", handlePaste);
    return () => {
      window.removeEventListener("keydown", handleKey);
      window.removeEventListener("paste", handlePaste);
    };
  }, [handleCopy, handlePaste, handleUndo, handleRedo]);

  // ────── Formula bar handlers ──────

  const handleFormulaBarKeyDown = useCallback(
    (event) => {
      if (!editingCell) return;
      handleKeyDown(event, editingCell.r, editingCell.c);
    },
    [editingCell, handleKeyDown],
  );

  const handleFormulaBarFocus = useCallback(() => {
    if (selectedCell && !editingCell) {
      setEditingCell(selectedCell);
      setEditValue(engine.getCell(selectedCell.r, selectedCell.c).raw);
    }
  }, [selectedCell, editingCell, engine]);

  const handleFormulaBarChange = useCallback(
    (value) => {
      if (!editingCell && selectedCell) setEditingCell(selectedCell);
      setEditValue(value);
    },
    [editingCell, selectedCell],
  );

  // ────── Selection helpers ──────

  const getNormalizedSelection = useCallback(() => {
    if (!selectionRange) return null;
    const { start, end } = selectionRange;
    const top = Math.min(start.r, end.r);
    const bottom = Math.max(start.r, end.r);
    const left = Math.min(start.c, end.c);
    const right = Math.max(start.c, end.c);
    return { top, bottom, left, right };
  }, [selectionRange]);

  const isCellInSelection = useCallback(
    (row, col) => {
      const norm = getNormalizedSelection();
      if (!norm) return false;
      return (
        row >= norm.top &&
        row <= norm.bottom &&
        col >= norm.left &&
        col <= norm.right
      );
    },
    [getNormalizedSelection],
  );

  // ────── Formatting toggles ──────

  const toggleBold = useCallback(() => {
    if (!selectedCell) return;
    const style = getCellStyle(selectedCell.r, selectedCell.c);
    updateCellStyle(selectedCell.r, selectedCell.c, { bold: !style.bold });
  }, [selectedCell, getCellStyle, updateCellStyle]);

  const toggleItalic = useCallback(() => {
    if (!selectedCell) return;
    const style = getCellStyle(selectedCell.r, selectedCell.c);
    updateCellStyle(selectedCell.r, selectedCell.c, { italic: !style.italic });
  }, [selectedCell, getCellStyle, updateCellStyle]);

  const toggleUnderline = useCallback(() => {
    if (!selectedCell) return;
    const style = getCellStyle(selectedCell.r, selectedCell.c);
    updateCellStyle(selectedCell.r, selectedCell.c, {
      underline: !style.underline,
    });
  }, [selectedCell, getCellStyle, updateCellStyle]);

  const changeFontSize = useCallback(
    (size) => {
      if (!selectedCell) return;
      updateCellStyle(selectedCell.r, selectedCell.c, { fontSize: size });
    },
    [selectedCell, updateCellStyle],
  );

  const changeAlignment = useCallback(
    (align) => {
      if (!selectedCell) return;
      updateCellStyle(selectedCell.r, selectedCell.c, { align });
    },
    [selectedCell, updateCellStyle],
  );

  const changeFontColor = useCallback(
    (color) => {
      if (!selectedCell) return;
      updateCellStyle(selectedCell.r, selectedCell.c, { color });
    },
    [selectedCell, updateCellStyle],
  );

  const changeBackgroundColor = useCallback(
    (color) => {
      if (!selectedCell) return;
      updateCellStyle(selectedCell.r, selectedCell.c, { bg: color });
    },
    [selectedCell, updateCellStyle],
  );

  // ────── Clear operations ──────

  const clearSelectedCell = useCallback(() => {
    if (!selectedCell) return;
    engine.setCell(selectedCell.r, selectedCell.c, "");
    forceRerender();
    // Remove style entry for cleared cell
    // Note: This deletes the style object entirely - if you need to preserve default styles,
    // you may want to set them explicitly rather than deleting
    const key = `${selectedCell.r},${selectedCell.c}`;
    setCellStyles((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setEditValue("");
  }, [selectedCell, engine, forceRerender]);

  const clearAllCells = useCallback(() => {
    for (let r = 0; r < engine.rows; r++) {
      for (let c = 0; c < engine.cols; c++) {
        engine.setCell(r, c, "");
      }
    }
    forceRerender();
    setCellStyles({});
    setSelectedCell(null);
    setEditingCell(null);
    setEditValue("");
  }, [engine, forceRerender]);

  // ────── Row / Column operations ──────

  const insertRow = useCallback(() => {
    if (!selectedCell) return;
    engine.insertRow(selectedCell.r);
    forceRerender();
    setSelectedCell({ r: selectedCell.r + 1, c: selectedCell.c });
  }, [selectedCell, engine, forceRerender]);

  const deleteRow = useCallback(() => {
    if (!selectedCell) return;
    engine.deleteRow(selectedCell.r);
    forceRerender();
    if (selectedCell.r >= engine.rows) {
      setSelectedCell({ r: engine.rows - 1, c: selectedCell.c });
    }
  }, [selectedCell, engine, forceRerender]);

  const insertColumn = useCallback(() => {
    if (!selectedCell) return;
    engine.insertColumn(selectedCell.c);
    forceRerender();
    setSelectedCell({ r: selectedCell.r, c: selectedCell.c + 1 });
  }, [selectedCell, engine, forceRerender]);

  const deleteColumn = useCallback(() => {
    if (!selectedCell) return;
    engine.deleteColumn(selectedCell.c);
    forceRerender();
    if (selectedCell.c >= engine.cols) {
      setSelectedCell({ r: selectedCell.r, c: engine.cols - 1 });
    }
  }, [selectedCell, engine, forceRerender]);

  // ────── Derived state ──────

  const selectedCellStyle = useMemo(() => {
    return selectedCell ? getCellStyle(selectedCell.r, selectedCell.c) : null;
  }, [selectedCell, getCellStyle]);

  const getColumnLabel = useCallback((col) => {
    let label = "";
    let num = col + 1;
    while (num > 0) {
      num--;
      label = String.fromCharCode(65 + (num % 26)) + label;
      num = Math.floor(num / 26);
    }
    return label;
  }, []);

  const selectedCellLabel = selectedCell
    ? `${getColumnLabel(selectedCell.c)}${selectedCell.r + 1}`
    : "No cell";

  // Formula bar shows the raw formula text, not the computed value
  // When editing, show the current editValue; otherwise show the cell's raw content
  // Note: This is different from the cell display, which shows computed values
  const formulaBarValue = editingCell
    ? editValue
    : selectedCell
      ? engine.getCell(selectedCell.r, selectedCell.c).raw
      : "";

  // ────── Sorting & filtering helpers ──────

  const getCellDisplayValue = useCallback(
    (row, col) => {
      const cellData = engine.getCell(row, col);
      if (cellData.error) return cellData.error;
      if (cellData.computed !== null && cellData.computed !== "")
        return cellData.computed;
      return cellData.raw;
    },
    [engine],
  );

  const compareValues = (a, b, direction) => {
    const dir = direction === "desc" ? -1 : 1;
    if (a === b) return 0;
    if (a === "" || a === null || typeof a === "undefined") return 1 * dir;
    if (b === "" || b === null || typeof b === "undefined") return -1 * dir;
    const numA = typeof a === "number" ? a : parseFloat(a);
    const numB = typeof b === "number" ? b : parseFloat(b);
    const bothNumeric = !isNaN(numA) && !isNaN(numB);
    if (bothNumeric) {
      return numA < numB ? -1 * dir : 1 * dir;
    }
    const strA = String(a);
    const strB = String(b);
    return strA.localeCompare(strB) * dir;
  };

  const applyAllSorts = useCallback(
    (baseOrder) => {
      const activeCols = Object.entries(columnSorts)
        .filter(([, dir]) => dir && dir !== "none")
        .map(([col, dir]) => ({ col: parseInt(col, 10), dir }));
      if (activeCols.length === 0) return baseOrder;
      const sorted = [...baseOrder];
      sorted.sort((ra, rb) => {
        for (const { col, dir } of activeCols) {
          const va = getCellDisplayValue(ra, col);
          const vb = getCellDisplayValue(rb, col);
          const cmp = compareValues(va, vb, dir);
          if (cmp !== 0) return cmp;
        }
        return 0;
      });
      return sorted;
    },
    [columnSorts, getCellDisplayValue],
  );

  const recomputeFilters = useCallback(
    (filters) => {
      const hidden = new Set();
      if (!filters || Object.keys(filters).length === 0) {
        setHiddenRows(hidden);
        return;
      }
      for (let r = 0; r < engine.rows; r++) {
        let visible = true;
        for (const [colKey, config] of Object.entries(filters)) {
          const col = parseInt(colKey, 10);
          const value = getCellDisplayValue(r, col);
          if (config.type === "values") {
            if (
              config.allowed &&
              config.allowed.size > 0 &&
              !config.allowed.has(String(value))
            ) {
              visible = false;
              break;
            }
          }
        }
        if (!visible) hidden.add(r);
      }
      setHiddenRows(hidden);
    },
    [engine.rows, getCellDisplayValue],
  );

  const cycleSortDirection = (current) => {
    if (!current || current === "none") return "asc";
    if (current === "asc") return "desc";
    return "none";
  };

  const handleColumnHeaderClick = useCallback(
    (colIndex) => {
      setColumnSorts((prev) => {
        const nextDir = cycleSortDirection(prev[colIndex]);
        const next = { ...prev };
        if (nextDir === "none") {
          delete next[colIndex];
        } else {
          next[colIndex] = nextDir;
        }
        // Recompute row order based on new sorts
        setRowOrder(() => {
          const base = Array.from({ length: engine.rows }, (_, i) => i);
          return applyAllSorts(base);
        });
        return next;
      });
    },
    [engine.rows, applyAllSorts],
  );

  const toggleFilterDropdown = useCallback((colIndex) => {
    setOpenFilterCol((prev) => (prev === colIndex ? null : colIndex));
  }, []);

  const getUniqueValuesForColumn = useCallback(
    (colIndex) => {
      const set = new Set();
      for (let r = 0; r < engine.rows; r++) {
        const v = getCellDisplayValue(r, colIndex);
        set.add(String(v));
      }
      return Array.from(set);
    },
    [engine.rows, getCellDisplayValue],
  );

  const handleApplyFilter = useCallback(
    (colIndex, allowedValues) => {
      setColumnFilters((prev) => {
        const next = { ...prev };
        if (!allowedValues || allowedValues.size === 0) {
          delete next[colIndex];
        } else {
          next[colIndex] = { type: "values", allowed: new Set(allowedValues) };
        }
        recomputeFilters(next);
        return next;
      });
      setOpenFilterCol(null);
    },
    [recomputeFilters],
  );

  const clearAllSorts = useCallback(() => {
    setColumnSorts({});
    setRowOrder(Array.from({ length: engine.rows }, (_, i) => i));
  }, [engine.rows]);

  const clearAllFilters = useCallback(() => {
    setColumnFilters({});
    setHiddenRows(new Set());
  }, []);

  // ────── Render ──────

  return (
    <div className="app-wrapper">
      <div className="app-header">
        <h2 className="app-title">📊 Spreadsheet App</h2>
      </div>

      <div className="main-content">
        {/* ── Toolbar ── */}
        <div className="toolbar">
          <div className="toolbar-group">
            <button
              className={`toolbar-btn bold-btn ${selectedCellStyle?.bold ? "active" : ""}`}
              onClick={toggleBold}
              title="Bold"
            >
              B
            </button>
            <button
              className={`toolbar-btn italic-btn ${selectedCellStyle?.italic ? "active" : ""}`}
              onClick={toggleItalic}
              title="Italic"
            >
              I
            </button>
            <button
              className={`toolbar-btn underline-btn ${selectedCellStyle?.underline ? "active" : ""}`}
              onClick={toggleUnderline}
              title="Underline"
            >
              U
            </button>
          </div>

          <div className="toolbar-group">
            <span className="toolbar-label">Size:</span>
            <select
              className="toolbar-select"
              value={selectedCellStyle?.fontSize || 13}
              onChange={(e) => changeFontSize(parseInt(e.target.value))}
            >
              {[8, 10, 11, 12, 13, 14, 16, 18, 20, 24].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>

          <div className="toolbar-group">
            <button
              className={`align-btn ${selectedCellStyle?.align === "left" ? "active" : ""}`}
              onClick={() => changeAlignment("left")}
              title="Align Left"
            >
              ⬤←
            </button>
            <button
              className={`align-btn ${selectedCellStyle?.align === "center" ? "active" : ""}`}
              onClick={() => changeAlignment("center")}
              title="Align Center"
            >
              ⬤
            </button>
            <button
              className={`align-btn ${selectedCellStyle?.align === "right" ? "active" : ""}`}
              onClick={() => changeAlignment("right")}
              title="Align Right"
            >
              ⬤→
            </button>
          </div>

          <div className="toolbar-group">
            <span className="toolbar-label">Text:</span>
            <input
              type="color"
              value={selectedCellStyle?.color || "#000000"}
              onChange={(e) => changeFontColor(e.target.value)}
              title="Font color"
              style={{
                width: "32px",
                height: "32px",
                border: "1px solid #dadce0",
                cursor: "pointer",
                borderRadius: "4px",
              }}
            />
          </div>

          <div className="toolbar-group">
            <span className="toolbar-label">Fill:</span>
            <select
              className="toolbar-select"
              value={selectedCellStyle?.bg || "white"}
              onChange={(e) => changeBackgroundColor(e.target.value)}
            >
              <option value="white">White</option>
              <option value="#ffff99">Yellow</option>
              <option value="#99ffcc">Green</option>
              <option value="#ffcccc">Red</option>
              <option value="#cce5ff">Blue</option>
              <option value="#e0ccff">Purple</option>
              <option value="#ffd9b3">Orange</option>
              <option value="#f0f0f0">Gray</option>
            </select>
          </div>

          <div className="toolbar-group">
            <button
              className="toolbar-btn"
              onClick={handleUndo}
              disabled={!engine.canUndo()}
              title="Undo"
            >
              ↶ Undo
            </button>
            <button
              className="toolbar-btn"
              onClick={handleRedo}
              disabled={!engine.canRedo()}
              title="Redo"
            >
              ↷ Redo
            </button>
          </div>

          <div className="toolbar-group">
            <button
              className="toolbar-btn"
              onClick={insertRow}
              title="Insert Row"
            >
              + Row
            </button>
            <button
              className="toolbar-btn"
              onClick={deleteRow}
              title="Delete Row"
            >
              - Row
            </button>
            <button
              className="toolbar-btn"
              onClick={insertColumn}
              title="Insert Column"
            >
              + Col
            </button>
            <button
              className="toolbar-btn"
              onClick={deleteColumn}
              title="Delete Column"
            >
              - Col
            </button>
          </div>

          <div className="toolbar-group">
            <button className="toolbar-btn danger" onClick={clearSelectedCell}>
              ✕ Cell
            </button>
            <button className="toolbar-btn danger" onClick={clearAllCells}>
              ✕ All
            </button>
          </div>
          <div className="toolbar-group">
            <button className="toolbar-btn" onClick={clearAllSorts}>
              Clear Sorts
            </button>
            <button className="toolbar-btn" onClick={clearAllFilters}>
              Clear Filters
            </button>
          </div>
        </div>

        {/* ── Formula Bar ── */}
        <div className="formula-bar">
          <span className="formula-bar-label">{selectedCellLabel}</span>
          <input
            className="formula-bar-input"
            value={formulaBarValue}
            onChange={(e) => handleFormulaBarChange(e.target.value)}
            onKeyDown={handleFormulaBarKeyDown}
            onFocus={handleFormulaBarFocus}
            placeholder="Select a cell then type, or enter a formula like =SUM(A1:A5)"
          />
        </div>

        {/* ── Grid ── */}
        <div className="grid-scroll">
          <table className="grid-table">
            <thead>
              <tr>
                <th className="col-header-blank"></th>
                {Array.from({ length: engine.cols }, (_, colIndex) => {
                  const sortDir = columnSorts[colIndex] || "none";
                  const isFilterActive = !!columnFilters[colIndex];
                  return (
                    <th key={colIndex} className="col-header">
                      <button
                        className="col-header-label"
                        type="button"
                        onClick={() => handleColumnHeaderClick(colIndex)}
                      >
                        {getColumnLabel(colIndex)}
                        {sortDir === "asc" && " ▲"}
                        {sortDir === "desc" && " ▼"}
                      </button>
                      <button
                        className={`col-filter-btn ${isFilterActive ? "active" : ""}`}
                        type="button"
                        onClick={() => toggleFilterDropdown(colIndex)}
                      >
                        ⌄
                      </button>
                      {openFilterCol === colIndex && (
                        <ColumnFilterDropdown
                          columnIndex={colIndex}
                          getUniqueValues={getUniqueValuesForColumn}
                          onApply={handleApplyFilter}
                          onClose={() => setOpenFilterCol(null)}
                          existingFilter={columnFilters[colIndex]}
                        />
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {rowOrder.map((engineRowIndex, displayRowIndex) => {
                if (hiddenRows.has(engineRowIndex)) return null;
                return (
                  <tr key={engineRowIndex}>
                    <td className="row-header">{displayRowIndex + 1}</td>
                    {Array.from({ length: engine.cols }, (_, colIndex) => {
                      const isSelected =
                        selectedCell?.r === engineRowIndex &&
                        selectedCell?.c === colIndex;
                      const inRange = isCellInSelection(
                        engineRowIndex,
                        colIndex,
                      );
                      const isEditing =
                        editingCell?.r === engineRowIndex &&
                        editingCell?.c === colIndex;
                      const cellData = engine.getCell(engineRowIndex, colIndex);
                      const style =
                        cellStyles[`${engineRowIndex},${colIndex}`] || {};
                      const displayValue = cellData.error
                        ? cellData.error
                        : cellData.computed !== null && cellData.computed !== ""
                          ? String(cellData.computed)
                          : cellData.raw;

                      return (
                        <td
                          key={colIndex}
                          className={`cell ${isSelected ? "selected" : ""} ${inRange ? "range-selected" : ""}`}
                          style={{ background: style.bg || "white" }}
                          onMouseDown={(e) => {
                            e.preventDefault();
                            handleCellClick(engineRowIndex, colIndex, {
                              extendRange: e.shiftKey,
                            });
                          }}
                        >
                          {isEditing ? (
                            <input
                              autoFocus
                              className="cell-input"
                              value={editValue}
                              onChange={(e) => setEditValue(e.target.value)}
                              onBlur={() =>
                                commitEdit(engineRowIndex, colIndex)
                              }
                              onKeyDown={(e) =>
                                handleKeyDown(e, engineRowIndex, colIndex)
                              }
                              ref={isSelected ? cellInputRef : undefined}
                              style={{
                                fontWeight: style.bold ? "bold" : "normal",
                                fontStyle: style.italic ? "italic" : "normal",
                                textDecoration: style.underline
                                  ? "underline"
                                  : "none",
                                color: style.color || "#202124",
                                fontSize: (style.fontSize || 13) + "px",
                                textAlign: style.align || "left",
                                background: style.bg || "white",
                              }}
                            />
                          ) : (
                            <div
                              className={`cell-display align-${style.align || "left"} ${cellData.error ? "error" : ""}`}
                              style={{
                                fontWeight: style.bold ? "bold" : "normal",
                                fontStyle: style.italic ? "italic" : "normal",
                                textDecoration: style.underline
                                  ? "underline"
                                  : "none",
                                color: cellData.error
                                  ? "#d93025"
                                  : style.color || "#202124",
                                fontSize: (style.fontSize || 13) + "px",
                              }}
                            >
                              {displayValue}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <p className="footer-hint">
          Click a cell to edit · Enter/Tab/Arrow keys to navigate · Formulas:
          =A1+B1 · =SUM(A1:A5) · =AVG(A1:A5) · =MAX(A1:A5) · =MIN(A1:A5)
        </p>
      </div>
    </div>
  );
}
