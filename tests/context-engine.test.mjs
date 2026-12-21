import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  isSensitiveName,
  readWorkspaceFingerprint,
  clearWorkspaceCache,
  fetchVisibleSkills,
  deriveSessionHistoryAndFiles,
  collectContextDigest,
} from '../lib/context-engine.js'

function makeTempWorkspace() {
  const dir = mkdtempSync(join(tmpdir(), 'pwe-ctx-'))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({
    name: 'demo-app',
    type: 'module',
    dependencies: { react: '^19.0.0', three: '^0.170.0' },
    devDependencies: { vitest: '^2.0.0' },
  }))
  writeFileSync(join(dir, 'AGENTS.md'), '# 项目规范\n请始终使用 ESM，并确保单测通过。\n'.repeat(30))
  writeFileSync(join(dir, '.env'), 'SECRET_KEY=top-secret-value')
  writeFileSync(join(dir, '.env.local'), 'API_KEY=leak-me-not')
  writeFileSync(join(dir, 'credentials.json'), '{"password":"nope"}')
  writeFileSync(join(dir, 'client-secret.txt'), 'nope')
  writeFileSync(join(dir, 'server.pem'), '-----BEGIN PRIVATE KEY-----')
  writeFileSync(join(dir, 'id_rsa'), 'ssh-key')
  writeFileSync(join(dir, 'api.key'), 'private')
  writeFileSync(join(dir, 'index.js'), 'export const businessSecret = "SHOULD_NOT_BE_READ"')
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'src', 'deep.js'), 'never-scanned')
  mkdirSync(join(dir, 'node_modules'))
  mkdirSync(join(dir, '.git'))
  return dir
}

test('isSensitiveName 准确拦截敏感文件', () => {
  for (const name of ['.env', '.env.local', 'credentials.json', 'my-secret.yml', 'tls.pem', 'priv.key', 'id_rsa', '.npmrc', 'auth-token.txt']) {
    assert.equal(isSensitiveName(name), true, `${name} 应被判定为敏感文件`)
  }
  for (const name of ['package.json', 'AGENTS.md', 'lib/index.js', 'README.md']) {
    assert.equal(isSensitiveName(name), false, `${name} 不应被误判`)
  }
})

test('readWorkspaceFingerprint 浅读白名单且严格过滤敏感文件与业务正文', (t) => {
  clearWorkspaceCache()
  const dir = makeTempWorkspace()
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const fp = readWorkspaceFingerprint(dir)
  assert.ok(fp !== null)
  assert.equal(fp.pkgName, 'demo-app')
  assert.ok(fp.stack.includes('node/esm'))
  assert.deepEqual(fp.deps.slice(0, 3), ['react', 'three', 'vitest'])
  assert.equal(fp.rulesFile, 'AGENTS.md')
  assert.ok(fp.rulesSummary.length <= 451, 'AGENTS.md 摘要应 <= 450 字加省略号')
  assert.ok(fp.topEntries.includes('src/'))
  assert.ok(fp.topEntries.includes('package.json'))
  assert.ok(!fp.topEntries.includes('node_modules/'))
  assert.ok(!fp.topEntries.includes('.git/'))
  assert.ok(!fp.topEntries.includes('deep.js'), '严禁递归扫盘')

  const serialized = JSON.stringify(fp)
  for (const forbidden of ['.env', 'credentials.json', 'client-secret.txt', 'server.pem', 'id_rsa', 'api.key', 'top-secret-value', 'businessSecret', 'SHOULD_NOT_BE_READ']) {
    assert.equal(serialized.includes(forbidden), false, `指纹严禁包含 ${forbidden}`)
  }

  // LRU 缓存命中验证：返回同一个对象引用
  const fp2 = readWorkspaceFingerprint(dir)
  assert.equal(fp2, fp, '30s 内重复读取应命中 LRU 缓存')
})

test('fetchVisibleSkills 按相关性筛选（零命中返回空、排位第 31 位精准命中 Top 4）、预算控制与超时降级', async () => {
  const manySkills = Array.from({ length: 30 }, (_, i) => ({
    name: `alpha-${String(i).padStart(2, '0')}-helper`,
    description: `无关的常规辅助工具编号${i}`,
  }))
  manySkills.push(
    { name: 'webgl-cinematic-director', description: 'WebGL2 3D 交互展台与电影级运镜导演' },
    { name: 'web-design', description: 'Landing page 视觉规范与网页设计' },
    { name: 'volc-tts', description: '火山引擎语音合成朗读配音' },
    { name: 'threejs-stage', description: 'Three.js 3D 舞台展台光照渲染' },
    { name: 'zsh-helper', description: '终端脚本工具' },
  )
  const okCtx = { get: (k) => (k === 'sessionSkillCatalog' ? { list: async () => ({ skills: manySkills }) } : undefined) }

  // 1) 无关输入 → 零命中零注入
  const none1 = await fetchVisibleSkills(okCtx, 's1', undefined, 300, '清空所有产物')
  assert.deepEqual(none1, [], '无关指令不应注入任何技能')
  const none2 = await fetchVisibleSkills(okCtx, 's1', undefined, 300, '清空本次对话的所有产物')
  assert.deepEqual(none2, [], '通用清理指令不应注入任何技能')
  const none3 = await fetchVisibleSkills(okCtx, 's1', undefined, 300, '')
  assert.deepEqual(none3, [], '空 userText 不应注入技能')

  // 2) 相关输入 → 即使排在第 31 位也能精准命中 Top 4 且预算 <= 300
  const matched = await fetchVisibleSkills(okCtx, 's1', undefined, 300, '做个 WebGL 3D 展台')
  assert.ok(matched.length >= 1 && matched.length <= 4, `命中技能数 ${matched.length} 应在 1..4`)
  assert.equal(matched[0].name, 'webgl-cinematic-director', 'WebGL 3D 展台应首选 webgl-cinematic-director')
  const totalLen = matched.reduce((sum, s) => sum + s.name.length + s.description.length, 0)
  assert.ok(totalLen <= 300, `技能摘要总长 ${totalLen} 应 <= 300`)

  // 超时降级（不阻塞）
  const slowCtx = {
    get: (k) => (k === 'sessionSkillCatalog' ? { list: () => new Promise((r) => setTimeout(() => r({ skills: manySkills }), 400)) } : undefined),
  }
  const t0 = Date.now()
  const timedOut = await fetchVisibleSkills(slowCtx, 's1', undefined, 50, '做个 WebGL 3D 展台')
  assert.deepEqual(timedOut, [])
  assert.ok(Date.now() - t0 < 250, '技能目录超时必须迅速降级')

  // 抛错降级
  const errCtx = { get: (k) => (k === 'sessionSkillCatalog' ? { list: async () => { throw new Error('boom') } } : undefined) }
  assert.deepEqual(await fetchVisibleSkills(errCtx, 's1', undefined, 300, '做个 WebGL 3D 展台'), [])
})

test('deriveSessionHistoryAndFiles 去重提取最多 5 个非敏感活跃文件', () => {
  const derived = [
    { role: 'assistant', content: [{ type: 'tool-call', name: 'edit_file', input: { Path: '.env' } }] },
    { role: 'assistant', content: [{ type: 'tool-call', name: 'edit_file', input: { Path: 'lib/a.js' } }] },
    { role: 'assistant', content: [{ type: 'tool-call', name: 'edit_file', input: { Path: 'lib/b.js' } }] },
    { role: 'assistant', content: [{ type: 'tool-call', name: 'edit_file', input: { Path: 'lib/a.js' } }] },
    { role: 'assistant', content: [{ type: 'tool-call', name: 'read_file', input: { path: 'lib/c.js' } }] },
    { role: 'assistant', content: [{ type: 'tool-call', name: 'read_file', input: { filePath: 'lib/d.js' } }] },
    { role: 'assistant', content: [{ type: 'tool-call', name: 'read_file', input: { TargetFile: 'lib/e.js' } }] },
    { role: 'assistant', content: [{ type: 'tool-call', name: 'read_file', input: { AbsolutePath: 'lib/f.js' } }] },
  ]
  const ctx = {
    get: (k) => (k === 'sessions' ? { get: () => ({ header: { cwd: '/fake' }, deriveMessages: () => derived }) } : undefined),
  }
  const { recentFiles } = deriveSessionHistoryAndFiles(ctx, 's1')
  assert.equal(recentFiles.length, 5)
  assert.ok(!recentFiles.includes('.env'), '严禁将敏感文件纳入 recentFiles')
  assert.deepEqual(recentFiles, ['lib/f.js', 'lib/e.js', 'lib/d.js', 'lib/c.js', 'lib/a.js'])
})

test('collectContextDigest 总字符 <= 1200 且严禁在注入块中伪造 @引用', async (t) => {
  clearWorkspaceCache()
  const dir = makeTempWorkspace()
  t.after(() => rmSync(dir, { recursive: true, force: true }))

  const ctx = {
    get(k) {
      if (k === 'sessions') {
        return {
          get: () => ({
            header: { cwd: dir },
            deriveMessages: () => [
              { role: 'assistant', content: [{ type: 'tool-call', name: 'edit_file', input: { path: 'lib/client.js' } }, { type: 'text', text: '已修改按钮样式' }] },
            ],
          }),
        }
      }
      if (k === 'sessionSkillCatalog') {
        return { list: async () => ({ skills: [{ name: 'tdd', description: 'Test-driven development' }] }) }
      }
      return undefined
    },
  }
  const digest = await collectContextDigest(ctx, 's1', { enabled: true, userText: '请用 tdd 方式修复 lib/client.js' })
  assert.equal(digest.grounded, true)
  assert.ok(digest.promptBlock.startsWith('【当前会话环境事实(仅供消歧锚定,勿原样背诵)】'))
  assert.ok(digest.promptBlock.includes('【环境隔离铁律】'), '注入块必须携带环境隔离铁律')
  assert.ok(digest.promptBlock.length <= 1200, `promptBlock 长度 ${digest.promptBlock.length} 应 <= 1200`)
  assert.ok(digest.promptBlock.includes('`lib/client.js`'))
  assert.ok(digest.promptBlock.includes('AGENTS.md'))
  assert.ok(digest.promptBlock.includes('tdd'))
  assert.ok(!/@[a-zA-Z0-9_./-]+/.test(digest.promptBlock), '环境事实块不得包含 @path 记号')
})
