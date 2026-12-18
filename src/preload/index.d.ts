import type { Bridge } from './index'
declare global {
  interface Window {
    opentube: Bridge
  }
}
export {}
