// Pass only the selection index to the next server render. It never grants
// access to a note. The destination is verified again in the requested locale.
export function retainNote() {
  const note = document.querySelector<HTMLElement>('[data-note]')?.dataset.note
  if (note) {
    document.cookie = 'kv_note=' + note + ';path=/;max-age=30;SameSite=Lax'
  }
}

export function clearRetainedNote() {
  if (document.cookie.includes('kv_note=')) {
    document.cookie = 'kv_note=;path=/;max-age=0;SameSite=Lax'
  }
}
