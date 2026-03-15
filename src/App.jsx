import { useState, useRef, useCallback, useMemo, useEffect } from 'react'
import './App.css'
import { createEngine } from './engine/core.js'

const TOTAL_ROWS = 50
const TOTAL_COLS = 50

// ── Task 3: localStorage helpers ──
const STORAGE_KEY = 'spreadsheet_state'

function loadFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch { return null }
}

function saveToStorage(engineData, cellStyles) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ engineData, cellStyles }))
  } catch (e) {
    if (e.name === 'QuotaExceededError') console.warn('Storage quota exceeded.')
  }
}

export default function App() {
  // Engine instance is created once and reused across renders
  // Task 3: restore from localStorage on first load
  const [engine] = useState(() => {
    const eng = createEngine(TOTAL_ROWS, TOTAL_COLS)
    const saved = loadFromStorage()
    if (saved?.engineData) eng.deserialize(saved.engineData)
    return eng
  })
  const [version, setVersion] = useState(0)
  const [selectedCell, setSelectedCell] = useState(null)
  const [editingCell, setEditingCell] = useState(null)
  const [editValue, setEditValue] = useState('')
  // Cell styles are stored separately from engine data
  // Task 3: restore cellStyles from localStorage
  const [cellStyles, setCellStyles] = useState(() => loadFromStorage()?.cellStyles || {})
  const cellInputRef = useRef(null)

  // ── Task 1: Sort & Filter state ──
  const [sortState, setSortState] = useState({ col: -1, direction: 'none' })
  const [filters, setFilters] = useState([])
  const [filterDropdown, setFilterDropdown] = useState(null)

  // ── Task 2: track copied cell for dashed outline ──
  const [copiedCell, setCopiedCell] = useState(null)

  // ── Task 3: debounced auto-save ──
  const saveTimerRef = useRef(null)
  useEffect(() => {
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      saveToStorage(engine.serialize(), cellStyles)
    }, 500)
    return () => clearTimeout(saveTimerRef.current)
  }, [version, cellStyles])

  const forceRerender = useCallback(() => setVersion(v => v + 1), [])

  // ── Task 1: computed row order (sort is view-layer only) ──
  const displayRowOrder = useMemo(() => {
    const allRows = Array.from({ length: engine.rows }, (_, i) => i)
    if (sortState.col < 0 || sortState.direction === 'none') return allRows
    return [...allRows].sort((a, b) => {
      const aVal = engine.resolveValue(a, sortState.col)
      const bVal = engine.resolveValue(b, sortState.col)
      const aNum = parseFloat(aVal)
      const bNum = parseFloat(bVal)
      const cmp = (!isNaN(aNum) && !isNaN(bNum))
        ? aNum - bNum
        : String(aVal ?? '').localeCompare(String(bVal ?? ''))
      return sortState.direction === 'asc' ? cmp : -cmp
    })
  }, [engine, sortState, version])

  // ── Task 1: filter rows (hide without deleting) ──
  const visibleRows = useMemo(() => {
    if (filters.length === 0) return displayRowOrder
    return displayRowOrder.filter(rowIdx =>
      filters.every(f => {
        const val = engine.resolveValue(rowIdx, f.col)
        return String(val ?? '').toLowerCase().includes(f.value.toLowerCase())
      })
    )
  }, [displayRowOrder, filters, engine, version])

  const getFilter = useCallback((col) =>
    filters.find(f => f.col === col)?.value ?? '', [filters])

  const setFilter = useCallback((col, value) => {
    setFilters(prev => {
      const without = prev.filter(f => f.col !== col)
      return value === '' ? without : [...without, { col, value }]
    })
  }, [])

  const getColumnUniqueValues = useCallback((col) => {
    const vals = new Set()
    for (let r = 0; r < engine.rows; r++) {
      const v = engine.resolveValue(r, col)
      if (v !== '' && v !== null && v !== undefined) vals.add(String(v))
    }
    return [...vals].sort()
  }, [engine, version])

  const handleColumnHeaderClick = useCallback((col) => {
    setSortState(prev => {
      if (prev.col !== col) return { col, direction: 'asc' }
      if (prev.direction === 'asc') return { col, direction: 'desc' }
      return { col: -1, direction: 'none' }
    })
  }, [])

  // ────── Cell style helpers ──────

  const getCellStyle = useCallback((row, col) => {
    const key = `${row},${col}`
    return cellStyles[key] || {
      bold: false, italic: false, underline: false,
      bg: 'white', color: '#202124', align: 'left', fontSize: 13
    }
  }, [cellStyles])

  const updateCellStyle = useCallback((row, col, updates) => {
    const key = `${row},${col}`
    setCellStyles(prev => ({
      ...prev,
      [key]: { ...getCellStyle(row, col), ...updates }
    }))
  }, [getCellStyle])

  // ────── Cell editing ──────

  const startEditing = useCallback((row, col) => {
    setSelectedCell({ r: row, c: col })
    setEditingCell({ r: row, c: col })
    const cellData = engine.getCell(row, col)
    setEditValue(cellData.raw)
    setTimeout(() => cellInputRef.current?.focus(), 0)
  }, [engine])

  const commitEdit = useCallback((row, col) => {
    const currentCell = engine.getCell(row, col)
    if (currentCell.raw !== editValue) {
      engine.setCell(row, col, editValue)
      forceRerender()
    }
    setEditingCell(null)
  }, [engine, editValue, forceRerender])

  const handleCellClick = useCallback((row, col) => {
    setFilterDropdown(null)
    if (editingCell && (editingCell.r !== row || editingCell.c !== col)) {
      commitEdit(editingCell.r, editingCell.c)
    }
    if (!editingCell || editingCell.r !== row || editingCell.c !== col) {
      startEditing(row, col)
    }
  }, [editingCell, commitEdit, startEditing])

  // ────── Keyboard navigation ──────

  const handleKeyDown = useCallback((event, row, col) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      commitEdit(row, col)
      startEditing(Math.min(row + 1, engine.rows - 1), col)
    } else if (event.key === 'Tab') {
      event.preventDefault()
      commitEdit(row, col)
      startEditing(row, Math.min(col + 1, engine.cols - 1))
    } else if (event.key === 'Escape') {
      setEditValue(engine.getCell(row, col).raw)
      setEditingCell(null)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      commitEdit(row, col)
      startEditing(Math.min(row + 1, engine.rows - 1), col)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      commitEdit(row, col)
      startEditing(Math.max(row - 1, 0), col)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      commitEdit(row, col)
      if (col > 0) {
        startEditing(row, col - 1)
      } else if (row > 0) {
        startEditing(row - 1, engine.cols - 1)
      }
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      commitEdit(row, col)
      startEditing(row, Math.min(col + 1, engine.cols - 1))
    }
  }, [engine, commitEdit, startEditing])

  // ────── Formula bar handlers ──────

  const handleFormulaBarKeyDown = useCallback((event) => {
    if (!editingCell) return
    handleKeyDown(event, editingCell.r, editingCell.c)
  }, [editingCell, handleKeyDown])

  const handleFormulaBarFocus = useCallback(() => {
    if (selectedCell && !editingCell) {
      setEditingCell(selectedCell)
      setEditValue(engine.getCell(selectedCell.r, selectedCell.c).raw)
    }
  }, [selectedCell, editingCell, engine])

  const handleFormulaBarChange = useCallback((value) => {
    if (!editingCell && selectedCell) setEditingCell(selectedCell)
    setEditValue(value)
  }, [editingCell, selectedCell])

  // ────── Undo / Redo ──────

  const handleUndo = useCallback(() => { if (engine.undo()) forceRerender() }, [engine, forceRerender])
  const handleRedo = useCallback(() => { if (engine.redo()) forceRerender() }, [engine, forceRerender])

  // ── Task 2: Copy / Paste ──

  const handleCopy = useCallback(() => {
    if (!selectedCell) return
    const cellData = engine.getCell(selectedCell.r, selectedCell.c)
    const displayVal = cellData.error
      ? cellData.error
      : (cellData.computed !== null && cellData.computed !== undefined ? String(cellData.computed) : cellData.raw)
    navigator.clipboard?.writeText(displayVal).catch(() => {})
    setCopiedCell({ r: selectedCell.r, c: selectedCell.c })
  }, [selectedCell, engine])

  const handlePaste = useCallback(async () => {
    if (!selectedCell) return
    let text = ''
    try { text = await navigator.clipboard.readText() } catch { return }
    if (!text) return
    const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')
    if (lines[lines.length - 1] === '') lines.pop()
    const grid = lines.map(line => line.split('\t'))
    const operations = []
    for (let ri = 0; ri < grid.length; ri++) {
      for (let ci = 0; ci < grid[ri].length; ci++) {
        const row = selectedCell.r + ri
        const col = selectedCell.c + ci
        if (row < engine.rows && col < engine.cols) {
          operations.push({ row, col, value: grid[ri][ci] })
        }
      }
    }
    if (operations.length > 0) { engine.pasteCells(operations); forceRerender() }
  }, [selectedCell, engine, forceRerender])

  // ── Task 2: global Ctrl+C / Ctrl+V / Ctrl+Z / Ctrl+Y ──
  useEffect(() => {
    const onKeyDown = (e) => {
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl && e.key === 'z' && !e.shiftKey) { e.preventDefault(); if (engine.undo()) forceRerender() }
      if (ctrl && (e.key === 'y' || (e.key === 'z' && e.shiftKey))) { e.preventDefault(); if (engine.redo()) forceRerender() }
      if (ctrl && e.key === 'c') { e.preventDefault(); handleCopy() }
      if (ctrl && e.key === 'v') { e.preventDefault(); handlePaste() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [engine, forceRerender, handleCopy, handlePaste])

  // ────── Formatting toggles ──────

  const toggleBold = useCallback(() => {
    if (!selectedCell) return
    const style = getCellStyle(selectedCell.r, selectedCell.c)
    updateCellStyle(selectedCell.r, selectedCell.c, { bold: !style.bold })
  }, [selectedCell, getCellStyle, updateCellStyle])

  const toggleItalic = useCallback(() => {
    if (!selectedCell) return
    const style = getCellStyle(selectedCell.r, selectedCell.c)
    updateCellStyle(selectedCell.r, selectedCell.c, { italic: !style.italic })
  }, [selectedCell, getCellStyle, updateCellStyle])

  const toggleUnderline = useCallback(() => {
    if (!selectedCell) return
    const style = getCellStyle(selectedCell.r, selectedCell.c)
    updateCellStyle(selectedCell.r, selectedCell.c, { underline: !style.underline })
  }, [selectedCell, getCellStyle, updateCellStyle])

  const changeFontSize = useCallback((size) => {
    if (!selectedCell) return
    updateCellStyle(selectedCell.r, selectedCell.c, { fontSize: size })
  }, [selectedCell, updateCellStyle])

  const changeAlignment = useCallback((align) => {
    if (!selectedCell) return
    updateCellStyle(selectedCell.r, selectedCell.c, { align })
  }, [selectedCell, updateCellStyle])

  const changeFontColor = useCallback((color) => {
    if (!selectedCell) return
    updateCellStyle(selectedCell.r, selectedCell.c, { color })
  }, [selectedCell, updateCellStyle])

  const changeBackgroundColor = useCallback((color) => {
    if (!selectedCell) return
    updateCellStyle(selectedCell.r, selectedCell.c, { bg: color })
  }, [selectedCell, updateCellStyle])

  // ────── Clear operations ──────

  const clearSelectedCell = useCallback(() => {
    if (!selectedCell) return
    engine.setCell(selectedCell.r, selectedCell.c, '')
    forceRerender()
    const key = `${selectedCell.r},${selectedCell.c}`
    setCellStyles(prev => { const next = { ...prev }; delete next[key]; return next })
    setEditValue('')
  }, [selectedCell, engine, forceRerender])

  const clearAllCells = useCallback(() => {
    for (let r = 0; r < engine.rows; r++) {
      for (let c = 0; c < engine.cols; c++) {
        engine.setCell(r, c, '')
      }
    }
    forceRerender()
    setCellStyles({})
    setSelectedCell(null)
    setEditingCell(null)
    setEditValue('')
    setSortState({ col: -1, direction: 'none' })
    setFilters([])
  }, [engine, forceRerender])

  // ────── Row / Column operations ──────

  const insertRow = useCallback(() => {
    if (!selectedCell) return
    engine.insertRow(selectedCell.r)
    forceRerender()
    setSelectedCell({ r: selectedCell.r + 1, c: selectedCell.c })
  }, [selectedCell, engine, forceRerender])

  const deleteRow = useCallback(() => {
    if (!selectedCell) return
    engine.deleteRow(selectedCell.r)
    forceRerender()
    if (selectedCell.r >= engine.rows) {
      setSelectedCell({ r: engine.rows - 1, c: selectedCell.c })
    }
  }, [selectedCell, engine, forceRerender])

  const insertColumn = useCallback(() => {
    if (!selectedCell) return
    engine.insertColumn(selectedCell.c)
    forceRerender()
    setSelectedCell({ r: selectedCell.r, c: selectedCell.c + 1 })
  }, [selectedCell, engine, forceRerender])

  const deleteColumn = useCallback(() => {
    if (!selectedCell) return
    engine.deleteColumn(selectedCell.c)
    forceRerender()
    if (selectedCell.c >= engine.cols) {
      setSelectedCell({ r: selectedCell.r, c: engine.cols - 1 })
    }
  }, [selectedCell, engine, forceRerender])

  // ────── Derived state ──────

  const selectedCellStyle = useMemo(() => {
    return selectedCell ? getCellStyle(selectedCell.r, selectedCell.c) : null
  }, [selectedCell, getCellStyle])

  const getColumnLabel = useCallback((col) => {
    let label = ''
    let num = col + 1
    while (num > 0) {
      num--
      label = String.fromCharCode(65 + (num % 26)) + label
      num = Math.floor(num / 26)
    }
    return label
  }, [])

  const selectedCellLabel = selectedCell
    ? `${getColumnLabel(selectedCell.c)}${selectedCell.r + 1}`
    : 'No cell'

  const formulaBarValue = editingCell
    ? editValue
    : (selectedCell ? engine.getCell(selectedCell.r, selectedCell.c).raw : '')

  // ────── Render ──────

  return (
    <div className="app-wrapper" onClick={() => setFilterDropdown(null)}>
      <div className="app-header">
        <h2 className="app-title">📊 Spreadsheet App</h2>
      </div>

      <div className="main-content">

        {/* ── Toolbar ── */}
        <div className="toolbar">
          <div className="toolbar-group">
            <button className={`toolbar-btn bold-btn ${selectedCellStyle?.bold ? 'active' : ''}`} onClick={toggleBold} title="Bold">B</button>
            <button className={`toolbar-btn italic-btn ${selectedCellStyle?.italic ? 'active' : ''}`} onClick={toggleItalic} title="Italic">I</button>
            <button className={`toolbar-btn underline-btn ${selectedCellStyle?.underline ? 'active' : ''}`} onClick={toggleUnderline} title="Underline">U</button>
          </div>

          <div className="toolbar-group">
            <span className="toolbar-label">Size:</span>
            <select className="toolbar-select" value={selectedCellStyle?.fontSize || 13} onChange={(e) => changeFontSize(parseInt(e.target.value))}>
              {[8, 10, 11, 12, 13, 14, 16, 18, 20, 24].map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          <div className="toolbar-group">
            <button className={`align-btn ${selectedCellStyle?.align === 'left' ? 'active' : ''}`} onClick={() => changeAlignment('left')} title="Align Left">⬤←</button>
            <button className={`align-btn ${selectedCellStyle?.align === 'center' ? 'active' : ''}`} onClick={() => changeAlignment('center')} title="Align Center">⬤</button>
            <button className={`align-btn ${selectedCellStyle?.align === 'right' ? 'active' : ''}`} onClick={() => changeAlignment('right')} title="Align Right">⬤→</button>
          </div>

          <div className="toolbar-group">
            <span className="toolbar-label">Text:</span>
            <input
              type="color"
              value={selectedCellStyle?.color || '#000000'}
              onChange={(e) => changeFontColor(e.target.value)}
              title="Font color"
              style={{ width: '32px', height: '32px', border: '1px solid #dadce0', cursor: 'pointer', borderRadius: '4px' }}
            />
          </div>

          <div className="toolbar-group">
            <span className="toolbar-label">Fill:</span>
            <select className="toolbar-select" value={selectedCellStyle?.bg || 'white'} onChange={(e) => changeBackgroundColor(e.target.value)}>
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
            <button className="toolbar-btn" onClick={handleUndo} disabled={!engine.canUndo()} title="Undo">↶ Undo</button>
            <button className="toolbar-btn" onClick={handleRedo} disabled={!engine.canRedo()} title="Redo">↷ Redo</button>
          </div>

          <div className="toolbar-group">
            <button className="toolbar-btn" onClick={insertRow} title="Insert Row">+ Row</button>
            <button className="toolbar-btn" onClick={deleteRow} title="Delete Row">- Row</button>
            <button className="toolbar-btn" onClick={insertColumn} title="Insert Column">+ Col</button>
            <button className="toolbar-btn" onClick={deleteColumn} title="Delete Column">- Col</button>
          </div>

          <div className="toolbar-group">
            <button className="toolbar-btn danger" onClick={clearSelectedCell}>✕ Cell</button>
            <button className="toolbar-btn danger" onClick={clearAllCells}>✕ All</button>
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

        {/* ── Task 1: Active sort/filter status bar ── */}
        {(sortState.direction !== 'none' || filters.length > 0) && (
          <div className="status-bar">
            {sortState.direction !== 'none' && (
              <span className="status-chip">
                Sorted by <strong>{getColumnLabel(sortState.col)}</strong> {sortState.direction === 'asc' ? '↑' : '↓'}
                <button className="chip-close" onClick={() => setSortState({ col: -1, direction: 'none' })}>×</button>
              </span>
            )}
            {filters.map(f => (
              <span key={f.col} className="status-chip filter-chip">
                {getColumnLabel(f.col)}: "{f.value}"
                <button className="chip-close" onClick={() => setFilter(f.col, '')}>×</button>
              </span>
            ))}
            <span className="status-count">{visibleRows.length} / {engine.rows} rows</span>
          </div>
        )}

        {/* ── Grid ── */}
        <div className="grid-scroll">
          <table className="grid-table">
            <thead>
              <tr>
                <th className="col-header-blank"></th>
                {Array.from({ length: engine.cols }, (_, colIndex) => {
                  const isSorted = sortState.col === colIndex
                  const isFiltered = filters.some(f => f.col === colIndex)
                  const sortIcon = isSorted ? (sortState.direction === 'asc' ? ' ↑' : ' ↓') : ''
                  return (
                    <th
                      key={colIndex}
                      className={`col-header${isSorted ? ' sorted' : ''}${isFiltered ? ' filtered' : ''}`}
                    >
                      {/* Task 1: inner layout with sort label + filter button */}
                      <div className="col-header-inner">
                        <span
                          className="col-header-label"
                          onClick={() => handleColumnHeaderClick(colIndex)}
                          title="Click to sort"
                        >
                          {getColumnLabel(colIndex)}{sortIcon}
                        </span>
                        <button
                          className={`filter-btn${isFiltered ? ' active' : ''}`}
                          onClick={(e) => { e.stopPropagation(); setFilterDropdown(prev => prev === colIndex ? null : colIndex) }}
                          title="Filter"
                        >▾</button>
                      </div>
                      {/* Task 1: filter dropdown */}
                      {filterDropdown === colIndex && (
                        <div className="filter-dropdown" onClick={e => e.stopPropagation()}>
                          <input
                            autoFocus
                            className="filter-input"
                            placeholder="Search…"
                            value={getFilter(colIndex)}
                            onChange={e => setFilter(colIndex, e.target.value)}
                          />
                          <div className="filter-options">
                            <div className="filter-option filter-clear" onClick={() => { setFilter(colIndex, ''); setFilterDropdown(null) }}>
                              (Show all)
                            </div>
                            {getColumnUniqueValues(colIndex).slice(0, 20).map(val => (
                              <div
                                key={val}
                                className={`filter-option${getFilter(colIndex) === val ? ' selected' : ''}`}
                                onClick={() => { setFilter(colIndex, val); setFilterDropdown(null) }}
                              >{val}</div>
                            ))}
                          </div>
                        </div>
                      )}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {/* Task 1: iterate visibleRows (sorted + filtered) instead of raw indices */}
              {visibleRows.map((rowIndex) => (
                <tr key={rowIndex}>
                  <td className="row-header">{rowIndex + 1}</td>
                  {Array.from({ length: engine.cols }, (_, colIndex) => {
                    const isSelected = selectedCell?.r === rowIndex && selectedCell?.c === colIndex
                    const isEditing = editingCell?.r === rowIndex && editingCell?.c === colIndex
                    // Task 2: dashed outline on copied cell
                    const isCopied = copiedCell?.r === rowIndex && copiedCell?.c === colIndex
                    const cellData = engine.getCell(rowIndex, colIndex)
                    const style = cellStyles[`${rowIndex},${colIndex}`] || {}
                    const displayValue = cellData.error
                      ? cellData.error
                      : (cellData.computed !== null && cellData.computed !== '' ? String(cellData.computed) : cellData.raw)

                    return (
                      <td
                        key={colIndex}
                        className={`cell${isSelected ? ' selected' : ''}${isCopied ? ' copied' : ''}`}
                        style={{ background: style.bg || 'white' }}
                        onMouseDown={(e) => { e.preventDefault(); handleCellClick(rowIndex, colIndex) }}
                      >
                        {isEditing ? (
                          <input
                            autoFocus
                            className="cell-input"
                            value={editValue}
                            onChange={(e) => setEditValue(e.target.value)}
                            onBlur={() => commitEdit(rowIndex, colIndex)}
                            onKeyDown={(e) => handleKeyDown(e, rowIndex, colIndex)}
                            ref={isSelected ? cellInputRef : undefined}
                            style={{
                              fontWeight: style.bold ? 'bold' : 'normal',
                              fontStyle: style.italic ? 'italic' : 'normal',
                              textDecoration: style.underline ? 'underline' : 'none',
                              color: style.color || '#202124',
                              fontSize: (style.fontSize || 13) + 'px',
                              textAlign: style.align || 'left',
                              background: style.bg || 'white',
                            }}
                          />
                        ) : (
                          <div
                            className={`cell-display align-${style.align || 'left'} ${cellData.error ? 'error' : ''}`}
                            style={{
                              fontWeight: style.bold ? 'bold' : 'normal',
                              fontStyle: style.italic ? 'italic' : 'normal',
                              textDecoration: style.underline ? 'underline' : 'none',
                              color: cellData.error ? '#d93025' : (style.color || '#202124'),
                              fontSize: (style.fontSize || 13) + 'px',
                            }}
                          >
                            {displayValue}
                          </div>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="footer-hint">
          Click a cell to edit · Enter/Tab/Arrow keys to navigate · Click column header to sort · ▾ to filter · Ctrl+C/V to copy/paste · Formulas: =A1+B1 · =SUM(A1:A5) · =AVG(A1:A5) · =MAX(A1:A5) · =MIN(A1:A5)
        </p>
      </div>
    </div>
  )
}