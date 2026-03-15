import { useState, useCallback, useEffect, useRef, useMemo } from 'react'


const MAX_FILTER_VALUES = 300

export function useColumnSortFilter(engine, version, onToast) {

  const [sortState, setSortState]             = useState({ col: null, dir: null })
  const [filterState, setFilterState]         = useState(new Map())
  const [activeFilterCol, setActiveFilterCol] = useState(null)
  const dropdownRef                           = useRef(null)

  // ── Value resolution: error → computed → raw → empty ──
  const resolveCellValue = useCallback((row, col) => {
    const cell = engine.getCell(row, col)
    if (cell.error) return { raw: cell.error, numeric: null, isEmpty: false, isError: true }

    const computed = cell.computed
    if (computed !== null && computed !== '') {
      const num = typeof computed === 'number' ? computed : parseFloat(computed)
      return { raw: String(computed), numeric: isNaN(num) ? null : num, isEmpty: false, isError: false }
    }

    const raw = cell.raw
    if (!raw) return { raw: '', numeric: null, isEmpty: true, isError: false }
    const num = parseFloat(raw)
    return { raw, numeric: isNaN(num) ? null : num, isEmpty: false, isError: false }
  }, [engine])

  // ── Comparator: empties bottom, errors after text, numbers before text ──
  const compareValues = useCallback((a, b, dir) => {
    if (a.isEmpty && b.isEmpty) return 0
    if (a.isEmpty) return 1
    if (b.isEmpty) return -1
    if (a.isError && !b.isError) return 1
    if (!a.isError && b.isError) return -1
    if (a.isError && b.isError) return a.raw.localeCompare(b.raw)
    const aNum = a.numeric !== null, bNum = b.numeric !== null
    if (aNum && bNum)  return dir === 'asc' ? a.numeric - b.numeric : b.numeric - a.numeric
    if (aNum && !bNum) return dir === 'asc' ? -1 : 1
    if (!aNum && bNum) return dir === 'asc' ? 1 : -1
    const cmp = a.raw.toLowerCase().localeCompare(b.raw.toLowerCase())
    return dir === 'asc' ? cmp : -cmp
  }, [])

  // ── displayOrder: sorted row indices — engine NEVER mutated ──
  const displayOrder = useMemo(() => {
    const indices = Array.from({ length: engine.rows }, (_, i) => i)
    if (sortState.col !== null && sortState.dir !== null) {
      const resolved = indices.map(i => ({ i, v: resolveCellValue(i, sortState.col) }))
      resolved.sort((a, b) => compareValues(a.v, b.v, sortState.dir))
      return resolved.map(x => x.i)
    }
    return indices
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortState, engine, version, resolveCellValue, compareValues])

  // ── visibleRows: rows passing all active filters ──
  const visibleRows = useMemo(() => {
    if (![...filterState.values()].some(s => s.size > 0)) return null
    const visible = new Set()
    for (const rowIdx of displayOrder) {
      let hide = false
      for (const [col, hiddenValues] of filterState.entries()) {
        if (!hiddenValues.size) continue
        const { raw } = resolveCellValue(rowIdx, col)
        if (hiddenValues.has(raw === '' ? '(Blanks)' : raw)) { hide = true; break }
      }
      if (!hide) visible.add(rowIdx)
    }
    return visible
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayOrder, filterState, engine, version, resolveCellValue])

  const isRowVisible = useCallback(
    (i) => visibleRows === null || visibleRows.has(i),
    [visibleRows]
  )

  // ── Sort cycle: none → asc → desc → none ──
  const handleHeaderSortClick = useCallback((col, colLabel) => {
    setSortState(prev => {
      if (prev.col !== col) {
        onToast?.(`Sorted ${colLabel} ascending ↑`, 'sort')
        return { col, dir: 'asc' }
      }
      if (prev.dir === 'asc') {
        onToast?.(`Sorted ${colLabel} descending ↓`, 'sort')
        return { col, dir: 'desc' }
      }
      onToast?.(`Sort cleared for ${colLabel}`, 'info')
      return { col: null, dir: null }
    })
  }, [onToast])

  // ── Filter value list ──
  const getFilterValues = useCallback((col) => {
    const freq = new Map()
    for (let r = 0; r < engine.rows; r++) {
      const { raw } = resolveCellValue(r, col)
      const label = raw === '' ? '(Blanks)' : raw
      freq.set(label, (freq.get(label) || 0) + 1)
    }
    return [...freq.entries()]
      .sort(([a], [b]) => {
        if (a === '(Blanks)') return 1
        if (b === '(Blanks)') return -1
        const na = parseFloat(a), nb = parseFloat(b)
        if (!isNaN(na) && !isNaN(nb)) return na - nb
        if (!isNaN(na)) return -1
        if (!isNaN(nb)) return 1
        return a.toLowerCase().localeCompare(b.toLowerCase())
      })
      .slice(0, MAX_FILTER_VALUES)
      .map(([label, count]) => ({ label, count }))
  }, [engine, resolveCellValue])

  const toggleFilterValue = useCallback((col, label) => {
    setFilterState(prev => {
      const next = new Map(prev)
      const hidden = new Set(next.get(col) || [])
      hidden.has(label) ? hidden.delete(label) : hidden.add(label)
      hidden.size === 0 ? next.delete(col) : next.set(col, hidden)
      return next
    })
  }, [])

  const toggleSelectAll = useCallback((col) => {
    setFilterState(prev => {
      const next = new Map(prev)
      const cur = next.get(col)
      if (cur && cur.size > 0) next.delete(col)
      else next.set(col, new Set(getFilterValues(col).map(v => v.label)))
      return next
    })
  }, [getFilterValues])

  const clearFilter = useCallback((col, colLabel) => {
    setFilterState(prev => { const n = new Map(prev); n.delete(col); return n })
    onToast?.(`Filter cleared for ${colLabel ?? 'column'}`, 'info')
  }, [onToast])

  const applyAndCloseFilter = useCallback((col, colLabel) => {
    const count = filterState.get(col)?.size || 0
    if (count > 0) onToast?.(`${count} value${count > 1 ? 's' : ''} filtered in ${colLabel}`, 'filter')
    else onToast?.(`No filter on ${colLabel}`, 'info')
    setActiveFilterCol(null)
  }, [filterState, onToast])

  const clearAll = useCallback(() => {
    setSortState({ col: null, dir: null })
    setFilterState(new Map())
    setActiveFilterCol(null)
    onToast?.('All sort & filters cleared', 'info')
  }, [onToast])

  const hasActiveFilter  = useCallback((col) => !!(filterState.get(col)?.size > 0), [filterState])
  const isValueVisible   = useCallback((col, label) => !filterState.get(col)?.has(label), [filterState])
  const hasAnyFilter     = useMemo(() => [...filterState.values()].some(s => s.size > 0), [filterState])
  const hiddenRowCount   = useMemo(() => visibleRows === null ? 0 : engine.rows - visibleRows.size, [visibleRows, engine.rows])
  const getSortIcon      = useCallback((col) => (sortState.col === col ? sortState.dir : null), [sortState])

  // ── Outside click closes dropdown ──
  useEffect(() => {
    if (activeFilterCol === null) return
    const h = (e) => { if (dropdownRef.current && !dropdownRef.current.contains(e.target)) setActiveFilterCol(null) }
    const t = setTimeout(() => document.addEventListener('mousedown', h), 0)
    return () => { clearTimeout(t); document.removeEventListener('mousedown', h) }
  }, [activeFilterCol])

  // ── Prune stale state on grid resize ──
  const prevDimsRef = useRef({ rows: engine.rows, cols: engine.cols })
  useEffect(() => {
    const prev = prevDimsRef.current
    if (prev.rows === engine.rows && prev.cols === engine.cols) return
    if (sortState.col !== null && sortState.col >= engine.cols)
      setSortState({ col: null, dir: null })
    setFilterState(prev => {
      const next = new Map(prev)
      for (const col of next.keys()) if (col >= engine.cols) next.delete(col)
      return next
    })
    prevDimsRef.current = { rows: engine.rows, cols: engine.cols }
  }, [engine.rows, engine.cols, sortState.col])

  return {
    displayOrder, isRowVisible,
    sortState, handleHeaderSortClick, getSortIcon,
    filterState, activeFilterCol, setActiveFilterCol, dropdownRef,
    getFilterValues, toggleFilterValue, toggleSelectAll,
    clearFilter, applyAndCloseFilter,
    hasActiveFilter, isValueVisible, hasAnyFilter, hiddenRowCount,
    clearAll,
  }
}