import { useState, useCallback, useEffect, useRef } from 'react'

export function useClipboard({
  engine,
  selectedCell,
  selectionRange,
  editingCell,
  commitEdit,
  forceRerender,
  onToast,
}) {
  const [copiedRange, setCopiedRange] = useState(null)
  const copySourceRef      = useRef(null)
  const selectionRangeRef  = useRef(selectionRange)
  const selectedCellRef    = useRef(selectedCell)
  const pendingCopyText    = useRef(null)

  useEffect(() => { selectionRangeRef.current = selectionRange }, [selectionRange])
  useEffect(() => { selectedCellRef.current   = selectedCell   }, [selectedCell])

  // syncSelectedCell — called synchronously on mouse click in App.jsx
  // so the ref is always current before any paste event fires
  const syncSelectedCell = useCallback((cell) => {
    selectedCellRef.current = cell
  }, [])

  // ── isCopiedCell ─────────────────────────────────────────
  const isCopiedCell = useCallback((row, col) => {
    if (!copiedRange) return false
    const { startR, startC, endR, endC } = copiedRange
    return row >= startR && row <= endR && col >= startC && col <= endC
  }, [copiedRange])

  // ── parseClipboardText — RFC-4180 streaming parser ───────
  const parseClipboardText = useCallback((text) => {
    if (!text || text.length === 0) return null
    const s = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    const rows = []
    let row = [], i = 0, fieldStart = true
    const LEN = s.length

    while (i <= LEN) {
      if (i === LEN) {
        if (fieldStart) row.push('')
        if (row.length > 0) rows.push(row)
        break
      }
      const ch = s[i]
      if (ch === '"' && fieldStart) {
        let field = ''; i++
        while (i < LEN) {
          if (s[i] === '"' && s[i+1] === '"') { field += '"'; i += 2 }
          else if (s[i] === '"') { i++; break }
          else field += s[i++]
        }
        row.push(field); fieldStart = false
        if (i < LEN && s[i] === '\t') { i++; fieldStart = true }
        else if (i < LEN && s[i] === '\n') { rows.push(row); row = []; i++; fieldStart = true }
      } else if (ch === '\t') {
        if (fieldStart) row.push('')
        i++; fieldStart = true
      } else if (ch === '\n') {
        if (fieldStart && row.length === 0) rows.push([''])
        else { if (fieldStart) row.push(''); rows.push(row.length > 0 ? row : ['']) }
        row = []; i++; fieldStart = true
      } else {
        let field = ''
        while (i < LEN && s[i] !== '\t' && s[i] !== '\n') field += s[i++]
        row.push(field); fieldStart = false
        if (i < LEN && s[i] === '\t') { i++; fieldStart = true }
        else if (i < LEN && s[i] === '\n') { rows.push(row); row = []; i++; fieldStart = true }
      }
    }
    if (rows.length > 1) {
      const last = rows[rows.length - 1]
      if (last.length === 1 && last[0] === '') rows.pop()
    }
    if (rows.length === 1 && rows[0].length === 1 && rows[0][0] === '' &&
        !s.includes('\t') && s.trim() === '') return null
    return rows.length > 0 ? rows : null
  }, [])

  // ── buildCopyData ────────────────────────────────────────
  const buildCopyData = useCallback(() => {
    const sr = selectionRangeRef.current
    const sc = selectedCellRef.current
    const range = sr || (sc
      ? { startR: sc.r, startC: sc.c, endR: sc.r, endC: sc.c }
      : null)
    if (!range) return null

    const { startR, startC, endR, endC } = range
    const computedRows = [], rawRows = []

    for (let r = startR; r <= endR; r++) {
      const computedRow = [], rawRow = []
      for (let c = startC; c <= endC; c++) {
        const cell = engine.getCell(r, c)
        const computed = cell.error
          ? cell.error
          : (cell.computed !== null && cell.computed !== '' ? String(cell.computed) : cell.raw)
        computedRow.push(computed)
        rawRow.push(cell.raw)
      }
      computedRows.push(computedRow)
      rawRows.push(rawRow)
    }
    return {
      text: computedRows.map(r => r.join('\t')).join('\n'),
      rawRows,
      range,
    }
  }, [engine])

  // ── handleCopy ───────────────────────────────────────────
  const handleCopy = useCallback(() => {
    const data = buildCopyData()
    if (!data) return
    const { text, rawRows, range } = data
    const { startR, startC, endR, endC } = range

    setCopiedRange({ startR, startC, endR, endC, cells: rawRows })
    copySourceRef.current = 'internal'
    pendingCopyText.current = text

    try { document.execCommand('copy') } catch { /* internal copy still works */ }

    const totalCells = (endR - startR + 1) * (endC - startC + 1)
    onToast?.(
      totalCells === 1
        ? `Copied "${rawRows[0][0] || '(empty)'}"`
        : `Copied ${totalCells} cells (${endR - startR + 1}×${endC - startC + 1})`,
      'copy'
    )
  }, [buildCopyData, onToast])

  // ── doPaste ──────────────────────────────────────────────
  // Core paste logic — always called with explicit dest cell
  // so we never rely on a potentially stale ref/state value
  const doPaste = useCallback((clipText, destCell) => {
    const sc = destCell || selectedCellRef.current
    if (!sc) { onToast?.('Select a cell first', 'info'); return }

    // Commit any active edit before pasting
    if (editingCell) commitEdit(editingCell.r, editingCell.c)

    let grid = null
    let isInternal = false

    // Parse the clipboard text first
    if (clipText) {
      const parsed = parseClipboardText(clipText)
      if (parsed) {
        grid = parsed
        isInternal = copySourceRef.current === 'internal'
      }
    }

    // Fall back to internal clipboard state
    if (!grid && copiedRange) {
      grid = copiedRange.cells
      isInternal = true
    }

    if (!grid || grid.length === 0) {
      onToast?.('Nothing to paste', 'info')
      return
    }

    const { r: startRow, c: startCol } = sc
    let cellsWritten = 0, clipped = false

    for (let dr = 0; dr < grid.length; dr++) {
      const gridRow = grid[dr]
      if (!Array.isArray(gridRow)) continue
      const targetRow = startRow + dr
      if (targetRow >= engine.rows) { clipped = true; break }

      for (let dc = 0; dc < gridRow.length; dc++) {
        const targetCol = startCol + dc
        if (targetCol >= engine.cols) { clipped = true; continue }

        const value = (isInternal && copiedRange?.cells[dr])
          ? (copiedRange.cells[dr][dc] ?? '')
          : (gridRow[dc] ?? '')

        if (engine.getCell(targetRow, targetCol).raw !== value) {
          engine.setCell(targetRow, targetCol, value)
          cellsWritten++
        }
      }
    }

    if (cellsWritten === 0) { onToast?.('Paste: no changes', 'info'); return }
    forceRerender()

    const sz = grid.length === 1 && (grid[0]?.length || 1) === 1
      ? '1 cell'
      : `${grid.length}×${grid[0]?.length || 1}`
    onToast?.(`Pasted ${sz} (${cellsWritten} written)${clipped ? ' — clipped' : ''}`, 'paste')
  }, [engine, editingCell, commitEdit, copiedRange, parseClipboardText, forceRerender, onToast])

  const clearCopySelection = useCallback(() => {
    setCopiedRange(null)
    copySourceRef.current = null
    pendingCopyText.current = null
  }, [])

  // ── Event listeners ──────────────────────────────────────
  useEffect(() => {

    // COPY — intercept execCommand('copy') to write tab-separated data
    const onNativeCopy = (e) => {
      if (!pendingCopyText.current) return
      e.preventDefault()
      e.clipboardData?.setData('text/plain', pendingCopyText.current)
      e.clipboardData?.setData('text/tab-separated-values', pendingCopyText.current)
      pendingCopyText.current = null
    }

    // PASTE — this is the key handler.
    // We ALWAYS intercept paste and run doPaste.
    // - If a single cell is selected (no active edit), paste starts at that cell
    // - If multi-cell data, it spreads across rows/cols starting from dest
    // We do NOT let the browser paste into the input because that would
    // dump raw tab-separated text into one cell instead of spreading it.
    const onNativePaste = (e) => {
      // Never intercept paste inside formula bar or filter search
      const tag = document.activeElement?.tagName
      const isNonCellInput = (tag === 'INPUT' || tag === 'TEXTAREA') &&
        !document.activeElement?.classList.contains('cell-input')
      if (isNonCellInput) return

      e.preventDefault()  // always prevent browser's default paste behaviour
      const text = e.clipboardData?.getData('text/plain') || ''
      const dest = selectedCellRef.current
      doPaste(text || null, dest)
    }

    // KEYDOWN — Ctrl+C when grid focused (no input active)
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      const ctrl = e.ctrlKey || e.metaKey
      if (ctrl && e.key === 'c') { e.preventDefault(); handleCopy() }
      else if (e.key === 'Escape' && copiedRange) clearCopySelection()
    }

    document.addEventListener('copy',    onNativeCopy)
    document.addEventListener('paste',   onNativePaste)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('copy',    onNativeCopy)
      document.removeEventListener('paste',   onNativePaste)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [handleCopy, doPaste, copiedRange, clearCopySelection])

  return {
    copiedRange,
    isCopiedCell,
    handleCopy,
    clearCopySelection,
    syncSelectedCell,
  }
}