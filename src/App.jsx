import { useState, useRef, useCallback, useMemo, useEffect } from 'react'
import './App.css'
import { createEngine } from './engine/core.js'
import { useColumnSortFilter } from './hooks/useColumnSortFunction.js'
import { useClipboard } from './hooks/useClipBoard.js'
import { useLocalStorage } from './hooks/useLocalStorage.js'

const TOTAL_ROWS = 10000
const TOTAL_COLS = 100

// toast types: 'sort' | 'filter' | 'info' | 'success' | 'error' | 'copy' | 'paste'
let _toastId = 0

const TOAST_META = {
  sort:    { icon: '⇅', accent: '#6366f1', soft: '#eef2ff' },
  filter:  { icon: '⊟', accent: '#0891b2', soft: '#ecfeff' },
  info:    { icon: 'ℹ', accent: '#6b7280', soft: '#f3f4f6' },
  success: { icon: '✓', accent: '#059669', soft: '#ecfdf5' },
  error:   { icon: '!', accent: '#dc2626', soft: '#fef2f2' },
  copy:    { icon: '⎘', accent: '#7c3aed', soft: '#f5f3ff' },
  paste:   { icon: '⎗', accent: '#0d9488', soft: '#f0fdfa' },
}

function useToast() {
  const [toasts, setToasts] = useState([])
  const timers = useRef({})

  const dismiss = useCallback((id) => {
    setToasts(prev => prev.map(t => t.id === id ? { ...t, leaving: true } : t))
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 320)
  }, [])

  const toast = useCallback((message, type = 'info', duration = 2800) => {
    const id = ++_toastId
    setToasts(prev => {
      const capped = prev.length >= 4 ? prev.slice(1) : prev
      return [...capped, { id, message, type, leaving: false }]
    })
    if (timers.current[id]) clearTimeout(timers.current[id])
    timers.current[id] = setTimeout(() => { dismiss(id); delete timers.current[id] }, duration)
  }, [dismiss])

  return { toasts, toast, dismiss }
}

function ToastContainer({ toasts, dismiss }) {
  return (
    <div style={{
      position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)',
      zIndex: 9999, display: 'flex', flexDirection: 'column',
      alignItems: 'center', gap: 8, pointerEvents: 'none',
    }}>
      {toasts.map(t => {
        const m = TOAST_META[t.type] || TOAST_META.info
        return (
          <div
            key={t.id}
            onClick={() => dismiss(t.id)}
            style={{
              display: 'flex', alignItems: 'center', gap: 10,
              background: '#fff',
              border: `1px solid ${m.accent}25`,
              borderTop: `3px solid ${m.accent}`,
              borderRadius: 10,
              padding: '10px 16px',
              minWidth: 260, maxWidth: 380,
              boxShadow: '0 4px 24px rgba(0,0,0,0.13)',
              pointerEvents: 'all', cursor: 'pointer',
              animation: t.leaving
                ? 'toastOut 0.3s ease forwards'
                : 'toastIn 0.3s cubic-bezier(0.34,1.56,0.64,1) forwards',
              userSelect: 'none',
            }}
          >
            <span style={{
              width: 24, height: 24, borderRadius: '50%',
              background: m.soft, color: m.accent,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 12, fontWeight: 800, flexShrink: 0,
            }}>
              {m.icon}
            </span>
            <span style={{ fontSize: 12.5, color: '#374151', flex: 1, lineHeight: 1.4 }}>
              {t.message}
            </span>
            <span style={{ color: '#d1d5db', fontSize: 14, flexShrink: 0 }}>×</span>
          </div>
        )
      })}
    </div>
  )
}

// tooltip shown on column header hover
function HeaderHoverCard({ colLabel, sortDir, hiddenCount }) {
  return (
    <div style={{
      position: 'absolute', top: 'calc(100% + 6px)', left: '50%',
      transform: 'translateX(-50%)', zIndex: 300,
      background: '#1e293b', color: '#e2e8f0',
      borderRadius: 10, padding: '10px 13px', width: 178,
      boxShadow: '0 8px 28px rgba(0,0,0,0.28)',
      fontSize: 11.5, lineHeight: 1.65, pointerEvents: 'none',
      animation: 'tooltipIn 0.14s ease',
    }}>
      <div style={{
        position: 'absolute', top: -5, left: '50%', transform: 'translateX(-50%)',
        width: 0, height: 0,
        borderLeft: '5px solid transparent', borderRight: '5px solid transparent',
        borderBottom: '5px solid #1e293b',
      }} />
      <div style={{ fontWeight: 700, color: '#f1f5f9', marginBottom: 6, fontSize: 12 }}>
        Column {colLabel}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        <Row label="CLICK" value={
          sortDir === 'asc' ? '↓ Sort descending'
          : sortDir === 'desc' ? '✕ Clear sort'
          : '↑ Sort ascending'
        } />
        <Row label="▾ BTN" value="Open filter menu" />
        {sortDir && (
          <div style={{ marginTop: 5, paddingTop: 5, borderTop: '1px solid #334155', color: '#818cf8' }}>
            Sorted {sortDir === 'asc' ? 'A → Z ↑' : 'Z → A ↓'}
          </div>
        )}
        {hiddenCount > 0 && (
          <div style={{ color: '#38bdf8' }}>
            ⊟ {hiddenCount} value{hiddenCount > 1 ? 's' : ''} hidden
          </div>
        )}
      </div>
    </div>
  )
}

function Row({ label, value }) {
  return (
    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
      <span style={{
        color: '#64748b', fontSize: 9.5, fontWeight: 700,
        background: '#0f172a', borderRadius: 3, padding: '1px 4px',
        letterSpacing: '0.04em', flexShrink: 0,
      }}>{label}</span>
      <span style={{ color: '#cbd5e1' }}>{value}</span>
    </div>
  )
}

function FilterDropdown({
  colIndex, colLabel, dropdownRef,
  filterValues, filterState,
  isValueVisible, hasActiveFilter,
  onToggleValue, onToggleAll,
  onClear, onApply,
}) {
  const [search, setSearch] = useState('')
  const inputRef = useRef(null)

  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 50) }, [])

  const hiddenSet   = filterState.get(colIndex)
  const hiddenCount = hiddenSet?.size || 0
  const allVisible  = hiddenCount === 0
  const someHidden  = hiddenCount > 0 && hiddenCount < filterValues.length

  const displayed = search.trim()
    ? filterValues.filter(v => v.label.toLowerCase().includes(search.toLowerCase()))
    : filterValues

  return (
    <div
      ref={dropdownRef}
      onClick={e => e.stopPropagation()}
      style={{
        position: 'absolute', top: 'calc(100% + 3px)', left: 0, zIndex: 200,
        background: '#fff', border: '1px solid #e2e8f0', borderRadius: 12,
        boxShadow: '0 10px 36px rgba(0,0,0,0.15), 0 2px 8px rgba(0,0,0,0.07)',
        width: 218, display: 'flex', flexDirection: 'column',
        overflow: 'hidden', animation: 'dropdownOpen 0.18s cubic-bezier(0.34,1.4,0.64,1)',
        fontSize: 12.5,
      }}
    >
      <div style={{
        padding: '10px 12px 8px',
        background: 'linear-gradient(135deg, #f8faff 0%, #eef2ff 100%)',
        borderBottom: '1px solid #e8ecf4',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{
            width: 18, height: 18, borderRadius: 4, background: '#6366f1',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 9, color: 'white', fontWeight: 700,
          }}>▼</span>
          <span style={{ fontWeight: 700, color: '#1e293b', fontSize: 12 }}>
            Filter: {colLabel}
          </span>
        </div>
        {hasActiveFilter && (
          <button onClick={onClear} style={{
            background: '#fef2f2', border: '1px solid #fecaca',
            borderRadius: 4, color: '#dc2626', fontSize: 10,
            fontWeight: 600, padding: '2px 7px', cursor: 'pointer', fontFamily: 'inherit',
          }}>
            Clear
          </button>
        )}
      </div>

      <div style={{ padding: '8px 10px', borderBottom: '1px solid #f1f5f9' }}>
        <div style={{ position: 'relative' }}>
          <span style={{
            position: 'absolute', left: 8, top: '50%',
            transform: 'translateY(-50%)', color: '#9ca3af', fontSize: 11, pointerEvents: 'none',
          }}>🔍</span>
          <input
            ref={inputRef}
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search values…"
            style={{
              width: '100%', padding: '5px 8px 5px 24px',
              border: '1px solid #e2e8f0', borderRadius: 6,
              fontSize: 11.5, outline: 'none', boxSizing: 'border-box',
              background: '#f8fafc', color: '#374151', fontFamily: 'inherit',
              transition: 'border-color 0.15s',
            }}
            onFocus={e => e.target.style.borderColor = '#6366f1'}
            onBlur={e => e.target.style.borderColor = '#e2e8f0'}
          />
        </div>
      </div>

      {!search && (
        <div
          onClick={onToggleAll}
          style={{
            padding: '7px 12px', borderBottom: '1px solid #f1f5f9',
            display: 'flex', alignItems: 'center', gap: 8,
            cursor: 'pointer',
            background: allVisible ? '#f0fdf4' : '#fffbeb',
          }}
          onMouseEnter={e => e.currentTarget.style.background = allVisible ? '#dcfce7' : '#fef3c7'}
          onMouseLeave={e => e.currentTarget.style.background = allVisible ? '#f0fdf4' : '#fffbeb'}
        >
          <div style={{
            width: 14, height: 14, borderRadius: 3, flexShrink: 0,
            border: `2px solid ${allVisible ? '#10b981' : someHidden ? '#f59e0b' : '#d1d5db'}`,
            background: allVisible ? '#10b981' : 'white',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            {allVisible && <span style={{ color: 'white', fontSize: 9, lineHeight: 1 }}>✓</span>}
            {someHidden && <span style={{ color: '#f59e0b', fontSize: 10, lineHeight: 1, fontWeight: 800 }}>–</span>}
          </div>
          <span style={{ fontWeight: 600, fontSize: 11.5, color: allVisible ? '#065f46' : '#92400e' }}>
            {allVisible ? 'All selected' : `${hiddenCount} hidden`}
          </span>
          <span style={{ marginLeft: 'auto', fontSize: 10.5, color: '#9ca3af' }}>
            {filterValues.length - hiddenCount}/{filterValues.length}
          </span>
        </div>
      )}

      <div style={{ overflowY: 'auto', maxHeight: 200, flex: 1 }}>
        {displayed.length === 0 ? (
          <div style={{ padding: 16, textAlign: 'center', color: '#9ca3af', fontSize: 11 }}>
            No values match
          </div>
        ) : displayed.map(({ label, count }) => {
          const visible = isValueVisible(colIndex, label)
          const isBlank = label === '(Blanks)'
          return (
            <div
              key={label}
              onClick={() => onToggleValue(label)}
              style={{
                padding: '6px 12px', display: 'flex', alignItems: 'center', gap: 8,
                cursor: 'pointer', background: visible ? 'transparent' : '#fafafa',
              }}
              onMouseEnter={e => e.currentTarget.style.background = '#f8fafc'}
              onMouseLeave={e => e.currentTarget.style.background = visible ? 'transparent' : '#fafafa'}
            >
              <div style={{
                width: 14, height: 14, borderRadius: 3, flexShrink: 0,
                border: `2px solid ${visible ? '#6366f1' : '#d1d5db'}`,
                background: visible ? '#6366f1' : 'white',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                {visible && <span style={{ color: 'white', fontSize: 9, lineHeight: 1 }}>✓</span>}
              </div>
              <span style={{
                flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                color: isBlank ? '#9ca3af' : visible ? '#374151' : '#9ca3af',
                fontStyle: isBlank ? 'italic' : 'normal',
                textDecoration: visible ? 'none' : 'line-through',
                fontSize: 12,
              }}>
                {label}
              </span>
              <span style={{
                fontSize: 10, color: '#9ca3af', flexShrink: 0,
                background: '#f3f4f6', borderRadius: 10, padding: '1px 5px',
              }}>
                {count}
              </span>
            </div>
          )
        })}
      </div>

      <div style={{
        padding: '8px 10px', borderTop: '1px solid #e8ecf4',
        background: '#f8fafc', display: 'flex', gap: 6,
      }}>
        <button
          onClick={onApply}
          style={{
            flex: 1, padding: '6px 0', background: '#6366f1', color: 'white',
            border: 'none', borderRadius: 6, cursor: 'pointer',
            fontSize: 12, fontWeight: 600, fontFamily: 'inherit',
          }}
          onMouseEnter={e => e.currentTarget.style.background = '#4f46e5'}
          onMouseLeave={e => e.currentTarget.style.background = '#6366f1'}
        >
          Apply
        </button>
        {hasActiveFilter && (
          <button
            onClick={() => { onClear(); onApply() }}
            style={{
              padding: '6px 10px', background: 'white', color: '#6b7280',
              border: '1px solid #e2e8f0', borderRadius: 6, cursor: 'pointer',
              fontSize: 12, fontFamily: 'inherit',
            }}
            onMouseEnter={e => e.currentTarget.style.background = '#f9fafb'}
            onMouseLeave={e => e.currentTarget.style.background = 'white'}
          >
            Reset
          </button>
        )}
      </div>
    </div>
  )
}

// shown below toolbar when a range is copied
function CopyStatusBar({ copiedRange, getColumnLabel, onClear }) {
  if (!copiedRange) return null
  const { startR, startC, endR, endC } = copiedRange
  const rows = endR - startR + 1
  const cols = endC - startC + 1
  const label = rows === 1 && cols === 1
    ? `${getColumnLabel(startC)}${startR + 1}`
    : `${getColumnLabel(startC)}${startR + 1}:${getColumnLabel(endC)}${endR + 1}`

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, padding: '4px 16px',
      background: 'linear-gradient(90deg, #f5f3ff 0%, #faf5ff 100%)',
      borderBottom: '1px solid #e9d5ff', fontSize: 12,
      animation: 'slideDown 0.2s ease',
    }}>
      <span style={{ fontSize: 13 }}>⎘</span>
      <span style={{ color: '#6d28d9', fontWeight: 600, fontSize: 11.5 }}>Copied:</span>
      <span style={{
        background: '#ede9fe', color: '#4c1d95', borderRadius: 20,
        padding: '1px 10px', fontWeight: 700, fontSize: 11.5,
        fontFamily: 'Courier New, monospace',
      }}>
        {label}
      </span>
      <span style={{ color: '#7c3aed', fontSize: 11.5 }}>
        {rows === 1 && cols === 1 ? '1 cell' : `${rows}×${cols} cells`}
      </span>
      <span style={{ color: '#a78bfa', fontSize: 11, fontStyle: 'italic' }}>
        · Ctrl+V to paste · Esc to cancel
      </span>
      <button
        onClick={onClear}
        style={{
          marginLeft: 'auto', background: 'none', border: '1px solid #ddd6fe',
          borderRadius: 20, color: '#7c3aed', padding: '2px 10px',
          fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
        }}
        onMouseEnter={e => { e.currentTarget.style.background = '#7c3aed'; e.currentTarget.style.color = 'white' }}
        onMouseLeave={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = '#7c3aed' }}
      >
        ✕ Cancel
      </button>
    </div>
  )
}

// shown below toolbar when sort or filter is active
function SortFilterStatusBar({ sortState, hasAnyFilter, hiddenRowCount, getColumnLabel, filterState, engine, onClear }) {
  if (sortState.col === null && !hasAnyFilter) return null

  const activeFilterCols = [...Array(engine.cols).keys()].filter(c => {
    const h = filterState.get(c)
    return h && h.size > 0
  })

  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
      padding: '5px 16px',
      background: 'linear-gradient(90deg, #eef2ff 0%, #f0fdfa 100%)',
      borderBottom: '1px solid #e0e7ff',
      fontSize: 12, color: '#374151', animation: 'slideDown 0.2s ease',
    }}>
      <span style={{ color: '#6366f1', fontWeight: 700, fontSize: 13, flexShrink: 0 }}>⊞</span>

      {sortState.col !== null && (
        <span style={{
          background: '#e0e7ff', color: '#3730a3', borderRadius: 20,
          padding: '2px 10px', fontWeight: 600, fontSize: 11.5,
          display: 'inline-flex', alignItems: 'center', gap: 4,
        }}>
          {sortState.dir === 'asc' ? '↑' : '↓'} Sorted: {getColumnLabel(sortState.col)}
        </span>
      )}

      {activeFilterCols.map(c => (
        <span key={c} style={{
          background: '#cffafe', color: '#0e7490', borderRadius: 20,
          padding: '2px 10px', fontWeight: 600, fontSize: 11.5,
          display: 'inline-flex', alignItems: 'center', gap: 4,
        }}>
          ⊟ Filter: {getColumnLabel(c)}
        </span>
      ))}

      {hiddenRowCount > 0 && (
        <span style={{ color: '#6b7280', fontSize: 11.5, fontStyle: 'italic' }}>
          ({hiddenRowCount} row{hiddenRowCount !== 1 ? 's' : ''} hidden)
        </span>
      )}

      <button
        onClick={onClear}
        style={{
          marginLeft: 'auto', background: 'none', border: '1px solid #c7d2fe',
          borderRadius: 20, color: '#6366f1', padding: '2px 12px',
          fontSize: 11, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit',
        }}
        onMouseEnter={e => { e.currentTarget.style.background = '#6366f1'; e.currentTarget.style.color = 'white' }}
        onMouseLeave={e => { e.currentTarget.style.background = 'none'; e.currentTarget.style.color = '#6366f1' }}
      >
        ✕ Clear all
      </button>
    </div>
  )
}

export default function App() {
  const [engine] = useState(() => createEngine(TOTAL_ROWS, TOTAL_COLS))
  const [version, setVersion] = useState(0)
  const [selectedCell, setSelectedCell] = useState(null)
  const [selectionAnchor, setSelectionAnchor] = useState(null)
  const [selectionActive, setSelectionActive] = useState(null)
  const [isDragging, setIsDragging] = useState(false)
  const [editingCell, setEditingCell] = useState(null)
  const [editValue, setEditValue] = useState('')
  const [cellStyles, setCellStyles] = useState({})
  const [hoveredCol, setHoveredCol] = useState(null)
  const cellInputRef = useRef(null)

  const forceRerender = useCallback(() => setVersion(v => v + 1), [])

  // virtual scroll — 24px rows, only render what's visible + 20 row overscan
  const ROW_HEIGHT    = 24
  const OVERSCAN      = 20
  const gridScrollRef = useRef(null)
  const [scrollTop, setScrollTop]           = useState(0)
  const [viewportHeight, setViewportHeight] = useState(600)

  useEffect(() => {
    const el = gridScrollRef.current
    if (!el) return
    const onScroll = () => setScrollTop(el.scrollTop)
    const onResize = () => setViewportHeight(el.clientHeight)
    onResize()
    el.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onResize)
    return () => {
      el.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  // collapses to single-cell range when nothing is dragged
  const selectionRange = selectionAnchor && selectionActive ? {
    startR: Math.min(selectionAnchor.r, selectionActive.r),
    startC: Math.min(selectionAnchor.c, selectionActive.c),
    endR:   Math.max(selectionAnchor.r, selectionActive.r),
    endC:   Math.max(selectionAnchor.c, selectionActive.c),
  } : selectedCell ? {
    startR: selectedCell.r, startC: selectedCell.c,
    endR:   selectedCell.r, endC:   selectedCell.c,
  } : null

  const isInSelection = (row, col) => {
    if (!selectionRange) return false
    return row >= selectionRange.startR && row <= selectionRange.endR &&
           col >= selectionRange.startC && col <= selectionRange.endC
  }

  const { toasts, toast, dismiss } = useToast()

  const {
    displayOrder, isRowVisible, hiddenRowCount,
    sortState, handleHeaderSortClick, getSortIcon,
    filterState, activeFilterCol, setActiveFilterCol, dropdownRef,
    getFilterValues, toggleFilterValue, toggleSelectAll,
    clearFilter, applyAndCloseFilter,
    hasActiveFilter, isValueVisible, hasAnyFilter,
    clearAll: clearSortFilter,
  } = useColumnSortFilter(engine, version, toast)

  const { saveStatus, clearSavedState } = useLocalStorage({
    engine, version, cellStyles, setCellStyles, forceRerender, onToast: toast,
  })

  const getColumnLabel = useCallback((col) => {
    let label = '', num = col + 1
    while (num > 0) { num--; label = String.fromCharCode(65 + (num % 26)) + label; num = Math.floor(num / 26) }
    return label
  }, [])

  const getCellStyle = useCallback((row, col) => {
    return cellStyles[`${row},${col}`] || {
      bold: false, italic: false, underline: false,
      bg: 'white', color: '#202124', align: 'left', fontSize: 13,
    }
  }, [cellStyles])

  const updateCellStyle = useCallback((row, col, updates) => {
    setCellStyles(prev => ({ ...prev, [`${row},${col}`]: { ...getCellStyle(row, col), ...updates } }))
  }, [getCellStyle])

  const startEditing = useCallback((row, col) => {
    setSelectedCell({ r: row, c: col })
    setEditingCell({ r: row, c: col })
    setEditValue(engine.getCell(row, col).raw)
    setTimeout(() => cellInputRef.current?.focus(), 0)
  }, [engine])

  const commitEdit = useCallback((row, col) => {
    const cur = engine.getCell(row, col)
    if (cur.raw !== editValue) { engine.setCell(row, col, editValue); forceRerender() }
    setEditingCell(null)
  }, [engine, editValue, forceRerender])

  const {
    copiedRange, isCopiedCell, handleCopy,
    clearCopySelection, syncSelectedCell,
  } = useClipboard({
    engine, selectedCell, selectionRange,
    editingCell, commitEdit, forceRerender, onToast: toast,
  })

  const handleCellMouseDown = useCallback((e, row, col) => {
    e.preventDefault()
    setActiveFilterCol(null)
    // sync ref immediately so paste lands in the right cell before React re-renders
    syncSelectedCell({ r: row, c: col })

    if (e.shiftKey && selectionAnchor) {
      if (editingCell) commitEdit(editingCell.r, editingCell.c)
      setSelectionActive({ r: row, c: col })
      setSelectedCell({ r: row, c: col })
      return
    }

    if (editingCell && (editingCell.r !== row || editingCell.c !== col)) {
      commitEdit(editingCell.r, editingCell.c)
    }

    setSelectionAnchor({ r: row, c: col })
    setSelectionActive({ r: row, c: col })
    setIsDragging(true)
    startEditing(row, col)
  }, [editingCell, commitEdit, selectionAnchor, startEditing, setActiveFilterCol, syncSelectedCell])

  const handleCellMouseEnter = useCallback((e, row, col) => {
    if (!isDragging) return
    setSelectionActive({ r: row, c: col })
    setSelectedCell({ r: row, c: col })
  }, [isDragging])

  useEffect(() => {
    const onMouseUp = () => setIsDragging(false)
    document.addEventListener('mouseup', onMouseUp)
    return () => document.removeEventListener('mouseup', onMouseUp)
  }, [])

  const handleKeyDown = useCallback((e, row, col) => {
    const ctrl = e.ctrlKey || e.metaKey
    if (ctrl && e.key === 'c') { e.preventDefault(); handleCopy(); return }
    if (ctrl && e.key === 'v') { return } // paste handled by native event in useClipboard

    if (e.shiftKey && ['ArrowDown','ArrowUp','ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault()
      const anchor = selectionAnchor || { r: row, c: col }
      const active = selectionActive || { r: row, c: col }
      let { r: ar, c: ac } = active
      if (e.key === 'ArrowDown')  ar = Math.min(ar + 1, engine.rows - 1)
      if (e.key === 'ArrowUp')    ar = Math.max(ar - 1, 0)
      if (e.key === 'ArrowRight') ac = Math.min(ac + 1, engine.cols - 1)
      if (e.key === 'ArrowLeft')  ac = Math.max(ac - 1, 0)
      setSelectionAnchor(anchor)
      setSelectionActive({ r: ar, c: ac })
      setSelectedCell({ r: ar, c: ac })
      return
    }

    const actions = {
      Enter:      () => { commitEdit(row, col); setSelectionAnchor(null); setSelectionActive(null); startEditing(Math.min(row + 1, engine.rows - 1), col) },
      Tab:        () => { commitEdit(row, col); setSelectionAnchor(null); setSelectionActive(null); startEditing(row, Math.min(col + 1, engine.cols - 1)) },
      Escape:     () => { setEditValue(engine.getCell(row, col).raw); setEditingCell(null); clearCopySelection(); setSelectionAnchor(null); setSelectionActive(null) },
      ArrowDown:  () => { commitEdit(row, col); setSelectionAnchor(null); setSelectionActive(null); startEditing(Math.min(row + 1, engine.rows - 1), col) },
      ArrowUp:    () => { commitEdit(row, col); setSelectionAnchor(null); setSelectionActive(null); startEditing(Math.max(row - 1, 0), col) },
      ArrowLeft:  () => { commitEdit(row, col); setSelectionAnchor(null); setSelectionActive(null); col > 0 ? startEditing(row, col - 1) : row > 0 && startEditing(row - 1, engine.cols - 1) },
      ArrowRight: () => { commitEdit(row, col); setSelectionAnchor(null); setSelectionActive(null); startEditing(row, Math.min(col + 1, engine.cols - 1)) },
    }
    if (actions[e.key]) { e.preventDefault(); actions[e.key]() }
  }, [engine, commitEdit, startEditing, handleCopy, clearCopySelection,
      selectionAnchor, selectionActive, setSelectionAnchor, setSelectionActive])

  const handleFormulaBarKeyDown = useCallback((e) => { if (editingCell) handleKeyDown(e, editingCell.r, editingCell.c) }, [editingCell, handleKeyDown])
  const handleFormulaBarFocus   = useCallback(() => {
    if (selectedCell && !editingCell) { setEditingCell(selectedCell); setEditValue(engine.getCell(selectedCell.r, selectedCell.c).raw) }
  }, [selectedCell, editingCell, engine])
  const handleFormulaBarChange  = useCallback((v) => { if (!editingCell && selectedCell) setEditingCell(selectedCell); setEditValue(v) }, [editingCell, selectedCell])

  const handleUndo = useCallback(() => { if (engine.undo()) forceRerender() }, [engine, forceRerender])
  const handleRedo = useCallback(() => { if (engine.redo()) forceRerender() }, [engine, forceRerender])

  const toggleBold      = useCallback(() => { if (!selectedCell) return; const s = getCellStyle(selectedCell.r, selectedCell.c); updateCellStyle(selectedCell.r, selectedCell.c, { bold: !s.bold }) }, [selectedCell, getCellStyle, updateCellStyle])
  const toggleItalic    = useCallback(() => { if (!selectedCell) return; const s = getCellStyle(selectedCell.r, selectedCell.c); updateCellStyle(selectedCell.r, selectedCell.c, { italic: !s.italic }) }, [selectedCell, getCellStyle, updateCellStyle])
  const toggleUnderline = useCallback(() => { if (!selectedCell) return; const s = getCellStyle(selectedCell.r, selectedCell.c); updateCellStyle(selectedCell.r, selectedCell.c, { underline: !s.underline }) }, [selectedCell, getCellStyle, updateCellStyle])

  const clearSelectedCell = useCallback(() => {
    if (!selectedCell) return
    engine.setCell(selectedCell.r, selectedCell.c, '')
    forceRerender()
    setCellStyles(prev => { const n = { ...prev }; delete n[`${selectedCell.r},${selectedCell.c}`]; return n })
    setEditValue('')
  }, [selectedCell, engine, forceRerender])

  const clearAllCells = useCallback(() => {
    setSelectedCell(null); setEditingCell(null); setEditValue(''); clearSortFilter()
    clearSavedState()
  }, [setSelectedCell, setEditingCell, setEditValue, clearSortFilter, clearSavedState])

  const insertRow    = useCallback(() => { if (!selectedCell) return; engine.insertRow(selectedCell.r);    forceRerender(); setSelectedCell({ r: selectedCell.r + 1, c: selectedCell.c }) }, [selectedCell, engine, forceRerender])
  const deleteRow    = useCallback(() => { if (!selectedCell) return; engine.deleteRow(selectedCell.r);    forceRerender(); if (selectedCell.r >= engine.rows) setSelectedCell({ r: engine.rows - 1, c: selectedCell.c }) }, [selectedCell, engine, forceRerender])
  const insertColumn = useCallback(() => { if (!selectedCell) return; engine.insertColumn(selectedCell.c); forceRerender(); setSelectedCell({ r: selectedCell.r, c: selectedCell.c + 1 }) }, [selectedCell, engine, forceRerender])
  const deleteColumn = useCallback(() => { if (!selectedCell) return; engine.deleteColumn(selectedCell.c); forceRerender(); if (selectedCell.c >= engine.cols) setSelectedCell({ r: selectedCell.r, c: engine.cols - 1 }) }, [selectedCell, engine, forceRerender])

  const selectedCellStyle = useMemo(() => selectedCell ? getCellStyle(selectedCell.r, selectedCell.c) : null, [selectedCell, getCellStyle])

  const selectedCellLabel = (() => {
    if (!selectedCell) return 'No cell'
    const base = `${getColumnLabel(selectedCell.c)}${selectedCell.r + 1}`
    if (selectionRange &&
        (selectionRange.startR !== selectionRange.endR || selectionRange.startC !== selectionRange.endC)) {
      const rangeStr = `${getColumnLabel(selectionRange.startC)}${selectionRange.startR + 1}:${getColumnLabel(selectionRange.endC)}${selectionRange.endR + 1}`
      const count = (selectionRange.endR - selectionRange.startR + 1) * (selectionRange.endC - selectionRange.startC + 1)
      return `${rangeStr} (${count})`
    }
    return base
  })()

  const formulaBarValue = editingCell ? editValue : (selectedCell ? engine.getCell(selectedCell.r, selectedCell.c).raw : '')

  return (
    <div className="app-wrapper">

      <style>{`
        @keyframes toastIn    { from { opacity:0; transform:translateY(-16px) scale(0.95) } to { opacity:1; transform:translateY(0) scale(1) } }
        @keyframes toastOut   { from { opacity:1; transform:translateY(0) scale(1) } to { opacity:0; transform:translateY(-12px) scale(0.95) } }
        @keyframes dropdownOpen { from { opacity:0; transform:translateY(-8px) scale(0.97) } to { opacity:1; transform:translateY(0) scale(1) } }
        @keyframes tooltipIn  { from { opacity:0; transform:translateX(-50%) translateY(-5px) } to { opacity:1; transform:translateX(-50%) translateY(0) } }
        @keyframes slideDown  { from { opacity:0; max-height:0 } to { opacity:1; max-height:48px } }
        .cell-copied {
          outline: 2px dashed #7c3aed !important;
          outline-offset: -2px;
          background-image: repeating-linear-gradient(90deg, #7c3aed 0, #7c3aed 6px, transparent 6px, transparent 12px),
            repeating-linear-gradient(180deg, #7c3aed 0, #7c3aed 6px, transparent 6px, transparent 12px),
            repeating-linear-gradient(90deg, #7c3aed 0, #7c3aed 6px, transparent 6px, transparent 12px),
            repeating-linear-gradient(180deg, #7c3aed 0, #7c3aed 6px, transparent 6px, transparent 12px) !important;
          background-size: 12px 2px, 2px 12px, 12px 2px, 2px 12px !important;
          background-position: 0 0, 100% 0, 0 100%, 0 0 !important;
          background-repeat: repeat-x, repeat-y, repeat-x, repeat-y !important;
          animation: marchingAntsBorder 0.5s linear infinite !important;
        }
        .grid-table td.cell { cursor: cell; }
        .grid-table td.cell * { user-select: none; }
        @keyframes marchingAntsBorder {
          0%   { background-position: 0 0, 100% 0, 0 100%, 0 0; }
          100% { background-position: 12px 0, 100% 12px, -12px 100%, 0 -12px; }
        }
      `}</style>

      <div className="app-header" style={{ display:'flex', alignItems:'center', gap: 12 }}>
        <h2 className="app-title">📊 Spreadsheet App</h2>
        <span style={{
          fontSize: 11, fontWeight: 600, padding: '3px 10px', borderRadius: 20,
          display: 'inline-flex', alignItems: 'center', gap: 4,
          background:
            saveStatus === 'saved'  ? '#ecfdf5' :
            saveStatus === 'saving' ? '#fefce8' :
            saveStatus === 'error'  ? '#fef2f2' : '#f3f4f6',
          color:
            saveStatus === 'saved'  ? '#059669' :
            saveStatus === 'saving' ? '#d97706' :
            saveStatus === 'error'  ? '#dc2626' : '#6b7280',
          border: '1px solid',
          borderColor:
            saveStatus === 'saved'  ? '#a7f3d0' :
            saveStatus === 'saving' ? '#fde68a' :
            saveStatus === 'error'  ? '#fecaca' : '#e5e7eb',
          transition: 'all 0.3s ease', whiteSpace: 'nowrap', userSelect: 'none',
        }}>
          {saveStatus === 'saved'  ? '✓ Saved'       :
           saveStatus === 'saving' ? '⏳ Saving…'    :
           saveStatus === 'error'  ? '✕ Save failed' :
                                     '💾 Not saved yet'}
        </span>
      </div>

      <div className="main-content">

        <div className="toolbar">
          <div className="toolbar-group">
            <button className={`toolbar-btn bold-btn ${selectedCellStyle?.bold ? 'active' : ''}`} onClick={toggleBold}>B</button>
            <button className={`toolbar-btn italic-btn ${selectedCellStyle?.italic ? 'active' : ''}`} onClick={toggleItalic}>I</button>
            <button className={`toolbar-btn underline-btn ${selectedCellStyle?.underline ? 'active' : ''}`} onClick={toggleUnderline}>U</button>
          </div>
          <div className="toolbar-group">
            <span className="toolbar-label">Size:</span>
            <select className="toolbar-select" value={selectedCellStyle?.fontSize || 13}
              onChange={e => { if (selectedCell) updateCellStyle(selectedCell.r, selectedCell.c, { fontSize: parseInt(e.target.value) }) }}>
              {[8,10,11,12,13,14,16,18,20,24].map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div className="toolbar-group">
            {['left','center','right'].map(a => (
              <button key={a} className={`align-btn ${selectedCellStyle?.align === a ? 'active' : ''}`}
                onClick={() => { if (selectedCell) updateCellStyle(selectedCell.r, selectedCell.c, { align: a }) }}>
                {a === 'left' ? '⬤←' : a === 'center' ? '⬤' : '⬤→'}
              </button>
            ))}
          </div>
          <div className="toolbar-group">
            <span className="toolbar-label">Text:</span>
            <input type="color" value={selectedCellStyle?.color || '#000000'}
              onChange={e => { if (selectedCell) updateCellStyle(selectedCell.r, selectedCell.c, { color: e.target.value }) }}
              style={{ width: 32, height: 32, border: '1px solid #dadce0', cursor: 'pointer', borderRadius: 4 }} />
          </div>
          <div className="toolbar-group">
            <span className="toolbar-label">Fill:</span>
            <select className="toolbar-select" value={selectedCellStyle?.bg || 'white'}
              onChange={e => { if (selectedCell) updateCellStyle(selectedCell.r, selectedCell.c, { bg: e.target.value }) }}>
              {[['white','White'],['#ffff99','Yellow'],['#99ffcc','Green'],['#ffcccc','Red'],['#cce5ff','Blue'],['#e0ccff','Purple'],['#ffd9b3','Orange'],['#f0f0f0','Gray']].map(([v,l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div className="toolbar-group">
            <button className="toolbar-btn" onClick={handleUndo} disabled={!engine.canUndo()}>↶ Undo</button>
            <button className="toolbar-btn" onClick={handleRedo} disabled={!engine.canRedo()}>↷ Redo</button>
          </div>
          <div className="toolbar-group">
            <button className="toolbar-btn" onClick={insertRow}>+ Row</button>
            <button className="toolbar-btn" onClick={deleteRow}>− Row</button>
            <button className="toolbar-btn" onClick={insertColumn}>+ Col</button>
            <button className="toolbar-btn" onClick={deleteColumn}>− Col</button>
          </div>
          <div className="toolbar-group">
            <button className="toolbar-btn danger" onClick={clearSelectedCell}>✕ Cell</button>
            <button className="toolbar-btn danger" onClick={clearAllCells}>✕ All</button>
          </div>
        </div>

        <SortFilterStatusBar
          sortState={sortState} hasAnyFilter={hasAnyFilter}
          hiddenRowCount={hiddenRowCount} getColumnLabel={getColumnLabel}
          filterState={filterState} engine={engine} onClear={clearSortFilter}
        />

        <CopyStatusBar
          copiedRange={copiedRange}
          getColumnLabel={getColumnLabel}
          onClear={clearCopySelection}
        />

        <div className="formula-bar">
          <span className="formula-bar-label">{selectedCellLabel}</span>
          <input
            className="formula-bar-input"
            value={formulaBarValue}
            onChange={e => handleFormulaBarChange(e.target.value)}
            onKeyDown={handleFormulaBarKeyDown}
            onFocus={handleFormulaBarFocus}
            placeholder="Select a cell to edit · =SUM(A1:A5) · =AVG(A1:A5) · =MAX · =MIN"
          />
        </div>

        <div className="grid-scroll" ref={gridScrollRef}>
          <table className="grid-table">
            <thead>
              <tr>
                <th className="col-header-blank" />
                {Array.from({ length: engine.cols }, (_, colIndex) => {
                  const colLabel   = getColumnLabel(colIndex)
                  const sortIcon   = getSortIcon(colIndex)
                  const isFiltered = hasActiveFilter(colIndex)
                  const isSorted   = sortState.col === colIndex
                  const isHovered  = hoveredCol === colIndex
                  const isOpen     = activeFilterCol === colIndex

                  return (
                    <th
                      key={colIndex}
                      className="col-header"
                      style={{
                        position: 'relative',
                        background: (isSorted || isFiltered)
                          ? 'linear-gradient(180deg,#eef2ff 0%,#e0e7ff 100%)'
                          : isHovered ? '#f1f3f4' : '#f8f9fa',
                        borderBottom: (isSorted || isFiltered) ? '2px solid #6366f1' : undefined,
                        zIndex: isOpen ? 150 : 10,
                        transition: 'background 0.15s',
                        userSelect: 'none', padding: 0,
                      }}
                      onMouseEnter={() => setHoveredCol(colIndex)}
                      onMouseLeave={() => setHoveredCol(null)}
                    >
                      <div
                        onClick={() => handleHeaderSortClick(colIndex, colLabel)}
                        style={{
                          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 3,
                          cursor: 'pointer', padding: '4px 22px 4px 6px', minHeight: 28,
                        }}
                        title="Click to sort"
                      >
                        <span style={{ fontWeight: isSorted ? 700 : 600, color: isSorted ? '#3730a3' : '#5f6368', fontSize: 12 }}>
                          {colLabel}
                        </span>
                        {sortIcon ? (
                          <span style={{ fontSize: 10, fontWeight: 700, color: '#6366f1', background: '#e0e7ff', borderRadius: 3, padding: '0 3px', lineHeight: '15px' }}>
                            {sortIcon === 'asc' ? '↑' : '↓'}
                          </span>
                        ) : (
                          <span style={{ fontSize: 10, color: isHovered ? '#9ca3af' : 'transparent', transition: 'color 0.15s' }}>↕</span>
                        )}
                        {isFiltered && (
                          <span style={{ width: 6, height: 6, borderRadius: '50%', background: '#6366f1', flexShrink: 0, boxShadow: '0 0 4px #6366f180' }} />
                        )}
                      </div>

                      <button
                        onClick={e => { e.stopPropagation(); setActiveFilterCol(prev => prev === colIndex ? null : colIndex) }}
                        title="Filter this column"
                        style={{
                          position: 'absolute', right: 3, top: '50%', transform: 'translateY(-50%)',
                          width: 18, height: 18,
                          background: isFiltered ? '#6366f1' : isOpen ? '#e0e7ff' : 'none',
                          border: isFiltered ? 'none' : '1px solid transparent',
                          borderRadius: 4, cursor: 'pointer', padding: 0, fontSize: 9, lineHeight: 1,
                          color: isFiltered ? 'white' : (isHovered || isOpen) ? '#6366f1' : 'transparent',
                          display: 'flex', alignItems: 'center', justifyContent: 'center',
                          transition: 'all 0.15s',
                        }}
                        onMouseEnter={e => { if (!isFiltered) { Object.assign(e.currentTarget.style, { border: '1px solid #c7d2fe', color: '#6366f1', background: '#eef2ff' }) } }}
                        onMouseLeave={e => { if (!isFiltered) { Object.assign(e.currentTarget.style, { border: '1px solid transparent', color: isHovered ? '#6366f1' : 'transparent', background: 'none' }) } }}
                      >
                        ▼
                      </button>

                      {isHovered && !isOpen && (
                        <HeaderHoverCard colLabel={colLabel} sortDir={sortIcon} hiddenCount={filterState.get(colIndex)?.size || 0} />
                      )}

                      {isOpen && (
                        <FilterDropdown
                          colIndex={colIndex} colLabel={colLabel} dropdownRef={dropdownRef}
                          filterValues={getFilterValues(colIndex)} filterState={filterState}
                          hasActiveFilter={isFiltered} isValueVisible={isValueVisible}
                          onToggleValue={label => toggleFilterValue(colIndex, label)}
                          onToggleAll={() => toggleSelectAll(colIndex)}
                          onClear={() => clearFilter(colIndex, colLabel)}
                          onApply={() => applyAndCloseFilter(colIndex, colLabel)}
                        />
                      )}
                    </th>
                  )
                })}
              </tr>
            </thead>

            <tbody>
              {(() => {
                const visibleList  = displayOrder.filter(i => isRowVisible(i))
                const totalVisible = visibleList.length
                const startIdx     = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
                const endIdx       = Math.min(totalVisible, Math.ceil((scrollTop + viewportHeight) / ROW_HEIGHT) + OVERSCAN)
                const topSpacer    = startIdx * ROW_HEIGHT
                const bottomSpacer = (totalVisible - endIdx) * ROW_HEIGHT
                const windowRows   = visibleList.slice(startIdx, endIdx)

                return (<>
                  {topSpacer > 0 && (
                    <tr style={{ height: topSpacer }}>
                      <td colSpan={engine.cols + 1} style={{ padding: 0, border: 'none' }} />
                    </tr>
                  )}
                  {windowRows.map(rowIndex => (
                    <tr key={rowIndex}>
                      <td className="row-header" style={{
                        color: hasAnyFilter ? '#6366f1' : '#5f6368',
                        fontWeight: hasAnyFilter ? 600 : undefined,
                      }}>
                        {rowIndex + 1}
                      </td>
                      {Array.from({ length: engine.cols }, (_, colIndex) => {
                        const isSelected  = selectedCell?.r === rowIndex && selectedCell?.c === colIndex
                        const isEditing   = editingCell?.r  === rowIndex && editingCell?.c  === colIndex
                        const cellData    = engine.getCell(rowIndex, colIndex)
                        const style       = cellStyles[`${rowIndex},${colIndex}`] || {}
                        const displayVal  = cellData.error
                          ? cellData.error
                          : (cellData.computed !== null && cellData.computed !== '' ? String(cellData.computed) : cellData.raw)
                        const isCopied    = isCopiedCell(rowIndex, colIndex)
                        const inSelection = isInSelection(rowIndex, colIndex)
                        const isAnchor    = selectionAnchor?.r === rowIndex && selectionAnchor?.c === colIndex

                        return (
                          <td
                            key={colIndex}
                            className={`cell ${isSelected ? 'selected' : ''} ${isCopied ? 'cell-copied' : ''}`}
                            style={{
                              background: inSelection && !isEditing
                                ? (isAnchor ? '#c7d2fe' : '#e0e7ff')
                                : (style.bg || 'white'),
                              outline: inSelection && !isSelected && !isCopied ? '1px solid #6366f1' : undefined,
                              outlineOffset: '-1px',
                              userSelect: 'none',
                            }}
                            onMouseDown={e => handleCellMouseDown(e, rowIndex, colIndex)}
                            onMouseEnter={e => handleCellMouseEnter(e, rowIndex, colIndex)}
                          >
                            {isEditing ? (
                              <input
                                autoFocus
                                className="cell-input"
                                value={editValue}
                                onChange={e => setEditValue(e.target.value)}
                                onBlur={() => commitEdit(rowIndex, colIndex)}
                                onKeyDown={e => handleKeyDown(e, rowIndex, colIndex)}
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
                                {displayVal}
                              </div>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                  {bottomSpacer > 0 && (
                    <tr style={{ height: bottomSpacer }}>
                      <td colSpan={engine.cols + 1} style={{ padding: 0, border: 'none' }} />
                    </tr>
                  )}
                </>)
              })()}
            </tbody>
          </table>
        </div>

        <p className="footer-hint">
          Click to select · Drag or Shift+Click to select range · Shift+Arrow to extend · Ctrl+C copy · Ctrl+V paste (Excel/Sheets) · Hover header to sort/filter · Formulas: =SUM(A1:A5)
        </p>
      </div>

      <ToastContainer toasts={toasts} dismiss={dismiss} />
    </div>
  )
}