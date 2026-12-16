// Unfinished trades, kept on this device until they are saved or deleted.
// Browser storage is small and can be unavailable (private windows, cleared
// site data), so every call is guarded: a draft that cannot be kept is
// simply not kept, and one too large with its pictures is kept without them.

const KEY = 'edgeledger_trade_drafts'
const MAX_DRAFTS = 10

export function listDrafts() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list.filter(d => d && d.id && d.form) : []
  } catch {
    return []
  }
}

function write(list) {
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX_DRAFTS)))
}

// Returns { kept, pictures }: whether it was saved, and with its pictures.
export function saveDraft(draft) {
  const others = listDrafts().filter(d => d.id !== draft.id)
  try {
    write([draft, ...others])
    return { kept: true, pictures: true }
  } catch {
    try {
      write([{ ...draft, form: { ...draft.form, screenshots: [] }, picturesDropped: true }, ...others])
      return { kept: true, pictures: false }
    } catch {
      return { kept: false, pictures: false }
    }
  }
}

export function deleteDraft(id) {
  try { write(listDrafts().filter(d => d.id !== id)) } catch { /* nothing to delete from */ }
}

export const newDraftId = () => `d${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
