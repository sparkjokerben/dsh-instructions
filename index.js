import { chmod, mkdir, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { homedir } from 'node:os'
import path from 'node:path'

export const name = 'dsh-instructions'
export const inject = ['webServer']

const ROUTE_PREFIX = '/__dsh-instructions/'
const MAX_BODY_BYTES = 2 * 1024 * 1024
const MAX_FILE_BYTES = 1024 * 1024
const INSTRUCTION_BUDGET_BYTES = 65536
const USER_GLOBAL_FILENAMES = ['AGENTS.md']
const PROJECT_FILENAMES = ['AGENTS.md', 'CLAUDE.md']
const PROJECT_LOCAL_FILENAMES = ['AGENTS.local.md', 'CLAUDE.local.md']
const PROJECT_ROOT_MARKERS = ['.git']

class RequestError extends Error {
  constructor(code, message, status = 400) {
    super(message)
    this.code = code
    this.status = status
  }
}

function expandHome(value) {
  if (value === '~') return homedir()
  if (value.startsWith('~/') || value.startsWith('~\\')) return path.join(homedir(), value.slice(2))
  return value
}

function resolveHome(envName, directoryName) {
  const configured = typeof process.env[envName] === 'string' ? process.env[envName].trim() : ''
  return path.resolve(configured === '' ? path.join(homedir(), directoryName) : expandHome(configured))
}

async function statOrNull(target) {
  try {
    return await stat(target)
  } catch (error) {
    if (error && (error.code === 'ENOENT' || error.code === 'ENOTDIR')) return null
    throw error
  }
}

async function isDirectory(target) {
  const info = await statOrNull(target)
  return info !== null && info.isDirectory()
}

async function findProjectRoot(cwd) {
  let current = path.resolve(cwd)
  for (;;) {
    for (const marker of PROJECT_ROOT_MARKERS) {
      if (await statOrNull(path.join(current, marker)) !== null) return current
    }
    const parent = path.dirname(current)
    if (parent === current) return path.resolve(cwd)
    current = parent
  }
}

function ancestorChain(root, target) {
  const resolvedRoot = path.resolve(root)
  const chain = []
  let current = path.resolve(target)
  while (current !== resolvedRoot) {
    chain.push(current)
    const parent = path.dirname(current)
    if (parent === current) break
    current = parent
  }
  chain.push(resolvedRoot)
  return chain.reverse()
}

async function discover(cwd) {
  const dshHome = resolveHome('DSH_HOME', '.dsh')
  const agentsHome = resolveHome('DSH_AGENTS_HOME', '.agents')
  const projectRoot = await findProjectRoot(cwd)
  const entries = []
  const seen = new Set()

  const add = (target, meta) => {
    const absolute = path.resolve(target)
    if (seen.has(absolute)) return
    seen.add(absolute)
    entries.push({ path: absolute, ...meta })
  }

  add(path.join(dshHome, USER_GLOBAL_FILENAMES[0]), {
    scope: 'dsh-home',
    relativeDir: '',
    fileName: USER_GLOBAL_FILENAMES[0],
    create: true,
  })
  add(path.join(agentsHome, USER_GLOBAL_FILENAMES[0]), {
    scope: 'agents-home',
    relativeDir: '',
    fileName: USER_GLOBAL_FILENAMES[0],
    create: await isDirectory(agentsHome),
  })

  for (const directory of ancestorChain(projectRoot, cwd)) {
    const relativeDir = path.relative(projectRoot, directory)
    const boundary = relativeDir === '' || directory === path.resolve(cwd)
    for (const fileName of PROJECT_FILENAMES) {
      add(path.join(directory, fileName), {
        scope: 'project',
        relativeDir,
        fileName,
        create: fileName === 'AGENTS.md' && boundary,
      })
    }
    for (const fileName of PROJECT_LOCAL_FILENAMES) {
      add(path.join(directory, fileName), {
        scope: 'project',
        relativeDir,
        fileName,
        create: false,
      })
    }
  }

  return { dshHome, agentsHome, projectRoot, entries }
}

function displayPathFor(entry) {
  if (entry.scope === 'project') {
    const relative = entry.relativeDir === '' ? entry.fileName : path.join(entry.relativeDir, entry.fileName)
    return relative.split(path.sep).join('/')
  }
  const home = homedir()
  const relative = path.relative(home, entry.path)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) return entry.path
  return '~/' + relative.split(path.sep).join('/')
}

function digest(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

async function requireCwd(body) {
  const cwd = typeof body.cwd === 'string' ? body.cwd.trim() : ''
  if (cwd === '' || !path.isAbsolute(cwd)) throw new RequestError('CWD_REQUIRED', 'cwd must be an absolute path')
  const resolved = path.resolve(cwd)
  const info = await statOrNull(resolved)
  if (info === null || !info.isDirectory()) throw new RequestError('CWD_INVALID', 'cwd is not a directory')
  return resolved
}

async function requireEntry(cwd, requested) {
  if (typeof requested !== 'string' || requested.trim() === '') throw new RequestError('PATH_REQUIRED', 'path is required')
  const absolute = path.resolve(requested)
  const discovery = await discover(cwd)
  const entry = discovery.entries.find((candidate) => candidate.path === absolute)
  if (entry === undefined) throw new RequestError('PATH_NOT_ALLOWED', 'path is not an instruction file for this workspace', 403)
  return entry
}

async function listFiles(body) {
  const cwd = await requireCwd(body)
  const discovery = await discover(cwd)
  const files = []
  let userGlobalBytes = 0
  let projectBytes = 0
  for (const entry of discovery.entries) {
    const info = await statOrNull(entry.path)
    if (info === null) {
      if (!entry.create) continue
      files.push({
        path: entry.path,
        displayPath: displayPathFor(entry),
        scope: entry.scope,
        relativeDir: entry.relativeDir,
        fileName: entry.fileName,
        exists: false,
        size: 0,
        mtimeMs: null,
        creatable: true,
      })
      continue
    }
    if (!info.isFile()) continue
    if (entry.scope === 'project') projectBytes += info.size
    else userGlobalBytes += info.size
    files.push({
      path: entry.path,
      displayPath: displayPathFor(entry),
      scope: entry.scope,
      relativeDir: entry.relativeDir,
      fileName: entry.fileName,
      exists: true,
      size: info.size,
      mtimeMs: info.mtimeMs,
      creatable: entry.create,
    })
  }
  return {
    ok: true,
    cwd,
    projectRoot: discovery.projectRoot,
    budget: INSTRUCTION_BUDGET_BYTES,
    totalBytes: userGlobalBytes + projectBytes,
    userGlobalBytes,
    projectBytes,
    files,
  }
}

async function readInstruction(body) {
  const cwd = await requireCwd(body)
  const entry = await requireEntry(cwd, body.path)
  const info = await statOrNull(entry.path)
  if (info === null) {
    return { ok: true, path: entry.path, exists: false, content: '', version: null, size: 0, mtimeMs: null }
  }
  if (!info.isFile()) throw new RequestError('NOT_A_FILE', 'path is not a regular file')
  if (info.size > MAX_FILE_BYTES) throw new RequestError('FILE_TOO_LARGE', 'file exceeds the editable size limit', 413)
  const buffer = await readFile(entry.path)
  return {
    ok: true,
    path: entry.path,
    exists: true,
    content: buffer.toString('utf8'),
    version: digest(buffer),
    size: info.size,
    mtimeMs: info.mtimeMs,
  }
}

async function writeInstruction(body) {
  const cwd = await requireCwd(body)
  const entry = await requireEntry(cwd, body.path)
  if (typeof body.content !== 'string') throw new RequestError('CONTENT_REQUIRED', 'content must be a string')
  const buffer = Buffer.from(body.content, 'utf8')
  if (buffer.byteLength > MAX_FILE_BYTES) throw new RequestError('FILE_TOO_LARGE', 'content exceeds the editable size limit', 413)
  const expected = body.version === null || body.version === undefined ? null : body.version
  if (expected !== null && typeof expected !== 'string') throw new RequestError('VERSION_INVALID', 'version must be a string or null')

  const info = await statOrNull(entry.path)
  if (info !== null && !info.isFile()) throw new RequestError('NOT_A_FILE', 'path is not a regular file')
  const current = info === null ? null : await readFile(entry.path)
  const currentVersion = current === null ? null : digest(current)
  if (expected === null && current !== null) throw new RequestError('CONFLICT', 'file already exists', 409)
  if (expected !== null && (currentVersion === null || currentVersion !== expected)) {
    throw new RequestError('CONFLICT', 'file changed on disk', 409)
  }

  const directory = path.dirname(entry.path)
  await mkdir(directory, { recursive: true })
  const mode = info === null ? 0o644 : info.mode & 0o777
  const temporary = path.join(directory, '.' + path.basename(entry.path) + '.' + process.pid + '.' + Math.random().toString(36).slice(2) + '.tmp')
  try {
    await writeFile(temporary, buffer, { mode })
    await chmod(temporary, mode)
    await rename(temporary, entry.path)
  } catch (error) {
    await unlink(temporary).catch(() => {})
    throw error
  }
  const after = await stat(entry.path)
  return { ok: true, path: entry.path, version: digest(buffer), size: after.size, mtimeMs: after.mtimeMs }
}

function execFileText(command, args) {
  return new Promise((resolve, reject) => {
    execFile(command, args, { encoding: 'utf8', timeout: 3000 }, (error, stdout) => {
      if (error) reject(error)
      else resolve(String(stdout).trim())
    })
  })
}

function spawnDetached(command, args) {
  return new Promise((resolve, reject) => {
    let settled = false
    const child = spawn(command, args, { detached: true, stdio: 'ignore' })
    child.once('error', (error) => {
      if (settled) return
      settled = true
      reject(error)
    })
    child.once('spawn', () => {
      if (settled) return
      settled = true
      child.unref()
      resolve()
    })
  })
}

async function windowsPathFor(directory) {
  if (process.platform === 'win32') return directory
  if (process.platform !== 'linux') return null
  const procVersion = await readFile('/proc/version', 'utf8').catch(() => '')
  if (!/microsoft/i.test(procVersion)) return null
  const converted = await execFileText('wslpath', ['-w', directory]).catch(() => '')
  if (converted !== '') return converted
  const mount = /^\/mnt\/([a-zA-Z])(?:\/(.*))?$/.exec(directory)
  if (mount === null) return null
  const drive = mount[1].toUpperCase() + ':\\'
  return drive + (mount[2] === undefined ? '' : mount[2].split('/').join('\\'))
}

async function openDirectory(directory) {
  const attempts = []
  const windowsPath = await windowsPathFor(directory)
  if (windowsPath !== null) {
    attempts.push(['explorer.exe', [windowsPath]])
    attempts.push(['/mnt/c/Windows/explorer.exe', [windowsPath]])
  }
  if (process.platform === 'darwin') attempts.push(['open', [directory]])
  attempts.push(['xdg-open', [directory]])
  let lastError = null
  for (const [command, args] of attempts) {
    try {
      await spawnDetached(command, args)
      return command
    } catch (error) {
      lastError = error
    }
  }
  const detail = lastError === null ? 'no launcher available' : String(lastError.message)
  throw new RequestError('OPEN_FAILED', 'could not open the workspace directory: ' + detail, 502)
}

async function openWorkspace(body) {
  const cwd = await requireCwd(body)
  const launcher = await openDirectory(cwd)
  return { ok: true, path: cwd, launcher }
}

function extractSystemPrompt(events) {
  const messages = []
  let nodeCount = 0
  let updatedAt = null
  if (!Array.isArray(events)) return { text: '', nodeCount, updatedAt }
  for (const event of events) {
    if (event === null || typeof event !== 'object' || event.type !== 'system/message') continue
    const content = event.data && event.data.message && event.data.message.content
    if (!Array.isArray(content)) continue
    const blocks = []
    for (const block of content) {
      if (block === null || typeof block !== 'object' || block.type !== 'text' || typeof block.text !== 'string') continue
      const text = block.text.trim()
      if (text !== '') blocks.push(text)
    }
    if (blocks.length === 0) continue
    nodeCount += 1
    messages.push(blocks.join('\n\n'))
    updatedAt = typeof event.time === 'number' && Number.isFinite(event.time) ? event.time : null
  }
  return { text: messages.join('\n\n'), nodeCount, updatedAt }
}

async function readSystemPrompt(body, ctx) {
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  if (sessionId === '') throw new RequestError('SESSION_ID_REQUIRED', 'sessionId is required')

  let sessionQuery
  try {
    sessionQuery = ctx.get('sessionQuery')
  } catch {
    sessionQuery = undefined
  }
  if (sessionQuery === undefined || sessionQuery === null || typeof sessionQuery.readSurface !== 'function') {
    throw new RequestError('SESSION_QUERY_UNAVAILABLE', 'sessionQuery service is unavailable', 503)
  }

  let surface
  try {
    surface = await sessionQuery.readSurface(sessionId)
  } catch (error) {
    if (error && error.code === 'SESSION_QUERY_SESSION_NOT_FOUND') {
      throw new RequestError('SESSION_NOT_FOUND', 'session not found', 404)
    }
    const parts = []
    if (error && typeof error.name === 'string' && error.name !== '') parts.push(error.name)
    if (error && typeof error.code === 'string' && error.code !== '') parts.push(error.code)
    console.error('[dsh-instructions] system prompt query failed' + (parts.length > 0 ? ': ' + parts.join(' ') : ''))
    throw new RequestError('SYSTEM_PROMPT_UNAVAILABLE', 'could not read the session system prompt', 502)
  }

  const extracted = extractSystemPrompt(surface && surface.events)
  const capturedThroughSeq = surface && surface.capturedThroughSeq !== undefined && surface.capturedThroughSeq !== null
    ? surface.capturedThroughSeq
    : null
  return {
    ok: true,
    sessionId,
    text: extracted.text,
    exists: extracted.text !== '',
    nodeCount: extracted.nodeCount,
    capturedThroughSeq,
    updatedAt: extracted.updatedAt,
  }
}

export const __test = { windowsPathFor, openDirectory, extractSystemPrompt }

const actions = {
  list: listFiles,
  read: readInstruction,
  write: writeInstruction,
  open: openWorkspace,
  'system-prompt': readSystemPrompt,
}

function sendJson(res, data, status = 200) {
  const text = JSON.stringify(data)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Content-Length', Buffer.byteLength(text))
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.end(text)
}

function readBody(req) {
  return new Promise((resolve) => {
    const chunks = []
    let total = 0
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      resolve(value)
    }
    req.on('data', (chunk) => {
      if (settled) return
      total += chunk.length
      if (total > MAX_BODY_BYTES) {
        finish({ __tooLarge: true })
        req.resume()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      const text = Buffer.concat(chunks).toString('utf8')
      if (text.trim() === '') return finish({})
      let body
      try {
        body = JSON.parse(text)
      } catch {
        return finish({ __malformed: true })
      }
      finish(body !== null && typeof body === 'object' && !Array.isArray(body) ? body : {})
    })
  })
}

function handlerFor(action, ctx) {
  return (req, res) => {
    req.on('error', () => {})
    res.on('error', () => {})
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      sendJson(res, { ok: false, code: 'METHOD_NOT_ALLOWED', message: 'method not allowed' }, 405)
      return
    }
    void readBody(req).then((body) => {
      if (body.__tooLarge) {
        res.setHeader('Connection', 'close')
        sendJson(res, { ok: false, code: 'BODY_TOO_LARGE', message: 'request body too large' }, 413)
        return
      }
      if (body.__malformed) {
        sendJson(res, { ok: false, code: 'BODY_MALFORMED', message: 'invalid JSON body' }, 400)
        return
      }
      return Promise.resolve().then(() => actions[action](body, ctx)).then((result) => {
        sendJson(res, result)
      }, (error) => {
        if (error instanceof RequestError) {
          sendJson(res, { ok: false, code: error.code, message: error.message }, error.status)
          return
        }
        console.error('[dsh-instructions] action ' + action + ' failed:', error && error.message ? error.message : error)
        sendJson(res, { ok: false, code: 'INTERNAL', message: 'internal error' }, 500)
      })
    })
  }
}

function disposeAll(disposers) {
  for (const dispose of disposers.splice(0).reverse()) {
    if (typeof dispose !== 'function') continue
    try {
      dispose()
    } catch (error) {
      console.error('[dsh-instructions] route dispose failed:', error && error.message ? error.message : error)
    }
  }
}

export function apply(ctx) {
  const webServer = ctx.get('webServer')
  if (webServer === undefined) throw new Error('dsh-instructions: the webServer service is unavailable')

  const disposers = []
  try {
    for (const action of Object.keys(actions)) {
      const dispose = webServer.register({
        kind: 'exact',
        path: ROUTE_PREFIX + action,
        auth: 'required',
        handler: handlerFor(action, ctx),
      })
      disposers.push(dispose)
    }
  } catch (error) {
    disposeAll(disposers)
    throw error
  }
  if (typeof ctx.effect === 'function') {
    ctx.effect(() => () => disposeAll(disposers), 'dsh-instructions: routes')
  }
}
