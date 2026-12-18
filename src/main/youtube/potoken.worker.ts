// Runs YouTube's BotGuard challenge inside a worker thread with a jsdom window,
// so the fake browser globals never leak into the main process.
import { parentPort } from 'node:worker_threads'
import { JSDOM } from 'jsdom'
import { BotGuardClient } from 'bgutils-js/botguard'
import { WebPoMinter } from 'bgutils-js/webpo'
import type { WebPoSignalOutput } from 'bgutils-js/shared-types'

const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36'

let signalOutput: WebPoSignalOutput = []
let minter: WebPoMinter | null = null
let domReady = false

function setupDom(): void {
  if (domReady) return
  const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title></title></head><body></body></html>', {
    url: 'https://www.youtube.com/',
    referrer: 'https://www.youtube.com/',
    pretendToBeVisual: true
  })
  Object.assign(globalThis, {
    window: dom.window,
    document: dom.window.document,
    location: dom.window.location,
    origin: dom.window.origin
  })
  if (!Reflect.has(globalThis, 'navigator')) {
    Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator })
  }
  try {
    Object.defineProperty(dom.window.navigator, 'userAgent', { value: UA })
  } catch {
    /* read-only in some jsdom versions */
  }
  domReady = true
}

type Msg =
  | { id: number; type: 'init'; interpreterJs: string; program: string; globalName: string }
  | { id: number; type: 'minter'; integrityToken: string }
  | { id: number; type: 'mint'; binding: string }

parentPort!.on('message', async (msg: Msg) => {
  try {
    if (msg.type === 'init') {
      setupDom()
      new Function(msg.interpreterJs)()
      const client = await BotGuardClient.create({
        program: msg.program,
        globalName: msg.globalName,
        globalObject: globalThis
      })
      signalOutput = []
      const botguardResponse = await client.snapshot({ webPoSignalOutput: signalOutput })
      minter = null
      parentPort!.postMessage({ id: msg.id, ok: true, result: botguardResponse })
    } else if (msg.type === 'minter') {
      minter = await WebPoMinter.create({ integrityToken: msg.integrityToken }, signalOutput)
      parentPort!.postMessage({ id: msg.id, ok: true, result: true })
    } else if (msg.type === 'mint') {
      if (!minter) throw new Error('PO token minter not ready')
      const token = await minter.mintAsWebsafeString(msg.binding)
      parentPort!.postMessage({ id: msg.id, ok: true, result: token })
    }
  } catch (e) {
    parentPort!.postMessage({ id: msg.id, ok: false, error: e instanceof Error ? e.message : String(e) })
  }
})
