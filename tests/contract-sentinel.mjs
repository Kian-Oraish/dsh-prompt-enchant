// ============================================================================
// 框架契约哨兵(Contract Sentinel) · dsh-prompt-enhance v1.0.0
// ----------------------------------------------------------------------------
// 将插件依赖的 DSH 框架契约写成可执行断言，同时兼容：
//   · 目录树（DSH_FRAMEWORK_DIR / ~/.dsh/framework-mirror-* / 全局 npm / profile）
//   · 只读 app.asar（DSH_ASAR / /Applications/DeepSeek Harness.app/Contents/Resources/app.asar）
//   · DSH 0.3.0+ 载体（dsh-cordis-host-runner/lib/types/api-catalog.js + connection.admit）
//   · DSH 0.2.x 载体（dsh-tool-cordis/lib/types/api-catalog.js + connection.requestRejection）
//
// 用法:
//   node tests/contract-sentinel.mjs
//   npm test
//   PE_SKIP_SENTINEL=1 npm test
// ============================================================================
import { existsSync, openSync, readFileSync, readSync, readdirSync, closeSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { homedir } from 'node:os'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const PKG_DIR = join(HERE, '..')
const pkg = JSON.parse(readFileSync(join(PKG_DIR, 'package.json'), 'utf8'))

const DEFAULT_ASAR = '/Applications/DeepSeek Harness.app/Contents/Resources/app.asar'
const ASAR_FW_PREFIX = 'dsh/node_modules/@deepseek-ai/'

const results = []
function check(id, title, fn) {
  try {
    const detail = fn()
    results.push({ id, title, ok: true, detail: detail === undefined ? '' : String(detail) })
  } catch (err) {
    results.push({ id, title, ok: false, detail: String(err && err.message !== undefined ? err.message : err) })
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

// ---------------------------------------------------------------------------
// 最小 semver（含 prerelease 语义，兼容 includePrerelease: true）
// ---------------------------------------------------------------------------
function parseVersion(text) {
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(String(text).trim())
  if (m === null) return null
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] === undefined ? [] : m[4].split('.') }
}
function compareVersion(a, b) {
  const va = parseVersion(a)
  const vb = parseVersion(b)
  if (va === null || vb === null) return 0
  for (const k of ['major', 'minor', 'patch']) {
    if (va[k] !== vb[k]) return va[k] < vb[k] ? -1 : 1
  }
  if (va.pre.length === 0 && vb.pre.length === 0) return 0
  if (va.pre.length === 0) return 1
  if (vb.pre.length === 0) return -1
  for (let i = 0; i < Math.max(va.pre.length, vb.pre.length); i += 1) {
    const x = va.pre[i]
    const y = vb.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    const nx = /^\d+$/.test(x) ? Number(x) : null
    const ny = /^\d+$/.test(y) ? Number(y) : null
    if (nx !== null && ny !== null) { if (nx !== ny) return nx < ny ? -1 : 1; continue }
    if (nx !== null) return -1
    if (ny !== null) return 1
    if (x !== y) return x < y ? -1 : 1
  }
  return 0
}
function minimalSatisfies(version, range) {
  const clean = String(range).trim()
  if (clean === '' || clean === '*') return true
  for (const branch of clean.split('||').map((p) => p.trim())) {
    if (branch === '') continue
    const parts = branch.split(/\s+/).filter(Boolean)
    let ok = true
    for (const part of parts) {
      const m = /^(>=|<=|>|<|=)?(.+)$/.exec(part)
      if (m === null) { ok = false; break }
      const op = m[1] ?? '='
      let target = m[2].trim()
      if (/^\d+\.\d+\.x$/.test(target)) target = target.replace(/\.x$/, '.0')
      if (/^\d+\.\d+$/.test(target)) target = `${target}.0`
      if (parseVersion(target) === null) { ok = false; break }
      const cmp = compareVersion(version, target)
      if (op === '>=' && !(cmp >= 0)) ok = false
      else if (op === '>' && !(cmp > 0)) ok = false
      else if (op === '<=' && !(cmp <= 0)) ok = false
      else if (op === '<' && !(cmp < 0)) ok = false
      else if (op === '=' && cmp !== 0) ok = false
      if (!ok) break
    }
    if (ok) return true
  }
  return false
}

// ---------------------------------------------------------------------------
// 最小只读 ASAR 读取器（无第三方依赖，兼容 Electron runtime）
// ---------------------------------------------------------------------------
function openAsarSource(asarFile) {
  const prevNoAsar = process.noAsar
  process.noAsar = true
  let fd
  try {
    fd = openSync(asarFile, 'r')
  } finally {
    process.noAsar = prevNoAsar
  }
  const head = Buffer.alloc(16)
  readSync(fd, head, 0, 16, 0)
  const jsonSize = head.readUInt32LE(12)
  const jsonBuf = Buffer.alloc(jsonSize)
  readSync(fd, jsonBuf, 0, jsonSize, 16)
  const header = JSON.parse(jsonBuf.toString('utf8').replace(/\0+$/, ''))
  const dataOffset = 8 + head.readUInt32LE(4)

  const index = new Map()
  const walk = (node, prefix = '') => {
    for (const [name, val] of Object.entries(node.files ?? {})) {
      const p = prefix ? `${prefix}/${name}` : name
      if (val.files) walk(val, p)
      else index.set(p, { size: val.size, offset: Number(val.offset) })
    }
  }
  walk(header)

  return {
    kind: 'asar',
    label: `${asarFile}#${ASAR_FW_PREFIX}`,
    exists(relPath) {
      return index.has(ASAR_FW_PREFIX + relPath)
    },
    read(relPath) {
      const entry = index.get(ASAR_FW_PREFIX + relPath)
      assert(entry !== undefined, `ASAR 中不存在 ${relPath} —— 包被改名或移除?`)
      const buf = Buffer.alloc(entry.size)
      readSync(fd, buf, 0, entry.size, dataOffset + entry.offset)
      return buf.toString('utf8')
    },
    close() {
      try { closeSync(fd) } catch { /* ignore */ }
    },
  }
}

function openDirSource(dir) {
  return {
    kind: 'dir',
    label: dir,
    exists(relPath) {
      return existsSync(join(dir, relPath))
    },
    read(relPath) {
      const full = join(dir, relPath)
      assert(existsSync(full), `框架中不存在 ${relPath} —— 包被改名或移除?`)
      return readFileSync(full, 'utf8')
    },
    close() {},
  }
}

function markerOk(src) {
  return src.exists('dsh-client-connection/package.json') && src.exists('dsh-host-webserver/package.json')
}

function findFrameworkSource() {
  const tried = []
  const override = process.env.DSH_FRAMEWORK_DIR
  if (typeof override === 'string' && override.length > 0) {
    tried.push(override)
    const s = openDirSource(override)
    if (markerOk(s)) return s
    throw new Error(`DSH_FRAMEWORK_DIR 不含完整框架(缺 dsh-client-connection / dsh-host-webserver): ${override}`)
  }

  const home = process.env.HOME || homedir()
  const candidates = []

  // 1) 本地 framework-mirror-* 镜像（按版本降序）
  const dshDir = join(home, '.dsh')
  if (existsSync(dshDir)) {
    try {
      const mirrors = readdirSync(dshDir)
        .filter((e) => e.startsWith('framework-mirror-'))
        .sort((a, b) => compareVersion(b.slice('framework-mirror-'.length), a.slice('framework-mirror-'.length)))
      for (const m of mirrors) candidates.push(join(dshDir, m, 'node_modules', '@deepseek-ai'))
    } catch { /* ignore */ }
  }

  // 2) 全局 npm 根
  try {
    const globalRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
    candidates.push(join(globalRoot, '@deepseek-ai', 'dsh', 'node_modules', '@deepseek-ai'))
  } catch { /* ignore */ }

  // 3) 各 profile
  if (home) {
    for (const profile of ['desktop', 'web', 'default']) {
      candidates.push(join(home, '.dsh', 'profiles', profile, 'node_modules', '@deepseek-ai'))
    }
    candidates.push(join(home, '.dsh', 'profiles', 'node_modules', '@deepseek-ai'))
  }

  // 4) 相对本插件解析
  try {
    const req = createRequire(join(PKG_DIR, 'package.json'))
    const toolsPkg = req.resolve('@deepseek-ai/dsh-tools/package.json')
    candidates.push(dirname(dirname(toolsPkg)))
  } catch { /* ignore */ }

  for (const dir of candidates) {
    tried.push(dir)
    if (!existsSync(dir)) continue
    const s = openDirSource(dir)
    if (markerOk(s)) return s
  }

  // 5) 直接只读打开 DSH 桌面版 app.asar
  const asarCandidates = []
  if (typeof process.env.DSH_ASAR === 'string' && process.env.DSH_ASAR.length > 0) {
    asarCandidates.push(process.env.DSH_ASAR)
  }
  asarCandidates.push(DEFAULT_ASAR)

  for (const asarPath of asarCandidates) {
    tried.push(asarPath)
    if (!existsSync(asarPath)) continue
    try {
      const s = openAsarSource(asarPath)
      if (markerOk(s)) return s
      s.close()
    } catch { /* continue */ }
  }

  throw new Error(
    '无法定位完整的 DSH 框架安装树或 app.asar(需同时含 dsh-client-connection 与 dsh-host-webserver)。\n' +
    '  已探测:\n' + tried.map((c) => '    · ' + c).join('\n') + '\n' +
    '  可设置 DSH_FRAMEWORK_DIR 或 DSH_ASAR 指定位置。',
  )
}

let SOURCE = null
try {
  SOURCE = findFrameworkSource()
} catch (err) {
  console.error('\n✗ 契约哨兵无法运行:' + err.message + '\n')
  process.exit(1)
}

function readFrameworkFile(relPath) {
  return SOURCE.read(relPath)
}
function readFlat(relPath) {
  return readFrameworkFile(relPath).replace(/\s+/g, ' ')
}
function packageExists(name) {
  return SOURCE.exists(`${name}/package.json`)
}
function frameworkVersion() {
  if (SOURCE.exists('dsh/package.json')) {
    return JSON.parse(SOURCE.read('dsh/package.json')).version
  }
  try {
    return execFileSync('dsh', ['--version'], { encoding: 'utf8' }).trim()
  } catch {
    throw new Error('无法取得框架版本(既无 dsh/package.json,也跑不了 dsh --version)')
  }
}

// ---------------------------------------------------------------------------
// 契约载体读取工具
// ---------------------------------------------------------------------------
function unescapeJsString(text) {
  let out = ''
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (ch !== '\\') { out += ch; continue }
    const next = text[i + 1]
    if (next === undefined) break
    i += 1
    if (next === 'n') out += '\n'
    else if (next === 'r') out += '\r'
    else if (next === 't') out += '\t'
    else if (next === 'b') out += '\b'
    else if (next === 'f') out += '\f'
    else if (next === 'v') out += '\v'
    else if (next === '0') out += '\0'
    else if (next === 'x') {
      out += String.fromCharCode(Number.parseInt(text.slice(i + 1, i + 3), 16))
      i += 2
    } else if (next === 'u') {
      out += String.fromCharCode(Number.parseInt(text.slice(i + 1, i + 5), 16))
      i += 4
    } else out += next
  }
  return out
}

function rawQuotedAt(source, start, quote) {
  if (source[start] !== quote) return null
  let raw = ''
  for (let i = start + 1; i < source.length; i += 1) {
    const ch = source[i]
    if (ch === '\\') { raw += ch + (source[i + 1] ?? ''); i += 1; continue }
    if (ch === quote) return raw
    raw += ch
  }
  return null
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function findTypeDeclaration(source, name) {
  const marker = new RegExp(`name:\\s*(["'\`])${escapeRegExp(name)}\\1`, 'g')
  let match
  while ((match = marker.exec(source)) !== null) {
    const afterName = match.index + match[0].length
    const declStart = /declaration:\s*(["'`])/g
    declStart.lastIndex = afterName
    const decl = declStart.exec(source)
    if (decl === null) return null
    if (!/^,\s*$/.test(source.slice(afterName, decl.index))) continue
    const raw = rawQuotedAt(source, decl.index + decl[0].length - 1, decl[1])
    if (raw !== null) return unescapeJsString(raw)
  }
  return null
}

function findKeyBlock(source, key) {
  const marker = new RegExp(`key:\\s*(["'\`])${escapeRegExp(key)}\\1`, 'g')
  const match = marker.exec(source)
  if (match === null) return null
  const open = source.lastIndexOf('{', match.index)
  if (open < 0) return null
  let depth = 0
  let quote = null
  let escaped = false
  for (let i = open; i < source.length; i += 1) {
    const ch = source[i]
    if (quote !== null) {
      if (escaped) { escaped = false; continue }
      if (ch === '\\') { escaped = true; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) return source.slice(open, i + 1)
    }
  }
  return null
}

/** 宿主 API 目录：0.3.0+ 优先 dsh-cordis-host-runner，回退 0.2.x 的 dsh-tool-cordis */
let hostCatalogCache = null
let hostCatalogSource = ''
function hostApiCatalog() {
  if (hostCatalogCache !== null) return hostCatalogCache
  const candidates = [
    'dsh-cordis-host-runner/lib/types/api-catalog.js',
    'dsh-tool-cordis/lib/types/api-catalog.js',
  ]
  for (const rel of candidates) {
    if (SOURCE.exists(rel)) {
      hostCatalogCache = readFrameworkFile(rel)
      hostCatalogSource = rel
      return hostCatalogCache
    }
  }
  throw new Error(`宿主 API 目录不存在(已探测: ${candidates.join(', ')})`)
}

let clientManifestCache = null
function clientInspectManifest() {
  if (clientManifestCache === null) clientManifestCache = readFrameworkFile('dsh-cordis-client-runner/lib/client.js')
  return clientManifestCache
}

function extractLiteralArray(source, name) {
  const marker = `const ${name}=[`
  const at = source.indexOf(marker)
  assert(at >= 0, `客户端 manifest 里找不到 ${name}(生成器改了数组名?)`)
  const start = at + marker.length - 1
  let depth = 0
  let quote = null
  let escaped = false
  for (let i = start; i < source.length; i += 1) {
    const ch = source[i]
    if (quote !== null) {
      if (escaped) { escaped = false; continue }
      if (ch === '\\') { escaped = true; continue }
      if (ch === quote) quote = null
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue }
    if (ch === '[') depth += 1
    else if (ch === ']') {
      depth -= 1
      if (depth === 0) return (0, eval)(source.slice(start, i + 1))
    }
  }
  throw new Error(`客户端 manifest 的 ${name} 没有闭合(生成器输出被截断?)`)
}

let clientManifestDataCache = null
function clientManifestData() {
  if (clientManifestDataCache === null) {
    const source = clientInspectManifest()
    clientManifestDataCache = {
      typeApi: extractLiteralArray(source, 'TYPE_API'),
      serviceApi: extractLiteralArray(source, 'SERVICE_API'),
      slotApi: extractLiteralArray(source, 'CLIENT_SLOT_API'),
    }
  }
  return clientManifestDataCache
}

// ===========================================================================
// 契约断言（9 条）
// ===========================================================================

// --- 1. 安全栅栏：0.3.0+ connection.admit 或 0.2.x connection.requestRejection ---
check('1', 'connection 安全栅栏仍在(admit / requestRejection 双代兼容)', () => {
  const catalog = hostApiCatalog()
  const service = findKeyBlock(catalog, 'connection')
  assert(service !== null, '宿主 API 目录里找不到 connection 服务')
  const impl = readFrameworkFile('dsh-client-connection/lib/index.js')

  const hasAdmit = service.includes('admit(request: ConnectionTrustRequest): PeerAdmission')
  const hasRequestRejection = service.includes('requestRejection(request: ConnectionTrustRequest): ConnectionRequestRejection')
  assert(hasAdmit || hasRequestRejection, 'connection 服务既无 admit() 也无 requestRejection() —— 安全栅栏契约断裂')

  if (hasAdmit) {
    const peerAdmission = findTypeDeclaration(catalog, 'PeerAdmission')
    assert(peerAdmission !== null, '找不到 PeerAdmission 类型声明')
    assert(/401/.test(peerAdmission) && /403/.test(peerAdmission) && /503/.test(peerAdmission),
      `PeerAdmission 拒绝状态码异常: ${peerAdmission}`)
    assert(/admit\s*\(/.test(impl), 'dsh-client-connection 实现里找不到 admit 方法')
    assert(/rejection:\s*403/.test(impl) && /rejection:\s*401/.test(impl), 'admit 实现缺少 401/403 拒绝分支')
    return `0.3.0+ admit(req) → PeerAdmission(401/403/503) 齐备(载体: ${hostCatalogSource})`
  }
  const rejection = findTypeDeclaration(catalog, 'ConnectionRequestRejection')
  assert(rejection !== null, '找不到 ConnectionRequestRejection 类型声明')
  assert(/401/.test(rejection) && /403/.test(rejection), `拒绝状态码不再是 401/403: ${rejection}`)
  assert(/requestRejection\s*\(/.test(impl), '实现里找不到 requestRejection 方法')
  assert(/rejection:\s*403/.test(impl) && /rejection:\s*401/.test(impl), '实现里 401/403 两条拒绝分支不见了')
  return `0.2.x requestRejection(req) 齐备(载体: ${hostCatalogSource})`
})

// --- 2. 宿主服务与工具契约齐全 --------------------------------------------
check('2', '宿主契约载具齐全(webServer/settings/tools/defineTool/llm/timeout/crypto/sessions)', () => {
  const required = [
    'dsh-host-webserver', 'dsh-settings', 'dsh-tools', 'dsh-llm',
    'dsh-timeout', 'dsh-util-crypto', 'dsh-session', 'dsh-client-connection',
  ]
  const missing = required.filter((n) => !packageExists(n))
  assert(missing.length === 0, `框架中缺少包: ${missing.join(', ')}`)
  assert(packageExists('dsh-cordis-host-runner') || packageExists('dsh-tool-cordis'),
    '既无 dsh-cordis-host-runner 也无 dsh-tool-cordis')

  const catalog = hostApiCatalog()

  const webService = findKeyBlock(catalog, 'webServer')
  assert(webService !== null, '宿主 API 目录里找不到 webServer 服务')
  assert(webService.includes('register(route: WebRoute | WebResourceRoute): () => void'),
    'webServer.register(route) 签名变了')
  const webImpl = readFlat('dsh-host-webserver/lib/index.js')
  assert(/register\(route\)\s*\{/.test(webImpl), 'webServer 实现里找不到 register(route)')

  const settingsService = findKeyBlock(catalog, 'settings')
  assert(settingsService !== null, '宿主 API 目录里找不到 settings 服务')
  assert(settingsService.includes('configure(presentation: { auto?: boolean }, owner: Fiber = this.ctx.fiber): () => void'),
    'settings.configure(presentation, owner) 签名变了')
  assert(!/signature: 'register\(/.test(settingsService), 'settings.register 又出现在服务签名里')
  const settingsImpl = readFlat('dsh-settings/lib/index.js')
  assert(/configure\(presentation,\s*owner = this\.ctx\.fiber\)\s*\{/.test(settingsImpl),
    'settings 实现里找不到 configure(presentation, owner)')
  const schemastery = readFrameworkFile('schemastery/lib/index.mjs')
  assert(schemastery.includes('prototype.volatile'), 'schemastery 的 .volatile() 不见了')

  const toolDefinition = findTypeDeclaration(catalog, 'ToolDefinition')
  assert(toolDefinition !== null && toolDefinition.includes('timeoutMs?: number'), 'ToolDefinition.timeoutMs 契约不见了')
  const toolExecutionInput = findTypeDeclaration(catalog, 'ToolExecutionInput')
  assert(toolExecutionInput !== null && toolExecutionInput.includes('readonly signal: AbortSignal'),
    'ToolExecutionInput.signal 契约不见了')
  const toolsService = findKeyBlock(catalog, 'tools')
  const toolsRegOk = toolsService !== null && (
    toolsService.includes('register(tool: ToolDefinition): () => void') ||
    toolsService.includes('register(definition: ToolDefinition, options: ToolRegistrationOptions = {}): () => void') ||
    toolsService.includes('register(definition: ToolDefinition): () => void')
  )
  assert(toolsRegOk, 'tools.register(ToolDefinition) 签名变了')
  const toolsImpl = readFlat('dsh-tools/lib/index.js')
  assert(/timeoutMs must be a positive finite number/.test(toolsImpl), 'dsh-tools 不再校验 timeoutMs')
  const toolPipeline = readFlat('dsh-tools/lib/pipeline.js')
  const pipelineV02 = /fuseToolSignals\(/.test(toolPipeline) && /tool\.execute\(exec\.arguments, exec\)/.test(toolPipeline)
  const pipelineV03 = toolPipeline.includes('ToolExecutionPipeline') && toolPipeline.includes('executeToolBatch')
  assert(pipelineV02 || pipelineV03, 'dsh-tools/lib/pipeline.js 既无 0.2.x fuseToolSignals 也无 0.3.0+ ToolExecutionPipeline/executeToolBatch')

  const timeoutImpl = readFrameworkFile('dsh-timeout/lib/index.js')
  assert(/function deadline\(/.test(timeoutImpl) && timeoutImpl.includes('[Symbol.dispose]'),
    'dsh-timeout 的 deadline() / [Symbol.dispose] 不见了')
  const cryptoImpl = readFrameworkFile('dsh-util-crypto/lib/index.js')
  assert(/function randomUUID\(/.test(cryptoImpl) && /export \{[^}]*\brandomUUID\b/.test(cryptoImpl),
    'dsh-util-crypto 的 randomUUID() 不见了')

  const sessionDecl = findTypeDeclaration(catalog, 'Session')
  assert(sessionDecl !== null && sessionDecl.includes('deriveMessages(): Message[]'),
    'Session.deriveMessages() 不见了')
  const sessionsService = findKeyBlock(catalog, 'sessions')
  assert(sessionsService !== null && sessionsService.includes('get(id: SessionId): Session | undefined'),
    'sessions.get(id: SessionId) 签名变了')
  return `${required.length} 个包 + 关键签名全部在位(载体: ${hostCatalogSource})`
})

// --- 3. LLM 词汇表 ---------------------------------------------------------
check('3', 'llm GenerateOptions 字段名与 purpose 语义未变', () => {
  const dts = findTypeDeclaration(hostApiCatalog(), 'GenerateOptions')
  assert(dts !== null, '找不到 GenerateOptions 声明')
  for (const field of ['maxTokens', 'signal', 'purpose', 'reasoningEffort', 'temperature', 'system']) {
    assert(new RegExp(`\\b${field}\\??:`).test(dts), `GenerateOptions 里找不到 ${field}`)
  }
  assert(!dts.includes('maxOutputTokens'), 'GenerateOptions 出现了 maxOutputTokens —— 是否已改名?')
  const sessionTitle = readFrameworkFile('dsh-session-title-llm/lib/index.js')
  assert(/purpose:\s*["']session-title["']/.test(sessionTitle),
    '框架自身不再以 purpose "session-title" 调模型')
  const compaction = readFrameworkFile('dsh-compaction-basic/lib/index.js')
  assert(/purpose:\s*["']compaction["']/.test(compaction),
    '框架自身不再以 purpose "compaction" 调模型')
  return 'GenerateOptions 字段与 session-title / compaction purpose 在位'
})

// --- 4. 反向断言：客户端快照不含 nodes -------------------------------------
check('4', '【反向断言】会话/对话快照不含 nodes(权威历史保留在 host 侧)', () => {
  const manifest = clientManifestData()
  const sessionSnap = manifest.typeApi.find((entry) => entry.name === 'SessionSnapshot')?.declaration ?? null
  assert(sessionSnap !== null, '找不到 SessionSnapshot 声明')
  assert(!/\bnodes\b/.test(sessionSnap), 'SessionSnapshot 现在有 nodes 了')

  const convClient = readFrameworkFile('dsh-client-ui-conversation/lib/client.js')
  const builder = /currentSnapshot\(\)\s*\{\s*return\s*\{([^}]*)\}/.exec(convClient)
  assert(builder !== null, 'ConversationSnapshot.currentSnapshot() 不见了')
  assert(!/\bnodes\b/.test(builder[1]), 'ConversationSnapshot 现在有 nodes 了')
  assert(/\bviews:/.test(builder[1]) && /\bactiveTargets:/.test(builder[1]),
    `ConversationSnapshot 形状变化: ${builder[1].replace(/\s+/g, ' ').trim()}`)

  const convReadme = readFrameworkFile('dsh-client-ui-conversation/README.zh.md')
  const sentences = convReadme.match(/[^。\n]*ConversationSnapshot[^。\n]*/g) || []
  assert(sentences.length > 0, 'README.zh.md 里找不到 ConversationSnapshot 的契约描述')
  const contractSentence = sentences.find((s) => s.includes('active-target') && !s.includes('nodes'))
  assert(contractSentence !== undefined,
    `README 的 ConversationSnapshot 契约文字变化: ${sentences.join(' | ')}`)

  const rightSlot = manifest.slotApi.find((entry) => entry.key === 'conversation.input.right') ?? null
  assert(rightSlot !== null, '客户端槽位目录里找不到 conversation.input.right')
  assert((rightSlot.standardProps ?? []).includes('useTrajectory: UseTrajectory'),
    'useTrajectory 不再出现在 session 槽位 standardProps 里')
  const traj = readFrameworkFile('dsh-client-ui-trajectory/lib/client.js')
  assert(traj.includes('eventNodes'), 'TrajectorySnapshot.eventNodes 不见了')
  return 'SessionSnapshot / ConversationSnapshot 均不含 nodes;host 侧 deriveMessages 仍是权威来源'
})

// --- 5. dsh.client.inject 包存在性 -----------------------------------------
check('5', 'dsh.client.inject 各项在框架树中可解析', () => {
  const inject = pkg.dsh?.client?.inject
  assert(Array.isArray(inject) && inject.length > 0, 'package.json 里没有 dsh.client.inject')
  const unresolved = []
  for (const name of inject) {
    if (!name.startsWith('@deepseek-ai/')) continue
    if (!packageExists(name.replace('@deepseek-ai/', ''))) unresolved.push(name)
  }
  assert(unresolved.length === 0, `以下 inject 包不存在: ${unresolved.join(', ')}`)
  assert(typeof pkg.exports?.['./client'] === 'object' || typeof pkg.exports?.['./client'] === 'string',
    'package.json 缺少 exports["./client"]')
  return `${inject.length} 项全部可解析`
})

// --- 6. 客户端挂载点（含 conversation.input.dock） --------------------------
check('6', '客户端挂载点仍在(slots + input.right + input.dock + settings.section + configForms)', () => {
  const renderer = readFrameworkFile('dsh-client-ui-renderer/lib/client.js')
  assert(/super\(ctx,\s*["'`]slots["'`]\)/.test(renderer), 'ui-renderer 不再提供 slots 服务')
  const manifest = clientManifestData()
  const slotsService = manifest.serviceApi.find((entry) => entry.key === 'slots') ?? null
  assert(slotsService !== null, '客户端服务目录里找不到 slots 服务')
  assert((slotsService.methods ?? []).some((m) => m.signature.includes("register: SlotCore['register']")),
    'slots.register 签名契约变了')

  const convClient = readFrameworkFile('dsh-client-ui-conversation/lib/client.js')

  const rightSlot = manifest.slotApi.find((entry) => entry.key === 'conversation.input.right') ?? null
  assert(rightSlot !== null && rightSlot.kind === 'list' && rightSlot.scope === 'session',
    'conversation.input.right 声明缺失或 kind/scope 变化')
  assert(/renderSlot\(\s*["'`]conversation\.input\.right["'`]/.test(convClient),
    'dsh-client-ui-conversation 不再渲染 conversation.input.right')

  const dockSlot = manifest.slotApi.find((entry) => entry.key === 'conversation.input.dock') ?? null
  assert(dockSlot !== null && dockSlot.kind === 'list' && dockSlot.scope === 'session',
    'conversation.input.dock 声明缺失或 kind/scope 变化')
  assert(/renderSlot\(\s*["'`]conversation\.input\.dock["'`]/.test(convClient),
    'dsh-client-ui-conversation 不再渲染 conversation.input.dock')

  const sectionSlot = manifest.slotApi.find((entry) => entry.key === 'settings.section') ?? null
  assert(sectionSlot !== null && sectionSlot.kind === 'list' && sectionSlot.scope === 'root',
    'settings.section 声明缺失或 kind/scope 变化')
  const settingsGeneral = readFrameworkFile('dsh-client-ui-settings-general/lib/client.js')
  assert(/renderSlot\(\s*["'`]settings\.section["'`]/.test(settingsGeneral),
    'ui-settings-general 不再渲染 settings.section')

  const settingsClient = readFrameworkFile('dsh-client-ui-settings/lib/client.js')
  assert(/super\(ctx,\s*["'`]configForms["'`]\)/.test(settingsClient), 'configForms 服务不见了')
  assert(!settingsClient.includes('settingsScope'), 'settingsScope 又出现了')
  return 'slots / input.right / input.dock / settings.section / configForms 全部在位'
})

// --- 7. 主题令牌与深色属性 -------------------------------------------------
check('7', '主题令牌(错误色)与 data-ds-dark-theme 仍有效', () => {
  const layout = readFrameworkFile('dsh-client-ui-layout/lib/client.js')
  assert(layout.includes('data-ds-dark-theme'), '深色主题属性 data-ds-dark-theme 不见了')
  let tokenFound = false
  for (const p of [
    'dsh-client-ui-theme/lib/client.js',
    'dsh-client-ui-layout/lib/client.js',
    'dsh-client-ui-settings-plugins/lib/client.js',
  ]) {
    try {
      const src = readFrameworkFile(p)
      if (src.includes('--dsw-alias-state-error-primary') || src.includes('--dsw-alias-label-error')) {
        tokenFound = true
        break
      }
    } catch { /* next */ }
  }
  assert(tokenFound, '--dsw-alias-state-error-primary 与 --dsw-alias-label-error 均未找到')
  return '深色属性 + 错误色令牌在位'
})

// --- 8. 顶层 engines.dsh 覆盖当前框架版本 ----------------------------------
check('8', '顶层 engines.dsh 区间覆盖当前框架版本', () => {
  const range = pkg.engines?.dsh
  assert(typeof range === 'string' && range.length > 0, 'package.json 顶层 engines.dsh 缺失')
  assert(pkg.dsh?.engines === undefined, 'dsh.engines 不应在 DshManifest 上出现')
  const version = frameworkVersion()
  let satisfiesFn = (v, r) => minimalSatisfies(v, r)
  try {
    const npmRoot = execFileSync('npm', ['root', '-g'], { encoding: 'utf8' }).trim()
    const semver = createRequire(join(npmRoot, 'npm', 'package.json'))('semver')
    if (semver && typeof semver.satisfies === 'function') {
      satisfiesFn = (v, r) => semver.satisfies(v, r, { includePrerelease: true })
    }
  } catch { /* fallback to minimalSatisfies */ }
  assert(satisfiesFn(version, range),
    `当前框架 ${version} 不满足 engines.dsh="${range}"`)
  // 若当前框架为 prerelease（如 0.4.0-rc.1），同步校验对应正式版（0.4.0），
  // 防止 semver 中 0.4.0-rc.1 < 0.4.0 掩盖上界过窄（如 <0.4.0）的问题。
  const releaseBase = version.replace(/-.+$/, '')
  if (releaseBase !== version) {
    assert(satisfiesFn(releaseBase, range),
      `当前框架 ${version} 对应正式版 ${releaseBase} 不满足 engines.dsh="${range}"（上界需覆盖该次版本）`)
  }
  return `框架 ${version}${releaseBase !== version ? ` (及 ${releaseBase})` : ''} ∈ "${range}"(includePrerelease)`
})

// --- 9. v1.0 新增：四维环境感知与 Intent Dock 标准 Props -------------------
check('9', 'v1.0 环境感知与 Intent Dock 契约(SessionHeader.cwd / requestContext / sessionSkillCatalog / dock props)', () => {
  const catalog = hostApiCatalog()
  const sessionHeader = findTypeDeclaration(catalog, 'SessionHeader')
  assert(sessionHeader !== null && /\bcwd\?:\s*string/.test(sessionHeader),
    'SessionHeader 缺少 cwd?: string 字段')

  const sessionDecl = findTypeDeclaration(catalog, 'Session')
  assert(sessionDecl !== null && sessionDecl.includes('readonly header: SessionHeader'),
    'Session 缺少 readonly header: SessionHeader')
  assert(sessionDecl.includes('requestContext(): RequestContext | undefined'),
    'Session 缺少 requestContext(): RequestContext | undefined')

  const skillCatalog = findKeyBlock(catalog, 'sessionSkillCatalog')
  assert(skillCatalog !== null && /\blist\s*\(/.test(skillCatalog),
    'sessionSkillCatalog 服务或 list() 方法缺失')

  const manifest = clientManifestData()
  const dockSlot = manifest.slotApi.find((entry) => entry.key === 'conversation.input.dock') ?? null
  assert(dockSlot !== null && dockSlot.kind === 'list' && dockSlot.scope === 'session',
    'conversation.input.dock 必须为 kind=list, scope=session')
  const props = dockSlot.standardProps ?? []
  for (const requiredProp of ['useInput:', 'inputActions:', 'sessionId:']) {
    assert(props.some((p) => p.includes(requiredProp)),
      `conversation.input.dock standardProps 缺少 ${requiredProp}`)
  }
  return 'SessionHeader.cwd / requestContext / sessionSkillCatalog / dock standardProps 全部在位'
})

// ===========================================================================
// 汇报
// ===========================================================================
const failed = results.filter((r) => !r.ok)
const lines = []
lines.push('')
lines.push('契约哨兵 · 对照已安装框架:' + SOURCE.label)
lines.push('')
for (const r of results) {
  lines.push(`  ${r.ok ? '✅' : '❌'} [${r.id}] ${r.title}`)
  if (r.detail.length > 0) lines.push(`      ${r.detail}`)
}
lines.push('')
lines.push(`  共 ${results.length} 条,通过 ${results.length - failed.length},失败 ${failed.length}`)
lines.push('')

if (failed.length > 0) {
  lines.push('  框架契约发生了漂移。逐条对照上方的失败项修改插件或哨兵。')
  lines.push('')
}

const text = lines.join('\n')

export function runSentinel() {
  return { results, failed, text }
}

const isDirectRun = process.argv[1] !== undefined && process.argv[1].endsWith('contract-sentinel.mjs')
if (isDirectRun) {
  console.log(text)
  SOURCE.close()
  process.exit(failed.length > 0 ? 1 : 0)
}
