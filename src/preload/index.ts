// Exposes a minimal, typed bridge to the UI. The renderer never gets Node access.
import { contextBridge, ipcRenderer, webUtils } from 'electron'

const bridge = {
  call: (name: string, args: unknown[]) => ipcRenderer.invoke('ot:call', name, args),
  on: (event: string, cb: (payload: unknown) => void) => {
    const listener = (_e: unknown, payload: unknown) => cb(payload)
    ipcRenderer.on(`ot:event:${event}`, listener)
    return () => ipcRenderer.removeListener(`ot:event:${event}`, listener)
  },
  onFullscreen: (cb: (on: boolean) => void) => {
    ipcRenderer.on('ot:fullscreen', (_e, on: boolean) => cb(on))
  },
  pathForFile: (file: File) => webUtils.getPathForFile(file),
  platform: process.platform
}

contextBridge.exposeInMainWorld('opentube', bridge)

export type Bridge = typeof bridge
