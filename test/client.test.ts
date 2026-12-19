// @ts-nocheck -- browser bundle is plain JavaScript; tests exercise registration, pure helpers and fake-hook renders.
import { readFileSync } from 'node:fs'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

let definition
const originalFetch = globalThis.fetch

beforeAll(async () => {
  globalThis.window = {
    __ModuleLoader__: {
      load(value) {
        definition = value
      },
    },
    navigator: { language: 'zh-CN' },
    confirm: () => true,
    requestAnimationFrame: (callback) => {
      callback()
      return 0
    },
  }
  await import('../client.js')
})

afterEach(() => {
  if (originalFetch === undefined) delete globalThis.fetch
  else globalThis.fetch = originalFetch
  delete globalThis.document
  if (globalThis.window !== undefined) {
    globalThis.window.navigator = { language: 'zh-CN' }
    globalThis.window.confirm = () => true
  }
})

afterAll(() => {
  delete globalThis.window
})

function createReactStub({ states = [], refs = [] } = {}) {
  let stateIndex = 0
  let refIndex = 0
  return {
    createElement(type, props, ...children) {
      if (typeof type === 'function') {
        return type({ ...(props ?? {}), children: children.length <= 1 ? children[0] : children })
      }
      return { type, props: props ?? {}, children }
    },
    useState(initial) {
      const index = stateIndex++
      const value = index < states.length ? states[index] : initial
      return [value, () => {}]
    },
    useRef(initial) {
      const index = refIndex++
      return index < refs.length ? refs[index] : { current: initial }
    },
    useCallback(callback) {
      return callback
    },
    useEffect() {},
  }
}

function loadModule(reactStub = createReactStub()) {
  return definition.factory((id) => {
    if (id === 'react') return reactStub
    throw new Error('unexpected require: ' + String(id))
  })
}

function translateFor(mod, language = 'zh') {
  const dictionary = mod.__messages[language]
  return (key) => (dictionary[key] === undefined ? key : dictionary[key])
}

function walk(node, visit) {
  if (node === null || node === undefined) return
  if (Array.isArray(node)) {
    for (const item of node) walk(item, visit)
    return
  }
  if (typeof node !== 'object') return
  visit(node)
  if (node.children !== undefined) walk(node.children, visit)
}

function findElements(tree, predicate) {
  const found = []
  walk(tree, (node) => {
    if (node.type !== undefined && predicate(node)) found.push(node)
  })
  return found
}

function makeDocumentStub() {
  const styles = []
  const head = {
    appendChild(node) {
      node.parentNode = head
      styles.push(node)
    },
    removeChild(node) {
      node.parentNode = null
    },
  }
  globalThis.document = {
    createElement(tagName) {
      return {
        tagName,
        parentNode: null,
        textContent: '',
        attributes: {},
        setAttribute(name, value) {
          this.attributes[name] = value
        },
      }
    },
    head,
  }
  return styles
}

function applyHarness({ locale = true, slots = true, language = 'zh-CN' } = {}) {
  globalThis.window.navigator = { language }
  const styles = makeDocumentStub()
  const registrations = []
  const effectDisposers = []
  const events = []
  const messages = { zh: null, en: null }
  let localeDisposed = 0
  let registerDisposed = 0
  const localeService = locale
    ? {
        register(namespace, dictionaries) {
          expect(namespace).toBe('dsh-instructions')
          messages.zh = dictionaries.zh
          messages.en = dictionaries.en
          return () => {
            localeDisposed += 1
            events.push('locale-dispose')
          }
        },
        bind(namespace) {
          expect(namespace).toBe('dsh-instructions')
          return (key) => (messages.zh && messages.zh[key] !== undefined ? messages.zh[key] : key)
        },
      }
    : undefined
  const slotsService = slots
    ? {
        inject(name, callback) {
          expect(name).toBe('conversation.view')
          const dispose = callback()
          return () => {
            events.push('slot-dispose')
            if (typeof dispose === 'function') dispose()
          }
        },
        register(options, component) {
          registrations.push({ options, component })
          return () => {
            registerDisposed += 1
            events.push('register-dispose')
          }
        },
      }
    : undefined
  const ctx = {
    get(name) {
      if (name === 'locale') return localeService
      if (name === 'slots') return slotsService
      return undefined
    },
    effect(execute) {
      const dispose = execute()
      effectDisposers.push(dispose)
      return dispose
    },
  }
  return {
    ctx,
    styles,
    registrations,
    effectDisposers,
    events,
    messages,
    counts: () => ({ localeDisposed, registerDisposed }),
  }
}

function viewStates(overrides = {}) {
  return [
    overrides.files ?? [],
    overrides.budgetState ?? { budget: 65536, userGlobalBytes: 0, projectBytes: 0, totalBytes: 0, over: false },
    overrides.selected ?? null,
    overrides.doc ?? null,
    overrides.docState ?? 'idle',
    overrides.docError ?? null,
    overrides.listState ?? 'idle',
    overrides.saving ?? false,
    overrides.notice ?? null,
    overrides.openNotice ?? null,
    overrides.reloadToken ?? 0,
    overrides.mode ?? 'preview',
    overrides.systemDoc ?? null,
    overrides.systemState ?? 'idle',
    overrides.systemError ?? null,
    overrides.copyState ?? null,
  ]
}

describe('module definition and browser registration', () => {
  it('defines the module id and exports apply/inject/messages/__test', () => {
    expect(definition.id).toBe('@gooftoken/dsh-instructions')
    const mod = loadModule()
    expect(typeof mod.apply).toBe('function')
    expect(mod.inject).toEqual(['slots', 'locale'])
    expect(mod.__messages.zh['view.label']).toBe('用户指令与系统提示词')
    expect(mod.__messages.zh.title).toBe('用户指令与系统提示词')
    expect(mod.__messages.en['view.label']).toBe('User instructions & system prompt')
    expect(mod.__messages.en.title).toBe('User instructions & system prompt')
    expect(mod.__messages.zh['scope.dsh']).toBe('全局 DSH 目录')
    expect(mod.__messages.zh['system.empty']).toBe('当前会话还没有系统提示词。')
    expect(mod.__messages.en['system.readonly']).toBe('Read-only')
    expect(mod.__messages.zh['budget.user']).toBe('用户')
    expect(mod.__messages.zh['budget.project']).toBe('项目')
    expect(typeof mod.__test.renderMarkdown).toBe('function')
  })

  it('keeps the browser bundle free of raw HTML injection and old prefixes', () => {
    const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')
    expect(source).toContain("id: '@gooftoken/dsh-instructions'")
    expect(source).toContain("require('react')")
    expect(source).toContain("inject: ['slots', 'locale']")
    expect(source).not.toContain('dangerouslySetInnerHTML')
    expect(source).not.toContain('innerHTML')
    expect(source).not.toContain('dam-')
  })

  it('registers the conversation view, style element, locale dictionary and cleans up in reverse', () => {
    const mod = loadModule()
    const h = applyHarness()
    mod.apply(h.ctx)

    expect(h.registrations).toHaveLength(1)
    const { options, component } = h.registrations[0]
    expect(options).toMatchObject({
      name: 'conversation.view',
      id: 'instructions',
      order: 20,
      locale: 'dsh-instructions',
    })
    expect(typeof options.label).toBe('function')
    expect(options.label()).toBe('用户指令与系统提示词')
    expect(typeof component).toBe('function')

    expect(h.messages.zh.title).toBe('用户指令与系统提示词')
    expect(h.messages.zh.intro).toContain('说明书')
    expect(h.messages.zh['scope.agents']).toBe('全局 Agents 目录')
    expect(h.messages.en['view.label']).toBe('User instructions & system prompt')

    expect(h.styles).toHaveLength(1)
    expect(h.styles[0].attributes['data-dsh-instructions']).toBe('1')
    const css = h.styles[0].textContent
    expect(css).toContain('.dsi-root')
    expect(css).toContain('.dsi-intro')
    expect(css).toContain('.dsi-docsize')
    expect(css).toContain('.dsi-workspace-row')
    expect(css).toContain('.dsi-notice-inline')
    expect(css).toContain('.dsi-list-scroll')
    expect(css).toContain('.dsi-system-section')
    expect(css).toContain('.dsi-system-text')
    expect(css).toContain('white-space:pre-wrap')
    expect(css).toContain('--dsw-alias-')
    expect(css).toContain('--ds-font-family-code')
    expect(css).toContain('data-over=true')
    expect(css).toContain('@media (max-width:720px)')
    expect(css).not.toContain('.dam-')
    expect(css).not.toMatch(/var\(--[^,)]+\)/)

    for (const dispose of h.effectDisposers.slice().reverse()) {
      if (typeof dispose === 'function') dispose()
    }
    expect(h.styles[0].parentNode).toBeNull()
    expect(h.counts().registerDisposed).toBe(1)
    expect(h.counts().localeDisposed).toBe(1)
    expect(h.events.indexOf('slot-dispose')).toBeLessThan(h.events.indexOf('locale-dispose'))
  })

  it('falls back to navigator.language without the locale service', () => {
    const mod = loadModule()
    const h = applyHarness({ locale: false, slots: true, language: 'zh-CN' })
    mod.apply(h.ctx)
    expect(h.registrations[0].options.label()).toBe('用户指令与系统提示词')
    globalThis.window.navigator = { language: 'en-US' }
    expect(h.registrations[0].options.label()).toBe('User instructions & system prompt')
  })

  it('returns safely when the slots service is missing', () => {
    const mod = loadModule()
    const h = applyHarness({ locale: true, slots: false })
    expect(() => mod.apply(h.ctx)).not.toThrow()
    expect(h.registrations).toHaveLength(0)
    expect(h.styles).toHaveLength(1)
  })
})

describe('__test pure helpers', () => {
  it('renders safe markdown blocks and inline nodes', () => {
    const mod = loadModule()
    const { renderMarkdown, inlineNodes } = mod.__test
    expect(renderMarkdown('')).toEqual([])

    const blocks = renderMarkdown([
      '# Title',
      '',
      '- alpha',
      '- **bold** and `code`',
      '',
      '1. first',
      '2. second',
      '',
      '| left | right |',
      '| --- | ---: |',
      '| 1 | 2 |',
      '',
      '> quoted',
      '',
      '```js',
      'const a = 1',
      '```',
      '',
      '---',
      '',
      'A [link](https://example.com), [mail](mailto:a@b.com), *italic*, ~~gone~~.',
    ].join('\n'))

    expect(blocks.map((block) => block.type)).toEqual(['h1', 'ul', 'ol', 'table', 'blockquote', 'pre', 'hr', 'p'])
    const text = JSON.stringify(blocks)
    expect(text).toContain('dsi-md-h1')
    expect(text).toContain('dsi-inline-code')
    expect(text).toContain('dsi-table')
    expect(text).toContain('dsi-quote')
    expect(text).toContain('dsi-md-list')
    expect(text).not.toContain('dangerouslySetInnerHTML')
    expect(text).not.toContain('innerHTML')

    const anchors = findElements(blocks, (node) => node.type === 'a')
    expect(anchors.map((node) => node.props.href)).toEqual(['https://example.com', 'mailto:a@b.com'])
    for (const anchor of anchors) {
      expect(anchor.props.target).toBe('_blank')
      expect(anchor.props.rel).toBe('noreferrer noopener')
    }
    expect(findElements(blocks, (node) => node.type === 'strong')).toHaveLength(1)
    expect(findElements(blocks, (node) => node.type === 'em')).toHaveLength(1)
    expect(findElements(blocks, (node) => node.type === 'del')).toHaveLength(1)

    const raw = renderMarkdown('<img src=x onerror=alert(1)>\n\n<script>alert(1)</script>')
    expect(findElements(raw, (node) => node.type === 'img' || node.type === 'script')).toHaveLength(0)
    expect(JSON.stringify(raw)).not.toContain('dangerouslySetInnerHTML')

    const nodes = inlineNodes('`a` **b** *c* ~~d~~ [e](https://example.com) [f](mailto:x@y.z)', 'k')
    const inlineTypes = nodes.filter((node) => typeof node === 'object').map((node) => node.type)
    expect(inlineTypes).toEqual(['code', 'strong', 'em', 'del', 'a', 'a'])
    expect(nodes.find((node) => typeof node === 'object' && node.type === 'code').props.className).toBe('dsi-inline-code')
    const unsafe = inlineNodes('[bad](javascript:alert(1))', 'k')
    expect(unsafe.every((node) => typeof node === 'string')).toBe(true)
  })

  it('orders files stably without mutating input and formats paths and scopes', () => {
    const mod = loadModule()
    const { orderFiles, scopeText, displayPathOf } = mod.__test
    const tr = translateFor(mod, 'zh')
    const listed = [
      { path: '/home/u/.dsh/AGENTS.md', scope: 'dsh-home' },
      { path: '/home/u/.agents/AGENTS.md', scope: 'agents-home' },
      { path: '/w/AGENTS.md', scope: 'project' },
      { path: '/w/pkg/AGENTS.md', scope: 'project' },
      { path: '/w/CLAUDE.md', scope: 'project' },
    ]
    const ordered = orderFiles(listed)
    expect(ordered.map((file) => file.path)).toEqual([
      '/w/AGENTS.md',
      '/w/pkg/AGENTS.md',
      '/w/CLAUDE.md',
      '/home/u/.dsh/AGENTS.md',
      '/home/u/.agents/AGENTS.md',
    ])
    expect(listed.map((file) => file.scope)).toEqual(['dsh-home', 'agents-home', 'project', 'project', 'project'])
    expect(orderFiles(undefined)).toEqual([])

    expect(scopeText({ scope: 'dsh-home', relativeDir: '' }, tr)).toBe('全局 DSH 目录')
    expect(scopeText({ scope: 'agents-home', relativeDir: '' }, tr)).toBe('全局 Agents 目录')
    expect(scopeText({ scope: 'project', relativeDir: '' }, tr)).toBe('工作区根目录')
    expect(scopeText({ scope: 'project', relativeDir: 'pkg' }, tr)).toBe('工作区子目录 · pkg')
    expect(displayPathOf({ scope: 'project', path: '/w/AGENTS.md', displayPath: 'AGENTS.md' })).toBe('/w/AGENTS.md')
    expect(displayPathOf({ scope: 'dsh-home', path: '/home/u/.dsh/AGENTS.md', displayPath: '~/.dsh/AGENTS.md' })).toBe('~/.dsh/AGENTS.md')
  })

  it('maps host and system-prompt errors to readable localized text', () => {
    const mod = loadModule()
    const zh = mod.__messages.zh
    const tr = translateFor(mod, 'zh')
    const { describeError, describeSystemError } = mod.__test

    expect(describeError({ code: 'CONFLICT' }, tr)).toBe(zh.conflict)
    expect(describeError({ code: 'FILE_TOO_LARGE' }, tr)).toBe(zh.tooLarge)
    expect(describeError({ code: 'PATH_NOT_ALLOWED' }, tr)).toBe(zh.notAllowed)
    expect(describeError({ code: 'ROUTE_MISSING' }, tr)).toBe(zh.needRestart)
    expect(describeError({ code: 'NETWORK' }, tr)).toBe(zh.networkFail)
    expect(describeError(new Error('boom'), tr)).toBe('保存失败 boom')
    expect(describeError(new Error('boom'), tr, 'readFail')).toBe('读取失败 boom')

    expect(describeSystemError({ code: 'SESSION_QUERY_UNAVAILABLE' }, tr)).toBe(zh['system.unavailable'])
    expect(describeSystemError({ code: 'SESSION_NOT_FOUND' }, tr)).toBe(zh['system.sessionNotFound'])
    expect(describeSystemError({ code: 'ROUTE_MISSING' }, tr)).toBe(zh['system.restart'])
    expect(describeSystemError(new Error('boom'), tr)).toBe('读取失败 boom')
    expect(describeSystemError(undefined, tr)).toBe('读取失败')
  })

  it('computes per-chain budgets with a files-based fallback', () => {
    const mod = loadModule()
    const tr = translateFor(mod, 'zh')
    const en = translateFor(mod, 'en')
    const { computeBudget, formatBudgetText, budgetTooltipText, isBudgetOver, formatBytes } = mod.__test
    const files = [
      { scope: 'project', size: 12, path: '/w/AGENTS.md' },
      { scope: 'project', size: 8, path: '/w/CLAUDE.md' },
      { scope: 'dsh-home', size: 5, path: '/h/AGENTS.md' },
      { scope: 'agents-home', size: 5, path: '/a/AGENTS.md' },
    ]

    expect(formatBytes(65536)).toBe('64 KiB')
    const fromHost = computeBudget({ budget: 65536, userGlobalBytes: 0, projectBytes: 12, totalBytes: 12 }, files)
    expect(fromHost).toEqual({ budget: 65536, userGlobalBytes: 0, projectBytes: 12, totalBytes: 12, over: false })
    const fallback = computeBudget({ budget: 30, totalBytes: 30 }, files)
    expect(fallback).toEqual({ budget: 30, userGlobalBytes: 10, projectBytes: 20, totalBytes: 30, over: false })
    const defaulted = computeBudget({}, files)
    expect(defaulted.budget).toBe(65536)
    expect(defaulted.userGlobalBytes).toBe(10)
    expect(defaulted.projectBytes).toBe(20)
    expect(defaulted.totalBytes).toBe(30)
    const over = computeBudget({ budget: 10, userGlobalBytes: 11, projectBytes: 0 }, files)
    expect(over.over).toBe(true)
    expect(isBudgetOver(over)).toBe(true)
    expect(isBudgetOver(fromHost)).toBe(false)

    expect(formatBudgetText({ budget: 65536, userGlobalBytes: 0, projectBytes: 12 }, tr))
      .toBe('指令预算 用户 0 B / 64 KiB · 项目 12 B / 64 KiB')
    expect(formatBudgetText({ budget: 65536, userGlobalBytes: 0, projectBytes: 12 }, en))
      .toBe('Instruction budget User 0 B / 64 KiB · Project 12 B / 64 KiB')
    const tooltip = budgetTooltipText({ budget: 65536 }, tr)
    expect(tooltip).toContain('64 KiB')
    expect(tooltip).toContain('用户')
    expect(tooltip).toContain('项目')
  })

  it('selects cwd from useProjection or the session snapshot and reconciles selection', () => {
    const mod = loadModule()
    const { selectSessionCwd, resolveCwd, reconcileSelection } = mod.__test
    const snapshot = {
      projectionsBySession: { s1: { values: { workingDirectory: '/a' } } },
      byId: { s1: { projectionValues: { workingDirectory: '/b' }, cwd: '/c' } },
    }
    expect(selectSessionCwd(snapshot, 's1')).toBe('/a')
    expect(selectSessionCwd({ byId: snapshot.byId }, 's1')).toBe('/b')
    expect(selectSessionCwd({ byId: { s1: { cwd: '/c' } } }, 's1')).toBe('/c')
    expect(selectSessionCwd({ projectionsBySession: { s1: { values: { workingDirectory: '' } } }, byId: snapshot.byId }, 's1')).toBe('/b')
    expect(selectSessionCwd(snapshot, 'missing')).toBeUndefined()
    expect(resolveCwd('/proj', '/sess')).toBe('/proj')
    expect(resolveCwd('', '/sess')).toBe('/sess')
    expect(resolveCwd(null, undefined)).toBeUndefined()

    const files = [{ path: '/w/A.md' }, { path: '/w/B.md' }]
    const current = { kind: 'file', path: '/w/B.md' }
    expect(reconcileSelection(current, files)).toBe(current)
    expect(reconcileSelection({ kind: 'file', path: '/w/X.md' }, files)).toEqual({ kind: 'file', path: '/w/A.md' })
    expect(reconcileSelection(null, files)).toEqual({ kind: 'file', path: '/w/A.md' })
    expect(reconcileSelection(null, [])).toEqual({ kind: 'system' })
    const system = { kind: 'system' }
    expect(reconcileSelection(system, files)).toBe(system)
    expect(mod.__test.windowConfirm).toBeTypeOf('function')
  })

  it('normalizes and formats system prompt results and copies via the clipboard', async () => {
    const mod = loadModule()
    const tr = translateFor(mod, 'zh')
    const { normalizeSystemPrompt, formatSystemMeta, copySystemText } = mod.__test
    const normalized = normalizeSystemPrompt({
      ok: true,
      sessionId: 's1',
      text: 'line 1\nline 2',
      exists: true,
      nodeCount: 3,
      capturedThroughSeq: 9,
      updatedAt: 1700000000000,
    }, 'fallback')
    expect(normalized).toMatchObject({
      sessionId: 's1',
      text: 'line 1\nline 2',
      exists: true,
      nodeCount: 3,
      capturedThroughSeq: 9,
      updatedAt: 1700000000000,
      size: 13,
    })
    const empty = normalizeSystemPrompt({ ok: true, text: '', exists: false }, 's2')
    expect(empty).toMatchObject({
      sessionId: 's2',
      text: '',
      exists: false,
      nodeCount: 0,
      capturedThroughSeq: null,
      updatedAt: null,
      size: 0,
    })
    const iso = normalizeSystemPrompt({ text: 'x', updatedAt: '2024-01-02T03:04:05.000Z' }, 's3')
    expect(typeof iso.updatedAt).toBe('number')

    const meta = formatSystemMeta(normalized, tr)
    expect(meta.sizeText).toBe('大小 13 B')
    expect(meta.modifiedText.startsWith('修改时间 ')).toBe(true)
    expect(meta.nodesText).toBe('片段数 3')
    expect(meta.footerText).toBe(tr('system.footer'))
    expect(formatSystemMeta({ ...normalized, updatedAt: null }, tr).modifiedText).toBe('')

    const writeText = vi.fn(async () => {})
    globalThis.window.navigator = { language: 'zh-CN', clipboard: { writeText } }
    await expect(copySystemText('hello', tr)).resolves.toEqual({ kind: 'ok', text: '已复制' })
    expect(writeText).toHaveBeenCalledWith('hello')
    writeText.mockRejectedValueOnce(new Error('denied'))
    await expect(copySystemText('hello', tr)).resolves.toEqual({ kind: 'error', text: '复制失败 denied' })
    globalThis.window.navigator = { language: 'zh-CN' }
    const unsupported = await copySystemText('hello', tr)
    expect(unsupported.kind).toBe('error')
    expect(unsupported.text).toContain('复制失败')
    expect(unsupported.text).toContain('浏览器不支持剪贴板写入')
  })

  it('stores, restores and clears unsaved drafts only when the disk base still matches', () => {
    const mod = loadModule()
    const { draftKey, writeDraft, readDraft, clearDraft, restoreDraft } = mod.__test
    const key = draftKey('s1', '/w', '/w/AGENTS.md')
    expect(key).not.toBeNull()
    expect(draftKey('', '/w', '/w/AGENTS.md')).toBeNull()
    expect(draftKey('s1', '', '/w/AGENTS.md')).toBeNull()
    expect(draftKey('s1', '/w', '')).toBeNull()
    const loaded = { path: '/w/AGENTS.md', exists: true, content: 'disk', base: 'disk', version: 'v1', size: 4, mtimeMs: 1, dirty: false }
    writeDraft(key, { ...loaded, content: 'local edit', dirty: true })
    expect(readDraft(key)).toMatchObject({ content: 'local edit', base: 'disk', version: 'v1' })
    expect(restoreDraft(loaded, readDraft(key))).toMatchObject({ content: 'local edit', dirty: true })
    expect(restoreDraft({ ...loaded, base: 'other', content: 'other' }, readDraft(key))).toBeNull()
    expect(restoreDraft(loaded, { ...readDraft(key), content: 'disk' })).toBeNull()
    clearDraft(key)
    expect(readDraft(key)).toBeNull()
  })
})

describe('callHost', () => {
  it('posts JSON to every action route and parses ok responses', async () => {
    const calls = []
    globalThis.fetch = vi.fn(async (url, init) => {
      calls.push({ url, init })
      return { status: 200, json: async () => ({ ok: true }) }
    })
    const mod = loadModule()
    for (const action of ['list', 'read', 'write', 'open', 'system-prompt']) {
      await expect(mod.__test.callHost(action, { a: 1 })).resolves.toEqual({ ok: true })
    }
    expect(calls.map((call) => call.url)).toEqual([
      '/__dsh-instructions/list',
      '/__dsh-instructions/read',
      '/__dsh-instructions/write',
      '/__dsh-instructions/open',
      '/__dsh-instructions/system-prompt',
    ])
    for (const call of calls) {
      expect(call.init.method).toBe('POST')
      expect(call.init.headers).toEqual({ 'content-type': 'application/json' })
      expect(JSON.parse(call.init.body)).toEqual({ a: 1 })
    }
  })

  it('throws host JSON error codes and messages', async () => {
    globalThis.fetch = vi.fn(async () => ({
      status: 409,
      json: async () => ({ ok: false, code: 'CONFLICT', message: 'file changed on disk' }),
    }))
    const mod = loadModule()
    await expect(mod.__test.callHost('write', {})).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'file changed on disk',
    })
  })

  it('maps network failures and non-JSON 404/405/HTML 200 to stable codes', async () => {
    const mod = loadModule()
    globalThis.fetch = vi.fn(async () => {
      throw new Error('offline')
    })
    await expect(mod.__test.callHost('list', {})).rejects.toMatchObject({
      code: 'NETWORK',
      message: 'network request failed',
    })

    for (const status of [404, 405, 200]) {
      globalThis.fetch = vi.fn(async () => ({
        status,
        json: async () => {
          throw new SyntaxError('Unexpected token <')
        },
      }))
      await expect(mod.__test.callHost('system-prompt', { sessionId: 's1' })).rejects.toMatchObject({
        code: 'ROUTE_MISSING',
      })
    }

    globalThis.fetch = vi.fn(async () => ({
      status: 500,
      json: async () => {
        throw new Error('bad body')
      },
    }))
    await expect(mod.__test.callHost('list', {})).rejects.toMatchObject({ code: 'HTTP' })
  })
})

describe('view rendering', () => {
  it('renders the root, wait message, system prompt entry and readonly badge before session data', () => {
    const mod = loadModule(createReactStub())
    const tr = translateFor(mod, 'zh')
    const tree = mod.__test.View({ sessionId: 'session-1', t: tr })
    expect(tree.type).toBe('div')
    expect(tree.props.className).toBe('dsi-root')
    expect(tree.props['data-testid']).toBe('dsh-instructions')
    expect(tree.props['data-cwd']).toBe('')
    const text = JSON.stringify(tree)
    expect(text).toContain('等待会话信息')
    expect(text).toContain('dsh-instructions-system-entry')
    expect(text).toContain('dsh-instructions-system-readonly')
    expect(text).toContain('只读')
    expect(text).toContain('用户指令')
    expect(text).toContain('系统提示词')
    expect(text).toContain('指令预算 用户 0 B / 64 KiB · 项目 0 B / 64 KiB')
    expect(text).not.toContain('智能体文档')
    expect(text).not.toContain('Agent docs')
  })

  it('renders the workspace button and path when cwd is available', () => {
    const mod = loadModule(createReactStub())
    const tr = translateFor(mod, 'zh')
    const tree = mod.__test.View({
      sessionId: 'session-1',
      t: tr,
      useSessions: (selector) => selector({ byId: { 'session-1': { cwd: '/home/u/demo' } } }),
    })
    expect(tree.props['data-cwd']).toBe('/home/u/demo')
    const text = JSON.stringify(tree)
    expect(text).toContain('dsh-instructions-workspace')
    expect(text).toContain('/home/u/demo')
    expect(text).toContain('在资源管理器中打开工作区目录')
    expect(text).toContain('dsi-workspace-row')
    expect(text).toContain('dsi-workspace-path')
    expect(text).toContain('dsh-instructions-system-entry')
  })

  it('prefers useProjection and still calls both session hooks', () => {
    const mod = loadModule(createReactStub())
    const tr = translateFor(mod, 'zh')
    const calls = []
    const tree = mod.__test.View({
      sessionId: 's1',
      t: tr,
      useProjection: (key) => {
        calls.push(['projection', key])
        return '/projected'
      },
      useSessions: (selector) => {
        calls.push(['sessions'])
        return selector({ byId: { s1: { cwd: '/fallback' } } })
      },
    })
    expect(calls).toContainEqual(['projection', 'workingDirectory'])
    expect(calls.some((entry) => entry[0] === 'sessions')).toBe(true)
    expect(tree.props['data-cwd']).toBe('/projected')

    const fallbackTree = mod.__test.View({
      sessionId: 's1',
      t: tr,
      useProjection: () => '',
      useSessions: (selector) => selector({ byId: { s1: { cwd: '/fallback' } } }),
    })
    expect(fallbackTree.props['data-cwd']).toBe('/fallback')
  })

  it('shows the doc read error with a retry action instead of loading forever', () => {
    const mod = loadModule()
    const tr = translateFor(mod, 'zh')
    const files = [{ path: '/w/AGENTS.md', scope: 'project', relativeDir: '', fileName: 'AGENTS.md', exists: true, size: 10, mtimeMs: 1 }]
    const states = viewStates({
      files,
      selected: { kind: 'file', path: '/w/AGENTS.md' },
      doc: null,
      docState: 'error',
      docError: '读取失败 disk locked',
      listState: 'ready',
    })
    const reactStub = createReactStub({ states })
    const modWithStates = loadModule(reactStub)
    const tree = modWithStates.__test.View({
      sessionId: 's1',
      t: tr,
      useSessions: (selector) => selector({ byId: { s1: { cwd: '/w' } } }),
    })
    const text = JSON.stringify(tree)
    expect(text).toContain('dsh-instructions-doc-error')
    expect(text).toContain('读取失败 disk locked')
    expect(text).toContain('重试')
    expect(text).not.toContain('加载中…')
    expect(text).not.toContain('dsh-instructions-preview')
  })

  it('does not show old document content under a newly selected file title', () => {
    const mod = loadModule()
    const tr = translateFor(mod, 'zh')
    const files = [
      { path: '/w/AGENTS.md', scope: 'project', relativeDir: '', fileName: 'AGENTS.md', exists: true, size: 10, mtimeMs: 1 },
      { path: '/w/CLAUDE.md', scope: 'project', relativeDir: '', fileName: 'CLAUDE.md', exists: true, size: 11, mtimeMs: 1 },
    ]
    const states = viewStates({
      files,
      selected: { kind: 'file', path: '/w/AGENTS.md' },
      doc: { path: '/w/CLAUDE.md', exists: true, content: 'OLD CONTENT', base: 'OLD CONTENT', version: 'v1', size: 11, mtimeMs: 1, dirty: false },
      docState: 'ready',
      listState: 'ready',
    })
    const modWithStates = loadModule(createReactStub({ states }))
    const tree = modWithStates.__test.View({
      sessionId: 's1',
      t: tr,
      useSessions: (selector) => selector({ byId: { s1: { cwd: '/w' } } }),
    })
    const text = JSON.stringify(tree)
    expect(text).toContain('加载中…')
    expect(text).not.toContain('OLD CONTENT')
    expect(text).not.toContain('dsh-instructions-preview')
  })

  it('renders the system prompt view and marks over-budget chains', () => {
    const mod = loadModule()
    const tr = translateFor(mod, 'zh')
    const systemDoc = mod.__test.normalizeSystemPrompt({
      ok: true,
      sessionId: 's1',
      text: 'SYS PROMPT',
      exists: true,
      nodeCount: 2,
      capturedThroughSeq: 4,
      updatedAt: 1700000000000,
    }, 's1')
    const states = viewStates({
      files: [],
      budgetState: { budget: 10, userGlobalBytes: 11, projectBytes: 0, totalBytes: 11, over: true },
      selected: { kind: 'system' },
      listState: 'ready',
      systemDoc,
      systemState: 'ready',
    })
    const modWithStates = loadModule(createReactStub({ states }))
    const tree = modWithStates.__test.View({
      sessionId: 's1',
      t: tr,
      useSessions: (selector) => selector({ byId: { s1: { cwd: '/w' } } }),
    })
    const text = JSON.stringify(tree)
    expect(text).toContain('dsh-instructions-system-prompt')
    expect(text).toContain('dsi-system-text')
    expect(text).toContain('SYS PROMPT')
    expect(text).toContain('片段数 2')
    expect(text).toContain('"data-over":"true"')
    expect(text).not.toContain('dsh-instructions-edit')
    expect(text).not.toContain('dsh-instructions-save')
  })
})

describe('SystemPromptPanel', () => {
  it('renders readonly text, metadata, nodes, actions and copy notices', () => {
    const mod = loadModule(createReactStub())
    const tr = translateFor(mod, 'zh')
    const doc = mod.__test.normalizeSystemPrompt({
      ok: true,
      sessionId: 's1',
      text: 'line 1\nline 2',
      exists: true,
      nodeCount: 3,
      capturedThroughSeq: 9,
      updatedAt: 1700000000000,
    }, 's1')
    const onRefresh = vi.fn()
    const onCopy = vi.fn()
    const tree = mod.__test.SystemPromptPanel({
      tr,
      sessionId: 's1',
      state: 'ready',
      doc,
      error: null,
      copyState: { kind: 'ok', text: '已复制' },
      onRefresh,
      onCopy,
      onRetry: vi.fn(),
    })
    const pres = findElements(tree, (node) => node.props['data-testid'] === 'dsh-instructions-system-prompt')
    expect(pres).toHaveLength(1)
    expect(pres[0].type).toBe('pre')
    expect(pres[0].props.className).toBe('dsi-system-text')
    expect(pres[0].children).toEqual(['line 1\nline 2'])

    const text = JSON.stringify(tree)
    expect(text).toContain('当前会话的系统提示词')
    expect(text).toContain('只读')
    expect(text).toContain('大小 13 B')
    expect(text).toContain('修改时间 ')
    expect(text).toContain('片段数 3')
    expect(text).toContain(tr('system.footer'))
    expect(text).toContain('已复制')
    expect(text).toContain('dsh-instructions-system-refresh')
    expect(text).toContain('dsh-instructions-system-copy')
    expect(text).not.toContain('dsh-instructions-edit')
    expect(text).not.toContain('dsh-instructions-save')
    expect(text).not.toContain('dsh-instructions-editor')

    findElements(tree, (node) => node.props['data-testid'] === 'dsh-instructions-system-refresh')[0].props.onClick()
    findElements(tree, (node) => node.props['data-testid'] === 'dsh-instructions-system-copy')[0].props.onClick()
    expect(onRefresh).toHaveBeenCalledTimes(1)
    expect(onCopy).toHaveBeenCalledTimes(1)
  })

  it('renders empty, loading and error states with retry', () => {
    const mod = loadModule(createReactStub())
    const tr = translateFor(mod, 'zh')
    const onRetry = vi.fn()
    const emptyTree = mod.__test.SystemPromptPanel({
      tr,
      sessionId: 's1',
      state: 'ready',
      doc: mod.__test.normalizeSystemPrompt({ text: '', exists: false }, 's1'),
      error: null,
      copyState: { kind: 'error', text: '复制失败 denied' },
    })
    const emptyText = JSON.stringify(emptyTree)
    expect(emptyText).toContain('当前会话还没有系统提示词。')
    expect(emptyText).toContain('dsh-instructions-system-empty')
    expect(emptyText).toContain('复制失败 denied')
    expect(emptyText).not.toContain('dsh-instructions-system-prompt')

    const loadingTree = mod.__test.SystemPromptPanel({
      tr,
      sessionId: 's1',
      state: 'loading',
      doc: null,
      error: null,
      copyState: null,
    })
    expect(JSON.stringify(loadingTree)).toContain('加载中…')
    expect(JSON.stringify(loadingTree)).toContain('dsh-instructions-system-loading')

    const errorTree = mod.__test.SystemPromptPanel({
      tr,
      sessionId: 's1',
      state: 'error',
      doc: null,
      error: { code: 'SESSION_QUERY_UNAVAILABLE' },
      copyState: null,
      onRetry,
    })
    const errorText = JSON.stringify(errorTree)
    expect(errorText).toContain(tr('system.unavailable'))
    expect(errorText).toContain('dsh-instructions-system-retry')
    findElements(errorTree, (node) => node.props['data-testid'] === 'dsh-instructions-system-retry')[0].props.onClick()
    expect(onRetry).toHaveBeenCalledTimes(1)
  })
})
