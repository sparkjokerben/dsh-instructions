// @gooftoken/dsh-instructions — browser half (client plugin module).
//
// Adds a "用户指令与系统提示词" conversation view tab that lists and edits the
// instruction files DSH loads for the current Session and shows the committed
// system prompt read-only. Host routes live under `/__dsh-instructions/*`.
window.__ModuleLoader__.load({
  id: '@gooftoken/dsh-instructions',
  factory(require) {
    const React = require('react')

    const NS = 'dsh-instructions'
    const ROUTE_PREFIX = '/__dsh-instructions/'
    const DEFAULT_BUDGET = 65536
    const SCOPE_ORDER = { project: 0, 'dsh-home': 1, 'agents-home': 2 }
    const DEFAULT_BUDGET_STATE = {
      budget: DEFAULT_BUDGET,
      userGlobalBytes: 0,
      projectBytes: 0,
      totalBytes: 0,
      over: false,
    }

    const DICT_ZH = {
      'view.label': '用户指令与系统提示词',
      title: '用户指令与系统提示词',
      intro: 'AGENTS.md 等指令文件是 AI 在本会话里要遵守的规则，是项目的说明书。',
      subtitle: '编辑 DSH 与当前工作区实际加载的 AGENTS.md、CLAUDE.md 等指令文件，并只读查看当前会话的系统提示词。保存后从下一条消息开始生效。',
      edit: '编辑',
      create: '创建',
      cancel: '取消',
      previewEmpty: '（空文件）',
      discardConfirm: '放弃未保存的修改？',
      save: '保存',
      saving: '保存中…',
      saved: '已保存，下一条消息生效。',
      reload: '重新读取',
      refresh: '刷新',
      loading: '加载中…',
      dirty: '未保存',
      conflict: '文件在磁盘上已被修改，请重新读取后再保存。',
      unsavedConfirm: '放弃未保存的修改并重新读取？',
      emptyDoc: '这个文件还不存在，保存后即创建。',
      empty: '没有找到任何指令文件。',
      missing: '尚未创建',
      budget: '指令预算',
      tabHint: '保存后下一条消息生效',
      'scope.dsh': '全局 DSH 目录',
      'scope.agents': '全局 Agents 目录',
      'scope.workspaceRoot': '工作区根目录',
      'scope.workspace': '工作区子目录',
      size: '大小',
      modified: '修改时间',
      noSelection: '从左侧选择一个文件。',
      waitSession: '等待会话信息…',
      retry: '重试',
      listFail: '无法读取工作区信息',
      readFail: '读取失败',
      writeFail: '保存失败',
      tooLarge: '文件超过 1 MiB，无法在页面中编辑。',
      notAllowed: '该路径不允许编辑。',
      workspace: '当前工作区',
      openWorkspace: '在资源管理器中打开工作区目录',
      opened: '已在资源管理器中打开。',
      openFail: '打开工作区失败',
      needRestart: '这个操作要先重启 DSH 才会生效（新的 host 代码还没加载）。',
      'section.instructions': '用户指令',
      'section.systemPrompt': '系统提示词',
      'system.entry': '系统提示词',
      'system.entryHint': '查看当前会话的系统提示词',
      'system.title': '当前会话的系统提示词',
      'system.readonly': '只读',
      'system.loading': '加载中…',
      'system.empty': '当前会话还没有系统提示词。',
      'system.fail': '读取失败',
      'system.copy': '复制',
      'system.copied': '已复制',
      'system.copyFail': '复制失败',
      'system.copyUnsupported': '浏览器不支持剪贴板写入',
      'system.unavailable': '当前 DSH 未提供会话查询服务，无法读取系统提示词。',
      'system.sessionNotFound': '找不到当前会话，无法读取系统提示词。',
      'system.restart': '需要重启 DSH 才能读取系统提示词（Host 路由尚未加载）。',
      'system.footer': '只读 · 来源为当前会话日志；压缩或重建后点击刷新。',
      'system.nodes': '片段数 {count}',
      networkFail: '网络请求失败，请检查 DSH 是否仍在运行。',
      'budget.user': '用户',
      'budget.project': '项目',
      'budget.tooltip': '指令预算按用户全局链与项目链分别计算，每条链上限为 {budget}。',
    }

    const DICT_EN = {
      'view.label': 'User instructions & system prompt',
      title: 'User instructions & system prompt',
      intro: 'AGENTS.md and other instruction files are the rules the AI follows in this session, and the project manual.',
      subtitle: 'Edit the AGENTS.md, CLAUDE.md and other instruction files DSH loads for this workspace, and read the current system prompt. Changes apply from your next message.',
      edit: 'Edit',
      create: 'Create',
      cancel: 'Cancel',
      previewEmpty: '(empty file)',
      discardConfirm: 'Discard unsaved changes?',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved. Applies from your next message.',
      reload: 'Reload',
      refresh: 'Refresh',
      loading: 'Loading…',
      dirty: 'Unsaved',
      conflict: 'The file changed on disk. Reload it before saving.',
      unsavedConfirm: 'Discard unsaved changes and reload?',
      emptyDoc: 'This file does not exist yet. Saving creates it.',
      empty: 'No instruction files found.',
      missing: 'Not created',
      budget: 'Instruction budget',
      tabHint: 'Applies from your next message',
      'scope.dsh': 'Global DSH dir',
      'scope.agents': 'Global Agents dir',
      'scope.workspaceRoot': 'Workspace root dir',
      'scope.workspace': 'Workspace subdir',
      size: 'Size',
      modified: 'Modified',
      noSelection: 'Select a file on the left.',
      waitSession: 'Waiting for session…',
      retry: 'Retry',
      listFail: 'Could not read the workspace',
      readFail: 'Read failed',
      writeFail: 'Save failed',
      tooLarge: 'The file exceeds 1 MiB and cannot be edited here.',
      notAllowed: 'That path is not editable.',
      workspace: 'Workspace',
      openWorkspace: 'Open the workspace directory in the file manager',
      opened: 'Opened the workspace in the file manager.',
      openFail: 'Could not open the workspace',
      needRestart: 'This action needs a DSH restart before the new host code is loaded.',
      'section.instructions': 'User instructions',
      'section.systemPrompt': 'System prompt',
      'system.entry': 'System prompt',
      'system.entryHint': "View this session's system prompt",
      'system.title': "Current session's system prompt",
      'system.readonly': 'Read-only',
      'system.loading': 'Loading…',
      'system.empty': 'This session has no system prompt yet.',
      'system.fail': 'Read failed',
      'system.copy': 'Copy',
      'system.copied': 'Copied',
      'system.copyFail': 'Copy failed',
      'system.copyUnsupported': 'Clipboard access is unavailable in this browser',
      'system.unavailable': 'This DSH installation does not provide session query, so the system prompt cannot be read.',
      'system.sessionNotFound': 'The current session could not be found, so the system prompt cannot be read.',
      'system.restart': 'Restart DSH to read the system prompt (the host route is not loaded yet).',
      'system.footer': 'Read-only · from the current session log; refresh after compaction or a prompt rebuild.',
      'system.nodes': 'Segments {count}',
      networkFail: 'Network request failed. Check that DSH is still running.',
      'budget.user': 'User',
      'budget.project': 'Project',
      'budget.tooltip': 'Instruction budget is counted separately for the user-global chain and the project chain, with a {budget} limit for each chain.',
    }

    let currentTranslate = fallbackTranslate

    function preferredLanguage() {
      try {
        const language = String(window.navigator.language || '')
        return language.toLowerCase().startsWith('zh') ? 'zh' : 'en'
      } catch {
        return 'zh'
      }
    }

    function fallbackTranslate(key) {
      const dictionary = preferredLanguage() === 'zh' ? DICT_ZH : DICT_EN
      if (Object.prototype.hasOwnProperty.call(dictionary, key)) return dictionary[key]
      return key
    }

    function formatTemplate(template, params) {
      if (typeof template !== 'string') return ''
      if (params === null || params === undefined || typeof params !== 'object') return template
      return template.replace(/\{(\w+)\}/g, function (match, name) {
        return Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : match
      })
    }

    function translateTemplate(tr, key, params) {
      const translate = typeof tr === 'function' ? tr : fallbackTranslate
      const template = translate(key)
      return formatTemplate(typeof template === 'string' ? template : key, params)
    }

    function errorDetail(error) {
      if (error instanceof Error && error.message !== '') return error.message
      if (error !== null && typeof error === 'object' && typeof error.message === 'string' && error.message !== '') return error.message
      if (error === undefined || error === null) return ''
      return String(error)
    }

    function describeError(error, tr, fallbackKey) {
      const translate = typeof tr === 'function' ? tr : fallbackTranslate
      const code = error !== null && typeof error === 'object' ? error.code : undefined
      if (code === 'CONFLICT') return translate('conflict')
      if (code === 'FILE_TOO_LARGE') return translate('tooLarge')
      if (code === 'PATH_NOT_ALLOWED') return translate('notAllowed')
      if (code === 'ROUTE_MISSING') return translate('needRestart')
      if (code === 'NETWORK') return translate('networkFail')
      const detail = errorDetail(error)
      const key = typeof fallbackKey === 'string' && fallbackKey !== '' ? fallbackKey : 'writeFail'
      const prefix = translate(key)
      return detail === '' ? prefix : prefix + ' ' + detail
    }

    function describeSystemError(error, tr) {
      const translate = typeof tr === 'function' ? tr : fallbackTranslate
      const code = error !== null && typeof error === 'object' ? error.code : undefined
      if (code === 'SESSION_QUERY_UNAVAILABLE') return translate('system.unavailable')
      if (code === 'SESSION_NOT_FOUND') return translate('system.sessionNotFound')
      if (code === 'ROUTE_MISSING') return translate('system.restart')
      const detail = errorDetail(error)
      const base = translate('system.fail')
      return detail === '' ? base : base + ' ' + detail
    }

    function formatBytes(bytes) {
      const value = typeof bytes === 'number' && Number.isFinite(bytes) && bytes > 0 ? bytes : 0
      if (value < 1024) return String(value) + ' B'
      const formatUnit = function (unit) {
        const rounded = Math.round(unit * 10) / 10
        return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
      }
      if (value < 1024 * 1024) return formatUnit(value / 1024) + ' KiB'
      return formatUnit(value / (1024 * 1024)) + ' MiB'
    }

    function normalizeTimestamp(value) {
      if (typeof value === 'number' && Number.isFinite(value)) return value
      if (typeof value === 'string' && value.trim() !== '') {
        const parsed = Date.parse(value)
        if (Number.isFinite(parsed)) return parsed
      }
      return null
    }

    function formatTime(time) {
      const ms = normalizeTimestamp(time)
      if (ms === null) return ''
      try {
        return new Date(ms).toLocaleString()
      } catch {
        return ''
      }
    }

    function byteLength(text) {
      const value = typeof text === 'string' ? text : ''
      try {
        return new TextEncoder().encode(value).length
      } catch {
        return value.length
      }
    }

    function scopeText(file, tr) {
      const translate = typeof tr === 'function' ? tr : fallbackTranslate
      if (file.scope === 'dsh-home') return translate('scope.dsh')
      if (file.scope === 'agents-home') return translate('scope.agents')
      if (file.relativeDir === '' || file.relativeDir === '.') return translate('scope.workspaceRoot')
      return translate('scope.workspace') + ' · ' + String(file.relativeDir).split('/').join(' / ')
    }

    function displayPathOf(file) {
      if (file.scope === 'project') return file.path
      return typeof file.displayPath === 'string' ? file.displayPath : file.path
    }

    function orderFiles(files) {
      const list = Array.isArray(files) ? files.slice() : []
      const rankOf = function (file) {
        return file !== null && typeof file === 'object' && Object.prototype.hasOwnProperty.call(SCOPE_ORDER, file.scope)
          ? SCOPE_ORDER[file.scope]
          : 1
      }
      list.sort(function (left, right) {
        return rankOf(left) - rankOf(right)
      })
      return list
    }

    function sumScopeBytes(files, chain) {
      if (!Array.isArray(files)) return 0
      let total = 0
      for (const file of files) {
        if (file === null || typeof file !== 'object') continue
        const isProject = file.scope === 'project'
        const isUser = file.scope === 'dsh-home' || file.scope === 'agents-home'
        if (chain === 'project' ? !isProject : !isUser) continue
        if (typeof file.size === 'number' && Number.isFinite(file.size) && file.size > 0) total += file.size
      }
      return total
    }

    function computeBudget(result, files) {
      const source = result !== null && typeof result === 'object' ? result : {}
      const list = Array.isArray(files) ? files : (Array.isArray(source.files) ? source.files : [])
      const budget = typeof source.budget === 'number' && Number.isFinite(source.budget) && source.budget >= 0
        ? source.budget
        : DEFAULT_BUDGET
      const hostUser = typeof source.userGlobalBytes === 'number' && Number.isFinite(source.userGlobalBytes) && source.userGlobalBytes >= 0
        ? source.userGlobalBytes
        : null
      const hostProject = typeof source.projectBytes === 'number' && Number.isFinite(source.projectBytes) && source.projectBytes >= 0
        ? source.projectBytes
        : null
      const userGlobalBytes = hostUser !== null ? hostUser : sumScopeBytes(list, 'user')
      const projectBytes = hostProject !== null ? hostProject : sumScopeBytes(list, 'project')
      const hostTotal = typeof source.totalBytes === 'number' && Number.isFinite(source.totalBytes) && source.totalBytes >= 0
        ? source.totalBytes
        : null
      const totalBytes = hostTotal !== null ? hostTotal : userGlobalBytes + projectBytes
      return {
        budget,
        userGlobalBytes,
        projectBytes,
        totalBytes,
        over: userGlobalBytes > budget || projectBytes > budget,
      }
    }

    function isBudgetOver(state) {
      const source = state !== null && typeof state === 'object' ? state : {}
      const budget = typeof source.budget === 'number' && Number.isFinite(source.budget) && source.budget >= 0
        ? source.budget
        : DEFAULT_BUDGET
      const user = typeof source.userGlobalBytes === 'number' && Number.isFinite(source.userGlobalBytes) ? source.userGlobalBytes : 0
      const project = typeof source.projectBytes === 'number' && Number.isFinite(source.projectBytes) ? source.projectBytes : 0
      return user > budget || project > budget
    }

    function formatBudgetText(state, tr) {
      const translate = typeof tr === 'function' ? tr : fallbackTranslate
      const source = state !== null && typeof state === 'object' ? state : {}
      const budget = typeof source.budget === 'number' && Number.isFinite(source.budget) && source.budget >= 0
        ? source.budget
        : DEFAULT_BUDGET
      const user = typeof source.userGlobalBytes === 'number' && Number.isFinite(source.userGlobalBytes) ? source.userGlobalBytes : 0
      const project = typeof source.projectBytes === 'number' && Number.isFinite(source.projectBytes) ? source.projectBytes : 0
      return translate('budget') + ' ' + translate('budget.user') + ' ' + formatBytes(user) + ' / ' + formatBytes(budget)
        + ' · ' + translate('budget.project') + ' ' + formatBytes(project) + ' / ' + formatBytes(budget)
    }

    function budgetTooltipText(state, tr) {
      const source = state !== null && typeof state === 'object' ? state : {}
      const budget = typeof source.budget === 'number' && Number.isFinite(source.budget) && source.budget >= 0
        ? source.budget
        : DEFAULT_BUDGET
      return translateTemplate(tr, 'budget.tooltip', { budget: formatBytes(budget) })
    }

    function normalizeSystemPrompt(response, fallbackSessionId) {
      const source = response !== null && typeof response === 'object' ? response : {}
      const text = typeof source.text === 'string' ? source.text : ''
      const exists = typeof source.exists === 'boolean' ? source.exists : text !== ''
      const nodeCount = typeof source.nodeCount === 'number' && Number.isFinite(source.nodeCount) && source.nodeCount >= 0
        ? source.nodeCount
        : 0
      const capturedThroughSeq = typeof source.capturedThroughSeq === 'number' && Number.isFinite(source.capturedThroughSeq)
        ? source.capturedThroughSeq
        : null
      return {
        sessionId: typeof source.sessionId === 'string' && source.sessionId !== ''
          ? source.sessionId
          : (typeof fallbackSessionId === 'string' ? fallbackSessionId : ''),
        text,
        exists,
        nodeCount,
        capturedThroughSeq,
        updatedAt: normalizeTimestamp(source.updatedAt),
        size: byteLength(text),
      }
    }

    function formatSystemMeta(doc, tr) {
      const translate = typeof tr === 'function' ? tr : fallbackTranslate
      const source = doc !== null && typeof doc === 'object' ? doc : null
      if (source === null) {
        return {
          sizeText: '',
          modifiedText: '',
          nodesText: translateTemplate(translate, 'system.nodes', { count: 0 }),
          footerText: translate('system.footer'),
        }
      }
      const size = typeof source.size === 'number' && Number.isFinite(source.size) && source.size >= 0
        ? source.size
        : byteLength(typeof source.text === 'string' ? source.text : '')
      const timeText = formatTime(source.updatedAt)
      const nodeCount = typeof source.nodeCount === 'number' && Number.isFinite(source.nodeCount) && source.nodeCount >= 0
        ? source.nodeCount
        : 0
      return {
        sizeText: translate('size') + ' ' + formatBytes(size),
        modifiedText: timeText === '' ? '' : translate('modified') + ' ' + timeText,
        nodesText: translateTemplate(translate, 'system.nodes', { count: nodeCount }),
        footerText: translate('system.footer'),
      }
    }

    async function copySystemText(text, tr) {
      const translate = typeof tr === 'function' ? tr : fallbackTranslate
      try {
        const nav = typeof window !== 'undefined' && window !== null && window.navigator !== undefined
          ? window.navigator
          : (typeof navigator !== 'undefined' ? navigator : undefined)
        const clipboard = nav && nav.clipboard
        if (!clipboard || typeof clipboard.writeText !== 'function') {
          throw new Error(translate('system.copyUnsupported'))
        }
        await clipboard.writeText(typeof text === 'string' ? text : '')
        return { kind: 'ok', text: translate('system.copied') }
      } catch (error) {
        const base = translate('system.copyFail')
        const detail = errorDetail(error)
        return { kind: 'error', text: detail === '' ? base : base + ' ' + detail }
      }
    }

    function selectSessionCwd(snapshot, sessionId) {
      if (snapshot === null || snapshot === undefined || typeof snapshot !== 'object') return undefined
      if (typeof sessionId !== 'string' || sessionId === '') return undefined
      const bySession = snapshot.projectionsBySession
      if (bySession !== null && typeof bySession === 'object') {
        const entry = bySession[sessionId]
        const value = entry && entry.values ? entry.values.workingDirectory : undefined
        if (typeof value === 'string' && value !== '') return value
      }
      const byId = snapshot.byId
      if (byId !== null && typeof byId === 'object') {
        const entry = byId[sessionId]
        if (entry !== null && entry !== undefined && typeof entry === 'object') {
          const value = entry.projectionValues ? entry.projectionValues.workingDirectory : undefined
          if (typeof value === 'string' && value !== '') return value
          if (typeof entry.cwd === 'string' && entry.cwd !== '') return entry.cwd
        }
      }
      return undefined
    }

    function resolveCwd(projectionCwd, sessionCwd) {
      if (typeof projectionCwd === 'string' && projectionCwd !== '') return projectionCwd
      if (typeof sessionCwd === 'string' && sessionCwd !== '') return sessionCwd
      return undefined
    }

    function reconcileSelection(current, files) {
      const list = Array.isArray(files) ? files : []
      if (current !== null && current !== undefined && typeof current === 'object') {
        if (current.kind === 'system') return current
        if (current.kind === 'file' && typeof current.path === 'string'
          && list.some(function (file) { return file !== null && typeof file === 'object' && file.path === current.path })) {
          return current
        }
      }
      if (list.length > 0 && list[0] !== null && typeof list[0] === 'object' && typeof list[0].path === 'string') {
        return { kind: 'file', path: list[0].path }
      }
      return { kind: 'system' }
    }

    const UNSAVED_DRAFTS = new Map()

    function draftKey(sessionId, cwd, path) {
      if (typeof sessionId !== 'string' || sessionId === '') return null
      if (typeof cwd !== 'string' || cwd === '') return null
      if (typeof path !== 'string' || path === '') return null
      return sessionId + '\u0000' + cwd + '\u0000' + path
    }

    function writeDraft(key, doc) {
      if (key === null || doc === null || typeof doc !== 'object') return
      UNSAVED_DRAFTS.set(key, {
        path: doc.path,
        exists: doc.exists === true,
        content: typeof doc.content === 'string' ? doc.content : '',
        base: typeof doc.base === 'string' ? doc.base : '',
        version: doc.version === undefined ? null : doc.version,
        size: typeof doc.size === 'number' ? doc.size : 0,
        mtimeMs: typeof doc.mtimeMs === 'number' ? doc.mtimeMs : null,
      })
    }

    function readDraft(key) {
      if (key === null) return null
      const draft = UNSAVED_DRAFTS.get(key)
      return draft === undefined ? null : Object.assign({}, draft)
    }

    function clearDraft(key) {
      if (key !== null) UNSAVED_DRAFTS.delete(key)
    }

    function restoreDraft(loaded, draft) {
      if (loaded === null || typeof loaded !== 'object' || draft === null || typeof draft !== 'object') return null
      if (typeof draft.base !== 'string' || draft.base !== loaded.base) return null
      if (typeof draft.content !== 'string' || draft.content === loaded.base) return null
      return Object.assign({}, loaded, { content: draft.content, dirty: true })
    }

    function windowConfirm(message) {
      if (typeof window === 'undefined' || window === null || typeof window.confirm !== 'function') return true
      return window.confirm(message)
    }

    async function callHost(action, payload) {
      let response
      try {
        response = await fetch(ROUTE_PREFIX + action, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload === undefined ? {} : payload),
        })
      } catch {
        const failure = new Error('network request failed')
        failure.code = 'NETWORK'
        throw failure
      }
      let data
      try {
        data = await response.json()
      } catch {
        data = null
      }
      if (data === null || typeof data !== 'object' || Array.isArray(data)) {
        const status = response !== null && response !== undefined && typeof response.status === 'number' ? response.status : 0
        const failure = new Error('HTTP ' + String(status))
        failure.code = status === 404 || status === 405 || (status >= 200 && status < 300) ? 'ROUTE_MISSING' : 'HTTP'
        throw failure
      }
      if (data.ok !== true) {
        const failure = new Error(typeof data.message === 'string' && data.message !== '' ? data.message : 'request failed')
        failure.code = typeof data.code === 'string' && data.code !== '' ? data.code : 'REQUEST'
        throw failure
      }
      return data
    }

    function splitTableRow(line) {
      return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(function (cell) {
        return cell.trim()
      })
    }

    function tableAlignments(line) {
      return splitTableRow(line).map(function (cell) {
        const left = cell.charAt(0) === ':'
        const right = cell.charAt(cell.length - 1) === ':'
        if (left && right) return 'center'
        if (right) return 'right'
        return 'left'
      })
    }

    function startsMarkdownBlock(line, after) {
      if (/^\s*$/.test(line)) return true
      if (/^\s*(```|~~~)/.test(line)) return true
      if (/^\s{0,3}#{1,6}\s+/.test(line)) return true
      if (/^\s{0,3}>\s?/.test(line)) return true
      if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) return true
      if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) return true
      if (line.indexOf('|') !== -1 && after !== undefined && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(after)) return true
      return false
    }

    function inlineNodes(text, keyPrefix) {
      const source = typeof text === 'string' ? text : ''
      const prefix = typeof keyPrefix === 'string' ? keyPrefix : 'i'
      const nodes = []
      const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|\[[^\]\n]+\]\((?:https?:\/\/|mailto:)[^)\s]+\))/g
      let index = 0
      let sequence = 0
      let match = pattern.exec(source)
      while (match !== null) {
        if (match.index > index) nodes.push(source.slice(index, match.index))
        const token = match[0]
        const key = prefix + '-' + String(sequence)
        sequence += 1
        if (token.charAt(0) === '`') {
          nodes.push(React.createElement('code', { key: key, className: 'dsi-inline-code' }, token.slice(1, -1)))
        } else if (token.slice(0, 2) === '**') {
          nodes.push(React.createElement('strong', { key: key }, token.slice(2, -2)))
        } else if (token.slice(0, 2) === '~~') {
          nodes.push(React.createElement('del', { key: key }, token.slice(2, -2)))
        } else if (token.charAt(0) === '*') {
          nodes.push(React.createElement('em', { key: key }, token.slice(1, -1)))
        } else {
          const split = token.indexOf('](')
          nodes.push(React.createElement('a', {
            key: key,
            href: token.slice(split + 2, -1),
            target: '_blank',
            rel: 'noreferrer noopener',
          }, token.slice(1, split)))
        }
        index = match.index + token.length
        match = pattern.exec(source)
      }
      if (index < source.length) nodes.push(source.slice(index))
      return nodes
    }

    function renderMarkdown(text) {
      const source = typeof text === 'string' ? text.replace(/\r\n?/g, '\n') : ''
      const lines = source.split('\n')
      const blocks = []
      let index = 0
      let key = 0
      const nextKey = function () {
        return 'md-' + String(key++)
      }
      while (index < lines.length) {
        const line = lines[index]
        if (/^\s*$/.test(line)) {
          index += 1
          continue
        }
        const fence = line.match(/^\s*(```|~~~)\s*([A-Za-z0-9_+.-]*)\s*$/)
        if (fence !== null) {
          const marker = fence[1]
          const code = []
          index += 1
          while (index < lines.length && lines[index].trim().indexOf(marker) !== 0) {
            code.push(lines[index])
            index += 1
          }
          if (index < lines.length) index += 1
          blocks.push(React.createElement('pre', {
            key: nextKey(),
            className: 'dsi-pre',
            'data-lang': fence[2],
          }, React.createElement('code', null, code.join('\n'))))
          continue
        }
        const heading = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/)
        if (heading !== null) {
          const level = heading[1].length
          blocks.push(React.createElement('h' + String(level), {
            key: nextKey(),
            className: 'dsi-md-h dsi-md-h' + String(level),
          }, inlineNodes(heading[2].trim(), 'h' + String(level))))
          index += 1
          continue
        }
        if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
          blocks.push(React.createElement('hr', { key: nextKey(), className: 'dsi-hr' }))
          index += 1
          continue
        }
        if (line.indexOf('|') !== -1 && index + 1 < lines.length && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[index + 1])) {
          const header = splitTableRow(line)
          const alignments = tableAlignments(lines[index + 1])
          const rows = []
          index += 2
          while (index < lines.length && lines[index].indexOf('|') !== -1 && !/^\s*$/.test(lines[index])) {
            rows.push(splitTableRow(lines[index]))
            index += 1
          }
          blocks.push(React.createElement('table', { key: nextKey(), className: 'dsi-table' },
            React.createElement('thead', null, React.createElement('tr', null, header.map(function (cell, cellIndex) {
              return React.createElement('th', {
                key: 'th' + String(cellIndex),
                style: { textAlign: alignments[cellIndex] === undefined ? 'left' : alignments[cellIndex] },
              }, inlineNodes(cell, 'th' + String(cellIndex)))
            }))),
            React.createElement('tbody', null, rows.map(function (row, rowIndex) {
              return React.createElement('tr', { key: 'tr' + String(rowIndex) },
                row.map(function (cell, cellIndex) {
                  return React.createElement('td', {
                    key: 'td' + String(cellIndex),
                    style: { textAlign: alignments[cellIndex] === undefined ? 'left' : alignments[cellIndex] },
                  }, inlineNodes(cell, 'td' + String(rowIndex) + '-' + String(cellIndex)))
                }))
            }))))
          continue
        }
        if (/^\s{0,3}>\s?/.test(line)) {
          const quote = []
          while (index < lines.length && /^\s{0,3}>\s?/.test(lines[index])) {
            quote.push(lines[index].replace(/^\s{0,3}>\s?/, ''))
            index += 1
          }
          blocks.push(React.createElement('blockquote', { key: nextKey(), className: 'dsi-quote' }, inlineNodes(quote.join('\n'), 'q')))
          continue
        }
        const itemMatch = line.match(/^\s*([-*+]|\d+[.)])\s+(.*)$/)
        if (itemMatch !== null) {
          const ordered = /^\s*\d+[.)]\s+/.test(line)
          const marker = ordered ? /^\s*\d+[.)]\s+(.*)$/ : /^\s*[-*+]\s+(.*)$/
          const items = []
          while (index < lines.length) {
            const match = lines[index].match(marker)
            if (match === null) break
            const itemLines = [match[1]]
            index += 1
            while (index < lines.length && /^\s+\S/.test(lines[index]) && !marker.test(lines[index])) {
              itemLines.push(lines[index].trim())
              index += 1
            }
            items.push(React.createElement('li', { key: 'li' + String(items.length) }, inlineNodes(itemLines.join(' '), 'li' + String(items.length))))
          }
          blocks.push(React.createElement(ordered ? 'ol' : 'ul', { key: nextKey(), className: 'dsi-md-list' }, items))
          continue
        }
        const paragraph = [line.trim()]
        index += 1
        while (index < lines.length && !startsMarkdownBlock(lines[index], lines[index + 1])) {
          paragraph.push(lines[index].trim())
          index += 1
        }
        blocks.push(React.createElement('p', { key: nextKey(), className: 'dsi-p' }, inlineNodes(paragraph.join(' '), 'p')))
      }
      return blocks
    }

    function SystemPromptPanel(props) {
      const tr = typeof props.tr === 'function' ? props.tr : currentTranslate
      const state = typeof props.state === 'string' ? props.state : 'idle'
      const doc = props.doc !== null && props.doc !== undefined && typeof props.doc === 'object' ? props.doc : null
      const meta = formatSystemMeta(doc, tr)
      const children = []

      children.push(React.createElement('div', { className: 'dsi-system-head', key: 'head' },
        React.createElement('div', { className: 'dsi-filehead-main' },
          React.createElement('div', { className: 'dsi-filehead-title' },
            React.createElement('span', { className: 'dsi-filename' }, tr('system.title')),
          React.createElement('span', {
            className: 'dsi-badge dsi-badge-readonly',
            'data-testid': 'dsh-instructions-system-panel-readonly',
          }, tr('system.readonly'))),
          React.createElement('div', { className: 'dsi-filehead-meta' },
            doc === null ? null : React.createElement('span', { className: 'dsi-docsize' }, meta.sizeText),
            doc !== null && meta.modifiedText !== ''
              ? React.createElement('span', { className: 'dsi-docsize' }, meta.modifiedText)
              : null)),
        React.createElement('div', { className: 'dsi-filehead-actions' },
          React.createElement('button', {
            type: 'button',
            className: 'dsi-btn dsi-btn-ghost',
            onClick: typeof props.onRefresh === 'function' ? props.onRefresh : undefined,
            disabled: state === 'loading',
            'data-testid': 'dsh-instructions-system-refresh',
          }, tr('refresh')),
          React.createElement('button', {
            type: 'button',
            className: 'dsi-btn',
            onClick: typeof props.onCopy === 'function' ? props.onCopy : undefined,
            disabled: state !== 'ready' || doc === null || typeof doc.text !== 'string' || doc.text === '',
            'data-testid': 'dsh-instructions-system-copy',
          }, tr('system.copy')))))

      if (props.copyState !== null && props.copyState !== undefined) {
        children.push(React.createElement('div', {
          className: 'dsi-notice',
          'data-kind': props.copyState.kind,
          'data-testid': 'dsh-instructions-copy-notice',
          'aria-live': 'polite',
          key: 'copy',
        }, React.createElement('span', { className: 'dsi-notice-text' }, props.copyState.text)))
      }

      let body
      if (state === 'error') {
        body = React.createElement('div', {
          className: 'dsi-empty dsi-doc-error',
          'data-testid': 'dsh-instructions-system-error',
          key: 'error',
        },
          React.createElement('p', null, describeSystemError(props.error, tr)),
          React.createElement('button', {
            type: 'button',
            className: 'dsi-btn',
            onClick: typeof props.onRetry === 'function' ? props.onRetry : undefined,
            'data-testid': 'dsh-instructions-system-retry',
          }, tr('retry')))
      } else if (typeof props.sessionId === 'string' && props.sessionId === '') {
        body = React.createElement('p', { className: 'dsi-empty', key: 'wait' }, tr('waitSession'))
      } else if (state === 'loading' || state === 'idle') {
        body = React.createElement('p', {
          className: 'dsi-empty',
          'data-testid': 'dsh-instructions-system-loading',
          key: 'loading',
        }, tr('system.loading'))
      } else if (doc !== null && typeof doc.text === 'string' && doc.text !== '') {
        body = React.createElement('pre', {
          className: 'dsi-system-text',
          'data-testid': 'dsh-instructions-system-prompt',
          key: 'text',
        }, doc.text)
      } else {
        body = React.createElement('p', {
          className: 'dsi-empty',
          'data-testid': 'dsh-instructions-system-empty',
          key: 'empty',
        }, tr('system.empty'))
      }
      children.push(body)

      children.push(React.createElement('div', {
        className: 'dsi-footer dsi-system-footer',
        'data-testid': 'dsh-instructions-system-footer',
        key: 'footer',
      },
        React.createElement('span', null, meta.footerText),
        React.createElement('span', { className: 'dsi-system-nodes' }, meta.nodesText)))

      return React.createElement('div', {
        className: 'dsi-system',
        'data-testid': 'dsh-instructions-system-panel',
      }, children)
    }

    function InstructionsView(props) {
      const sessionId = typeof props.sessionId === 'string' ? props.sessionId : ''
      const tr = typeof props.t === 'function' ? props.t : currentTranslate
      const trRef = React.useRef(tr)
      trRef.current = tr
      const sessionIdRef = React.useRef(sessionId)
      sessionIdRef.current = sessionId

      // Both session hooks are called whenever their prop is a function so the
      // hook order stays stable; useProjection is preferred when it has a value.
      const useProjection = typeof props.useProjection === 'function' ? props.useProjection : null
      const useSessions = typeof props.useSessions === 'function' ? props.useSessions : null
      const projectedCwd = useProjection === null ? undefined : useProjection('workingDirectory')
      const sessionCwd = useSessions === null
        ? undefined
        : useSessions(function (snapshot) { return selectSessionCwd(snapshot, sessionId) })
      const cwd = resolveCwd(projectedCwd, sessionCwd)
      const cwdRef = React.useRef(cwd)
      cwdRef.current = cwd

      const [files, setFiles] = React.useState([])
      const [budgetState, setBudgetState] = React.useState(DEFAULT_BUDGET_STATE)
      const [selected, setSelected] = React.useState(null)
      const [doc, setDoc] = React.useState(null)
      const [docState, setDocState] = React.useState('idle')
      const [docError, setDocError] = React.useState(null)
      const [listState, setListState] = React.useState('idle')
      const [saving, setSaving] = React.useState(false)
      const [notice, setNotice] = React.useState(null)
      const [openNotice, setOpenNotice] = React.useState(null)
      const [reloadToken, setReloadToken] = React.useState(0)
      const [mode, setMode] = React.useState('preview')
      const [systemDoc, setSystemDoc] = React.useState(null)
      const [systemState, setSystemState] = React.useState('idle')
      const [systemError, setSystemError] = React.useState(null)
      const [copyState, setCopyState] = React.useState(null)

      const listSeqRef = React.useRef(0)
      const docSeqRef = React.useRef(0)
      const systemSeqRef = React.useRef(0)

      const selectedPath = selected !== null && selected !== undefined && typeof selected === 'object'
        && selected.kind === 'file' && typeof selected.path === 'string'
        ? selected.path
        : null
      const isSystemSelected = selected !== null && selected !== undefined && typeof selected === 'object' && selected.kind === 'system'
      const selectedInFiles = selectedPath !== null && files.some(function (file) {
        return file !== null && typeof file === 'object' && file.path === selectedPath
      })
      const activeSystemDoc = systemDoc !== null && typeof systemDoc === 'object' && systemDoc.sessionId === sessionId
        ? systemDoc
        : null
      const activeSystemState = systemDoc !== null && activeSystemDoc === null && systemState === 'ready'
        ? 'loading'
        : systemState

      const loadList = React.useCallback(async function () {
        if (typeof cwd !== 'string' || cwd === '') return
        const targetCwd = cwd
        const seq = listSeqRef.current + 1
        listSeqRef.current = seq
        setListState('loading')
        try {
          const result = await callHost('list', { cwd: targetCwd })
          if (seq !== listSeqRef.current || cwdRef.current !== targetCwd) return
          const nextFiles = orderFiles(Array.isArray(result.files) ? result.files : [])
          setFiles(nextFiles)
          setBudgetState(computeBudget(result, nextFiles))
          setListState('ready')
          setSelected(function (current) { return reconcileSelection(current, nextFiles) })
        } catch (error) {
          if (seq !== listSeqRef.current || cwdRef.current !== targetCwd) return
          setListState('error')
          setNotice({ kind: 'error', text: describeError(error, trRef.current, 'listFail') })
        }
      }, [cwd])

      const loadSystemPrompt = React.useCallback(async function () {
        const requestSessionId = sessionIdRef.current
        const seq = systemSeqRef.current + 1
        systemSeqRef.current = seq
        if (typeof requestSessionId !== 'string' || requestSessionId === '') {
          setSystemDoc(null)
          setSystemError(null)
          setSystemState('idle')
          setCopyState(null)
          return
        }
        setSystemDoc(null)
        setSystemError(null)
        setSystemState('loading')
        setCopyState(null)
        try {
          const result = await callHost('system-prompt', { sessionId: requestSessionId })
          if (seq !== systemSeqRef.current || sessionIdRef.current !== requestSessionId) return
          setSystemDoc(normalizeSystemPrompt(result, requestSessionId))
          setSystemState('ready')
        } catch (error) {
          if (seq !== systemSeqRef.current || sessionIdRef.current !== requestSessionId) return
          setSystemDoc(null)
          setSystemError(error)
          setSystemState('error')
        }
      }, [])

      React.useEffect(function () {
        listSeqRef.current += 1
        docSeqRef.current += 1
        setFiles([])
        setBudgetState(DEFAULT_BUDGET_STATE)
        setListState('idle')
        setDoc(null)
        setDocState('idle')
        setDocError(null)
        setNotice(null)
        setMode('preview')
        if (typeof cwd === 'string' && cwd !== '') void loadList()
        return function () {
          listSeqRef.current += 1
        }
      }, [cwd, sessionId, loadList])

      React.useEffect(function () {
        systemSeqRef.current += 1
        setSystemDoc(null)
        setSystemError(null)
        setCopyState(null)
        if (sessionId === '') {
          setSystemState('idle')
          return undefined
        }
        setSystemState('loading')
        void loadSystemPrompt()
        return function () {
          systemSeqRef.current += 1
        }
      }, [sessionId, loadSystemPrompt])

      React.useEffect(function () {
        if (doc === null || doc.sessionId !== sessionId || doc.cwd !== cwd) return
        const key = draftKey(doc.sessionId, doc.cwd, doc.path)
        if (key === null) return
        if (doc.dirty) writeDraft(key, doc)
        else clearDraft(key)
      }, [doc, sessionId, cwd])

      React.useEffect(function () {
        docSeqRef.current += 1
        const seq = docSeqRef.current
        if (selectedPath === null || !selectedInFiles || typeof cwd !== 'string' || cwd === '') {
          setDoc(null)
          setDocState('idle')
          setDocError(null)
          setMode('preview')
          return undefined
        }
        let cancelled = false
        setDoc(null)
        setDocState('loading')
        setDocError(null)
        setMode('preview')
        callHost('read', { cwd: cwd, path: selectedPath }).then(function (result) {
          if (cancelled || seq !== docSeqRef.current || cwdRef.current !== cwd) return
          const content = typeof result.content === 'string' ? result.content : ''
          const loaded = {
            sessionId: sessionId,
            cwd: cwd,
            path: typeof result.path === 'string' && result.path !== '' ? result.path : selectedPath,
            exists: result.exists === true,
            content: content,
            base: content,
            version: result.version === undefined ? null : result.version,
            size: typeof result.size === 'number' && Number.isFinite(result.size) ? result.size : 0,
            mtimeMs: typeof result.mtimeMs === 'number' && Number.isFinite(result.mtimeMs) ? result.mtimeMs : null,
            dirty: false,
          }
          const key = draftKey(sessionId, cwd, loaded.path)
          const draft = readDraft(key)
          const restored = restoreDraft(loaded, draft)
          if (draft !== null && restored === null) {
            if (typeof draft.base === 'string' && draft.base !== loaded.base) {
              setNotice({ kind: 'warn', text: trRef.current('conflict') })
            }
            clearDraft(key)
          }
          setDoc(restored !== null ? restored : loaded)
          setMode(restored !== null ? 'edit' : 'preview')
          setDocState('ready')
        }, function (error) {
          if (cancelled || seq !== docSeqRef.current || cwdRef.current !== cwd) return
          setDoc(null)
          setDocState('error')
          setDocError(describeError(error, trRef.current, 'readFail'))
        })
        return function () {
          cancelled = true
          docSeqRef.current += 1
        }
      }, [selectedPath, selectedInFiles, cwd, reloadToken, sessionId])

      const save = React.useCallback(async function () {
        if (doc === null || typeof cwd !== 'string' || cwd === '' || saving || !doc.dirty || mode !== 'edit') return
        const savingPath = doc.path
        setSaving(true)
        setNotice(null)
        try {
          const result = await callHost('write', {
            cwd: cwd,
            path: savingPath,
            content: doc.content,
            version: doc.version,
          })
          setDoc(function (current) {
            if (current === null || current.path !== savingPath) return current
            return Object.assign({}, current, {
              exists: true,
              base: current.content,
              version: result.version === undefined ? current.version : result.version,
              size: typeof result.size === 'number' && Number.isFinite(result.size) ? result.size : byteLength(current.content),
              mtimeMs: typeof result.mtimeMs === 'number' && Number.isFinite(result.mtimeMs) ? result.mtimeMs : current.mtimeMs,
              dirty: false,
            })
          })
          setMode('preview')
          clearDraft(draftKey(sessionId, cwd, savingPath))
          setNotice({ kind: 'ok', text: trRef.current('saved') })
          void loadList()
        } catch (error) {
          if (error !== null && typeof error === 'object' && error.code === 'CONFLICT') {
            setNotice({ kind: 'warn', text: trRef.current('conflict') })
          } else {
            setNotice({ kind: 'error', text: describeError(error, trRef.current, 'writeFail') })
          }
        } finally {
          setSaving(false)
        }
      }, [doc, cwd, saving, mode, loadList, sessionId])

      const reload = React.useCallback(function () {
        if (doc !== null && doc.dirty && !windowConfirm(trRef.current('unsavedConfirm'))) return
        if (doc !== null) clearDraft(draftKey(sessionId, cwd, doc.path))
        setNotice(null)
        setReloadToken(function (value) { return value + 1 })
      }, [doc, sessionId, cwd])

      const openWorkspace = React.useCallback(async function () {
        if (typeof cwd !== 'string' || cwd === '') return
        setOpenNotice(null)
        try {
          await callHost('open', { cwd: cwd })
          setOpenNotice({ kind: 'ok', text: trRef.current('opened') })
        } catch (error) {
          setOpenNotice({ kind: 'error', text: describeError(error, trRef.current, 'openFail') })
        }
      }, [cwd])

      const startEdit = React.useCallback(function () {
        if (doc === null) return
        setNotice(null)
        setMode('edit')
      }, [doc])

      const cancelEdit = React.useCallback(function () {
        if (doc === null) return
        if (doc.dirty && !windowConfirm(trRef.current('discardConfirm'))) return
        clearDraft(draftKey(sessionId, cwd, doc.path))
        setDoc(function (current) {
          if (current === null) return current
          return Object.assign({}, current, {
            content: typeof current.base === 'string' ? current.base : current.content,
            dirty: false,
          })
        })
        setNotice(null)
        setMode('preview')
      }, [doc, sessionId, cwd])

      const selectFile = function (path) {
        if (selectedPath === path) return
        if (doc !== null && doc.dirty && !windowConfirm(trRef.current('discardConfirm'))) return
        if (doc !== null) clearDraft(draftKey(sessionId, cwd, doc.path))
        setNotice(null)
        setDocError(null)
        setDoc(null)
        setDocState(typeof cwd === 'string' && cwd !== '' ? 'loading' : 'idle')
        setMode('preview')
        setSelected({ kind: 'file', path: path })
      }

      const selectSystem = function () {
        const alreadySystem = isSystemSelected
        if (!alreadySystem) {
          if (doc !== null && doc.dirty && !windowConfirm(trRef.current('discardConfirm'))) return
          if (doc !== null) clearDraft(draftKey(sessionId, cwd, doc.path))
          setNotice(null)
          setDocError(null)
          setDoc(null)
          setDocState('idle')
          setMode('preview')
          setSelected({ kind: 'system' })
        }
        if (systemState !== 'loading' && (activeSystemDoc === null || systemState === 'error' || systemState === 'idle')) {
          void loadSystemPrompt()
        }
      }

      const copySystemPrompt = React.useCallback(async function () {
        const text = activeSystemDoc !== null && typeof activeSystemDoc.text === 'string' ? activeSystemDoc.text : ''
        let outcome
        try {
          outcome = await copySystemText(text, trRef.current)
        } catch {
          outcome = { kind: 'error', text: trRef.current('system.copyFail') }
        }
        setCopyState(outcome)
      }, [activeSystemDoc])

      const refreshAll = function () {
        setNotice(null)
        void loadList()
        void loadSystemPrompt()
        if (selectedPath !== null && selectedInFiles && docState !== 'loading' && (doc === null || !doc.dirty)) {
          setReloadToken(function (value) { return value + 1 })
        }
      }

      const handleChange = function (event) {
        const value = event.target.value
        setDoc(function (current) {
          if (current === null) return current
          const base = typeof current.base === 'string' ? current.base : current.content
          return Object.assign({}, current, { content: value, dirty: value !== base })
        })
      }

      const handleKeyDown = function (event) {
        if ((event.ctrlKey || event.metaKey) && (event.key === 's' || event.key === 'S')) {
          event.preventDefault()
          void save()
          return
        }
        if (event.key === 'Tab' && !event.shiftKey && doc !== null) {
          event.preventDefault()
          const target = event.target
          const content = typeof doc.content === 'string' ? doc.content : ''
          const start = target !== null && target !== undefined && typeof target.selectionStart === 'number'
            ? target.selectionStart
            : content.length
          const end = target !== null && target !== undefined && typeof target.selectionEnd === 'number'
            ? target.selectionEnd
            : start
          const next = content.slice(0, start) + '  ' + content.slice(end)
          setDoc(function (current) {
            if (current === null) return current
            return Object.assign({}, current, { content: next, dirty: true })
          })
          const moveCursor = function () {
            try {
              target.selectionStart = start + 2
              target.selectionEnd = start + 2
            } catch {
              // Detached editor.
            }
          }
          if (typeof window !== 'undefined' && window !== null && typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(moveCursor)
          } else {
            moveCursor()
          }
        }
      }

      const selectedData = selectedPath === null
        ? null
        : files.find(function (file) {
          return file !== null && typeof file === 'object' && file.path === selectedPath
        }) || null
      const hasCwd = typeof cwd === 'string' && cwd !== ''
      const docMatchesSelection = doc !== null && selectedPath !== null && doc.path === selectedPath
      const over = isBudgetOver(budgetState)
      const budgetText = formatBudgetText(budgetState, tr)
      const budgetTitle = budgetTooltipText(budgetState, tr)
      const children = []

      children.push(React.createElement('div', { className: 'dsi-head', key: 'head' },
        React.createElement('div', { className: 'dsi-headtext' },
          React.createElement('h2', { className: 'dsi-title' }, tr('title')),
          React.createElement('p', { className: 'dsi-intro' }, tr('intro')),
          React.createElement('p', { className: 'dsi-sub' }, tr('subtitle')),
          hasCwd
            ? React.createElement('div', { className: 'dsi-workspace-row' },
              React.createElement('button', {
                type: 'button',
                className: 'dsi-workspace',
                title: tr('openWorkspace'),
                'aria-label': tr('workspace') + ': ' + cwd + ' — ' + tr('openWorkspace'),
                onClick: function () { void openWorkspace() },
                'data-testid': 'dsh-instructions-workspace',
              },
                React.createElement('span', { className: 'dsi-workspace-label' }, tr('workspace')),
                React.createElement('span', { className: 'dsi-workspace-path' }, cwd)),
              openNotice === null
                ? null
                : React.createElement('span', {
                  className: 'dsi-notice dsi-notice-inline',
                  'data-kind': openNotice.kind,
                  'data-testid': 'dsh-instructions-open-notice',
                  'aria-live': 'polite',
                }, React.createElement('span', { className: 'dsi-notice-text' }, openNotice.text)))
            : null),
        React.createElement('div', { className: 'dsi-headactions' },
          React.createElement('span', {
            className: 'dsi-budget',
            'data-over': over ? 'true' : 'false',
            'data-testid': 'dsh-instructions-budget',
            title: budgetTitle,
          }, budgetText),
          React.createElement('button', {
            type: 'button',
            className: 'dsi-btn',
            onClick: refreshAll,
            disabled: listState === 'loading',
          }, listState === 'loading' ? tr('loading') : tr('refresh')))))

      const listEmptyText = listState === 'loading' || listState === 'idle'
        ? (hasCwd ? tr('loading') : tr('waitSession'))
        : listState === 'error'
          ? tr('listFail')
          : tr('empty')
      const listChildren = files.length === 0
        ? [React.createElement('p', { className: 'dsi-empty', key: 'empty' }, listEmptyText)]
        : files.map(function (file) {
          const active = selectedPath !== null && file.path === selectedPath
          const fileName = typeof file.fileName === 'string' && file.fileName !== ''
            ? file.fileName
            : String(file.path).split(/[\\/]/).pop()
          return React.createElement('button', {
            key: file.path,
            type: 'button',
            className: 'dsi-file',
            'data-active': active ? 'true' : 'false',
            'aria-pressed': active ? 'true' : 'false',
            title: file.path,
            onClick: function () { selectFile(file.path) },
          },
            React.createElement('span', { className: 'dsi-file-top' },
              React.createElement('span', { className: 'dsi-file-name' }, scopeText(file, tr)),
              file.exists ? null : React.createElement('span', { className: 'dsi-badge' }, tr('missing'))),
            React.createElement('span', { className: 'dsi-file-path', title: file.path }, displayPathOf(file)),
            React.createElement('span', { className: 'dsi-file-meta' }, fileName + ' · ' + formatBytes(file.size)))
        })

      const editorChildren = []
      if (isSystemSelected) {
        editorChildren.push(React.createElement(SystemPromptPanel, {
          key: 'system',
          tr: tr,
          sessionId: sessionId,
          state: activeSystemState,
          doc: activeSystemDoc,
          error: systemError,
          copyState: copyState,
          onRefresh: function () { void loadSystemPrompt() },
          onCopy: function () { void copySystemPrompt() },
          onRetry: function () { void loadSystemPrompt() },
        }))
      } else if (!hasCwd) {
        editorChildren.push(React.createElement('p', { className: 'dsi-empty', key: 'wait' }, tr('waitSession')))
      } else if (listState === 'error' && files.length === 0) {
        editorChildren.push(React.createElement('div', {
          className: 'dsi-empty',
          key: 'error',
          'data-testid': 'dsh-instructions-list-error',
        },
          React.createElement('p', null, notice !== null && notice.kind === 'error' ? notice.text : tr('listFail')),
          React.createElement('button', {
            type: 'button',
            className: 'dsi-btn',
            onClick: function () { setNotice(null); void loadList() },
          }, tr('retry'))))
      } else if (selectedPath === null) {
        editorChildren.push(React.createElement('p', { className: 'dsi-empty', key: 'none' },
          listState === 'loading' || listState === 'idle' ? tr('loading') : tr('noSelection')))
      } else if (docState === 'error') {
        editorChildren.push(React.createElement('div', {
          className: 'dsi-empty dsi-doc-error',
          key: 'docerror',
          'data-testid': 'dsh-instructions-doc-error',
        },
          React.createElement('p', null, docError !== null && docError !== '' ? docError : tr('readFail')),
          React.createElement('button', {
            type: 'button',
            className: 'dsi-btn',
            onClick: reload,
            'data-testid': 'dsh-instructions-doc-retry',
          }, tr('retry'))))
      } else if (docState === 'loading' || docState === 'idle' || !docMatchesSelection) {
        editorChildren.push(React.createElement('p', { className: 'dsi-empty', key: 'loading' }, tr('loading')))
      } else {
        const content = typeof doc.content === 'string' ? doc.content : ''
        const heading = selectedData === null
          ? String(doc.path).split(/[\\/]/).pop() || doc.path
          : scopeText(selectedData, tr)
        const displayPath = selectedData === null ? doc.path : displayPathOf(selectedData)
        const sizeText = formatBytes(mode === 'edit' ? byteLength(content) : doc.size)

        editorChildren.push(React.createElement('div', { className: 'dsi-filehead', key: 'filehead' },
          React.createElement('div', { className: 'dsi-filehead-main' },
            React.createElement('div', { className: 'dsi-filehead-title' },
              React.createElement('span', { className: 'dsi-filename' }, heading)),
            React.createElement('div', { className: 'dsi-filehead-meta' },
              React.createElement('span', { className: 'dsi-filepath', title: doc.path }, displayPath),
              React.createElement('span', { className: 'dsi-docsize' }, tr('size') + ' ' + sizeText))),
          React.createElement('div', { className: 'dsi-filehead-actions' },
            mode === 'edit'
              ? [
                doc.dirty ? React.createElement('span', { className: 'dsi-dirty', key: 'dirty' }, tr('dirty')) : null,
                React.createElement('button', {
                  key: 'cancel',
                  type: 'button',
                  className: 'dsi-btn dsi-btn-ghost',
                  onClick: cancelEdit,
                  disabled: saving,
                  'data-testid': 'dsh-instructions-cancel',
                }, tr('cancel')),
                React.createElement('button', {
                  key: 'save',
                  type: 'button',
                  className: 'dsi-btn dsi-btn-primary',
                  onClick: function () { void save() },
                  disabled: !doc.dirty || saving,
                  'data-testid': 'dsh-instructions-save',
                }, saving ? tr('saving') : tr('save')),
              ]
              : [
                React.createElement('button', {
                  key: 'reload',
                  type: 'button',
                  className: 'dsi-btn dsi-btn-ghost',
                  onClick: reload,
                  disabled: saving,
                }, tr('reload')),
                React.createElement('button', {
                  key: 'edit',
                  type: 'button',
                  className: 'dsi-btn dsi-btn-primary',
                  onClick: startEdit,
                  disabled: saving,
                  'data-testid': 'dsh-instructions-edit',
                }, doc.exists ? tr('edit') : tr('create')),
              ])))

        if (notice !== null) {
          editorChildren.push(React.createElement('div', {
            className: 'dsi-notice',
            'data-kind': notice.kind,
            key: 'notice',
            'data-testid': 'dsh-instructions-notice',
            'aria-live': 'polite',
          },
            React.createElement('span', { className: 'dsi-notice-text' }, notice.text),
            notice.kind === 'warn'
              ? React.createElement('button', { type: 'button', className: 'dsi-link', onClick: reload }, tr('reload'))
              : null))
        }

        editorChildren.push(mode === 'edit'
          ? React.createElement('textarea', {
            key: 'editor',
            className: 'dsi-textarea',
            value: content,
            spellCheck: false,
            placeholder: doc.exists ? '' : tr('emptyDoc'),
            onChange: handleChange,
            onKeyDown: handleKeyDown,
            'aria-label': heading + ' — ' + displayPath,
            'data-testid': 'dsh-instructions-editor',
          })
          : React.createElement('div', {
            key: 'preview',
            className: 'dsi-preview',
            'data-testid': 'dsh-instructions-preview',
          }, content.trim() === ''
            ? [React.createElement('p', { className: 'dsi-empty', key: 'emptyPreview' }, tr('previewEmpty'))]
            : renderMarkdown(content)))

        editorChildren.push(React.createElement('div', { className: 'dsi-footer', key: 'footer' },
          React.createElement('span', null, tr('size') + ' ' + formatBytes(byteLength(content))),
          doc.exists
            ? React.createElement('span', null, tr('modified') + ' ' + formatTime(doc.mtimeMs))
            : React.createElement('span', { className: 'dsi-missing' }, tr('missing')),
          React.createElement('span', { className: 'dsi-hint' }, tr('tabHint'))))
      }

      children.push(React.createElement('div', { className: 'dsi-body', key: 'body' },
        React.createElement('nav', { className: 'dsi-sidebar', 'aria-label': tr('title') },
          React.createElement('div', { className: 'dsi-group-title' }, tr('section.instructions')),
          React.createElement('div', { className: 'dsi-list-scroll', 'data-testid': 'dsh-instructions-file-list' },
            React.createElement('div', { className: 'dsi-list' }, listChildren)),
          React.createElement('div', { className: 'dsi-system-section' },
            React.createElement('div', { className: 'dsi-group-title' }, tr('section.systemPrompt')),
            React.createElement('button', {
              type: 'button',
              className: 'dsi-file dsi-system-entry',
              'data-active': isSystemSelected ? 'true' : 'false',
              'aria-pressed': isSystemSelected ? 'true' : 'false',
              'data-testid': 'dsh-instructions-system-entry',
              onClick: selectSystem,
            },
              React.createElement('span', { className: 'dsi-file-top' },
                React.createElement('span', { className: 'dsi-file-name' }, tr('system.entry')),
                React.createElement('span', {
                  className: 'dsi-badge dsi-badge-readonly',
                  'data-testid': 'dsh-instructions-system-readonly',
                }, tr('system.readonly'))),
              React.createElement('span', { className: 'dsi-file-path' }, tr('system.entryHint'))))),
        React.createElement('section', { className: 'dsi-editor' }, editorChildren)))

      return React.createElement('div', {
        className: 'dsi-root',
        'data-testid': 'dsh-instructions',
        'data-cwd': hasCwd ? String(cwd) : '',
      }, children)
    }

    const CSS = [
      '.dsi-root{box-sizing:border-box;display:flex;flex-direction:column;gap:12px;width:100%;height:100%;min-height:360px;padding:18px 24px 20px;color:var(--dsw-alias-label-primary,#1f2329);font-size:13px}',
      '.dsi-head{display:flex;align-items:flex-start;gap:16px;flex:none}',
      '.dsi-headtext{min-width:0}',
      '.dsi-title{margin:0;font-size:16px;font-weight:600;line-height:24px}',
      '.dsi-intro{margin:6px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#5a6169)}',
      '.dsi-sub{margin:2px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#5a6169)}',
      '.dsi-workspace-row{display:flex;align-items:center;gap:8px;margin-top:7px;min-width:0}',
      '.dsi-workspace{display:inline-flex;align-items:center;gap:6px;padding:3px 8px;border:1px solid var(--dsw-alias-border-l3,#e3e5e8);border-radius:8px;background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-secondary,#5a6169);cursor:pointer;font:inherit;max-width:100%;min-width:0}',
      '.dsi-workspace:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.045));border-color:var(--dsw-alias-state-business-primary,#4d6bfe)}',
      '.dsi-workspace:hover .dsi-workspace-path{text-decoration:underline}',
      '.dsi-workspace-label{flex:none;font-size:13px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-primary,#1f2329)}',
      '.dsi-workspace-path{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:500 12px/18px var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);color:var(--dsw-alias-state-business-primary,#4d6bfe)}',
      '.dsi-headactions{margin-left:auto;display:flex;align-items:center;justify-content:flex-end;gap:8px;flex:none;flex-wrap:wrap}',
      '.dsi-budget{font-size:12px;color:var(--dsw-alias-label-secondary,#5a6169);white-space:nowrap}',
      '.dsi-budget[data-over=true]{color:var(--dsw-alias-state-warn-label,#b45309);font-weight:500}',
      '.dsi-btn{appearance:none;border:1px solid var(--dsw-alias-border-l3,#e3e5e8);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329);border-radius:8px;padding:5px 12px;font-size:13px;line-height:18px;cursor:pointer;white-space:nowrap}',
      '.dsi-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.045))}',
      '.dsi-btn:disabled{opacity:.5;cursor:default}',
      '.dsi-btn-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill,#4d6bfe);color:var(--dsw-alias-label-primary-foreground,#fff)}',
      '.dsi-btn-primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover,#3f5be0)}',
      '.dsi-btn-ghost{border-color:transparent;background:transparent;color:var(--dsw-alias-label-secondary,#5a6169)}',
      '.dsi-body{display:flex;flex:1 1 auto;gap:14px;min-height:0;overflow:hidden}',
      '.dsi-sidebar{width:250px;flex:none;display:flex;flex-direction:column;min-height:0;gap:4px;overflow:hidden;box-sizing:border-box;padding:2px 10px 2px 2px;border-right:1px solid var(--dsw-alias-border-l3,#e3e5e8)}',
      '.dsi-group-title{flex:none;padding:4px 9px 2px;font-size:11px;line-height:16px;font-weight:600;letter-spacing:.02em;color:var(--dsw-alias-label-secondary,#5a6169)}',
      '.dsi-list-scroll{flex:1 1 auto;min-height:0;overflow:auto;display:flex;flex-direction:column;gap:2px;padding-right:2px}',
      '.dsi-list{display:flex;flex-direction:column;gap:2px}',
      '.dsi-system-section{flex:none;display:flex;flex-direction:column;gap:2px;padding-top:6px;border-top:1px solid var(--dsw-alias-border-l3,#e3e5e8)}',
      '.dsi-file{display:flex;flex-direction:column;gap:2px;width:100%;box-sizing:border-box;text-align:left;border:1px solid transparent;background:none;border-radius:8px;padding:7px 9px;cursor:pointer;color:inherit;font:inherit}',
      '.dsi-file:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.045))}',
      '.dsi-file[data-active=true]{background:var(--dsw-alias-interactive-bg-active,rgba(77,107,254,.09))}',
      '.dsi-file-top{display:flex;align-items:center;gap:6px;min-width:0}',
      '.dsi-file-name{font-size:13px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dsi-badge{flex:none;font-size:11px;line-height:16px;padding:0 6px;border-radius:6px;background:var(--dsw-alias-bg-layer-2,#f2f3f5);color:var(--dsw-alias-label-secondary,#5a6169)}',
      '.dsi-badge-readonly{background:var(--dsw-alias-interactive-bg-active,rgba(77,107,254,.09));color:var(--dsw-alias-state-business-primary,#4d6bfe)}',
      '.dsi-file-path{font-size:11px;color:var(--dsw-alias-label-secondary,#5a6169);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dsi-file-meta{font-size:11px;color:var(--dsw-alias-label-secondary,#5a6169);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dsi-editor{display:flex;flex:1 1 auto;flex-direction:column;gap:10px;min-width:0;min-height:0}',
      '.dsi-filehead,.dsi-system-head{display:flex;align-items:flex-start;gap:12px;flex:none;min-height:0}',
      '.dsi-filehead-main{min-width:0}',
      '.dsi-filehead-title{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}',
      '.dsi-filename{font-size:14px;font-weight:600;line-height:20px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dsi-filehead-meta{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}',
      '.dsi-docsize{flex:none;white-space:nowrap;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#5a6169)}',
      '.dsi-filepath{min-width:0;font:500 12px/18px var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);color:var(--dsw-alias-label-secondary,#5a6169);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.dsi-filehead-actions{margin-left:auto;display:flex;align-items:center;gap:8px;flex:none}',
      '.dsi-dirty{font-size:11px;color:var(--dsw-alias-state-warn-label,#b45309)}',
      '.dsi-notice{display:flex;align-items:center;gap:10px;padding:7px 10px;border-radius:8px;font-size:12px;line-height:18px;flex:none}',
      '.dsi-notice[data-kind=ok]{background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#16a34a) 10%,transparent);color:var(--dsw-alias-label-primary,#1f2329)}',
      '.dsi-notice[data-kind=warn]{background:color-mix(in srgb,var(--dsw-alias-state-warn-label,#b45309) 12%,transparent);color:var(--dsw-alias-state-warn-label,#b45309)}',
      '.dsi-notice[data-kind=error]{background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#dc2626) 10%,transparent);color:var(--dsw-alias-state-error-primary,#b91c1c)}',
      '.dsi-notice-text{min-width:0;overflow-wrap:anywhere}',
      '.dsi-notice-inline{padding:2px 8px;border-radius:6px;font-size:11px;line-height:16px;flex:none;max-width:60%}',
      '.dsi-notice-inline .dsi-notice-text{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.dsi-link{appearance:none;border:none;background:transparent;padding:0;font:inherit;color:inherit;cursor:pointer;text-decoration:underline;flex:none}',
      '.dsi-textarea{flex:1 1 auto;width:100%;box-sizing:border-box;min-height:min(52vh,520px);resize:none;padding:14px 16px;border-radius:10px;border:1px solid var(--dsw-alias-border-l3,#e3e5e8);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329);font:13px/1.65 var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);outline:none;tab-size:2}',
      '.dsi-textarea:focus{border-color:var(--dsw-alias-state-business-primary,#4d6bfe);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-business-primary,#4d6bfe) 16%,transparent)}',
      '.dsi-textarea::placeholder{color:var(--dsw-alias-label-caption,#a0a6ad)}',
      '.dsi-preview{flex:1 1 auto;min-height:min(52vh,520px);overflow:auto;box-sizing:border-box;padding:16px 20px;border-radius:10px;border:1px solid var(--dsw-alias-border-l3,#e3e5e8);background:var(--dsw-alias-bg-base,#fff);font:13px/1.7 var(--ds-font-family-base,inherit);color:var(--dsw-alias-label-primary,#1f2329);overflow-wrap:anywhere}',
      '.dsi-preview>:first-child{margin-top:0}',
      '.dsi-preview>:last-child{margin-bottom:0}',
      '.dsi-md-h{margin:18px 0 8px;font-weight:600;line-height:1.35}',
      '.dsi-md-h1{font-size:20px}',
      '.dsi-md-h2{font-size:17px}',
      '.dsi-md-h3{font-size:15px}',
      '.dsi-md-h4,.dsi-md-h5,.dsi-md-h6{font-size:13px}',
      '.dsi-p{margin:8px 0}',
      '.dsi-md-list{margin:8px 0;padding-left:22px}',
      '.dsi-md-list li{margin:3px 0}',
      '.dsi-pre{margin:10px 0;padding:12px 14px;border-radius:8px;background:var(--dsw-alias-bg-layer-2,#f6f7f8);border:1px solid var(--dsw-alias-border-l3,#e3e5e8);overflow:auto;font:12px/1.6 var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);white-space:pre}',
      '.dsi-inline-code{padding:1px 5px;border-radius:5px;background:var(--dsw-alias-bg-layer-2,#f2f3f5);font:12px/1.5 var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace)}',
      '.dsi-quote{margin:10px 0;padding:4px 0 4px 12px;border-left:3px solid var(--dsw-alias-border-l3,#e3e5e8);color:var(--dsw-alias-label-secondary,#5a6169);white-space:pre-wrap}',
      '.dsi-table{width:100%;border-collapse:collapse;margin:10px 0;font-size:12px}',
      '.dsi-table th,.dsi-table td{border:1px solid var(--dsw-alias-border-l3,#e3e5e8);padding:6px 9px;vertical-align:top}',
      '.dsi-table th{background:var(--dsw-alias-bg-layer-2,#f6f7f8);font-weight:600}',
      '.dsi-hr{margin:14px 0;border:none;border-top:1px solid var(--dsw-alias-border-l3,#e3e5e8)}',
      '.dsi-preview a{color:var(--dsw-alias-state-business-primary,#4d6bfe);text-decoration:underline}',
      '.dsi-system{display:flex;flex:1 1 auto;flex-direction:column;gap:10px;min-width:0;min-height:0}',
      '.dsi-system-text{margin:0;flex:1 1 auto;min-height:min(52vh,520px);overflow:auto;box-sizing:border-box;padding:16px 18px;border-radius:10px;border:1px solid var(--dsw-alias-border-l3,#e3e5e8);background:var(--dsw-alias-bg-base,#fff);color:var(--dsw-alias-label-primary,#1f2329);font:12px/1.65 var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,Consolas,monospace);white-space:pre-wrap;overflow-wrap:anywhere;tab-size:2}',
      '.dsi-footer{display:flex;align-items:center;flex-wrap:wrap;gap:14px;flex:none;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary,#5a6169)}',
      '.dsi-hint{margin-left:auto}',
      '.dsi-missing{color:var(--dsw-alias-state-warn-label,#b45309)}',
      '.dsi-system-nodes{margin-left:auto}',
      '.dsi-empty{margin:12px 2px;font-size:12px;line-height:20px;color:var(--dsw-alias-label-secondary,#5a6169)}',
      '@media (max-width:720px){.dsi-root{padding:14px}.dsi-head{flex-wrap:wrap}.dsi-headactions{margin-left:0}.dsi-body{flex-direction:column}.dsi-sidebar{width:auto;max-height:240px;border-right:none;border-bottom:1px solid var(--dsw-alias-border-l3,#e3e5e8);padding:2px 2px 10px}.dsi-list-scroll{max-height:140px}}',
    ].join('')

    function apply(ctx) {
      ctx.effect(function () {
        if (typeof document === 'undefined' || document === null || !document.head) return function () {}
        const styleEl = document.createElement('style')
        styleEl.setAttribute('data-dsh-instructions', '1')
        styleEl.textContent = CSS
        document.head.appendChild(styleEl)
        return function () {
          if (styleEl.parentNode !== null && typeof styleEl.parentNode.removeChild === 'function') {
            styleEl.parentNode.removeChild(styleEl)
          }
        }
      }, 'dsh-instructions: styles')

      let translate = fallbackTranslate
      const localeFromGet = typeof ctx.get === 'function' ? ctx.get('locale') : undefined
      const localeService = localeFromGet !== undefined ? localeFromGet : ctx.locale
      if (localeService !== undefined && localeService !== null) {
        if (typeof localeService.register === 'function') {
          ctx.effect(function () {
            const dispose = localeService.register(NS, { zh: DICT_ZH, en: DICT_EN })
            return typeof dispose === 'function' ? dispose : function () {}
          }, 'dsh-instructions: dictionaries')
        }
        if (typeof localeService.bind === 'function') translate = localeService.bind(NS)
      }
      currentTranslate = translate

      const slotsFromGet = typeof ctx.get === 'function' ? ctx.get('slots') : undefined
      const slots = slotsFromGet !== undefined && slotsFromGet !== null ? slotsFromGet : ctx.slots
      if (slots === undefined || slots === null) return
      if (typeof slots.inject !== 'function' || typeof slots.register !== 'function') return
      ctx.effect(function () {
        const dispose = slots.inject('conversation.view', function () {
          return slots.register({
            name: 'conversation.view',
            id: 'instructions',
            order: 20,
            locale: NS,
            label: function () { return translate('view.label') },
          }, InstructionsView)
        })
        return function () {
          if (typeof dispose === 'function') dispose()
        }
      }, 'dsh-instructions: conversation view')
    }

    return {
      apply: apply,
      inject: ['slots', 'locale'],
      __messages: { zh: DICT_ZH, en: DICT_EN },
      __test: {
        renderMarkdown: renderMarkdown,
        inlineNodes: inlineNodes,
        orderFiles: orderFiles,
        scopeText: scopeText,
        displayPathOf: displayPathOf,
        describeError: describeError,
        describeSystemError: describeSystemError,
        callHost: callHost,
        computeBudget: computeBudget,
        formatBudgetText: formatBudgetText,
        budgetTooltipText: budgetTooltipText,
        isBudgetOver: isBudgetOver,
        normalizeSystemPrompt: normalizeSystemPrompt,
        formatSystemMeta: formatSystemMeta,
        copySystemText: copySystemText,
        selectSessionCwd: selectSessionCwd,
        resolveCwd: resolveCwd,
        reconcileSelection: reconcileSelection,
        draftKey: draftKey,
        writeDraft: writeDraft,
        readDraft: readDraft,
        clearDraft: clearDraft,
        restoreDraft: restoreDraft,
        formatBytes: formatBytes,
        formatTime: formatTime,
        byteLength: byteLength,
        formatTemplate: formatTemplate,
        windowConfirm: windowConfirm,
        View: InstructionsView,
        SystemPromptPanel: SystemPromptPanel,
      },
    }
  },
})
