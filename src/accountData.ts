export const deletionKey = 'recall-deleted-account'
export const pendingDeletionKey = 'recall-account-deletion-request'
const deviceOwnerKey = 'recall-device-owner'

export async function clearDeviceLibrary(owner: string) {
  const previous = localStorage.getItem(deviceOwnerKey)
  if (!previous || previous === owner) {
    for (const key of ['recall-workspace-v1', 'recall-workspace-v2', 'recall-library-imported']) {
      localStorage.removeItem(key)
    }
  }
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase('recall-study-' + owner)
    request.onsuccess = () => resolve()
    request.onerror = () => reject(request.error)
    request.onblocked = () => reject(Error('Close other Recall Club tabs, then retry.'))
  })
  if (localStorage.getItem(deviceOwnerKey) === owner) localStorage.removeItem(deviceOwnerKey)
  if (localStorage.getItem(pendingDeletionKey) === owner) localStorage.removeItem(pendingDeletionKey)
}

export async function prepareDeviceLibrary(owner: string) {
  const previous = localStorage.getItem(deviceOwnerKey)
  if (previous && previous !== owner) await clearDeviceLibrary(previous)
  localStorage.setItem(deviceOwnerKey, owner)
}
