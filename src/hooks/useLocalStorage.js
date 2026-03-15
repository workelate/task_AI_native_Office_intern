import { useState, useEffect, useRef, useCallback } from 'react'


const STORAGE_KEY    = 'spreadsheet_v1'
const SCHEMA_VERSION = 1
const DEBOUNCE_MS    = 500

function isValidSavedData(data) {
  if (!data || typeof data !== 'object')              return false
  if (data.version !== SCHEMA_VERSION)               return false
  if (typeof data.rows !== 'number' || data.rows < 1) return false
  if (typeof data.cols !== 'number' || data.cols < 1) return false
  if (!Array.isArray(data.cells))                    return false
  if (!data.styles || typeof data.styles !== 'object') return false
  return true
}

// Only serialise non-empty cells — keeps payload minimal

function serialiseCells(engine) {
  const out = []
  for (let r = 0; r < engine.rows; r++)
    for (let c = 0; c < engine.cols; c++) {
      const raw = engine.getCell(r, c).raw
      if (raw !== '' && raw != null) out.push([r, c, raw])
    }
  return out
}

function estimateBytes(payload) {
  try { return new Blob([JSON.stringify(payload)]).size }
  catch { return JSON.stringify(payload).length * 2 }
}

export function useLocalStorage({
  engine,
  version,
  cellStyles,
  setCellStyles,
  forceRerender,
  onToast,
}) {
  const [saveStatus, setSaveStatus] = useState('idle')  // proper state → reactive UI
  const debounceTimer  = useRef(null)
  const isRestoringRef = useRef(false)
  const mountedRef     = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      clearTimeout(debounceTimer.current)
    }
  }, [])

  // ── RESTORE 
  const restoreFromStorage = useCallback(() => {
    // Read from localStorage
    let raw = null
    try {
      raw = localStorage.getItem(STORAGE_KEY)
    } catch (e) {
      console.warn('[Storage] Read failed (private mode?):', e)
      return false
    }

    if (!raw) return false  // nothing saved yet — clean start

    // Parse JSON
    let data = null
    try {
      data = JSON.parse(raw)
    } catch {
      console.warn('[Storage] Corrupted JSON — clearing')
      localStorage.removeItem(STORAGE_KEY)
      onToast?.('Saved data was corrupted — starting fresh', 'info')
      return false
    }

    // Schema validation — never trust localStorage blindly
    if (!isValidSavedData(data)) {
      console.warn('[Storage] Schema mismatch — clearing')
      localStorage.removeItem(STORAGE_KEY)
      onToast?.('Save format changed — starting fresh', 'info')
      return false
    }

    isRestoringRef.current = true
    try {
      // 1. Match grid dimensions
      while (engine.rows < data.rows) engine.insertRow(engine.rows - 1)
      while (engine.rows > data.rows && engine.rows > 1) engine.deleteRow(engine.rows - 1)
      while (engine.cols < data.cols) engine.insertColumn(engine.cols - 1)
      while (engine.cols > data.cols && engine.cols > 1) engine.deleteColumn(engine.cols - 1)

      // 2. Wipe all cells (engine may have stale data)
      for (let r = 0; r < engine.rows; r++)
        for (let c = 0; c < engine.cols; c++)
          engine.setCell(r, c, '')

      // 3. Restore cells — skip invalid entries silently
      for (const entry of data.cells) {
        if (!Array.isArray(entry) || entry.length < 3) continue
        const [r, c, raw] = entry
        if (typeof r !== 'number' || typeof c !== 'number' || typeof raw !== 'string') continue
        if (r < 0 || r >= engine.rows || c < 0 || c >= engine.cols) continue
        engine.setCell(r, c, raw)
      }
      
      const styles = {}
      for (const [key, val] of Object.entries(data.styles || {})) {
        if (typeof key === 'string' && val && typeof val === 'object') styles[key] = val
      }
      setCellStyles(styles)
      forceRerender()

      const cellCount = data.cells.length
      const styleCount = Object.keys(styles).length
      onToast?.(
        `Restored ${cellCount} cell${cellCount !== 1 ? 's' : ''}${styleCount ? ` · ${styleCount} styled` : ''} from last session`,
        'success'
      )
      console.info(`[Storage] Restored ${cellCount} cells`)
      return true

    } catch (e) {
      console.error('[Storage] Restore error:', e)
      onToast?.('Could not restore saved data — starting fresh', 'error')
      return false
    } finally {
      isRestoringRef.current = false
    }
  }, [engine, setCellStyles, forceRerender, onToast])

  // Run exactly once on mount
  useEffect(() => {
    restoreFromStorage()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // SAVE
  const hasSavedOnceRef = useRef(false)

  const doSave = useCallback(() => {
    if (isRestoringRef.current) return

    const payload = {
      version:  SCHEMA_VERSION,
      savedAt:  Date.now(),
      rows:     engine.rows,
      cols:     engine.cols,
      cells:    serialiseCells(engine),
      styles:   cellStyles,
    }

    // Warn before hitting the 5MB limit
    if (estimateBytes(payload) > 4.5 * 1024 * 1024) {
      onToast?.('Spreadsheet very large — data may not save fully', 'error')
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
      if (mountedRef.current) {
        setSaveStatus('saved')
        if (!hasSavedOnceRef.current) {
          hasSavedOnceRef.current = true
          onToast?.('Auto-save enabled — your data is saved locally', 'success')
        }
      }
    } catch (e) {
      // QuotaExceededError
      if (mountedRef.current) {
        setSaveStatus('error')
        onToast?.('Storage full — could not save. Try clearing unused data.', 'error')
      }
      console.error('[Storage] Save failed:', e)
    }
  }, [engine, cellStyles, onToast])

  // Debounced save
  useEffect(() => {
    if (isRestoringRef.current) return
    setSaveStatus('saving')
    clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => {
      if (mountedRef.current) doSave()
    }, DEBOUNCE_MS)
    return () => clearTimeout(debounceTimer.current)
  }, [version, cellStyles, doSave])

  // CLEAR 
  const clearSavedState = useCallback(() => {
    try { localStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ }
    for (let r = 0; r < engine.rows; r++)
      for (let c = 0; c < engine.cols; c++)
        engine.setCell(r, c, '')
    setCellStyles({})
    setSaveStatus('idle')
    forceRerender()
    onToast?.('Spreadsheet cleared', 'info')
  }, [engine, setCellStyles, forceRerender, onToast])

  return { saveStatus, clearSavedState }
}