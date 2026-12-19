#!/usr/bin/env node
/**
 * Structural smoke check of the published bundle: manifest, inert Host entry,
 * client bundle, locales, docs, icon, and release workflow. client.js runs
 * inside the Web host's __ModuleLoader__, so it is only checked structurally.
 */
import { readFile, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const packageDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const problems = []

async function readText(name) {
  try {
    return await readFile(join(packageDir, name), 'utf8')
  } catch (error) {
    problems.push(`${name} is missing or unreadable: ${error.message}`)
    return undefined
  }
}

async function existsFile(name) {
  try {
    return (await stat(join(packageDir, name))).isFile()
  } catch {
    return false
  }
}

const manifestText = await readText('package.json')
let manifest = {}
if (manifestText !== undefined) {
  try {
    manifest = JSON.parse(manifestText)
  } catch (error) {
    problems.push(`package.json is invalid: ${error.message}`)
  }
}

if (manifest.name !== '@gooftoken/dsh-instructions') {
  problems.push(`unexpected package name: ${String(manifest.name)}`)
}
if (typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(manifest.version)) {
  problems.push(`unexpected version: ${String(manifest.version)}`)
}
if (typeof manifest.license !== 'string' || manifest.license.trim() === '') {
  problems.push('package.json: license must be a non-empty string')
}
if (typeof manifest.description !== 'string' || manifest.description.trim() === '') {
  problems.push('package.json: description must be a non-empty string')
}
const repository = manifest.repository
if (repository === null || typeof repository !== 'object' || typeof repository.url !== 'string' || repository.url.trim() === '') {
  problems.push('package.json: repository.url must be a non-empty string')
}
if (typeof manifest.homepage !== 'string' || !/^https?:\/\//.test(manifest.homepage)) {
  problems.push('package.json: homepage must be an http(s) URL')
}
if (manifest.icon !== './assets/icon.svg') {
  problems.push('package.json: icon must be "./assets/icon.svg"')
} else if (!(await existsFile(manifest.icon))) {
  problems.push('package.json: icon file ./assets/icon.svg is missing')
}

const exportsMap = manifest.exports !== null && typeof manifest.exports === 'object' ? manifest.exports : {}
for (const [key, value] of Object.entries({
  '.': './index.js',
  './client': './client.js',
  './locale/*.json': './locale/*.json',
  './icon': './assets/icon.svg',
  './package.json': './package.json',
})) {
  if (exportsMap[key] !== value) {
    problems.push(`exports["${key}"] must be "${value}"`)
  }
}

const files = Array.isArray(manifest.files) ? manifest.files : []
for (const expected of ['index.js', 'client.js', 'cordis.patch.yml', 'locale', 'assets', 'docs', 'README.md', 'LICENSE']) {
  if (!files.includes(expected)) problems.push(`files must include "${expected}"`)
}
for (const entry of files) {
  if (typeof entry !== 'string') continue
  try {
    await stat(join(packageDir, entry))
  } catch {
    problems.push(`files entry "${entry}" does not exist in the package`)
  }
}

const dsh = manifest.dsh ?? {}
const bundle = dsh.bundle ?? {}
const clientConfig = dsh.client ?? {}
if (bundle.patch !== './cordis.patch.yml') {
  problems.push('dsh.bundle.patch must be "./cordis.patch.yml"')
} else {
  const patch = await readText('cordis.patch.yml')
  if (patch !== undefined && !patch.includes('@gooftoken/dsh-instructions')) {
    problems.push('cordis.patch.yml must reference @gooftoken/dsh-instructions')
  }
}
if (clientConfig.platform !== 'web') {
  problems.push('dsh.client.platform must be "web"')
}
if (!Array.isArray(clientConfig.inject) || clientConfig.inject.length === 0
  || !clientConfig.inject.every(item => typeof item === 'string' && item !== '')) {
  problems.push('dsh.client.inject must be a non-empty string array')
}

const entry = await readText('index.js')
if (entry !== undefined) {
  try {
    const mod = await import(pathToFileURL(join(packageDir, 'index.js')).href)
    if (typeof mod.apply !== 'function') problems.push('index.js must export apply')
    if (mod.name !== 'dsh-instructions') problems.push(`index.js name must be "dsh-instructions": ${String(mod.name)}`)
    if (!Array.isArray(mod.inject) || !mod.inject.includes('webServer')) {
      problems.push('index.js inject must include "webServer"')
    }
  } catch (error) {
    problems.push(`index.js cannot be imported: ${error.message}`)
  }
  const code = entry
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
  const staticImports = [
    ...code.matchAll(/(?:^|[\s;])(?:import|export)\s+(?:type\s+)?(?:[^'"]*?\s+from\s+)?['"](@deepseek-ai\/[^'"]+)['"]/gm),
    ...code.matchAll(/\bimport\s*\(\s*['"](@deepseek-ai\/[^'"]+)['"]\s*\)/g),
  ].map(match => match[1])
  if (staticImports.length > 0) {
    problems.push(`index.js imports runtime host packages: ${[...new Set(staticImports)].join(', ')}`)
  }
}

const client = await readText('client.js')
if (client !== undefined) {
  if (!client.includes('window.__ModuleLoader__.load')) problems.push('client.js is not a client bundle')
  if (!/id\s*:\s*['"]@gooftoken\/dsh-instructions['"]/.test(client)) {
    problems.push('client.js registers the wrong plugin id')
  }
}

for (const locale of ['en', 'zh']) {
  const name = `locale/${locale}.json`
  const text = await readText(name)
  if (text === undefined) continue
  try {
    const parsed = JSON.parse(text)
    const meta = parsed.meta ?? {}
    if (typeof meta.title !== 'string' || meta.title.trim() === '') {
      problems.push(`${name}: meta.title must be a non-empty string`)
    }
    if (typeof meta.description !== 'string' || meta.description.trim() === '') {
      problems.push(`${name}: meta.description must be a non-empty string`)
    }
    const expectedDetail = locale === 'zh' ? 'docs/DETAIL.zh.md' : 'docs/DETAIL.md'
    if (typeof meta.detail !== 'string' || meta.detail.trim() === '') {
      problems.push(`${name}: meta.detail must be a non-empty string`)
    } else if (meta.detail !== expectedDetail) {
      problems.push(`${name}: meta.detail must be "${expectedDetail}"`)
    } else {
      let detailText
      try {
        detailText = await readFile(join(packageDir, meta.detail), 'utf8')
      } catch {
        problems.push(`${name}: ${meta.detail} is missing`)
      }
      if (detailText !== undefined) {
        if (!detailText.includes('preview.svg')) {
          problems.push(`${name}: ${meta.detail} must reference preview.svg`)
        }
        const preview = join(dirname(meta.detail), 'preview.svg')
        if (!(await existsFile(preview))) problems.push(`${name}: ${preview} is missing`)
      }
    }
  } catch (error) {
    problems.push(`${name} is invalid: ${error.message}`)
  }
}
for (const name of ['docs/DETAIL.md', 'docs/DETAIL.zh.md', 'docs/preview.svg']) {
  if (!(await existsFile(name))) problems.push(`${name} is missing`)
}

const iconText = await readText('assets/icon.svg')
try {
  const icon = await stat(join(packageDir, 'assets/icon.svg'))
  if (icon.size > 256 * 1024) problems.push(`assets/icon.svg is too large: ${icon.size} bytes`)
} catch {
  // readText already reported the missing icon.
}
if (iconText !== undefined && !iconText.replace(/^\uFEFF/, '').trimStart().startsWith('<svg')) {
  problems.push('assets/icon.svg must be an SVG document')
}

const workflow = await readText('.github/workflows/release.yml')
if (workflow !== undefined) {
  for (const needle of [
    'id-token: write',
    'npm run test:run',
    'npm run test:dist',
    '@gooftoken/dsh-instructions',
    'npm publish --access public',
  ]) {
    if (!workflow.includes(needle)) {
      problems.push(`.github/workflows/release.yml must contain "${needle}"`)
    }
  }
}

if (problems.length > 0) {
  console.error(`dsh-instructions dist failed:\n- ${problems.join('\n- ')}`)
  process.exit(1)
}
console.log('dsh-instructions dist OK')
