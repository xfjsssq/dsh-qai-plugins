/* Q AI 小助手 DSH 客户端半侧（手写 classic lazy-CJS bundle；零构建、零第三方依赖）。
 *
 * 由 tools/build-packages.mjs 按包注入顶部 CFG 后生成各包 client.js；
 * 修改界面请改 shared/client.bundle.js，然后运行 `npm run build`。
 *
 * 界面约束：
 *  - 访问令牌只存在于输入框的临时 state 和宿主 DSH 凭据存储；不写 localStorage/sessionStorage/cookie。
 *  - 公告正文只作为 React 文本节点渲染，绝不把公告内容当 HTML 注入。
 *  - 新建密钥的完整密钥只在新密钥提示框里展示一次（来自宿主新建响应），关闭/刷新/tab 切换即消失。
 */
(function () {
  var CFG = {
  "name": "dsh-qai-all",
  "version": "0.3.0",
  "features": [
    "checkin",
    "announcements",
    "keys",
    "subscription",
    "usage"
  ],
  "tokenRequired": true,
  "apiBase": "/dsh-qai-all/api",
  "sectionId": "qai",
  "label": "Q AI 小助手",
  "order": 60,
  "title": "Q AI 小助手",
  "subtitle": "签到、站点公告、API 密钥、订阅与用量五合一；签到只在您主动点击或明确对助手说「签到」时执行，不会自动签到。",
  "scopes": [
    "checkin:read",
    "checkin:write",
    "profile:read",
    "api_key:read",
    "api_key:write",
    "subscription:read",
    "subscription:write",
    "usage:read"
  ],
  "featureLabels": {
    "checkin": "签到",
    "announcements": "公告",
    "keys": "密钥",
    "subscription": "订阅",
    "usage": "用量"
  },
  "siteUrl": "https://api.helloltq.dpdns.org:3002",
  "securityUrl": "https://api.helloltq.dpdns.org:3002/security"
}

  window.__ModuleLoader__.load({
    id: CFG.name,
    factory: function (require) {
      var module = { exports: {} }
      var exports = module.exports
      var React = require('react')
      var h = React.createElement

      var CSS = [
        '.dq-root{display:flex;flex-direction:column;gap:14px;padding:2px 2px 24px;max-width:900px;font-size:13px;line-height:1.6;color:inherit}',
        '.dq-head{display:flex;flex-direction:column;gap:4px}',
        '.dq-title{margin:0;font-size:20px;font-weight:650;letter-spacing:.2px}',
        '.dq-sub{margin:0;font-size:13px;opacity:.72}',
        '.dq-tabs{display:flex;gap:6px;flex-wrap:wrap;border-bottom:1px solid rgba(127,127,127,.22);padding-bottom:8px}',
        '.dq-tab{appearance:none;border:1px solid transparent;background:transparent;color:inherit;font:inherit;padding:6px 14px;border-radius:999px;cursor:pointer;opacity:.78}',
        '.dq-tab:hover{background:rgba(127,127,127,.1);opacity:1}',
        '.dq-tab[data-active="true"]{background:rgba(77,107,254,.14);color:#3f5be6;border-color:rgba(77,107,254,.35);opacity:1;font-weight:600}',
        '@media (prefers-color-scheme: dark){.dq-tab[data-active="true"]{color:#9db0ff}}',
        '.dq-card{border:1px solid rgba(127,127,127,.26);border-radius:14px;padding:14px 16px;background:rgba(127,127,127,.055);display:flex;flex-direction:column;gap:10px}',
        '.dq-card-head{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}',
        '.dq-card-title{font-size:14px;font-weight:650}',
        '.dq-muted{font-size:12px;opacity:.68;line-height:1.55}',
        '.dq-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
        '.dq-field-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
        '.dq-input{flex:1 1 240px;min-width:180px;box-sizing:border-box;padding:8px 10px;border-radius:9px;border:1px solid rgba(127,127,127,.38);background:rgba(127,127,127,.08);color:inherit;font:inherit;outline:none}',
        '.dq-input:focus{border-color:#4d6bfe;box-shadow:0 0 0 2px rgba(77,107,254,.2)}',
        '.dq-input[readonly]{background:rgba(127,127,127,.12)}',
        '.dq-form-field .dq-input{flex:0 0 auto;width:100%;min-width:0}',
        '.dq-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;font-size:12px;word-break:break-all}',
        '.dq-btn{appearance:none;border:1px solid rgba(127,127,127,.38);background:rgba(127,127,127,.08);color:inherit;font:inherit;font-size:12.5px;padding:7px 13px;border-radius:9px;cursor:pointer;white-space:nowrap;transition:background .15s,border-color .15s,opacity .15s}',
        '.dq-btn:hover:not(:disabled){background:rgba(127,127,127,.16)}',
        '.dq-btn:disabled{opacity:.45;cursor:not-allowed}',
        '.dq-btn-primary{background:#4d6bfe;border-color:#4d6bfe;color:#fff;font-weight:600}',
        '.dq-btn-primary:hover:not(:disabled){background:#3f5be6;border-color:#3f5be6}',
        '.dq-btn-danger{background:#d64545;border-color:#d64545;color:#fff;font-weight:600}',
        '.dq-btn-danger:hover:not(:disabled){background:#c03a3a;border-color:#c03a3a}',
        '.dq-btn-ghost{background:transparent}',
        '.dq-pill{display:inline-flex;align-items:center;padding:2px 9px;border-radius:999px;font-size:11.5px;font-weight:600;line-height:1.7;white-space:nowrap;border:1px solid transparent}',
        '.dq-pill-ok{background:rgba(34,160,90,.14);color:#1f8a4c;border-color:rgba(34,160,90,.35)}',
        '.dq-pill-warn{background:rgba(214,150,30,.15);color:#a66a00;border-color:rgba(214,150,30,.4)}',
        '.dq-pill-err{background:rgba(214,69,69,.14);color:#c0392b;border-color:rgba(214,69,69,.38)}',
        '.dq-pill-info{background:rgba(77,107,254,.13);color:#3f5be6;border-color:rgba(77,107,254,.32)}',
        '.dq-pill-neutral{background:rgba(127,127,127,.14);color:inherit;border-color:rgba(127,127,127,.3)}',
        '@media (prefers-color-scheme: dark){.dq-pill-ok{color:#6fd99a}.dq-pill-warn{color:#f0b95a}.dq-pill-err{color:#ff8f85}.dq-pill-info{color:#9db0ff}}',
        '.dq-msg{border-radius:9px;padding:8px 11px;font-size:12.5px;line-height:1.55;border:1px solid transparent;word-break:break-word}',
        '.dq-msg-ok{background:rgba(34,160,90,.12);border-color:rgba(34,160,90,.32)}',
        '.dq-msg-err{background:rgba(214,69,69,.12);border-color:rgba(214,69,69,.35)}',
        '.dq-msg-warn{background:rgba(214,150,30,.13);border-color:rgba(214,150,30,.38)}',
        '.dq-msg-info{background:rgba(127,127,127,.1);border-color:rgba(127,127,127,.28)}',
        '.dq-chips{display:flex;gap:6px;flex-wrap:wrap;align-items:center}',
        '.dq-chip{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;padding:1px 7px;border-radius:6px;background:rgba(127,127,127,.12);border:1px solid rgba(127,127,127,.24)}',
        '.dq-link{color:#3f5be6;text-decoration:none;font-size:12.5px}',
        '.dq-link:hover{text-decoration:underline}',
        '@media (prefers-color-scheme: dark){.dq-link{color:#9db0ff}}',
        '.dq-stats{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}',
        '@media (max-width:560px){.dq-stats{grid-template-columns:1fr}}',
        '.dq-stat{border:1px solid rgba(127,127,127,.22);border-radius:10px;padding:10px 12px;background:rgba(127,127,127,.045)}',
        '.dq-stat-label{font-size:11.5px;opacity:.68}',
        '.dq-stat-value{font-size:17px;font-weight:650;margin-top:2px;font-variant-numeric:tabular-nums}',
        '.dq-hero{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}',
        '.dq-hero-main{display:flex;flex-direction:column;gap:3px}',
        '.dq-hero-title{font-size:16px;font-weight:650}',
        '.dq-ann-list{display:flex;flex-direction:column;gap:8px}',
        '.dq-ann-item{border:1px solid rgba(127,127,127,.22);border-radius:11px;padding:10px 12px;background:rgba(127,127,127,.04);display:flex;flex-direction:column;gap:6px}',
        '.dq-ann-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;opacity:.75}',
        '.dq-ann-content{white-space:pre-wrap;word-break:break-word;font-size:13px;line-height:1.65}',
        '.dq-ann-toggle{align-self:flex-start;appearance:none;border:none;background:transparent;color:#3f5be6;font:inherit;font-size:12.5px;padding:0;cursor:pointer}',
        '.dq-key-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border:1px solid rgba(127,127,127,.22);border-radius:11px;padding:10px 12px;background:rgba(127,127,127,.04)}',
        '.dq-key-main{flex:1 1 240px;min-width:180px;display:flex;flex-direction:column;gap:2px}',
        '.dq-key-name{font-weight:600;display:flex;align-items:center;gap:6px;flex-wrap:wrap}',
        '.dq-key-meta{flex:0 1 auto;display:flex;flex-direction:column;font-size:12px;opacity:.72;gap:1px}',
        '.dq-form{display:flex;flex-direction:column;gap:8px}',
        '.dq-form-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}',
        '.dq-form-field{display:flex;flex-direction:column;gap:4px;flex:1 1 200px;min-width:160px}',
        '.dq-form-label{font-size:12px;opacity:.72}',
        '.dq-check{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;cursor:pointer;user-select:none}',
        '.dq-newkey{border-color:rgba(214,150,30,.5);background:rgba(214,150,30,.07)}',
        '.dq-records{display:flex;flex-wrap:wrap;gap:6px}',
        '.dq-record{font-size:11.5px;padding:2px 8px;border-radius:7px;background:rgba(127,127,127,.09);border:1px solid rgba(127,127,127,.2);font-variant-numeric:tabular-nums}',
        '.dq-foot{display:flex;flex-wrap:wrap;gap:6px;font-size:11.5px;opacity:.55;padding-top:2px;line-height:1.6}',
        '.dq-bar-wrap{display:flex;flex-direction:column;gap:4px;flex:1 1 200px;min-width:160px}',
        '.dq-bar-head{display:flex;justify-content:space-between;gap:8px;font-size:12px;opacity:.78}',
        '.dq-bar{height:8px;border-radius:999px;background:rgba(127,127,127,.2);overflow:hidden;border:1px solid rgba(127,127,127,.18)}',
        '.dq-bar-fill{height:100%;background:#4d6bfe;border-radius:999px;transition:width .3s ease;max-width:100%}',
        '.dq-bar[data-danger="true"] .dq-bar-fill{background:#d64545}',
        '.dq-pct{font-variant-numeric:tabular-nums;font-weight:650}',
        '.dq-switch{appearance:none;-webkit-appearance:none;position:relative;width:38px;height:21px;border-radius:999px;border:1px solid rgba(127,127,127,.45);background:rgba(127,127,127,.25);cursor:pointer;transition:background .18s,border-color .18s;flex:0 0 auto;outline:none;padding:0}',
        '.dq-switch::after{content:"";position:absolute;top:2px;left:2px;width:15px;height:15px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.3);transition:transform .18s}',
        '.dq-switch[aria-checked="true"]{background:#4d6bfe;border-color:#4d6bfe}',
        '.dq-switch[aria-checked="true"]::after{transform:translateX(17px)}',
        '.dq-switch:disabled{opacity:.45;cursor:not-allowed}',
        '.dq-switch:focus-visible{box-shadow:0 0 0 3px rgba(77,107,254,.35)}',
        '.dq-pref-row{display:flex;align-items:flex-start;gap:12px;justify-content:space-between;border:1px solid rgba(127,127,127,.2);border-radius:11px;padding:11px 12px;background:rgba(127,127,127,.04)}',
        '.dq-pref-main{flex:1 1 auto;display:flex;flex-direction:column;gap:2px}',
        '.dq-pref-title{font-weight:600;font-size:13px}',
        '.dq-pref-sub{font-size:12px;opacity:.66;line-height:1.5}',
        '.dq-usage-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}',
        '@media (max-width:620px){.dq-usage-summary{grid-template-columns:1fr}}',
        '.dq-usage-card{border:1px solid rgba(127,127,127,.22);border-radius:11px;padding:11px 12px;background:rgba(127,127,127,.045);display:flex;flex-direction:column;gap:5px}',
        '.dq-usage-card-title{font-weight:650;font-size:13px}',
        '.dq-usage-kv{display:flex;justify-content:space-between;gap:10px;font-size:12.5px}',
        '.dq-usage-kv b{font-weight:650;font-variant-numeric:tabular-nums}',
        '.dq-usage-row{border:1px solid rgba(127,127,127,.22);border-radius:11px;padding:10px 12px;background:rgba(127,127,127,.04);display:flex;flex-direction:column;gap:6px}',
        '.dq-usage-row-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
        '.dq-usage-time{font-size:12px;opacity:.7;font-variant-numeric:tabular-nums}',
        '.dq-usage-model{font-weight:650;font-size:13.5px;word-break:break-all}',
        '.dq-usage-metrics{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;opacity:.82;font-variant-numeric:tabular-nums}',
        '.dq-usage-metrics b{font-weight:650}',
        '.dq-usage-hints{display:flex;flex-direction:column;gap:4px}',
        '.dq-usage-hint{font-size:12px;border-radius:8px;padding:5px 8px;background:rgba(214,150,30,.12);border:1px solid rgba(214,150,30,.32);line-height:1.5}',
        '.dq-empty{font-size:13px;opacity:.72;padding:6px 0}',
        '.dq-spin{font-size:13px;opacity:.72;padding:6px 0}'
      ].join('\n')

      var styleRefs = 0
      function useStyles() {
        React.useEffect(function () {
          var el = document.getElementById('dsh-qai-style')
          if (!el) {
            el = document.createElement('style')
            el.id = 'dsh-qai-style'
            el.textContent = CSS
            document.head.appendChild(el)
          }
          styleRefs += 1
          return function () {
            styleRefs = Math.max(0, styleRefs - 1)
            if (styleRefs === 0) {
              var node = document.getElementById('dsh-qai-style')
              if (node && node.parentNode) node.parentNode.removeChild(node)
            }
          }
        }, [])
      }

      function api(path, options) {
        var opts = options || {}
        var method = opts.method || 'GET'
        var init = {
          method: method,
          credentials: 'same-origin',
          headers: { Accept: 'application/json' }
        }
        if (opts.body !== undefined) {
          init.headers['Content-Type'] = 'application/json'
          init.body = JSON.stringify(opts.body)
        } else if (method !== 'GET' && method !== 'HEAD') {
          // DELETE 也带 JSON Content-Type，配合宿主校验降低 CSRF 风险。
          init.headers['Content-Type'] = 'application/json'
        }
        return fetch(CFG.apiBase + path, init).then(function (res) {
          return res.text().then(function (text) {
            var data = null
            try { data = text ? JSON.parse(text) : null } catch (err) { data = null }
            if (!data || typeof data !== 'object') {
              return { ok: false, code: 'BAD_RESPONSE', message: 'DSH 插件服务返回了异常响应（HTTP ' + res.status + '），请重启 DSH 后再试。' }
            }
            return data
          })
        }).catch(function () {
          return { ok: false, code: 'PLUGIN_UNREACHABLE', message: '无法连接 DSH 插件后台服务。请确认插件已启用，并重启 DSH 后重试。' }
        })
      }

      function sourceLabel(source) {
        if (source === 'file') return '来自 DSH 凭据存储'
        if (source === 'env') return '来自环境变量'
        if (source === 'project-env') return '来自项目 .env'
        if (source === 'user-env') return '来自用户 .env'
        return source ? '来源：' + source : ''
      }

      function formatDate(seconds) {
        var n = Number(seconds)
        if (!Number.isFinite(n) || n <= 0) return '未知'
        try {
          var d = new Date(n * 1000)
          var y = d.getFullYear()
          var m = String(d.getMonth() + 1).padStart(2, '0')
          var day = String(d.getDate()).padStart(2, '0')
          return y + '-' + m + '-' + day
        } catch (err) { return '未知' }
      }

      function formatAnnDate(value) {
        var s = String(value || '')
        if (!s) return '日期未知'
        if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) return s.slice(0, 16).replace('T', ' ')
        if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) return s.slice(0, 16)
        return s
      }

      var ANN_TYPES = {
        'new': { label: '新公告', tone: 'info' },
        'success': { label: '好消息', tone: 'ok' },
        'warning': { label: '提醒', tone: 'warn' },
        'ongoing': { label: '进行中', tone: 'info' },
        'default': { label: '公告', tone: 'neutral' }
      }

      function Pill(props) {
        return h('span', { className: 'dq-pill dq-pill-' + (props.tone || 'neutral') }, props.children)
      }

      // ------------------------------------------------------------------ 访问令牌卡片

      function TokenPanel(props) {
        var info = props.tokenInfo
        var configured = !!(info && info.configured)
        var editingState = React.useState(false)
        var editing = editingState[0]
        var setEditing = editingState[1]
        var valueState = React.useState('')
        var value = valueState[0]
        var setValue = valueState[1]
        var busyState = React.useState(false)
        var busy = busyState[0]
        var setBusy = busyState[1]
        var msgState = React.useState(null)
        var msg = msgState[0]
        var setMsg = msgState[1]
        var warnState = React.useState([])
        var warnings = warnState[0]
        var setWarnings = warnState[1]
        var confirmState = React.useState(false)
        var confirming = confirmState[0]
        var setConfirming = confirmState[1]

        function save() {
          if (busy) return
          if (!value.trim()) {
            setMsg({ kind: 'err', text: '请先粘贴访问令牌。' })
            return
          }
          setBusy(true)
          setMsg(null)
          setWarnings([])
          api('/token', { method: 'POST', body: { token: value } }).then(function (r) {
            setBusy(false)
            if (r && r.ok) {
              var data = r.data || { configured: true }
              setValue('')
              setEditing(false)
              setConfirming(false)
              var list = Array.isArray(data.warnings) ? data.warnings : []
              setWarnings(list)
              var text = '令牌已保存' + (data.masked ? '（' + data.masked + '）' : '') + '。'
              if (list.length) text += ' 部分功能暂时不可用，请看下面的提示。'
              setMsg({ kind: list.length ? 'warn' : 'ok', text: text })
              if (props.onChanged) props.onChanged(data)
            } else {
              setMsg({ kind: 'err', text: (r && r.message) || '保存令牌失败，请稍后重试。' })
            }
          })
        }

        function clearToken() {
          if (busy) return
          if (!confirming) { setConfirming(true); return }
          setBusy(true)
          setMsg(null)
          api('/token', { method: 'DELETE' }).then(function (r) {
            setBusy(false)
            setConfirming(false)
            if (r && r.ok) {
              setValue('')
              setEditing(false)
              setWarnings([])
              setMsg({ kind: 'ok', text: '已清除本机保存的令牌。别忘了到 Q AI 网站「安全 → 访问令牌」撤销它。' })
              if (props.onChanged) props.onChanged({ configured: false })
            } else {
              setMsg({ kind: 'err', text: (r && r.message) || '清除令牌失败，请稍后重试。' })
            }
          })
        }

        var showInput = !configured || editing
        var inputProps = {
          'data-dq': 'token-input',
          className: 'dq-input dq-mono',
          type: 'password',
          autoComplete: 'off',
          spellCheck: false,
          placeholder: '粘贴 nap_ 开头的访问令牌',
          value: value,
          onChange: function (e) { setValue(e.target.value) },
          onKeyDown: function (e) { if (e.key === 'Enter') save() }
        }

        return h('section', { className: 'dq-card', 'data-dq': 'token-card' },
          h('div', { className: 'dq-card-head' },
            h('div', null,
              h('div', { className: 'dq-card-title' }, '访问令牌'),
              h('div', { className: 'dq-muted' }, '只保存在本机 DSH 凭据存储，不会写入日志、聊天记录或浏览器存储。')
            ),
            configured ? h(Pill, { tone: 'ok' }, '已绑定') : h(Pill, { tone: 'warn' }, '未绑定')
          ),
          info && info.loadError ? h('div', { className: 'dq-msg dq-msg-err', role: 'status' }, info.loadError) : null,
          showInput
            ? h(React.Fragment, null,
                h('div', { className: 'dq-field-row' },
                  h('input', inputProps),
                  h('button', { 'data-dq': 'token-save', className: 'dq-btn dq-btn-primary', disabled: busy || !value.trim(), onClick: save }, busy ? '验证中…' : '保存并验证'),
                  editing ? h('button', { className: 'dq-btn', disabled: busy, onClick: function () { setEditing(false); setValue(''); setMsg(null); setWarnings([]) } }, '取消') : null
                ),
                editableHint()
              )
            : h('div', { className: 'dq-field-row' },
                h('code', { 'data-dq': 'token-masked', className: 'dq-chip dq-mono' }, (info && info.masked) || '已配置（已脱敏）'),
                h('span', { className: 'dq-muted' }, sourceLabel(info && info.source)),
                h('button', { 'data-dq': 'token-edit', className: 'dq-btn', disabled: busy, onClick: function () { setEditing(true); setMsg(null); setWarnings([]); setConfirming(false) } }, '更换令牌'),
                h('button', { 'data-dq': 'token-clear', className: confirming ? 'dq-btn dq-btn-danger' : 'dq-btn', disabled: busy, onClick: clearToken }, confirming ? '确认清除？' : '清除令牌')
              ),
          h('div', { className: 'dq-chips' },
            h('span', { className: 'dq-muted' }, '在 Q AI 网站「安全 → 访问令牌」创建令牌时勾选：'),
            (CFG.scopes || []).map(function (scope) { return h('code', { key: scope, className: 'dq-chip' }, scope) }),
            h('a', { className: 'dq-link', href: CFG.securityUrl, target: '_blank', rel: 'noopener noreferrer' }, '打开 Q AI 安全页 ↗')
          ),
          h('div', { className: 'dq-muted' }, '令牌以 nap_ 开头；不要填站点密码、模型 API 密钥（sk- 开头）或管理员令牌。'),
          msg ? h('div', { 'data-dq': 'token-msg', className: 'dq-msg dq-msg-' + msg.kind, role: 'status' }, msg.text) : null,
          warnings.length
            ? h('ul', { className: 'dq-msg dq-msg-warn', 'data-dq': 'token-warnings', style: { margin: 0, paddingLeft: 18 } },
                warnings.map(function (w, i) { return h('li', { key: i }, w) }))
            : null
        )

        function editableHint() {
          return h('div', { className: 'dq-muted' }, '保存前会先用这个令牌向 Q AI 站点验证一次；验证不通过不会保存。')
        }
      }

      // ------------------------------------------------------------------ 签到面板

      function CheckinPanel(props) {
        var tokenConfigured = !!props.tokenConfigured
        var dataState = React.useState(null)
        var data = dataState[0]
        var setData = dataState[1]
        var loadingState = React.useState(false)
        var loading = loadingState[0]
        var setLoading = loadingState[1]
        var errState = React.useState(null)
        var err = errState[0]
        var setErr = errState[1]
        var msgState = React.useState(null)
        var actionMsg = msgState[0]
        var setActionMsg = msgState[1]
        var busyState = React.useState(false)
        var busy = busyState[0]
        var setBusy = busyState[1]

        var load = React.useCallback(function (showLoading) {
          if (!tokenConfigured) {
            setData(null)
            setErr(null)
            setLoading(false)
            return
          }
          if (showLoading !== false) setLoading(true)
          api('/checkin').then(function (r) {
            setLoading(false)
            if (r && r.ok) {
              setData(r.data || {})
              setErr(null)
            } else {
              setErr({ message: (r && r.message) || '读取签到状态失败，请稍后重试。', code: r && r.code, hint: r && r.hint })
            }
          })
        }, [tokenConfigured])

        React.useEffect(function () {
          setActionMsg(null)
          load(true)
        }, [load])

        function doCheckin() {
          if (busy) return
          setBusy(true)
          setActionMsg(null)
          api('/checkin', { method: 'POST', body: {} }).then(function (r) {
            setBusy(false)
            if (r && r.ok) {
              var d = r.data || {}
              setActionMsg({ kind: d.already ? 'info' : 'ok', text: d.message || '签到完成。' })
            } else {
              setActionMsg({ kind: 'err', text: (r && r.message) || '签到失败，请稍后重试。' })
            }
            load(false)
          })
        }

        if (!tokenConfigured) {
          return h('section', { className: 'dq-card', 'data-dq': 'checkin-need-token' },
            h('div', { className: 'dq-card-title' }, '签到状态'),
            h('div', { className: 'dq-empty' }, '请先在上方绑定 Q AI 访问令牌，绑定后即可查看今天是否已签到、今日奖励和当前额度。')
          )
        }

        var statusLabel = !data ? '' : (data.checkinEnabled === false ? '签到未开放' : (data.checkedInToday ? '今日已签到' : '今日未签到'))
        var statusTone = !data ? 'neutral' : (data.checkinEnabled === false ? 'neutral' : (data.checkedInToday ? 'ok' : 'warn'))
        var rewardText = !data ? '' : (data.checkedInToday
          ? (data.todayRewardYuan ? '今日奖励约 ¥' + data.todayRewardYuan + (data.limitedQuota ? '（限时额度）' : '') : '今日奖励已领取')
          : '今日奖励：签到后显示（以站点结果为准）')
        var buttonDisabled = busy || !data || data.checkedInToday || data.checkinEnabled === false || data.turnstileRequired
        var buttonText = busy ? '签到中…' : (data && data.checkedInToday ? '今日已签到' : (data && data.turnstileRequired ? '需到网页签到' : (data && data.checkinEnabled === false ? '签到未开放' : '立即签到')))

        return h('section', { className: 'dq-card', 'data-dq': 'checkin-card' },
          h('div', { className: 'dq-card-head' },
            h('div', null,
              h('div', { className: 'dq-card-title' }, '今日签到'),
              h('div', { className: 'dq-muted' }, '只在您点击下方按钮（或明确对助手说「签到」）时执行，不会自动或定时签到。')
            ),
            data ? h('span', { 'data-dq': 'checkin-state' }, h(Pill, { tone: statusTone }, statusLabel)) : null
          ),
          loading && !data ? h('div', { className: 'dq-spin' }, '正在读取签到状态…') : null,
          err ? h('div', { className: 'dq-msg dq-msg-err', 'data-dq': 'checkin-error', role: 'status' },
            err.message,
            err.hint ? h('div', { style: { marginTop: 4 } }, h('a', { className: 'dq-link', href: String(err.hint).indexOf('http') === 0 ? err.hint : CFG.securityUrl, target: '_blank', rel: 'noopener noreferrer' }, '打开相关页面 ↗')) : null
          ) : null,
          data ? h(React.Fragment, null,
            h('div', { className: 'dq-hero' },
              h('div', { className: 'dq-hero-main' },
                h('div', { className: 'dq-hero-title', 'data-dq': 'checkin-reward' }, rewardText),
                h('div', { className: 'dq-muted' },
                  '累计签到 ' + (data.totalCheckins || 0) + ' 次 · 本月已签 ' + (data.checkinCountThisMonth || 0) + ' 天'
                  + (data.totalQuotaAwardedYuan ? ' · 累计获得约 ¥' + data.totalQuotaAwardedYuan : '')
                )
              ),
              h('div', { className: 'dq-row' },
                h('button', {
                  'data-dq': 'checkin-refresh',
                  className: 'dq-btn',
                  disabled: loading || busy,
                  onClick: function () { load(true) }
                }, loading ? '刷新中…' : '刷新状态'),
                h('button', {
                  'data-dq': 'checkin-button',
                  className: 'dq-btn dq-btn-primary',
                  disabled: buttonDisabled,
                  onClick: doCheckin
                }, buttonText)
              )
            ),
            data.turnstileRequired ? h('div', { className: 'dq-msg dq-msg-warn' }, '站点当前开启了人机验证，请打开 Q AI 网站首页手动签到。') : null,
            data.checkinEnabled === false ? h('div', { className: 'dq-msg dq-msg-warn' }, '站点暂时没有开启签到功能。') : null,
            actionMsg ? h('div', { 'data-dq': 'checkin-msg', className: 'dq-msg dq-msg-' + actionMsg.kind, role: 'status' }, actionMsg.text) : null,
            data.quota && data.quota.available
              ? h('div', { 'data-dq': 'checkin-quota' },
                  h('div', { className: 'dq-stats' },
                    h('div', { className: 'dq-stat' },
                      h('div', { className: 'dq-stat-label' }, '当前可用（总）'),
                      h('div', { className: 'dq-stat-value' }, '¥' + (data.quota.totalYuan || '0.00'))
                    ),
                    h('div', { className: 'dq-stat' },
                      h('div', { className: 'dq-stat-label' }, '钱包本金'),
                      h('div', { className: 'dq-stat-value' }, '¥' + (data.quota.walletYuan || '0.00'))
                    ),
                    h('div', { className: 'dq-stat' },
                      h('div', { className: 'dq-stat-label' }, '限时额度'),
                      h('div', { className: 'dq-stat-value' }, '¥' + (data.quota.limitedYuan || '0.00'))
                    )
                  )
                )
              : h('div', { className: 'dq-msg dq-msg-warn', 'data-dq': 'checkin-quota-unavailable' },
                  (data.quota && data.quota.message) || '暂时无法显示当前额度（访问令牌可能缺少 profile:read 权限）。'
                ),
            data.records && data.records.length
              ? h('div', null,
                  h('div', { className: 'dq-muted', style: { marginBottom: 6 } }, '本月签到记录（最近 ' + data.records.length + ' 天）'),
                  h('div', { className: 'dq-records' },
                    data.records.map(function (r) {
                      return h('span', { key: r.date, className: 'dq-record' }, r.date.slice(5) + ' · ' + (r.yuan ? '¥' + r.yuan : r.quotaAwarded))
                    })
                  )
                )
              : null
          ) : null
        )
      }

      // ------------------------------------------------------------------ 公告面板

      function AnnouncementsPanel() {
        var dataState = React.useState(null)
        var data = dataState[0]
        var setData = dataState[1]
        var loadingState = React.useState(false)
        var loading = loadingState[0]
        var setLoading = loadingState[1]
        var errState = React.useState(null)
        var err = errState[0]
        var setErr = errState[1]
        var expState = React.useState({})
        var expanded = expState[0]
        var setExpanded = expState[1]

        var load = React.useCallback(function (force) {
          setLoading(true)
          api('/announcements' + (force ? '?refresh=1' : '')).then(function (r) {
            setLoading(false)
            if (r && r.ok) {
              setData(r.data || { items: [] })
              setErr(null)
            } else {
              setErr({ message: (r && r.message) || '读取公告失败，请稍后重试。' })
            }
          })
        }, [])

        React.useEffect(function () { load(false) }, [load])

        function toggle(id) {
          setExpanded(function (prev) {
            var next = {}
            for (var k in prev) if (Object.prototype.hasOwnProperty.call(prev, k) && k !== id) next[k] = prev[k]
            if (!prev[id]) next[id] = true
            return next
          })
        }

        var items = data && Array.isArray(data.items) ? data.items : []
        return h('section', { className: 'dq-card', 'data-dq': 'ann-card' },
          h('div', { className: 'dq-card-head' },
            h('div', null,
              h('div', { className: 'dq-card-title' }, '站点公告（只读）'),
              h('div', { className: 'dq-muted' }, '公开公告，不需要令牌；只读拉取，不会读取或修改你的个人已读状态。')
            ),
            h('button', { 'data-dq': 'ann-refresh', className: 'dq-btn', disabled: loading, onClick: function () { load(true) } }, loading ? '刷新中…' : '刷新公告')
          ),
          data && data.stale && data.warning ? h('div', { className: 'dq-msg dq-msg-warn', 'data-dq': 'ann-stale' }, data.warning) : null,
          err ? h('div', { className: 'dq-msg dq-msg-err', 'data-dq': 'ann-error', role: 'status' },
            err.message,
            h('div', { style: { marginTop: 6 } },
              h('button', { className: 'dq-btn', onClick: function () { load(true) } }, '重试')
            )
          ) : null,
          loading && !data ? h('div', { className: 'dq-spin' }, '正在读取公告…') : null,
          data
            ? h('div', { className: 'dq-ann-list', 'data-dq': 'ann-list' },
                items.length === 0
                  ? h('div', { className: 'dq-empty' }, '暂无公告。')
                  : items.map(function (item, index) {
                      var typeInfo = ANN_TYPES[item.type] || { label: item.type || '公告', tone: 'neutral' }
                      var content = String(item.content || '')
                      var isLong = content.length > 180
                      var itemKey = item.id || ('ann-' + index)
                      var isOpen = !!expanded[itemKey]
                      var shown = isLong && !isOpen ? content.slice(0, 180) + '…' : content
                      return h('article', { key: itemKey, className: 'dq-ann-item', 'data-dq': 'ann-item', 'data-ann-type': item.type || 'default' },
                        h('div', { className: 'dq-ann-meta' },
                          h(Pill, { tone: typeInfo.tone }, typeInfo.label),
                          h('span', null, formatAnnDate(item.publishDate))
                        ),
                        h('div', { className: 'dq-ann-content', 'data-dq': 'ann-content' }, shown),
                        isLong
                          ? h('button', { 'data-dq': 'ann-toggle', className: 'dq-ann-toggle', onClick: function () { toggle(itemKey) } }, isOpen ? '收起' : '展开全文')
                          : null
                      )
                    })
              )
            : null,
          data && !loading ? h('div', { className: 'dq-muted', 'data-dq': 'ann-count' }, '共 ' + (data.count !== undefined ? data.count : items.length) + ' 条公告' + (data.fetchedAt ? ' · 更新于 ' + new Date(data.fetchedAt).toLocaleTimeString() : '')) : null
        )
      }

      // ------------------------------------------------------------------ 密钥面板

      function copyText(text, done) {
        function fallback() {
          var ok = false
          try {
            var ta = document.createElement('textarea')
            ta.value = text
            ta.setAttribute('readonly', '')
            ta.style.position = 'fixed'
            ta.style.top = '-1000px'
            ta.style.opacity = '0'
            document.body.appendChild(ta)
            ta.select()
            ok = document.execCommand('copy')
            document.body.removeChild(ta)
          } catch (err) { ok = false }
          done(ok)
        }
        try {
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            navigator.clipboard.writeText(text).then(function () { done(true) }, fallback)
            return
          }
        } catch (err) { /* 走 fallback */ }
        fallback()
      }

      function KeysPanel(props) {
        var tokenConfigured = !!props.tokenConfigured
        var dataState = React.useState(null)
        var data = dataState[0]
        var setData = dataState[1]
        var loadingState = React.useState(false)
        var loading = loadingState[0]
        var setLoading = loadingState[1]
        var errState = React.useState(null)
        var err = errState[0]
        var setErr = errState[1]
        var nameState = React.useState('')
        var name = nameState[0]
        var setName = nameState[1]
        var unlimitedState = React.useState(true)
        var unlimited = unlimitedState[0]
        var setUnlimited = unlimitedState[1]
        var quotaState = React.useState('10')
        var quotaYuan = quotaState[0]
        var setQuotaYuan = quotaState[1]
        var creatingState = React.useState(false)
        var creating = creatingState[0]
        var setCreating = creatingState[1]
        var deletingState = React.useState(null)
        var deletingId = deletingState[0]
        var setDeletingId = deletingState[1]
        var confirmState = React.useState(null)
        var confirmId = confirmState[0]
        var setConfirmId = confirmState[1]
        var newKeyState = React.useState(null)
        var newKey = newKeyState[0]
        var setNewKey = newKeyState[1]
        var copiedState = React.useState(false)
        var copied = copiedState[0]
        var setCopied = copiedState[1]
        var msgState = React.useState(null)
        var msg = msgState[0]
        var setMsg = msgState[1]

        var load = React.useCallback(function (showLoading) {
          if (!tokenConfigured) {
            setData(null)
            setErr(null)
            setLoading(false)
            return
          }
          if (showLoading !== false) setLoading(true)
          api('/keys').then(function (r) {
            setLoading(false)
            if (r && r.ok) {
              setData(r.data || { items: [], total: 0 })
              setErr(null)
            } else {
              setErr({ message: (r && r.message) || '读取密钥列表失败，请稍后重试。', code: r && r.code, hint: r && r.hint })
            }
          })
        }, [tokenConfigured])

        React.useEffect(function () {
          setMsg(null)
          setNewKey(null)
          setConfirmId(null)
          load(true)
        }, [load])

        function createKey() {
          if (creating) return
          var cleanName = name.trim()
          if (!cleanName) {
            setMsg({ kind: 'err', text: '请填写密钥名称（例如 dsh-chat）。' })
            return
          }
          var payload = { name: cleanName, unlimitedQuota: unlimited }
          if (!unlimited) {
            var amount = Number(quotaYuan)
            if (!Number.isFinite(amount) || amount < 0) {
              setMsg({ kind: 'err', text: '额度必须是不小于 0 的数字（单位：元）。' })
              return
            }
            payload.quotaYuan = amount
          }
          setCreating(true)
          setMsg(null)
          setCopied(false)
          api('/keys', { method: 'POST', body: payload }).then(function (r) {
            setCreating(false)
            if (r && r.ok) {
              var d = r.data || {}
              if (d.oneTimeKey) {
                setNewKey({ key: d.oneTimeKey, name: d.name || cleanName, maskedKey: d.maskedKey || '' })
                setCopied(false)
                setMsg({ kind: 'ok', text: d.message || '密钥已创建。完整密钥只显示这一次，请立即复制保存。' })
              } else {
                setNewKey(null)
                setMsg({ kind: 'warn', text: d.oneTimeKeyNote || d.message || '密钥已创建，但站点当前版本没有在新建时返回完整密钥，请到 Q AI 网站「API 密钥」页面复制。' })
              }
              setName('')
              load(false)
            } else {
              setMsg({ kind: 'err', text: (r && r.message) || '新建密钥失败，请稍后重试。' })
            }
          })
        }

        function copyNewKey() {
          if (!newKey) return
          copyText(newKey.key, function (ok) {
            setCopied(!!ok)
            if (!ok) setMsg({ kind: 'err', text: '自动复制失败，请手动选中上方输入框里的密钥并复制。' })
          })
        }

        function deleteKey(item) {
          if (deletingId) return
          if (confirmId !== item.id) {
            setConfirmId(item.id)
            return
          }
          setConfirmId(null)
          setDeletingId(item.id)
          setMsg(null)
          api('/keys/' + item.id, { method: 'DELETE' }).then(function (r) {
            setDeletingId(null)
            if (r && r.ok) {
              setMsg({ kind: 'ok', text: '密钥「' + (item.name || item.id) + '」已删除。' })
              load(false)
            } else {
              setMsg({ kind: 'err', text: (r && r.message) || '删除密钥失败，请稍后重试。' })
              load(false)
            }
          })
        }

        if (!tokenConfigured) {
          return h('section', { className: 'dq-card', 'data-dq': 'keys-need-token' },
            h('div', { className: 'dq-card-title' }, 'API 密钥'),
            h('div', { className: 'dq-empty' }, '请先在上方绑定 Q AI 访问令牌，绑定后即可查看、新建、删除你自己的 API 密钥。')
          )
        }

        var items = data && Array.isArray(data.items) ? data.items : []
        return h(React.Fragment, null,
          newKey
            ? h('section', { className: 'dq-card dq-newkey', 'data-dq': 'newkey-box' },
                h('div', { className: 'dq-card-title' }, '新密钥（只显示这一次）'),
                h('div', { className: 'dq-muted' }, '请立即复制并妥善保存；关闭提示、切换页面或刷新后，将无法在这里再次看到完整密钥。'),
                h('div', { className: 'dq-field-row' },
                  h('input', {
                    'data-dq': 'newkey-value',
                    className: 'dq-input dq-mono',
                    readOnly: true,
                    value: newKey.key,
                    onFocus: function (e) { e.target.select() }
                  }),
                  h('button', { 'data-dq': 'newkey-copy', className: 'dq-btn dq-btn-primary', onClick: copyNewKey }, copied ? '已复制' : '复制密钥'),
                  h('button', { 'data-dq': 'newkey-dismiss', className: 'dq-btn', onClick: function () { setNewKey(null) } }, '我已保存，关闭')
                )
              )
            : null,
          h('section', { className: 'dq-card', 'data-dq': 'keys-card' },
            h('div', { className: 'dq-card-head' },
              h('div', null,
                h('div', { className: 'dq-card-title' }, 'API 密钥'),
                h('div', { className: 'dq-muted' }, '列出、新建、删除你自己的模型 API 密钥（sk- 开头）。列表里只显示脱敏密钥；本插件不申请查看完整密钥的权限。')
              ),
              h('button', { 'data-dq': 'keys-refresh', className: 'dq-btn', disabled: loading, onClick: function () { load(true) } }, loading ? '刷新中…' : '刷新列表')
            ),
            h('div', { className: 'dq-form' },
              h('div', { className: 'dq-form-row' },
                h('label', { className: 'dq-form-field' },
                  h('span', { className: 'dq-form-label' }, '密钥名称'),
                  h('input', {
                    'data-dq': 'key-name',
                    className: 'dq-input',
                    type: 'text',
                    maxLength: 50,
                    placeholder: '例如：dsh-chat',
                    value: name,
                    onChange: function (e) { setName(e.target.value) },
                    onKeyDown: function (e) { if (e.key === 'Enter') createKey() }
                  })
                ),
                h('label', { className: 'dq-check' },
                  h('input', {
                    'data-dq': 'key-unlimited',
                    type: 'checkbox',
                    checked: unlimited,
                    onChange: function (e) { setUnlimited(e.target.checked) }
                  }),
                  h('span', null, '无限额度（不限额）')
                ),
                !unlimited
                  ? h('label', { className: 'dq-form-field', style: { flex: '0 1 150px' } },
                      h('span', { className: 'dq-form-label' }, '额度（元）'),
                      h('input', {
                        'data-dq': 'key-quota',
                        className: 'dq-input',
                        type: 'number',
                        min: '0',
                        step: '1',
                        value: quotaYuan,
                        onChange: function (e) { setQuotaYuan(e.target.value) }
                      })
                    )
                  : null,
                h('button', { 'data-dq': 'key-create', className: 'dq-btn dq-btn-primary', disabled: creating || !name.trim(), onClick: createKey }, creating ? '创建中…' : '新建密钥')
              ),
              h('div', { className: 'dq-muted' }, '新建时如果站点一次性返回完整密钥，会在这里显示一次；否则请到 Q AI 网站「API 密钥」页面复制。')
            ),
            msg ? h('div', { 'data-dq': 'keys-msg', className: 'dq-msg dq-msg-' + msg.kind, role: 'status' }, msg.text) : null,
            err ? h('div', { className: 'dq-msg dq-msg-err', 'data-dq': 'keys-error', role: 'status' }, err.message) : null,
            loading && !data ? h('div', { className: 'dq-spin' }, '正在读取密钥列表…') : null,
            data
              ? (items.length === 0
                  ? h('div', { className: 'dq-empty', 'data-dq': 'keys-empty' }, '当前账户还没有 API 密钥。填好名称后点击「新建密钥」即可创建。')
                  : h('div', { className: 'dq-ann-list', 'data-dq': 'keys-list' },
                      items.map(function (item) {
                        var confirming = confirmId === item.id
                        return h('div', { key: item.id, className: 'dq-key-row', 'data-dq': 'key-row', 'data-key-id': String(item.id) },
                          h('div', { className: 'dq-key-main' },
                            h('div', { className: 'dq-key-name' },
                              item.name || '（未命名）',
                              h(Pill, { tone: item.status === 1 ? 'ok' : (item.status === 2 ? 'neutral' : 'warn') }, item.statusLabel)
                            ),
                            h('div', { className: 'dq-mono dq-muted', 'data-dq': 'key-masked' }, item.maskedKey || '（无脱敏密钥）')
                          ),
                          h('div', { className: 'dq-key-meta' },
                            h('span', null, item.unlimitedQuota ? '无限额度' : '剩余额度 ' + item.remainQuota),
                            h('span', null, '创建于 ' + formatDate(item.createdTime))
                          ),
                          h('button', {
                            'data-dq': 'key-delete',
                            className: confirming ? 'dq-btn dq-btn-danger' : 'dq-btn dq-btn-ghost',
                            disabled: deletingId === item.id,
                            onClick: function () { deleteKey(item) }
                          }, deletingId === item.id ? '删除中…' : (confirming ? '确认删除？' : '删除'))
                        )
                      })
                    ))
              : null,
            data && !loading ? h('div', { className: 'dq-muted', 'data-dq': 'keys-count' }, '共 ' + (data.total !== undefined ? data.total : items.length) + ' 个 API 密钥') : null
          )
        )
      }

      // ------------------------------------------------------------------ 订阅面板

      function fmtResetAt(seconds) {
        var n = Number(seconds)
        if (!Number.isFinite(n)) return '站点未提供重置时间'
        if (n === 0) return '暂无消费，窗口未开始计时'
        try {
          var d = new Date(n * 1000)
          if (isNaN(d.getTime())) return '重置时间不可用'
          var y = d.getFullYear()
          var m = String(d.getMonth() + 1).padStart(2, '0')
          var day = String(d.getDate()).padStart(2, '0')
          var hh = String(d.getHours()).padStart(2, '0')
          var mm = String(d.getMinutes()).padStart(2, '0')
          var ss = String(d.getSeconds()).padStart(2, '0')
          return y + '-' + m + '-' + day + ' ' + hh + ':' + mm + ':' + ss
        } catch (err) { return '重置时间不可用' }
      }

      function pctText(value, fallback) {
        if (value === null || value === undefined || value === '' || !Number.isFinite(Number(value))) return fallback || '—'
        return Number(value).toFixed(1) + '%'
      }

      function QuotaBar(props) {
        var title = props.title
        var w = props.win || { enabled: false }
        if (!w.enabled) {
          return h('div', { className: 'dq-empty', 'data-dq': props['data-dq'] || '' }, '站点未提供' + title + '窗口数据（可能未配置或暂无消费）。')
        }
        var usedPct = Number.isFinite(Number(w.usedPct)) ? Number(w.usedPct) : null
        var remainingPct = Number.isFinite(Number(w.remainingPct)) ? Number(w.remainingPct) : null
        var barWidth = usedPct === null ? 0 : Math.max(0, Math.min(100, usedPct))
        return h('div', { className: 'dq-bar-wrap', 'data-dq': props['data-dq'] || '' },
          h('div', { className: 'dq-bar-head' },
            h('span', null, title),
            h('span', { className: 'dq-pct' }, '剩余 ' + (w.remainingText || pctText(remainingPct, '—')))
          ),
          h('div', { className: 'dq-bar', 'data-danger': usedPct !== null && usedPct >= 90 ? 'true' : 'false', role: 'img', 'aria-label': title + '已用 ' + (w.usedText || '—') },
            h('div', { className: 'dq-bar-fill', style: { width: barWidth + '%' } })
          ),
          h('div', { className: 'dq-muted' },
            '已用 ' + (w.usedText || pctText(usedPct, '—')) + ' · 剩余 ' + (w.remainingText || pctText(remainingPct, '—')) + ' · 重置：' + fmtResetAt(w.resetAt)
          )
        )
      }

      function PrefSwitch(props) {
        var busy = !!props.busy
        var enabled = props.canWrite !== false && !busy
        return h('button', {
          'data-dq': props['data-dq'],
          className: 'dq-switch',
          role: 'switch',
          type: 'button',
          'aria-checked': props.checked ? 'true' : 'false',
          'aria-label': props.label,
          disabled: !enabled,
          onClick: function () { if (enabled) props.onToggle(props.checked !== true) }
        })
      }

      function SubscriptionPanel(props) {
        var tokenConfigured = !!props.tokenConfigured
        var dataState = React.useState(null)
        var data = dataState[0]
        var setData = dataState[1]
        var loadingState = React.useState(false)
        var loading = loadingState[0]
        var setLoading = loadingState[1]
        var errState = React.useState(null)
        var err = errState[0]
        var setErr = errState[1]
        var writeState = React.useState(null)
        var canWrite = writeState[0]
        var setCanWrite = writeState[1]
        var msgState = React.useState(null)
        var msg = msgState[0]
        var setMsg = msgState[1]
        var busyState = React.useState('')
        var busyField = busyState[0]
        var setBusyField = busyState[1]

        var load = React.useCallback(function (showLoading) {
          if (!tokenConfigured) {
            setData(null)
            setErr(null)
            setCanWrite(null)
            setLoading(false)
            return
          }
          if (showLoading !== false) setLoading(true)
          api('/subscription').then(function (r) {
            setLoading(false)
            if (r && r.ok) {
              setData(r.data || {})
              setErr(null)
            } else {
              setErr({ message: (r && r.message) || '读取订阅失败，请稍后重试。', code: r && r.code, hint: r && r.hint })
            }
          })
          api('/subscription/can-write').then(function (r) {
            if (r && r.ok) setCanWrite(r.data || { canWrite: false })
            else setCanWrite({ canWrite: false, message: (r && r.message) || '开关当前不可用。' })
          })
        }, [tokenConfigured])

        React.useEffect(function () {
          setMsg(null)
          load(true)
        }, [load])

        function toggle(field, next) {
          if (busyField) return
          if (!canWrite || canWrite.canWrite !== true) {
            setMsg({ kind: 'warn', text: '开关当前不可修改：访问令牌缺少 subscription:write（或站点未开放该权限）。请到 Q AI 网站「安全 → 访问令牌」勾选 subscription:write 后重新保存。' })
            return
          }
          setBusyField(field)
          setMsg(null)
          api('/subscription/preference', { method: 'POST', body: { field: field, value: next } }).then(function (r) {
            setBusyField('')
            if (r && r.ok) {
              var d = r.data || {}
              setMsg({ kind: 'ok', text: d.message || '开关已保存并核对生效。' })
              if (d.preferences && data) {
                setData(function (prev) {
                  var nextData = Object.assign({}, prev || {})
                  nextData.preferences = d.preferences
                  if (d.billingPreference !== undefined) nextData.billingPreference = d.billingPreference
                  return nextData
                })
              }
              if (d.overview) setData(d.overview)
            } else {
              setMsg({ kind: 'err', text: (r && r.message) || '保存开关失败，请稍后重试。' })
            }
            load(false)
          })
        }

        if (!tokenConfigured) {
          return h('section', { className: 'dq-card', 'data-dq': 'sub-need-token' },
            h('div', { className: 'dq-card-title' }, '订阅'),
            h('div', { className: 'dq-empty' }, '请先在上方绑定 Q AI 访问令牌，绑定后即可查看订阅、窗口用量与重置卡。')
          )
        }

        var prefs = data && data.preferences ? data.preferences : { autoRefillCard: false, windowOverflowToWallet: false }
        var refill = data && data.refill ? data.refill : { window5h: 0, week: 0 }
        var hasSub = !!(data && data.hasActiveSubscription)
        return h('section', { className: 'dq-card', 'data-dq': 'sub-card' },
          h('div', { className: 'dq-card-head' },
            h('div', null,
              h('div', { className: 'dq-card-title' }, '订阅与额度窗口'),
              h('div', { className: 'dq-muted' }, '只读显示站点口径的百分比与重置时间；插件里不做购买/换卡/支付。')
            ),
            h('button', { 'data-dq': 'sub-refresh', className: 'dq-btn', disabled: loading, onClick: function () { load(true) } }, loading ? '刷新中…' : '刷新')
          ),
          loading && !data ? h('div', { className: 'dq-spin' }, '正在读取订阅…') : null,
          err ? h('div', { className: 'dq-msg dq-msg-err', 'data-dq': 'sub-error', role: 'status' },
            err.message,
            err.hint ? h('div', { style: { marginTop: 4 } }, h('a', { className: 'dq-link', href: String(err.hint).indexOf('http') === 0 ? err.hint : CFG.securityUrl, target: '_blank', rel: 'noopener noreferrer' }, '打开相关页面 ↗')) : null
          ) : null,
          data ? h(React.Fragment, null,
            h('div', { className: 'dq-row', 'data-dq': 'sub-plan-row' },
              hasSub ? h(Pill, { tone: 'ok' }, '生效中') : h(Pill, { tone: 'warn' }, '暂无生效订阅'),
              h('span', { 'data-dq': 'sub-plan-title', style: { fontWeight: 600 } }, hasSub ? (data.planTitle || '当前订阅（站点未提供套餐名）') : '暂无生效订阅'),
              !hasSub ? h('a', { className: 'dq-link', 'data-dq': 'sub-buy-link', href: CFG.siteUrl + '/subscription', target: '_blank', rel: 'noopener noreferrer' }, '去 Q AI 站点查看/购买套餐 ↗') : null
            ),
            hasSub ? h('div', { className: 'dq-muted' }, '生效订阅数：' + (data.subscriptionCount || 0) + '；以下比例与重置时间直接来自站点接口，插件不做金额换算。') : null,
            h('div', { className: 'dq-form' },
              h(QuotaBar, { title: '周额度', win: data.week, 'data-dq': 'sub-week' }),
              h(QuotaBar, { title: '5 小时窗口', win: data.window5h, 'data-dq': 'sub-window5h' })
            ),
            h('div', { className: 'dq-row', 'data-dq': 'sub-refill-row' },
              h('span', { className: 'dq-card-title', style: { fontSize: 13 } }, '重置卡'),
              h('span', { className: 'dq-chip', 'data-dq': 'refill-5h' }, '5 小时重置卡：' + (refill.window5h || 0) + ' 张'),
              h('span', { className: 'dq-chip', 'data-dq': 'refill-week' }, '周额度重置卡：' + (refill.week || 0) + ' 张'),
              h(Pill, { tone: (refill.autoRefillEnabled || prefs.autoRefillCard) ? 'ok' : 'neutral' }, '自动使用重置卡：' + ((refill.autoRefillEnabled || prefs.autoRefillCard) ? '开' : '关'))
            ),
            refill.available === false && refill.message ? h('div', { className: 'dq-msg dq-msg-warn' }, refill.message) : null,
            h('div', { className: 'dq-form', 'data-dq': 'sub-prefs' },
              h('div', { className: 'dq-pref-row' },
                h('div', { className: 'dq-pref-main' },
                  h('div', { className: 'dq-pref-title' }, '限额后自动使用重置卡（优先于扣余额）'),
                  h('div', { className: 'dq-pref-sub' }, 'auto_refill_card：限额后自动使用重置卡，而不是先扣钱包本金。')
                ),
                h(PrefSwitch, {
                  'data-dq': 'switch-auto-refill',
                  label: '限额后自动使用重置卡（优先于扣余额）',
                  checked: prefs.autoRefillCard === true,
                  busy: busyField === 'autoRefillCard',
                  canWrite: canWrite && canWrite.canWrite === true,
                  onToggle: function (next) { toggle('autoRefillCard', next) }
                })
              ),
              h('div', { className: 'dq-pref-row' },
                h('div', { className: 'dq-pref-main' },
                  h('div', { className: 'dq-pref-title' }, '5 小时窗口用完后继续使用余额'),
                  h('div', { className: 'dq-pref-sub' }, 'window_overflow_to_wallet：5 小时窗口用完后是否继续按原价从钱包余额扣费。')
                ),
                h(PrefSwitch, {
                  'data-dq': 'switch-window-overflow',
                  label: '5 小时窗口用完后继续使用余额',
                  checked: prefs.windowOverflowToWallet === true,
                  busy: busyField === 'windowOverflowToWallet',
                  canWrite: canWrite && canWrite.canWrite === true,
                  onToggle: function (next) { toggle('windowOverflowToWallet', next) }
                })
              )
            ),
            canWrite && canWrite.canWrite !== true ? h('div', { className: 'dq-msg dq-msg-warn', 'data-dq': 'sub-write-warn' },
              (canWrite.message || '开关当前不可修改：访问令牌缺少 subscription:write 或站点未开放该权限。') + ' 如需修改，请到 Q AI 网站「安全 → 访问令牌」勾选 subscription:write 后重新保存令牌。'
            ) : null,
            canWrite && canWrite.canWrite === true && data.billingPreference ? h('div', { className: 'dq-muted' }, 'billing_preference：' + data.billingPreference + '（保存开关时会保留当前值）') : null,
            msg ? h('div', { 'data-dq': 'sub-msg', className: 'dq-msg dq-msg-' + msg.kind, role: 'status' }, msg.text) : null,
            Array.isArray(data.messages) && data.messages.length && !hasSub ? h('div', { className: 'dq-muted' }, data.messages.join(' ')) : null
          ) : null
        )
      }

      // ------------------------------------------------------------------ 用量面板

      function UsageSummaryCard(props) {
        var s = props.summary || {}
        var title = props.title
        var empty = !s.requestCount
        var cost = s.totalCostYuan ? '约 ¥' + s.totalCostYuan : '—'
        var latency = s.avgFirstTokenSec ? s.avgFirstTokenSec + ' 秒' : '暂无数据'
        var latNote = s.latencySamples ? '（基于最近 ' + s.latencySamples + ' 条含首字延迟的请求）' : ''
        return h('div', { className: 'dq-usage-card', 'data-dq': props['data-dq'] },
          h('div', { className: 'dq-usage-card-title' }, title),
          empty
            ? h('div', { className: 'dq-empty', 'data-dq': 'usage-empty-summary' }, (s.message || '暂无请求记录') + (s.source === 'logs' ? '（按最近日志统计，可能不完整）' : ''))
            : h(React.Fragment, null,
                h('div', { className: 'dq-usage-kv' }, h('span', null, '请求数'), h('b', null, String(s.requestCount || 0) + ' 次')),
                h('div', { className: 'dq-usage-kv' }, h('span', null, '总 tokens'), h('b', null, String(s.totalTokens || 0))),
                h('div', { className: 'dq-usage-kv' }, h('span', null, '总花费（按站点额度换算）'), h('b', null, cost)),
                h('div', { className: 'dq-usage-kv' }, h('span', null, '平均首字延迟'), h('b', null, latency))
              ),
          s.latencySamples && !empty ? h('div', { className: 'dq-muted' }, latNote) : null,
          h('div', { className: 'dq-muted' }, s.message || '')
        )
      }

      function UsagePanel(props) {
        var tokenConfigured = !!props.tokenConfigured
        var dataState = React.useState(null)
        var data = dataState[0]
        var setData = dataState[1]
        var loadingState = React.useState(false)
        var loading = loadingState[0]
        var setLoading = loadingState[1]
        var errState = React.useState(null)
        var err = errState[0]
        var setErr = errState[1]

        var load = React.useCallback(function (showLoading) {
          if (!tokenConfigured) {
            setData(null)
            setErr(null)
            setLoading(false)
            return
          }
          if (showLoading !== false) setLoading(true)
          api('/usage').then(function (r) {
            setLoading(false)
            if (r && r.ok) {
              setData(r.data || {})
              setErr(null)
            } else {
              setErr({ message: (r && r.message) || '读取用量失败，请稍后重试。', code: r && r.code, hint: r && r.hint })
            }
          })
        }, [tokenConfigured])

        React.useEffect(function () { load(true) }, [load])

        if (!tokenConfigured) {
          return h('section', { className: 'dq-card', 'data-dq': 'usage-need-token' },
            h('div', { className: 'dq-card-title' }, '最近使用情况'),
            h('div', { className: 'dq-empty' }, '请先在上方绑定 Q AI 访问令牌，绑定后即可查看最近请求与用量汇总。')
          )
        }

        var issues = data && data.issues ? data.issues : { total: 0, failedCount: 0, bigContextCount: 0, slowFirstTokenCount: 0 }
        var logs = data && Array.isArray(data.logs) ? data.logs : []
        var limits = data && data.limits ? data.limits : { contextWarnTokens: 32000, contextHighTokens: 64000, firstTokenWarnMs: 5000, firstTokenSlowMs: 10000, cacheLowHitPct: 20 }
        return h('section', { className: 'dq-card', 'data-dq': 'usage-card' },
          h('div', { className: 'dq-card-head' },
            h('div', null,
              h('div', { className: 'dq-card-title' }, '最近使用情况（只读）'),
              h('div', { className: 'dq-muted' }, '手动刷新，不做后台轮询。只展示你请求的模型名与白名单用量字段，不展示渠道/上游/令牌等敏感信息。')
            ),
            h('button', { 'data-dq': 'usage-refresh', className: 'dq-btn', disabled: loading, onClick: function () { load(true) } }, loading ? '刷新中…' : '刷新用量')
          ),
          loading && !data ? h('div', { className: 'dq-spin' }, '正在读取最近用量…') : null,
          err ? h('div', { className: 'dq-msg dq-msg-err', 'data-dq': 'usage-error', role: 'status' },
            err.message,
            err.hint ? h('div', { style: { marginTop: 4 } }, h('a', { className: 'dq-link', href: String(err.hint).indexOf('http') === 0 ? err.hint : CFG.securityUrl, target: '_blank', rel: 'noopener noreferrer' }, '打开相关页面 ↗')) : null
          ) : null,
          data ? h(React.Fragment, null,
            data.dataWarning ? h('div', { className: 'dq-msg dq-msg-warn', 'data-dq': 'usage-data-warning' }, data.dataWarning) : null,
            h('div', { className: 'dq-usage-summary' },
              h(UsageSummaryCard, { title: '今日', summary: data.summary && data.summary.today, 'data-dq': 'usage-today' }),
              h(UsageSummaryCard, { title: '近 7 天', summary: data.summary && data.summary.week, 'data-dq': 'usage-week' })
            ),
            issues.total > 0
              ? h('div', { className: 'dq-row', 'data-dq': 'usage-issues' },
                  h('span', { className: 'dq-muted' }, '最近 ' + issues.total + ' 条请求提示：'),
                  h(Pill, { tone: issues.failedCount > 0 ? 'err' : 'neutral' }, '失败 ' + issues.failedCount + ' 条'),
                  h(Pill, { tone: issues.bigContextCount > 0 ? 'warn' : 'neutral' }, '上下文≥32k ' + issues.bigContextCount + ' 条'),
                  h(Pill, { tone: issues.slowFirstTokenCount > 0 ? 'warn' : 'neutral' }, '首字延迟≥5s ' + issues.slowFirstTokenCount + ' 条')
                )
              : null,
            logs.length === 0
              ? h('div', { className: 'dq-empty', 'data-dq': 'usage-empty' }, '暂无请求记录（最近没有使用日志）。')
              : h('div', { className: 'dq-ann-list', 'data-dq': 'usage-list' },
                  logs.map(function (item, index) {
                    return h('article', { key: String(item.time) + '-' + index, className: 'dq-usage-row', 'data-dq': 'usage-row', 'data-status': item.status },
                      h('div', { className: 'dq-usage-row-head' },
                        h('span', { className: 'dq-usage-time', 'data-dq': 'usage-time' }, item.timeText),
                        h('span', { className: 'dq-usage-model', 'data-dq': 'usage-model' }, item.modelName || '（未命名模型）'),
                        h('span', { 'data-dq': 'usage-status' }, h(Pill, { tone: item.status === 'failed' ? 'err' : 'ok' }, item.statusLabel)),
                        h('span', { className: 'dq-muted', 'data-dq': 'usage-cost', style: { marginLeft: 'auto' } }, item.costYuan ? '花费约 ¥' + item.costYuan : '花费 —')
                      ),
                      h('div', { className: 'dq-usage-metrics' },
                        h('span', { 'data-dq': 'usage-input' }, '输入（上下文）', h('b', null, String(item.promptTokens)), ' tokens'),
                        h('span', { 'data-dq': 'usage-output' }, '输出', h('b', null, String(item.completionTokens)), ' tokens'),
                        h('span', { 'data-dq': 'usage-cache' }, '缓存命中', h('b', null, String(item.cacheHitTokens)), ' tokens（' + item.cacheHitRateText + '）'),
                        h('span', { 'data-dq': 'usage-frt' }, '首字延迟', h('b', null, item.firstTokenSec ? item.firstTokenSec + ' 秒' : '—')),
                        h('span', { 'data-dq': 'usage-duration' }, '总耗时', h('b', null, String(item.useTimeSec)), ' 秒'),
                        item.speedTps ? h('span', { 'data-dq': 'usage-speed' }, '速度', h('b', null, item.speedTps), ' tokens/秒') : null
                      ),
                      Array.isArray(item.hints) && item.hints.length
                        ? h('div', { className: 'dq-usage-hints' },
                            item.hints.map(function (hint, i) { return h('div', { key: i, className: 'dq-usage-hint', 'data-dq': 'usage-hint' }, hint) })
                          )
                        : null
                    )
                  })
                ),
            h('div', { className: 'dq-muted' }, '提示阈值：上下文 ≥' + Math.round(limits.contextWarnTokens / 1000) + 'k/≥' + Math.round(limits.contextHighTokens / 1000) + 'k、首字延迟 ≥' + (limits.firstTokenWarnMs / 1000) + 's/≥' + (limits.firstTokenSlowMs / 1000) + 's、上下文较大且缓存命中率 <' + limits.cacheLowHitPct + '%。这些只是经验提醒，不代表模型上限。')
          ) : null
        )
      }

      // ------------------------------------------------------------------ 主页面

      function renderPanel(feature, tokenConfigured) {
        if (feature === 'checkin') return h(CheckinPanel, { tokenConfigured: tokenConfigured })
        if (feature === 'announcements') return h(AnnouncementsPanel, null)
        if (feature === 'keys') return h(KeysPanel, { tokenConfigured: tokenConfigured })
        if (feature === 'subscription') return h(SubscriptionPanel, { tokenConfigured: tokenConfigured })
        if (feature === 'usage') return h(UsagePanel, { tokenConfigured: tokenConfigured })
        return null
      }

      function featureLabel(feature) {
        var labels = CFG.featureLabels || {}
        return labels[feature] || feature
      }

      function QaiPage(_props) {
        useStyles()
        var features = CFG.features || []
        var needToken = !!CFG.tokenRequired
        var tokenState = React.useState(null)
        var tokenInfo = tokenState[0]
        var setTokenInfo = tokenState[1]
        var loadToken = React.useCallback(function () {
          if (!needToken) return
          api('/token').then(function (r) {
            if (r && r.ok) setTokenInfo(r.data || { configured: false })
            else setTokenInfo({ configured: false, loadError: (r && r.message) || '读取令牌状态失败。' })
          })
        }, [needToken])
        React.useEffect(function () { loadToken() }, [loadToken])

        var tabState = React.useState(features[0])
        var tab = tabState[0]
        var setTab = tabState[1]
        var tokenConfigured = !!(tokenInfo && tokenInfo.configured)
        var active = features.indexOf(tab) >= 0 ? tab : features[0]

        return h('div', { className: 'dq-root', 'data-dq': 'root', 'data-dq-plugin': CFG.name },
          h('div', { className: 'dq-head' },
            h('h2', { className: 'dq-title' }, CFG.title),
            h('p', { className: 'dq-sub' }, CFG.subtitle)
          ),
          needToken
            ? h(TokenPanel, {
                tokenInfo: tokenInfo,
                onChanged: function (info) {
                  setTokenInfo(info && typeof info === 'object' ? info : { configured: false })
                }
              })
            : null,
          features.length > 1
            ? h('div', { className: 'dq-tabs', role: 'tablist' },
                features.map(function (feature) {
                  var isActive = feature === active
                  return h('button', {
                    key: feature,
                    'data-dq': 'tab-' + feature,
                    role: 'tab',
                    'aria-selected': isActive ? 'true' : 'false',
                    'data-active': isActive ? 'true' : 'false',
                    className: 'dq-tab',
                    onClick: function () { setTab(feature) }
                  }, featureLabel(feature))
                })
              )
            : null,
          renderPanel(active, tokenConfigured),
          h('div', { className: 'dq-foot' },
            h('span', null, '只连接 Q AI 主入口：' + CFG.siteUrl),
            h('span', null, '·'),
            h('span', null, '令牌只保存在本机 DSH 凭据存储，不写入日志、聊天记录、工具输出或仓库'),
            h('span', null, '·'),
            h('span', null, 'v' + CFG.version)
          )
        )
      }

      exports.inject = ['slots']
      exports.apply = function (ctx) {
        if (!ctx || !ctx.slots || typeof ctx.slots.inject !== 'function' || typeof ctx.slots.register !== 'function') return
        ctx.slots.inject('settings.section', function () {
          return ctx.slots.register({
            name: 'settings.section',
            id: CFG.sectionId,
            order: CFG.order,
            label: function () { return CFG.label }
          }, QaiPage)
        })
      }
      return module.exports
    }
  })
})()
