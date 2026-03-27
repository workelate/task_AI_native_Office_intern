import { useState, useRef, useCallback, useMemo, useEffect } from 'react'
import './App.css'
import { createEngine } from './engine/core.js'

const TOTAL_ROWS = 50
const TOTAL_COLS = 50
const STORAGE_KEY = 'spreadsheet_v1'

export default function App() {
  const [engine] = useState(() => createEngine(TOTAL_ROWS, TOTAL_COLS))
  const [_version, setVersion] = useState(0)
  const [selectedCell, setSelectedCell] = useState(null)
  const [editingCell, setEditingCell] = useState(null)
  const [editValue, setEditValue] = useState('')
  const [cellStyles, setCellStyles] = useState({})
  const cellInputRef = useRef(null)

  // ────── Task 1: Sort & Filter state ──────
  // sortConfig: { col: number | null, direction: 'asc' | 'desc' | null }
  const [sortConfig, setSortConfig] = useState({ col: null, direction: null })
  // activeFilters: plain object { [col]: Set<string> }
  // When a col key is present, only rows whose display value is in that Set are shown
  const [activeFilters, setActiveFilters] = useState({})
  // openFilterCol: which column's filter dropdown is currently open (null = none)
  const [openFilterCol, setOpenFilterCol] = useState(null)
  // filterSearch: per-column search string inside the filter dropdown
  const [filterSearch, setFilterSearch] = useState('')

  const filterDropdownRef = useRef(null)

  const forceRerender = useCallback(() => setVersion(v => v + 1), [])

  // ────── Task 3 ──────
  const isRestoringRef = useRef(true)

  const extractCells = useCallback(() => {
    const cells = []

    for (let r = 0; r < engine.rows; r++) {
      for (let c = 0; c < engine.cols; c++) {
        const { raw } = engine.getCell(r, c)
        if (raw !== '') {
          cells.push({ r, c, raw })
        }
      }
    }

    return cells
  }, [engine])

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      if (!saved) {
        isRestoringRef.current = false
        return
      }

      const parsed = JSON.parse(saved)

      // Validate structure
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Invalid data')
      }

      const cells = Array.isArray(parsed.cells) ? parsed.cells : []
      const styles = typeof parsed.styles === 'object' && parsed.styles !== null ? parsed.styles : {}

      // Restore cells
      engine.beginBatch({ silent: true })

      cells.forEach((cell) => {
        if (
          cell &&
          typeof cell.r === 'number' &&
          typeof cell.c === 'number' &&
          typeof cell.raw === 'string'
        ) {
          engine.setCell(cell.r, cell.c, cell.raw)
        }
      })

      engine.endBatch()

      // Restore styles
      setCellStyles(styles || {})

      forceRerender()
    } catch (err) {
      console.error('Failed to restore spreadsheet:', err)
      localStorage.removeItem(STORAGE_KEY)
    } finally {
      isRestoringRef.current = false
    }
  }, [engine, forceRerender])

  useEffect(() => {
    if (isRestoringRef.current) return

    const timeout = setTimeout(() => {
      try {
        const data = {
          version: 1,
          cells: extractCells(),
          styles: cellStyles,
          rows: engine.rows,
          cols: engine.cols,
        }

        const serialized = JSON.stringify(data)

        // Basic size safety (~5MB limit)
        if (serialized.length > 4_500_000) {
          console.warn('Storage limit approaching, skipping save')
          return
        }

        localStorage.setItem(STORAGE_KEY, serialized)
      } catch (err) {
        console.error('Failed to save spreadsheet:', err)
      }
    }, 500)

    return () => clearTimeout(timeout)
  }, [
    cellStyles,
    engine,
    extractCells,
    _version, // IMPORTANT: triggers save when data changes
  ])

  // ----------------------------------------------------------

  // Task 2
  useEffect(() => {
    const handleCopy = (e) => {
      if (!selectedCell) return

      const { r, c } = selectedCell
      const cell = engine.getCell(r, c)

      const value =
        cell.error ??
        (cell.computed !== null && cell.computed !== ''
          ? String(cell.computed)
          : cell.raw)

      e.clipboardData.setData('text/plain', value)
      e.preventDefault()
    }

    document.addEventListener('copy', handleCopy)
    return () => document.removeEventListener('copy', handleCopy)
  }, [selectedCell, engine])

  useEffect(() => {
    const handlePaste = (e) => {
      if (!selectedCell) return

      const text = e.clipboardData.getData('text/plain')
      if (!text) return

      const rows = text
        .split('\n')
        .filter(r => r.length > 0)
        .map(r => r.split('\t'))

      const startRow = selectedCell.r
      const startCol = selectedCell.c

      engine.beginBatch()

      rows.forEach((cols, i) => {
        cols.forEach((value, j) => {
          const r = startRow + i
          const c = startCol + j

          if (r < engine.rows && c < engine.cols) {
            // update edit UI only for first cell
            if (
              i === 0 &&
              j === 0 &&
              editingCell &&
              editingCell.r === r &&
              editingCell.c === c
            ) {
              setEditValue(value)
            }

            engine.setCell(r, c, value)
          }
        })
      })

      engine.endBatch()

      forceRerender()
      e.preventDefault()
    }

    document.addEventListener('paste', handlePaste)
    return () => document.removeEventListener('paste', handlePaste)
  }, [selectedCell, editingCell, engine, forceRerender])

  // ────── Close filter dropdown when clicking outside ──────
  useEffect(() => {
    if (openFilterCol === null) return
    function handleClickOutside(e) {
      if (filterDropdownRef.current && !filterDropdownRef.current.contains(e.target)) {
        setOpenFilterCol(null)
        setFilterSearch('')
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [openFilterCol])

  // ────── Helper: get the display value for a cell (what the user sees) ──────
  const getCellDisplayValue = useCallback((row, col) => {
    const cellData = engine.getCell(row, col)
    if (cellData.error) return cellData.error
    if (cellData.computed !== null && cellData.computed !== '') return String(cellData.computed)
    return cellData.raw
  }, [engine])

  // ────── Task 1: Derived visibleRows ──────
  // This is pure view-layer: engine row indices are preserved so formulas are unaffected
  const visibleRows = useMemo(() => {
    let rows = Array.from({ length: engine.rows }, (_, i) => i)

    // 1. Apply filters: hide rows that don't match every active filter
    for (const [colStr, allowedSet] of Object.entries(activeFilters)) {
      if (!allowedSet || allowedSet.size === 0) continue
      const col = parseInt(colStr, 10)
      rows = rows.filter(rowIdx => {
        const val = getCellDisplayValue(rowIdx, col)
        return allowedSet.has(val)
      })
    }

    // 2. Apply sort on computed values
    if (sortConfig.col !== null && sortConfig.direction !== null) {
      const col = sortConfig.col
      const dir = sortConfig.direction
      rows = [...rows].sort((aIdx, bIdx) => {
        const aRaw = getCellDisplayValue(aIdx, col)
        const bRaw = getCellDisplayValue(bIdx, col)
        const aEmpty = aRaw === '' || aRaw === null || aRaw === undefined
        const bEmpty = bRaw === '' || bRaw === null || bRaw === undefined
        // Always push empty cells to the bottom regardless of sort direction
        if (aEmpty && bEmpty) return 0
        if (aEmpty) return 1
        if (bEmpty) return -1
        // Try numeric comparison first
        const aNum = parseFloat(aRaw)
        const bNum = parseFloat(bRaw)
        let cmp
        if (!isNaN(aNum) && !isNaN(bNum)) {
          cmp = aNum - bNum
        } else {
          cmp = String(aRaw).localeCompare(String(bRaw))
        }
        return dir === 'asc' ? cmp : -cmp
      })
    }

    return rows
  }, [engine.rows, sortConfig, activeFilters, getCellDisplayValue])

  // ────── Task 1: Cycle sort on column header click ──────
  const handleSortClick = useCallback((col) => {
    setSortConfig(prev => {
      if (prev.col !== col) return { col, direction: 'asc' }
      if (prev.direction === 'asc') return { col, direction: 'desc' }
      if (prev.direction === 'desc') return { col: null, direction: null }
      return { col, direction: 'asc' }
    })
  }, [])

  // ────── Task 1: Get unique display values for a column (for filter dropdown) ──────
  const getColumnUniqueValues = useCallback((col) => {
    const vals = new Set()
    for (let r = 0; r < engine.rows; r++) {
      vals.add(getCellDisplayValue(r, col))
    }
    // Sort: numbers first numerically, then strings alphabetically
    return [...vals].sort((a, b) => {
      const an = parseFloat(a), bn = parseFloat(b)
      if (!isNaN(an) && !isNaN(bn)) return an - bn
      return String(a).localeCompare(String(b))
    })
  }, [engine.rows, getCellDisplayValue])

  // ────── Task 1: Open/close filter dropdown ──────
  const handleFilterBtnClick = useCallback((e, col) => {
    e.stopPropagation()
    setOpenFilterCol(prev => {
      if (prev === col) {
        setFilterSearch('')
        return null
      }
      setFilterSearch('')
      return col
    })
  }, [])

  // ────── Task 1: Toggle a single value in a column's filter ──────
  const toggleFilterValue = useCallback((col, value) => {
    setActiveFilters(prev => {
      const allVals = getColumnUniqueValues(col)
      const current = prev[col] || new Set(allVals)
      const next = new Set(current)
      if (next.has(value)) {
        next.delete(value)
      } else {
        next.add(value)
      }
      // If everything is checked, remove the filter entirely (same as no filter)
      if (next.size === allVals.length) {
        const updated = { ...prev }
        delete updated[col]
        return updated
      }
      return { ...prev, [col]: next }
    })
  }, [getColumnUniqueValues])

  // ────── Task 1: Select all / deselect all in a column filter ──────
  const setFilterAll = useCallback((col, selectAll) => {
    if (selectAll) {
      setActiveFilters(prev => {
        const updated = { ...prev }
        delete updated[col]
        return updated
      })
    } else {
      setActiveFilters(prev => ({ ...prev, [col]: new Set() }))
    }
  }, [])

  // ────── Task 1: Clear all sort and filter state ──────
  const clearSortAndFilter = useCallback(() => {
    setSortConfig({ col: null, direction: null })
    setActiveFilters({})
    setOpenFilterCol(null)
    setFilterSearch('')
  }, [])

  // ────── Task 1: Check if any sort/filter is active ──────
  const hasSortOrFilter = sortConfig.col !== null || Object.keys(activeFilters).length > 0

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
      // Navigate to next visible row below
      const currentVisIdx = visibleRows.indexOf(row)
      const nextVisIdx = Math.min(currentVisIdx + 1, visibleRows.length - 1)
      startEditing(visibleRows[nextVisIdx], col)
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
      const currentVisIdx = visibleRows.indexOf(row)
      const nextVisIdx = Math.min(currentVisIdx + 1, visibleRows.length - 1)
      startEditing(visibleRows[nextVisIdx], col)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      commitEdit(row, col)
      const currentVisIdx = visibleRows.indexOf(row)
      const prevVisIdx = Math.max(currentVisIdx - 1, 0)
      startEditing(visibleRows[prevVisIdx], col)
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault()
      commitEdit(row, col)
      if (col > 0) {
        startEditing(row, col - 1)
      } else {
        const currentVisIdx = visibleRows.indexOf(row)
        if (currentVisIdx > 0) startEditing(visibleRows[currentVisIdx - 1], engine.cols - 1)
      }
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      commitEdit(row, col)
      startEditing(row, Math.min(col + 1, engine.cols - 1))
    }
  }, [engine, commitEdit, startEditing, visibleRows])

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
    clearSortAndFilter()
  }, [engine, forceRerender, clearSortAndFilter])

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
    <div className="app-wrapper">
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

          {/* Task 1: Clear sort/filter button — only shown when active */}
          {hasSortOrFilter && (
            <div className="toolbar-group">
              <button className="toolbar-btn filter-clear-btn" onClick={clearSortAndFilter} title="Clear all sorting and filters">
                ✕ Sort/Filter
              </button>
            </div>
          )}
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
                  const isSortedAsc = sortConfig.col === colIndex && sortConfig.direction === 'asc'
                  const isSortedDesc = sortConfig.col === colIndex && sortConfig.direction === 'desc'
                  const isFiltered = !!activeFilters[colIndex]
                  const isFilterOpen = openFilterCol === colIndex

                  return (
                    <th
                      key={colIndex}
                      className={`col-header ${isSortedAsc || isSortedDesc ? 'col-header--sorted' : ''} ${isFiltered ? 'col-header--filtered' : ''}`}
                    >
                      <div className="col-header-inner">
                        {/* Sort trigger: clicking the label cycles sort */}
                        <span
                          className="col-header-label"
                          onClick={() => handleSortClick(colIndex)}
                          title="Click to sort"
                        >
                          {getColumnLabel(colIndex)}
                          <span className="sort-indicator">
                            {isSortedAsc ? ' ▲' : isSortedDesc ? ' ▼' : ' ⇅'}
                          </span>
                        </span>

                        {/* Filter trigger button */}
                        <button
                          className={`filter-btn ${isFiltered ? 'filter-btn--active' : ''} ${isFilterOpen ? 'filter-btn--open' : ''}`}
                          onClick={(e) => handleFilterBtnClick(e, colIndex)}
                          title="Filter"
                        >
                          {isFiltered ? '🔽' : '▾'}
                        </button>
                      </div>

                      {/* Filter dropdown — rendered inside the th for positioning */}
                      {isFilterOpen && (
                        <FilterDropdown
                          col={colIndex}
                          uniqueValues={getColumnUniqueValues(colIndex)}
                          activeFilter={activeFilters[colIndex]}
                          filterSearch={filterSearch}
                          onSearchChange={setFilterSearch}
                          onToggleValue={toggleFilterValue}
                          onSetAll={setFilterAll}
                          ref={filterDropdownRef}
                        />
                      )}
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((rowIndex) => (
                <tr key={rowIndex}>
                  <td className="row-header">{rowIndex + 1}</td>
                  {Array.from({ length: engine.cols }, (_, colIndex) => {
                    const isSelected = selectedCell?.r === rowIndex && selectedCell?.c === colIndex
                    const isEditing = editingCell?.r === rowIndex && editingCell?.c === colIndex
                    const cellData = engine.getCell(rowIndex, colIndex)
                    const style = cellStyles[`${rowIndex},${colIndex}`] || {}
                    const displayValue = cellData.error
                      ? cellData.error
                      : (cellData.computed !== null && cellData.computed !== '' ? String(cellData.computed) : cellData.raw)

                    return (
                      <td
                        key={colIndex}
                        className={`cell ${isSelected ? 'selected' : ''}`}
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
          Click column letter to sort (▲ asc → ▼ desc → ⇅ off) · Click ▾ for filter · Formulas: =SUM(A1:A5) · =AVG(A1:A5) · =MAX · =MIN
        </p>
      </div>
    </div>
  )
}

// ────── FilterDropdown component ──────
import { forwardRef } from 'react'

const FilterDropdown = forwardRef(function FilterDropdown(
  { col, uniqueValues, activeFilter, filterSearch, onSearchChange, onToggleValue, onSetAll },
  ref
) {

  const isChecked = (val) => !activeFilter || activeFilter.has(val)

  const displayedValues = filterSearch.trim()
    ? uniqueValues.filter(v => String(v).toLowerCase().includes(filterSearch.toLowerCase()))
    : uniqueValues

  return (
    <div className="filter-dropdown" ref={ref} onMouseDown={(e) => e.stopPropagation()}>
      {/* Search box */}
      <div className="filter-dropdown-search">
        <input
          type="text"
          className="filter-search-input"
          placeholder="Search..."
          value={filterSearch}
          onChange={(e) => onSearchChange(e.target.value)}
          autoFocus
        />
      </div>

      {/* Select all / Deselect all */}
      <div className="filter-dropdown-actions">
        <button className="filter-action-btn" onClick={() => onSetAll(col, true)}>All</button>
        <button className="filter-action-btn" onClick={() => onSetAll(col, false)}>None</button>
      </div>

      {/* Value list */}
      <div className="filter-dropdown-list">
        {displayedValues.length === 0 ? (
          <div className="filter-no-results">No values</div>
        ) : (
          displayedValues.map((val) => (
            <label key={val} className="filter-option">
              <input
                type="checkbox"
                checked={isChecked(val)}
                onChange={() => onToggleValue(col, val)}
              />
              <span className="filter-option-label">{val === '' ? '(empty)' : String(val)}</span>
            </label>
          ))
        )}
      </div>
    </div>
  )
})