#!/usr/bin/env node
// 真机界面验证用最小 CDP 驱动（无第三方依赖；Node 24 内置 WebSocket）。
// 只用于隔离 DSH 实例的界面验收；不参与插件运行。
//
// 用法：node tools/dsh-ui.mjs <cdpPort> <plan.json>
// 计划步骤（JSON 数组）：
//   { "op": "gotoEnv", "name": "DSH_VERIFY_URL" }     打开环境变量里的 URL（不在日志里打印 token）
//   { "op": "goto", "url": "http://127.0.0.1:3091/" }
//   { "op": "wait", "ms": 800 }
//   { "op": "waitFor", "expr": "!!document.querySelector('[data-dq=\"root\"]')", "timeout": 15000 }
//   { "op": "eval", "expr": "...", "as": "name" }      返回并打印 {name, value}
//   { "op": "shot", "file": "path.png" }
//   { "op": "click", "selector": "..." }
//   { "op": "clickText", "selector": "button", "text": "设置" }
//   { "op": "fill", "selector": "...", "text": "..." }
//   { "op": "press", "selector": "...", "key": "Enter" }
//   { "op": "log", "text": "..." }

import fs from 'node:fs'
import path from 'node:path'

const port = process.argv[2]
const planFile = process.argv[3]
if (!port || !planFile) {
  console.error('usage: node tools/dsh-ui.mjs <cdpPort> <plan.json>')
  process.exit(2)
}
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function connect() {
  const list = await (await fetch('http://127.0.0.1:' + port + '/json/list')).json()
  const page = list.find((t) => t.type === 'page')
  if (!page) throw new Error('no page target')
  const ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws connect failed')) })
  let id = 0
  const pending = new Map()
  const events = []
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data)
    if (msg.id !== undefined && pending.has(msg.id)) {
      const p = pending.get(msg.id)
      pending.delete(msg.id)
      if (msg.error) p.rej(new Error('CDP ' + JSON.stringify(msg.error)))
      else p.res(msg.result)
    } else if (msg.method) events.push(msg)
  }
  const send = (method, params) => new Promise((res, rej) => {
    const mid = ++id
    pending.set(mid, { res, rej })
    ws.send(JSON.stringify({ id: mid, method, params: params || {} }))
  })
  return { send, events, close: () => ws.close() }
}

async function evalJs(c, expression) {
  const r = await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
  if (r.exceptionDetails) {
    const d = r.exceptionDetails
    throw new Error('eval failed: ' + (d.exception && d.exception.description ? d.exception.description : d.text))
  }
  return r.result ? r.result.value : undefined
}

const c = await connect()
await c.send('Page.enable')
await c.send('Runtime.enable')
await c.send('Log.enable')
await c.send('DOM.enable')
await c.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false })

const output = {}
try {
  for (const step of plan) {
    const op = step.op
    if (op === 'log') {
      console.log('LOG ' + step.text)
    } else if (op === 'gotoEnv') {
      const url = process.env[step.name]
      if (!url) throw new Error('missing env ' + step.name)
      await c.send('Page.navigate', { url })
      console.log('NAVIGATE ' + step.name + ' (url hidden, length=' + url.length + ')')
    } else if (op === 'goto') {
      await c.send('Page.navigate', { url: step.url })
      console.log('NAVIGATE ' + step.url)
    } else if (op === 'wait') {
      await sleep(step.ms || 300)
    } else if (op === 'waitFor') {
      const deadline = Date.now() + (step.timeout || 15000)
      let ok = false
      while (Date.now() < deadline) {
        try {
          if (await evalJs(c, step.expr)) { ok = true; break }
        } catch { /* page may be navigating */ }
        await sleep(200)
      }
      if (!ok) throw new Error('waitFor timeout: ' + step.expr)
      console.log('WAITFOR ok ' + String(step.expr).slice(0, 100))
    } else if (op === 'eval') {
      const value = await evalJs(c, step.expr)
      if (step.as) output[step.as] = value
      console.log('EVAL ' + (step.as || '') + ' => ' + JSON.stringify(value).slice(0, step.max || 1500))
      if (step.expect !== undefined) {
        const text = JSON.stringify(value)
        if (!text.includes(String(step.expect))) throw new Error('expect failed for ' + (step.as || step.expr) + ': expected ' + step.expect + ' in ' + text.slice(0, 400))
      }
    } else if (op === 'shot') {
      fs.mkdirSync(path.dirname(step.file), { recursive: true })
      const s = await c.send('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(step.file, Buffer.from(s.data, 'base64'))
      console.log('SHOT ' + step.file)
    } else if (op === 'click') {
      const box = await evalJs(c, '(() => { const e = document.querySelector(' + JSON.stringify(step.selector) + '); if (!e) return null; e.scrollIntoView({block:"center"}); const r = e.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 } })()')
      if (!box) throw new Error('click selector not found: ' + step.selector)
      await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y })
      await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
      await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
      console.log('CLICK ' + step.selector)
    } else if (op === 'clickText') {
      const box = await evalJs(c, `(() => { const nodes = Array.from(document.querySelectorAll(${JSON.stringify(step.selector)})); const target = nodes.find(n => (n.innerText || n.textContent || '').trim().includes(${JSON.stringify(step.text)})); if (!target) return null; target.scrollIntoView({block:"center"}); const r = target.getBoundingClientRect(); return { x: r.left + r.width/2, y: r.top + r.height/2 } })()`)
      if (!box) throw new Error('clickText not found: ' + step.selector + ' :: ' + step.text)
      await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y })
      await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 })
      await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 })
      console.log('CLICKTEXT ' + step.selector + ' :: ' + step.text)
    } else if (op === 'fill') {
      const text = step.env ? (process.env[step.env] || '') : step.text
      if (step.env && !text) throw new Error('missing env ' + step.env)
      const done = await evalJs(c, `(() => { const el = document.querySelector(${JSON.stringify(step.selector)}); if (!el) return 'not-found'; el.focus(); const proto = el instanceof HTMLTextAreaElement ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype; const setter = Object.getOwnPropertyDescriptor(proto, 'value').set; setter.call(el, ${JSON.stringify(text)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); return 'ok' })()`)
      if (done !== 'ok') throw new Error('fill failed: ' + step.selector + ' -> ' + done)
      console.log('FILL ' + step.selector + ' (len=' + text.length + ')')
    } else if (op === 'press') {
      await evalJs(c, `(() => { const el = document.querySelector(${JSON.stringify(step.selector)}); if (el) el.focus(); return !!el })()`)
      const key = step.key || 'Enter'
      await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: key === 'Enter' ? 13 : 0 })
      await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: key === 'Enter' ? 13 : 0 })
      console.log('PRESS ' + key)
    } else {
      throw new Error('unknown op: ' + op)
    }
  }
} catch (err) {
  console.error('PLAN FAILED: ' + (err && err.message ? err.message : String(err)))
  const logs = c.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'))
  for (const e of logs.slice(-8)) console.error('PAGE-ERR ' + JSON.stringify(e.params).slice(0, 400))
  c.close()
  process.exit(1)
}
const errors = c.events.filter((e) => e.method === 'Runtime.exceptionThrown' || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error'))
if (errors.length) {
  console.log('PAGE_ERRORS ' + errors.length)
  for (const e of errors.slice(-5)) console.log('PAGE-ERR ' + JSON.stringify(e.params).slice(0, 300))
}
c.close()
console.log('PLAN OK')
