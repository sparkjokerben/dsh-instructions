// @ts-nocheck -- the host entry is plain ESM JavaScript; tests drive it over real HTTP.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import * as plugin from '../index.js'

const originalEnv = {
  DSH_HOME: process.env.DSH_HOME,
  DSH_AGENTS_HOME: process.env.DSH_AGENTS_HOME,
  HOME: process.env.HOME,
  USERPROFILE: process.env.USERPROFILE,
}

const cleanups = []
let tempRoot
let dshHome
let agentsHome
let workspace
let nested

function sha256(text) {
  return createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex')
}

function restoreEnv(name, value) {
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}

function createFakeWebServer({ failOn } = {}) {
  const routes = new Map()
  const calls = []
  const disposed = []
  const server = {
    register(route) {
      calls.push(route)
      if (failOn === route.path) throw new Error('register failed: ' + route.path)
      if (routes.has(route.path)) throw new Error('duplicate route ' + route.path)
      let active = true
      routes.set(route.path, route)
      return () => {
        disposed.push(route.path)
        if (!active) return
        active = false
        if (routes.get(route.path) === route) routes.delete(route.path)
      }
    },
  }
  return { server, routes, calls, disposed }
}

function createCtx(webServer, services = {}) {
  const effects = []
  const ctx = {
    services,
    effects,
    get(name) {
      if (name === 'webServer') return webServer
      return this.services[name]
    },
    effect(execute) {
      const dispose = execute()
      effects.push(dispose)
      return dispose
    },
  }
  return ctx
}

async function startHarness({ services = {} } = {}) {
  const fake = createFakeWebServer()
  const ctx = createCtx(fake.server, services)
  plugin.apply(ctx)
  const server = createServer((req, res) => {
    const pathname = (req.url ?? '').split('?')[0]
    const route = fake.routes.get(pathname)
    if (route === undefined) {
      res.statusCode = 404
      res.end('not found')
      return
    }
    route.handler(req, res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  let closed = false
  const harness = {
    ...fake,
    ctx,
    services,
    server,
    baseUrl,
    async call(action, payload) {
      const response = await fetch(`${baseUrl}/__dsh-instructions/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const text = await response.text()
      let body
      try {
        body = JSON.parse(text)
      } catch {
        body = undefined
      }
      return { status: response.status, headers: response.headers, body, text }
    },
    async raw(action, init) {
      return fetch(`${baseUrl}/__dsh-instructions/${action}`, init)
    },
    async close() {
      if (closed) return
      closed = true
      for (const dispose of ctx.effects.splice(0).reverse()) {
        if (typeof dispose === 'function') dispose()
      }
      await new Promise((resolve) => server.close(resolve))
    },
  }
  cleanups.push(() => harness.close())
  return harness
}

beforeEach(async () => {
  // RUNNER_TEMP 归任务独享，独立 HOME 避免宿主目录影响路径断言。
  tempRoot = await mkdtemp(path.join(process.env.RUNNER_TEMP || tmpdir(), 'dsh-instructions-test-'))
  dshHome = path.join(tempRoot, 'dsh-home')
  agentsHome = path.join(tempRoot, 'agents-home')
  workspace = path.join(tempRoot, 'workspace')
  nested = path.join(workspace, 'nested')
  const home = path.join(tempRoot, 'home')
  process.env.HOME = home
  process.env.USERPROFILE = home
  process.env.DSH_HOME = dshHome
  process.env.DSH_AGENTS_HOME = agentsHome
  await mkdir(home, { recursive: true })
  await mkdir(dshHome, { recursive: true })
  await mkdir(path.join(workspace, '.git'), { recursive: true })
  await mkdir(nested, { recursive: true })
})

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  restoreEnv('DSH_HOME', originalEnv.DSH_HOME)
  restoreEnv('DSH_AGENTS_HOME', originalEnv.DSH_AGENTS_HOME)
  restoreEnv('HOME', originalEnv.HOME)
  restoreEnv('USERPROFILE', originalEnv.USERPROFILE)
  await rm(tempRoot, { recursive: true, force: true })
})

describe('exports and route registration', () => {
  it('exposes the plugin identity and test helpers', () => {
    expect(plugin.name).toBe('dsh-instructions')
    expect(plugin.inject).toEqual(['webServer'])
    expect(typeof plugin.apply).toBe('function')
    expect(typeof plugin.__test.windowsPathFor).toBe('function')
    expect(typeof plugin.__test.openDirectory).toBe('function')
    expect(typeof plugin.__test.extractSystemPrompt).toBe('function')
  })

  it('registers exact POST routes with required auth and disposes them through ctx.effect', () => {
    const fake = createFakeWebServer()
    const ctx = createCtx(fake.server)
    plugin.apply(ctx)
    expect(fake.calls.map((route) => route.path).sort()).toEqual([
      '/__dsh-instructions/list',
      '/__dsh-instructions/open',
      '/__dsh-instructions/read',
      '/__dsh-instructions/system-prompt',
      '/__dsh-instructions/write',
    ])
    for (const route of fake.calls) {
      expect(route.kind).toBe('exact')
      expect(route.auth).toBe('required')
      expect(typeof route.handler).toBe('function')
    }
    expect(fake.routes.size).toBe(5)
    expect(ctx.effects).toHaveLength(1)
    expect(typeof ctx.effects[0]).toBe('function')
    ctx.effects[0]()
    expect(fake.routes.size).toBe(0)
    ctx.effects[0]()
    expect(fake.routes.size).toBe(0)
  })

  it('rolls back earlier registrations when a later route fails without touching other routes', () => {
    const fake = createFakeWebServer({ failOn: '/__dsh-instructions/write' })
    const sentinel = { kind: 'exact', path: '/__dsh-instructions/write', auth: 'required', handler() {} }
    fake.routes.set(sentinel.path, sentinel)
    const ctx = createCtx(fake.server)
    expect(() => plugin.apply(ctx)).toThrow(/register failed/)
    expect(fake.routes.size).toBe(1)
    expect(fake.routes.get(sentinel.path)).toBe(sentinel)
    expect(fake.disposed.slice().sort()).toEqual(['/__dsh-instructions/list', '/__dsh-instructions/read'])
    expect(ctx.effects).toHaveLength(0)
  })

  it('requires the webServer service', () => {
    const ctx = { get: () => undefined, effect() {} }
    expect(() => plugin.apply(ctx)).toThrow(/webServer/)
  })
})

describe('discovery and listing', () => {
  it('creates placeholders only for dsh-home AGENTS.md and project boundary AGENTS.md, and only when agents-home exists', async () => {
    const h = await startHarness()
    const first = await h.call('list', { cwd: nested })
    expect(first.status).toBe(200)
    expect(first.body.budget).toBe(65536)
    expect(first.body.userGlobalBytes).toBe(0)
    expect(first.body.projectBytes).toBe(0)
    expect(first.body.totalBytes).toBe(0)
    const firstPaths = first.body.files.map((file) => file.path)
    expect(firstPaths).toContain(path.join(dshHome, 'AGENTS.md'))
    expect(firstPaths).not.toContain(path.join(agentsHome, 'AGENTS.md'))
    expect(firstPaths).toContain(path.join(workspace, 'AGENTS.md'))
    expect(firstPaths).toContain(path.join(nested, 'AGENTS.md'))
    expect(firstPaths).not.toContain(path.join(workspace, 'CLAUDE.md'))
    expect(firstPaths).not.toContain(path.join(nested, 'CLAUDE.md'))
    expect(firstPaths).not.toContain(path.join(nested, 'AGENTS.local.md'))
    expect(first.body.files.every((file) => file.exists === false)).toBe(true)
    expect(first.body.files.every((file) => file.creatable === true)).toBe(true)
    expect(first.body.files.every((file) => file.size === 0 && file.mtimeMs === null)).toBe(true)

    await mkdir(agentsHome, { recursive: true })
    const second = await h.call('list', { cwd: nested })
    const agents = second.body.files.find((file) => file.scope === 'agents-home')
    expect(agents).toMatchObject({
      path: path.join(agentsHome, 'AGENTS.md'),
      displayPath: path.join(agentsHome, 'AGENTS.md'),
      scope: 'agents-home',
      relativeDir: '',
      fileName: 'AGENTS.md',
      exists: false,
      size: 0,
      mtimeMs: null,
      creatable: true,
    })
  })

  it('discovers user-global, project-root, intermediate and cwd files with scope metadata and byte totals', async () => {
    const globalContent = '# global rules\n'
    const agentsGlobalContent = '# shared global\n'
    const rootAgents = '# root rules\n'
    const rootClaude = '# root claude\n'
    const rootAgentsLocal = '# root agents local\n'
    const rootClaudeLocal = '# root claude local\n'
    const midAgents = '# package rules\n'
    const cwdLocal = '# cwd local\n'
    await mkdir(agentsHome, { recursive: true })
    await writeFile(path.join(dshHome, 'AGENTS.md'), globalContent)
    await writeFile(path.join(agentsHome, 'AGENTS.md'), agentsGlobalContent)
    await writeFile(path.join(workspace, 'AGENTS.md'), rootAgents)
    await writeFile(path.join(workspace, 'CLAUDE.md'), rootClaude)
    await writeFile(path.join(workspace, 'AGENTS.local.md'), rootAgentsLocal)
    await writeFile(path.join(workspace, 'CLAUDE.local.md'), rootClaudeLocal)
    const app = path.join(workspace, 'packages', 'app')
    await mkdir(app, { recursive: true })
    await writeFile(path.join(workspace, 'packages', 'AGENTS.md'), midAgents)
    await writeFile(path.join(app, 'AGENTS.local.md'), cwdLocal)

    const h = await startHarness()
    const { status, headers, body } = await h.call('list', { cwd: app })
    expect(status).toBe(200)
    expect(headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(headers.get('cache-control')).toBe('no-store')
    expect(headers.get('x-content-type-options')).toBe('nosniff')
    expect(body.ok).toBe(true)
    expect(body.cwd).toBe(app)
    expect(body.projectRoot).toBe(workspace)
    expect(body.budget).toBe(65536)

    const byPath = new Map(body.files.map((file) => [file.path, file]))
    const dshEntry = byPath.get(path.join(dshHome, 'AGENTS.md'))
    expect(dshEntry).toMatchObject({
      scope: 'dsh-home',
      relativeDir: '',
      fileName: 'AGENTS.md',
      exists: true,
      size: Buffer.byteLength(globalContent),
      creatable: true,
    })
    expect(typeof dshEntry.mtimeMs).toBe('number')
    expect(dshEntry.displayPath).toBe(path.join(dshHome, 'AGENTS.md'))

    const agentsEntry = byPath.get(path.join(agentsHome, 'AGENTS.md'))
    expect(agentsEntry).toMatchObject({ scope: 'agents-home', exists: true, creatable: true })

    for (const [name, content, creatable] of [
      ['AGENTS.md', rootAgents, true],
      ['CLAUDE.md', rootClaude, false],
      ['AGENTS.local.md', rootAgentsLocal, false],
      ['CLAUDE.local.md', rootClaudeLocal, false],
    ]) {
      const entry = byPath.get(path.join(workspace, name))
      expect(entry).toMatchObject({
        displayPath: name,
        scope: 'project',
        relativeDir: '',
        fileName: name,
        exists: true,
        size: Buffer.byteLength(content),
        creatable,
      })
    }

    const midEntry = byPath.get(path.join(workspace, 'packages', 'AGENTS.md'))
    expect(midEntry).toMatchObject({
      displayPath: 'packages/AGENTS.md',
      scope: 'project',
      relativeDir: path.join('packages'),
      fileName: 'AGENTS.md',
      exists: true,
      size: Buffer.byteLength(midAgents),
      creatable: false,
    })
    expect(byPath.has(path.join(workspace, 'packages', 'CLAUDE.md'))).toBe(false)

    const cwdAgents = byPath.get(path.join(app, 'AGENTS.md'))
    expect(cwdAgents).toMatchObject({
      displayPath: 'packages/app/AGENTS.md',
      scope: 'project',
      relativeDir: path.join('packages', 'app'),
      fileName: 'AGENTS.md',
      exists: false,
      size: 0,
      mtimeMs: null,
      creatable: true,
    })
    expect(byPath.has(path.join(app, 'CLAUDE.md'))).toBe(false)
    const cwdLocalEntry = byPath.get(path.join(app, 'AGENTS.local.md'))
    expect(cwdLocalEntry).toMatchObject({
      displayPath: 'packages/app/AGENTS.local.md',
      scope: 'project',
      relativeDir: path.join('packages', 'app'),
      fileName: 'AGENTS.local.md',
      exists: true,
      size: Buffer.byteLength(cwdLocal),
      creatable: false,
    })

    const expectedUserGlobal = Buffer.byteLength(globalContent) + Buffer.byteLength(agentsGlobalContent)
    const expectedProject = [rootAgents, rootClaude, rootAgentsLocal, rootClaudeLocal, midAgents, cwdLocal]
      .reduce((sum, content) => sum + Buffer.byteLength(content), 0)
    expect(body.userGlobalBytes).toBe(expectedUserGlobal)
    expect(body.projectBytes).toBe(expectedProject)
    expect(body.totalBytes).toBe(expectedUserGlobal + expectedProject)
  })

  it('stops at the nearest .git marker, including a .git file, and falls back to cwd', async () => {
    const h = await startHarness()
    const deep = path.join(workspace, 'a', 'b')
    await mkdir(deep, { recursive: true })
    const rooted = await h.call('list', { cwd: deep })
    expect(rooted.body.projectRoot).toBe(workspace)
    expect(rooted.body.files.some((file) => file.path === path.join(workspace, 'a', 'AGENTS.md'))).toBe(false)
    expect(rooted.body.files.some((file) => file.path === path.join(workspace, 'a', 'b', 'AGENTS.md'))).toBe(true)

    await rm(path.join(workspace, '.git'), { recursive: true, force: true })
    await writeFile(path.join(workspace, '.git'), 'gitdir: /somewhere\n')
    const fileMarker = await h.call('list', { cwd: deep })
    expect(fileMarker.body.projectRoot).toBe(workspace)

    const loose = path.join(tempRoot, 'loose', 'child')
    await mkdir(loose, { recursive: true })
    const unrooted = await h.call('list', { cwd: loose })
    expect(unrooted.body.projectRoot).toBe(loose)
    expect(unrooted.body.files.find((file) => file.path === path.join(loose, 'AGENTS.md'))).toMatchObject({
      scope: 'project',
      relativeDir: '',
      fileName: 'AGENTS.md',
      exists: false,
      creatable: true,
      displayPath: 'AGENTS.md',
    })
    expect(unrooted.body.files.some((file) => file.path === path.join(tempRoot, 'loose', 'AGENTS.md'))).toBe(false)
  })

  it('expands ~ in home env overrides and displays home files as ~/...', async () => {
    const fakeHome = path.join(tempRoot, 'home')
    await mkdir(path.join(fakeHome, '.dsh-custom'), { recursive: true })
    await mkdir(path.join(fakeHome, 'agents-custom'), { recursive: true })
    await writeFile(path.join(fakeHome, '.dsh-custom', 'AGENTS.md'), '# home rules\n')
    process.env.HOME = fakeHome
    process.env.USERPROFILE = fakeHome
    process.env.DSH_HOME = '~/.dsh-custom'
    process.env.DSH_AGENTS_HOME = '~/agents-custom'

    const h = await startHarness()
    const { status, body } = await h.call('list', { cwd: nested })
    expect(status).toBe(200)
    const byPath = new Map(body.files.map((file) => [file.path, file]))
    expect(byPath.get(path.join(fakeHome, '.dsh-custom', 'AGENTS.md'))).toMatchObject({
      scope: 'dsh-home',
      displayPath: '~/.dsh-custom/AGENTS.md',
      exists: true,
    })
    expect(byPath.get(path.join(fakeHome, 'agents-custom', 'AGENTS.md'))).toMatchObject({
      scope: 'agents-home',
      displayPath: '~/agents-custom/AGENTS.md',
      exists: false,
      creatable: true,
    })

    process.env.DSH_HOME = '~'
    const bare = await h.call('list', { cwd: nested })
    const bareEntry = bare.body.files.find((file) => file.scope === 'dsh-home')
    expect(bareEntry.path).toBe(path.join(fakeHome, 'AGENTS.md'))
    expect(bareEntry.displayPath).toBe('~/AGENTS.md')
  })
})

describe('read and write', () => {
  it('reads content with a sha256 version and reports missing files without error', async () => {
    const content = '# global rules\n'
    const file = path.join(dshHome, 'AGENTS.md')
    await writeFile(file, content)
    const h = await startHarness()
    const read = await h.call('read', { cwd: nested, path: file })
    expect(read.status).toBe(200)
    expect(read.body).toMatchObject({
      ok: true,
      path: file,
      exists: true,
      content,
      version: sha256(content),
      size: Buffer.byteLength(content),
    })
    expect(read.body.version).toHaveLength(64)
    expect(typeof read.body.mtimeMs).toBe('number')

    const missingPath = path.join(nested, 'AGENTS.md')
    const missing = await h.call('read', { cwd: nested, path: missingPath })
    expect(missing.status).toBe(200)
    expect(missing.body).toEqual({
      ok: true,
      path: missingPath,
      exists: false,
      content: '',
      version: null,
      size: 0,
      mtimeMs: null,
    })
  })

  it('replaces only on a matching version, rejects conflicts, and creates only with null version', async () => {
    const globalFile = path.join(dshHome, 'AGENTS.md')
    await writeFile(globalFile, '# v1\n')
    const h = await startHarness()
    const before = await h.call('read', { cwd: nested, path: globalFile })
    expect(before.body.version).toBe(sha256('# v1\n'))

    const updated = '# v2\n'
    const write = await h.call('write', {
      cwd: nested,
      path: globalFile,
      content: updated,
      version: before.body.version,
    })
    expect(write.status).toBe(200)
    expect(write.body).toMatchObject({
      ok: true,
      path: globalFile,
      version: sha256(updated),
      size: Buffer.byteLength(updated),
    })
    expect(typeof write.body.mtimeMs).toBe('number')
    expect(await readFile(globalFile, 'utf8')).toBe(updated)

    const conflict = await h.call('write', {
      cwd: nested,
      path: globalFile,
      content: '# clobber\n',
      version: before.body.version,
    })
    expect(conflict.status).toBe(409)
    expect(conflict.body).toMatchObject({ ok: false, code: 'CONFLICT' })
    expect(await readFile(globalFile, 'utf8')).toBe(updated)

    await writeFile(globalFile, '# external\n')
    const externalConflict = await h.call('write', {
      cwd: nested,
      path: globalFile,
      content: '# clobber 2\n',
      version: write.body.version,
    })
    expect(externalConflict.status).toBe(409)
    expect(externalConflict.body.code).toBe('CONFLICT')
    expect(await readFile(globalFile, 'utf8')).toBe('# external\n')

    const nestedFile = path.join(nested, 'AGENTS.md')
    const premature = await h.call('write', {
      cwd: nested,
      path: nestedFile,
      content: '# nope\n',
      version: 'a'.repeat(64),
    })
    expect(premature.status).toBe(409)
    expect(premature.body.code).toBe('CONFLICT')
    await expect(stat(nestedFile)).rejects.toThrow()

    const created = await h.call('write', {
      cwd: nested,
      path: nestedFile,
      content: '# created\n',
      version: null,
    })
    expect(created.status).toBe(200)
    expect(created.body).toMatchObject({
      ok: true,
      path: nestedFile,
      version: sha256('# created\n'),
      size: Buffer.byteLength('# created\n'),
    })
    expect(await readFile(nestedFile, 'utf8')).toBe('# created\n')

    const again = await h.call('write', {
      cwd: nested,
      path: nestedFile,
      content: '# again\n',
      version: null,
    })
    expect(again.status).toBe(409)
    expect(again.body.code).toBe('CONFLICT')
    expect(await readFile(nestedFile, 'utf8')).toBe('# created\n')

    const replace = await h.call('write', {
      cwd: nested,
      path: nestedFile,
      content: '# created v2\n',
      version: created.body.version,
    })
    expect(replace.status).toBe(200)
    expect(replace.body.version).toBe(sha256('# created v2\n'))
    expect(await readFile(nestedFile, 'utf8')).toBe('# created v2\n')
  })

  it('preserves the existing file mode when replacing on POSIX', async () => {
    if (process.platform === 'win32') return
    const file = path.join(dshHome, 'AGENTS.md')
    await writeFile(file, '# mode\n')
    await chmod(file, 0o640)
    const h = await startHarness()
    const read = await h.call('read', { cwd: nested, path: file })
    const write = await h.call('write', {
      cwd: nested,
      path: file,
      content: '# mode v2\n',
      version: read.body.version,
    })
    expect(write.status).toBe(200)
    expect((await stat(file)).mode & 0o777).toBe(0o640)
    expect(await readFile(file, 'utf8')).toBe('# mode v2\n')
  })

  it('rejects paths outside the whitelist, oversized files, non-regular files, and invalid fields', async () => {
    const h = await startHarness()

    const outside = await h.call('write', {
      cwd: nested,
      path: path.join(workspace, 'README.md'),
      content: 'x',
      version: null,
    })
    expect(outside.status).toBe(403)
    expect(outside.body).toMatchObject({ ok: false, code: 'PATH_NOT_ALLOWED' })

    const missingPath = await h.call('read', { cwd: nested, path: '' })
    expect(missingPath.status).toBe(400)
    expect(missingPath.body.code).toBe('PATH_REQUIRED')

    const oversizedContent = 'x'.repeat(1024 * 1024 + 1)
    const tooLarge = await h.call('write', {
      cwd: nested,
      path: path.join(nested, 'AGENTS.md'),
      content: oversizedContent,
      version: null,
    })
    expect(tooLarge.status).toBe(413)
    expect(tooLarge.body).toMatchObject({ ok: false, code: 'FILE_TOO_LARGE' })

    const bigFile = path.join(dshHome, 'AGENTS.md')
    await writeFile(bigFile, Buffer.alloc(1024 * 1024 + 1, 0x61))
    const bigRead = await h.call('read', { cwd: nested, path: bigFile })
    expect(bigRead.status).toBe(413)
    expect(bigRead.body.code).toBe('FILE_TOO_LARGE')
    await rm(bigFile)

    const dirPath = path.join(workspace, 'CLAUDE.md')
    await mkdir(dirPath, { recursive: true })
    const dirRead = await h.call('read', { cwd: nested, path: dirPath })
    expect(dirRead.status).toBe(400)
    expect(dirRead.body.code).toBe('NOT_A_FILE')
    const dirWrite = await h.call('write', {
      cwd: nested,
      path: dirPath,
      content: 'x',
      version: null,
    })
    expect(dirWrite.status).toBe(400)
    expect(dirWrite.body.code).toBe('NOT_A_FILE')

    const contentRequired = await h.call('write', {
      cwd: nested,
      path: path.join(nested, 'AGENTS.md'),
      content: 42,
      version: null,
    })
    expect(contentRequired.status).toBe(400)
    expect(contentRequired.body.code).toBe('CONTENT_REQUIRED')

    const versionInvalid = await h.call('write', {
      cwd: nested,
      path: path.join(nested, 'AGENTS.md'),
      content: 'x',
      version: 42,
    })
    expect(versionInvalid.status).toBe(400)
    expect(versionInvalid.body.code).toBe('VERSION_INVALID')
  })

  it('validates cwd for list/read/write and open without launching a file manager', async () => {
    const h = await startHarness()
    const relativeCwd = await h.call('list', { cwd: 'relative/dir' })
    expect(relativeCwd.status).toBe(400)
    expect(relativeCwd.body.code).toBe('CWD_REQUIRED')

    const missingCwd = await h.call('list', {})
    expect(missingCwd.status).toBe(400)
    expect(missingCwd.body.code).toBe('CWD_REQUIRED')

    const absent = path.join(tempRoot, 'absent')
    const invalidCwd = await h.call('list', { cwd: absent })
    expect(invalidCwd.status).toBe(400)
    expect(invalidCwd.body.code).toBe('CWD_INVALID')

    const fileCwd = path.join(tempRoot, 'not-a-dir.txt')
    await writeFile(fileCwd, 'x')
    const fileAsCwd = await h.call('read', {
      cwd: fileCwd,
      path: path.join(nested, 'AGENTS.md'),
    })
    expect(fileAsCwd.status).toBe(400)
    expect(fileAsCwd.body.code).toBe('CWD_INVALID')

    const openMissing = await h.call('open', {})
    expect(openMissing.status).toBe(400)
    expect(openMissing.body.code).toBe('CWD_REQUIRED')

    const openRelative = await h.call('open', { cwd: 'relative' })
    expect(openRelative.status).toBe(400)
    expect(openRelative.body.code).toBe('CWD_REQUIRED')

    const openAbsent = await h.call('open', { cwd: absent })
    expect(openAbsent.status).toBe(400)
    expect(openAbsent.body.code).toBe('CWD_INVALID')

    const openFile = await h.call('open', { cwd: fileCwd })
    expect(openFile.status).toBe(400)
    expect(openFile.body.code).toBe('CWD_INVALID')
  })
})

describe('HTTP protocol', () => {
  it('rejects non-POST requests with 405, Allow: POST, and unified JSON headers', async () => {
    const h = await startHarness()
    const response = await h.raw('list', { method: 'GET' })
    const text = await response.text()
    expect(response.status).toBe(405)
    expect(response.headers.get('allow')).toBe('POST')
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    expect(Number(response.headers.get('content-length'))).toBe(Buffer.byteLength(text))
    expect(JSON.parse(text)).toMatchObject({ ok: false, code: 'METHOD_NOT_ALLOWED' })
  })

  it('rejects malformed JSON with 400 BODY_MALFORMED', async () => {
    const h = await startHarness()
    const response = await h.raw('list', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{"cwd":',
    })
    expect(response.status).toBe(400)
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(await response.json()).toMatchObject({ ok: false, code: 'BODY_MALFORMED' })
  })

  it('rejects request bodies over 2 MiB with 413 BODY_TOO_LARGE and Connection: close', async () => {
    const h = await startHarness()
    const payload = JSON.stringify({
      cwd: nested,
      path: path.join(nested, 'AGENTS.md'),
      content: 'x'.repeat(2 * 1024 * 1024),
      version: null,
    })
    expect(Buffer.byteLength(payload)).toBeGreaterThan(2 * 1024 * 1024)
    const response = await h.raw('write', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: payload,
    })
    expect(response.status).toBe(413)
    expect(response.headers.get('connection')).toBe('close')
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8')
    expect(await response.json()).toMatchObject({ ok: false, code: 'BODY_TOO_LARGE' })
  })

  it('translates only WSL paths for windowsPathFor outside Windows', async () => {
    const translated = await plugin.__test.windowsPathFor(workspace)
    if (process.platform === 'win32') {
      expect(translated).toBe(workspace)
      return
    }
    const procVersion = process.platform === 'linux'
      ? await readFile('/proc/version', 'utf8').catch(() => '')
      : ''
    if (process.platform !== 'linux' || !/microsoft/i.test(procVersion)) {
      expect(translated).toBeNull()
      return
    }
    if (translated !== null) expect(translated).toMatch(/^(?:[A-Za-z]:\\|\\\\wsl)/)
  })
})

describe('extractSystemPrompt', () => {
  it('extracts trimmed text blocks from system/message events in order', () => {
    const { extractSystemPrompt } = plugin.__test
    const events = [
      { type: 'user/message', time: 1, data: { message: { content: [{ type: 'text', text: 'user text' }] } } },
      {
        type: 'system/message',
        time: 10,
        data: {
          message: {
            content: [
              { type: 'text', text: '  first  ' },
              { type: 'thinking', text: 'ignored' },
              { type: 'text', text: '   ' },
              { type: 'text', text: '\nsecond\n' },
              { type: 'text', text: 99 },
            ],
          },
        },
      },
      { type: 'system/message', time: 15, data: { message: { content: [{ type: 'text', text: '' }] } } },
      { type: 'system/message', time: 20, data: { message: { content: [{ type: 'text', text: 'third' }] } } },
      { type: 'system/message', time: 30, data: { message: { content: [{ type: 'image', url: 'x' }] } } },
    ]
    expect(extractSystemPrompt(events)).toEqual({
      text: 'first\n\nsecond\n\nthird',
      nodeCount: 2,
      updatedAt: 20,
    })
    expect(extractSystemPrompt([])).toEqual({ text: '', nodeCount: 0, updatedAt: null })
    expect(extractSystemPrompt(undefined)).toEqual({ text: '', nodeCount: 0, updatedAt: null })
    expect(extractSystemPrompt([
      { type: 'system/message', data: { message: { content: [{ type: 'text', text: 'no time' }] } } },
    ])).toEqual({ text: 'no time', nodeCount: 1, updatedAt: null })
  })
})

describe('system-prompt action', () => {
  it('returns an empty prompt for an empty surface and coerces missing capturedThroughSeq', async () => {
    const readSurface = vi.fn()
      .mockResolvedValueOnce({ session: {}, inheritedEventCount: 0, capturedThroughSeq: 12, events: [] })
      .mockResolvedValueOnce({ session: {}, inheritedEventCount: 0, events: [] })
    const h = await startHarness({ services: { sessionQuery: { readSurface } } })
    const first = await h.call('system-prompt', { sessionId: 's-empty' })
    expect(first.status).toBe(200)
    expect(first.body).toEqual({
      ok: true,
      sessionId: 's-empty',
      text: '',
      exists: false,
      nodeCount: 0,
      capturedThroughSeq: 12,
      updatedAt: null,
    })
    expect(readSurface).toHaveBeenCalledTimes(1)
    expect(readSurface).toHaveBeenLastCalledWith('s-empty')

    const second = await h.call('system-prompt', { sessionId: 's-empty-2' })
    expect(second.status).toBe(200)
    expect(second.body).toEqual({
      ok: true,
      sessionId: 's-empty-2',
      text: '',
      exists: false,
      nodeCount: 0,
      capturedThroughSeq: null,
      updatedAt: null,
    })
  })

  it('extracts system text exactly and reflects incremental surface updates', async () => {
    const baseEvents = [
      { type: 'user/message', time: 1, data: { message: { content: [{ type: 'text', text: 'hello' }] } } },
      { type: 'assistant/message', time: 2, data: { message: { content: [{ type: 'text', text: 'hi' }] } } },
      {
        type: 'system/message',
        time: 100,
        data: {
          message: {
            content: [
              { type: 'text', text: '  You are helpful.  ' },
              { type: 'image', url: 'ignored' },
              { type: 'text', text: '\n\nSecond paragraph' },
              { type: 'text', text: '   ' },
            ],
          },
        },
      },
      {
        type: 'system/message',
        time: 110,
        data: { message: { content: [{ type: 'text', text: '' }, { type: 'text', text: '\t' }] } },
      },
      {
        type: 'system/message',
        time: 120,
        data: { message: { content: [{ type: 'text', text: ' Rule two ' }] } },
      },
    ]
    let surface = { session: {}, inheritedEventCount: 0, capturedThroughSeq: 5, events: baseEvents }
    const readSurface = vi.fn(async () => surface)
    const h = await startHarness({ services: { sessionQuery: { readSurface } } })

    const first = await h.call('system-prompt', { sessionId: 'sess-42' })
    expect(first.status).toBe(200)
    expect(first.body).toEqual({
      ok: true,
      sessionId: 'sess-42',
      text: 'You are helpful.\n\nSecond paragraph\n\nRule two',
      exists: true,
      nodeCount: 2,
      capturedThroughSeq: 5,
      updatedAt: 120,
    })
    expect(readSurface).toHaveBeenLastCalledWith('sess-42')

    surface = {
      session: {},
      inheritedEventCount: 0,
      capturedThroughSeq: 9,
      events: [
        ...baseEvents,
        {
          type: 'system/message',
          time: 130,
          data: { message: { content: [{ type: 'text', text: 'Incremental rule' }] } },
        },
      ],
    }
    const second = await h.call('system-prompt', { sessionId: 'sess-42' })
    expect(second.status).toBe(200)
    expect(second.body).toEqual({
      ok: true,
      sessionId: 'sess-42',
      text: 'You are helpful.\n\nSecond paragraph\n\nRule two\n\nIncremental rule',
      exists: true,
      nodeCount: 3,
      capturedThroughSeq: 9,
      updatedAt: 130,
    })
    expect(readSurface).toHaveBeenCalledTimes(2)
    expect(readSurface).toHaveBeenNthCalledWith(1, 'sess-42')
    expect(readSurface).toHaveBeenNthCalledWith(2, 'sess-42')
  })

  it('requires a non-empty sessionId and passes the sessionId exactly to readSurface', async () => {
    const readSurface = vi.fn(async () => ({ events: [] }))
    const h = await startHarness({ services: { sessionQuery: { readSurface } } })
    for (const payload of [{}, { sessionId: '' }, { sessionId: '   ' }, { sessionId: 42 }, { sessionId: null }]) {
      const result = await h.call('system-prompt', payload)
      expect(result.status).toBe(400)
      expect(result.body).toMatchObject({ ok: false, code: 'SESSION_ID_REQUIRED' })
    }
    expect(readSurface).not.toHaveBeenCalled()

    const exact = await h.call('system-prompt', { sessionId: 'session-exact-123' })
    expect(exact.status).toBe(200)
    expect(exact.body.sessionId).toBe('session-exact-123')
    expect(readSurface).toHaveBeenCalledTimes(1)
    expect(readSurface).toHaveBeenCalledWith('session-exact-123')
  })

  it('returns 503 when sessionQuery is unavailable while other actions keep working', async () => {
    const h = await startHarness()
    const unavailable = await h.call('system-prompt', { sessionId: 'sess-1' })
    expect(unavailable.status).toBe(503)
    expect(unavailable.body).toMatchObject({ ok: false, code: 'SESSION_QUERY_UNAVAILABLE' })

    const list = await h.call('list', { cwd: nested })
    expect(list.status).toBe(200)
    expect(list.body.ok).toBe(true)

    h.services.sessionQuery = { notReadSurface: () => ({}) }
    const missingMethod = await h.call('system-prompt', { sessionId: 'sess-1' })
    expect(missingMethod.status).toBe(503)
    expect(missingMethod.body.code).toBe('SESSION_QUERY_UNAVAILABLE')

    const readSurface = vi.fn(async () => ({ events: [] }))
    h.services.sessionQuery = { readSurface }
    const available = await h.call('system-prompt', { sessionId: 'sess-1' })
    expect(available.status).toBe(200)
    expect(readSurface).toHaveBeenCalledWith('sess-1')
  })

  it('maps SESSION_QUERY_SESSION_NOT_FOUND to 404 SESSION_NOT_FOUND', async () => {
    const error = Object.assign(new Error('no such session'), { code: 'SESSION_QUERY_SESSION_NOT_FOUND' })
    const readSurface = vi.fn(async () => { throw error })
    const h = await startHarness({ services: { sessionQuery: { readSurface } } })
    const result = await h.call('system-prompt', { sessionId: 'missing-session' })
    expect(result.status).toBe(404)
    expect(result.body).toMatchObject({ ok: false, code: 'SESSION_NOT_FOUND' })
  })

  it('maps other readSurface failures to 502 without leaking internals', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const secret = 'secret prompt text at /private/path/query.ts:42'
      const error = Object.assign(new Error(secret), { code: 'SESSION_QUERY_FAILED' })
      const readSurface = vi.fn(async () => { throw error })
      const h = await startHarness({ services: { sessionQuery: { readSurface } } })
      const result = await h.call('system-prompt', { sessionId: 'sess-1' })
      expect(result.status).toBe(502)
      expect(result.body).toMatchObject({ ok: false, code: 'SYSTEM_PROMPT_UNAVAILABLE' })
      expect(result.body.message).not.toContain(secret)
      expect(result.body.message).not.toContain('/private')
      expect(result.text).not.toContain(secret)
      expect(consoleError).toHaveBeenCalled()
      for (const call of consoleError.mock.calls) {
        expect(call.map(String).join(' ')).not.toContain(secret)
      }
    } finally {
      consoleError.mockRestore()
    }
  })
})
