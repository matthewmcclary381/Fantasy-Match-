import {appendFileSync, existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync, readFileSync} from 'node:fs'
import {join} from 'node:path'

export function createLogger({dir, name = 'supervisor', maxBytes = 512_000, keep = 5} = {}) {
  mkdirSync(dir, {recursive: true})
  const file = join(dir, name + '.log')

  function rotate() {
    if (!existsSync(file)) return
    if (statSync(file).size < maxBytes) return
    const oldest = join(dir, name + '.' + keep + '.log')
    if (existsSync(oldest)) unlinkSync(oldest)
    for (let i = keep - 1; i >= 1; i--) {
      const from = join(dir, name + '.' + i + '.log')
      const to = join(dir, name + '.' + (i + 1) + '.log')
      if (existsSync(from)) renameSync(from, to)
    }
    renameSync(file, join(dir, name + '.1.log'))
  }

  function write(level, message, extra) {
    rotate()
    const line = new Date().toISOString() + ' [' + level + '] ' + message + (extra ? ' ' + JSON.stringify(extra) : '') + '\n'
    appendFileSync(file, line)
    return line
  }

  return {
    file,
    info: (msg, extra) => write('info', msg, extra),
    warn: (msg, extra) => write('warn', msg, extra),
    error: (msg, extra) => write('error', msg, extra),
    recentErrors(limit = 30) {
      const files = [file, ...Array.from({length: keep}, (_, i) => join(dir, name + '.' + (i + 1) + '.log'))]
      const lines = []
      for (const path of files) {
        if (!existsSync(path)) continue
        const text = readFileSync(path, 'utf8')
        for (const line of text.split(/\r?\n/)) {
          if (/\[(warn|error)\]/.test(line)) lines.push(line)
        }
      }
      return lines.slice(-limit)
    },
    list() {
      return readdirSync(dir).filter(n => n.startsWith(name) && n.endsWith('.log'))
    }
  }
}
