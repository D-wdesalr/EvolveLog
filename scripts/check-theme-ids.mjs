// 主题 id 一致性闸门：index.html 的首屏内联脚本与 CONFIG.THEMES 必须一一对应
// index.html 是构建入口，构建期拿不到 CONFIG，所以用零依赖正则校验，不一致直接退出
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function fail(message) {
  console.error('[check-theme-ids] ' + message)
  process.exit(1)
}

function read(relative) {
  try {
    return readFileSync(resolve(root, relative), 'utf8')
  } catch (error) {
    fail('读不到 ' + relative + '：' + error.message)
  }
  return ''
}

const html = read('index.html')
const config = read('src/domain/config.ts')

const knownMatch = html.match(/var\s+known\s*=\s*\[([^\]]*)\]/)
if (!knownMatch) fail('index.html 里找不到首屏主题校验的 known 数组')

const themesMatch = config.match(/THEMES\s*:\s*\[([\s\S]*?)\n\s*\]/)
if (!themesMatch) fail('config.ts 里找不到 CONFIG.THEMES 数组')

function quoted(text) {
  const result = []
  const pattern = /'([^']*)'|"([^"]*)"/g
  let match = pattern.exec(text)
  while (match) {
    result.push(match[1] === undefined ? match[2] : match[1])
    match = pattern.exec(text)
  }
  return result
}

const htmlIds = quoted(knownMatch[1])
const themeIds = quoted(themesMatch[1].replace(/name\s*:\s*['"][^'"]*['"]/g, ''))

if (!themeIds.length) fail('CONFIG.THEMES 里没有解析到任何主题 id')

const mismatch = htmlIds.length !== themeIds.length
  || themeIds.some((id, index) => htmlIds[index] !== id)
if (mismatch) {
  fail('主题 id 不一致\n  index.html known = [' + htmlIds.join(', ') + ']\n  CONFIG.THEMES  = [' + themeIds.join(', ') + ']')
}

console.log('[check-theme-ids] 主题 id 一致：' + themeIds.join(', '))
