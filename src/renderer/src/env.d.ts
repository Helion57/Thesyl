/// <reference types="vite/client" />
declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<object, object, any>
  export default component
}
declare module 'shaka-player/dist/shaka-player.compiled.js' {
  const shaka: any
  export default shaka
}
