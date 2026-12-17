import type { On, ProcessRunResult } from 'claude-code'
import { describe, expect, mock, test, tier } from 'claude-code/testing'

import { guardOf, protocolRefusal, shellStringRefusal } from '../hooks/guards'

tier('user')

const result = (exitCode: number, stdout = '', stderr = ''): ProcessRunResult =>
  ({ exitCode, stdout, stderr, isStdoutTruncated: false, isStderrTruncated: false })

const protocolTs = (n: number, grammar = 1) => `export const PROTOCOL = ${n};\nexport const GRAMMAR = ${grammar};\n`

/** `left`: PROTOCOL where the branch left main (default: main's, so a branch that differs changed it). */
type Case = { hostname?: string; base?: string; branch?: number; main?: number; left?: number; grammar?: number }

/** A session on `hostname` whose gh answers from the case, recording what Bash really ran. */
function sessionIn(on: On, c: Case = {}) {
  const ran: string[] = []
  mock.clock(on)
  mock.env(on, { EP0CH_FRESHNESS: 'off' })
  on('session.cwd', () => ({ value: '/work/ep0ch' }))
  on('session.root', () => ({ value: '/work/ep0ch' }))
  on('process.run', async ($, e) => {
    const argv = e.argv
    if (argv[0] === 'hostname') return { value: result(0, `${c.hostname ?? 'float-2'}\n`) }
    if (argv[0] === 'gh' && argv[1] === 'pr' && argv[2] === 'view') return { value: result(0, JSON.stringify({ headRefOid: 'abc123', baseRefName: c.base ?? 'main' })) }
    if (argv[0] === 'gh' && argv[1] === 'api' && argv.includes('--jq')) return { value: result(0, 'base123\n') }
    if (argv[0] === 'gh' && argv[1] === 'api') {
      const ref = argv.at(-1)!.split('ref=')[1]
      const main = c.main ?? 165
      return { value: result(0, protocolTs(ref === 'main' ? main : ref === 'base123' ? c.left ?? main : c.branch ?? main, ref === 'abc123' ? c.grammar ?? 1 : 1)) }
    }
    return { value: result(1, '', 'unexpected') }
  })
  on('tool.call', { tool: 'Bash' }, ($, e) => {
    ran.push(e.command)
    return { result: { stdout: '', stderr: '', interrupted: false } } as never
  })
  return { ran }
}

const bash = ($: any, command: string) => $.tool.call({ tool: 'Bash', command })

describe('guardrails refuse with the reason and the command to run', () => {
  test('pkill and killall: refused, with how to stop your own', async ($, on) => {
    const s = sessionIn(on)
    for (const command of ['pkill -f "box-test door"', 'cd /tmp && killall bun', 'timeout 5 sudo pkill node']) {
      const { deny } = await bash($, command)
      expect(deny).toContain('is refused in this repository')
      expect(deny).toContain('scripts/agent-env <name> --clean')
    }
    expect(s.ran).toEqual([])
  })

  test('git stash: refused, with the wip commit to make; stash list and show still run', async ($, on) => {
    const s = sessionIn(on)
    for (const command of ['git stash', 'git -C ~/wt/x stash push -m tmp', 'git stash pop']) {
      expect((await bash($, command)).deny).toContain('git add -A && git commit -m "wip: <what>"')
    }
    expect((await bash($, 'git stash list')).deny).toBeUndefined()
    expect(s.ran).toEqual(['git stash list'])
  })

  test('gh pr merge -d/--delete-branch: refused, naming the merge to run', async ($, on) => {
    const s = sessionIn(on)
    for (const command of ['gh pr merge 512 --merge --delete-branch', 'gh pr merge 512 -sd', 'gh pr merge -d 512 --squash']) {
      expect((await bash($, command)).deny).toContain('Run `gh pr merge 512 --merge`')
    }
    expect(s.ran).toEqual([])
  })

  test('bun test --parallel: refused on float-2, with the focused and box-test routes; elsewhere it runs', async ($, on) => {
    const s = sessionIn(on)
    const { deny } = await bash($, 'cd packages/door && bun test --parallel test/')
    expect(deny).toContain('refused on float-2')
    expect(deny).toContain('scripts/agent-env <your name> --test -- timeout 900 bun test <files>')
    expect(deny).toContain('scripts/box-test')
    expect(s.ran).toEqual([])
  })

  test('on a machine that is neither float-2 nor float-box bun test --parallel runs', async ($, on) => {
    const s = sessionIn(on, { hostname: 'laptop' })
    expect((await bash($, 'bun test --parallel')).deny).toBeUndefined()
    expect(s.ran).toEqual(['bun test --parallel'])
  })

  test('a whole-suite bun test on float-box is refused, naming scripts/box-test; focused runs and box-test itself go through', async ($, on) => {
    const s = sessionIn(on, { hostname: 'float-box' })
    for (const command of ['bun test', 'cd packages/door && bun test --timeout 60000', 'bun run test', 'cd packages/door && bun run test:each', 'bun test test/', 'bun --cwd packages/door test', 'bun run --cwd packages/door test']) {
      const { deny } = await bash($, command)
      expect(deny).toContain('is refused on float-box')
      expect(deny).toContain('scripts/box-test <package>')
    }
    expect(s.ran).toEqual([])
    const allowed = [
      'bun test packages/door/test/box-test-limits.test.ts',
      'bun test -t "one name" test/a.test.ts',
      'scripts/agent-env loki --test -- timeout 900 bun test packages/door/test/a.test.ts',
      'scripts/agent-env loki --test -- bun test',
      'scripts/box-test all --each',
      'git log --oneline',
    ]
    for (const command of allowed) expect((await bash($, command)).deny).toBeUndefined()
    expect(s.ran).toEqual(allowed)
  })

  test('a whole-suite bun run test on float-2 is refused too', async ($, on) => {
    const s = sessionIn(on, { hostname: 'float-2' })
    expect((await bash($, 'cd packages/outliner && bun run test')).deny).toContain('is refused on float-2')
    expect(s.ran).toEqual([])
  })

  test('on another machine a whole-suite bun test runs', async ($, on) => {
    const s = sessionIn(on, { hostname: 'laptop' })
    expect((await bash($, 'bun test')).deny).toBeUndefined()
    expect(s.ran).toEqual(['bun test'])
  })

  test('a merge into main whose PROTOCOL skips a number: refused with the number to use', async ($, on) => {
    const s = sessionIn(on, { main: 165, branch: 167 })
    const { deny } = await bash($, 'gh pr merge 520 --merge')
    expect(deny).toContain('This PR sets PROTOCOL to 167, and main is at 165')
    expect(deny).toContain('export const PROTOCOL = 166;')
    expect(deny).toContain('`gh pr merge 520 --merge`')
    expect(s.ran).toEqual([])
  })

  test('a merge at main plus one runs', async ($, on) => {
    const s = sessionIn(on, { main: 165, branch: 166 })
    expect((await bash($, 'gh pr merge 520 --merge')).deny).toBeUndefined()
    expect(s.ran).toEqual(['gh pr merge 520 --merge'])
  })

  test('a grammar-only bump leaves PROTOCOL alone and merges', async ($, on) => {
    const s = sessionIn(on, { main: 165, branch: 165, grammar: 2 })
    expect((await bash($, 'gh pr merge --merge')).deny).toBeUndefined()
    expect(s.ran).toEqual(['gh pr merge --merge'])
  })

  test('a branch that is only behind a bump on main (it never touched PROTOCOL) merges', async ($, on) => {
    const s = sessionIn(on, { main: 166, branch: 165, left: 165 })
    expect((await bash($, 'gh pr merge 522 --merge')).deny).toBeUndefined()
    expect(s.ran).toEqual(['gh pr merge 522 --merge'])
  })

  test('the test-time budget: an agent\'s change to it is refused (Edit, Write and Bash), naming how Evan raises it; reads and commits run', async ($, on) => {
    const s = sessionIn(on)
    const edited: string[] = []
    for (const tool of ['Edit', 'Write']) on('tool.call', { tool }, ($, e) => { edited.push(`${e.tool} ${(e as { file_path?: string }).file_path}`); return { result: {} } as never })
    const file = '/work/ep0ch/scripts/test-budget.json'
    for (const call of [{ tool: 'Edit', file_path: file, old_string: '"total": 600', new_string: '"total": 900' }, { tool: 'Write', file_path: file, content: '{}' }]) {
      const { deny } = await $.tool.call(call as never)
      expect(deny).toContain('only Evan raises it (PIE-1422)')
      expect(deny).toContain('! bun scripts/test-budget.ts propose --log')
    }
    const writes = ['sed -i s/600/900/ scripts/test-budget.json', 'bun scripts/test-budget.ts propose --log n.log > scripts/test-budget.json',
      'cd scripts && echo {} >> test-budget.json', "bash -c 'tee scripts/test-budget.json < /tmp/b'", 'cp /tmp/b.json scripts/test-budget.json', 'git checkout main -- scripts/test-budget.json',
      'cp /tmp/x ./scripts/test-budget.json', 'mv -f /tmp/x scripts/test-budget.json', "python3 -c \"open('scripts/test-budget.json', 'w').write('{}')\"",
      "python3 - <<'EOF'\nimport json\njson.dump({}, open('scripts/test-budget.json', 'w'))\nEOF", 'bun scripts/test-budget.ts propose --log n.log --write']
    for (const command of writes) expect((await bash($, command)).deny).toContain('only Evan raises it')
    expect(s.ran).toEqual([])
    expect(edited).toEqual([])
    // Another file beside it, reading it, the comparison and committing Evan's raise all go through.
    const reads = ['cat scripts/test-budget.json', 'git diff scripts/test-budget.json', 'git add scripts/test-budget.json && git commit -m "Evan raises the door budget"',
      'git -C /work/ep0ch add scripts/test-budget.json', "gh pr create --body-file - <<'EOF'\nraises scripts/test-budget.json\nEOF", 'bun scripts/test-budget.ts propose --log n.log',
      'bun scripts/test-budget.ts compare --log n.log --budget scripts/test-budget.json', 'cp scripts/test-budget.json /tmp/b.json']
    for (const command of reads) expect((await bash($, command)).deny).toBeUndefined()
    expect(s.ran).toEqual(reads)
    expect((await $.tool.call({ tool: 'Edit', file_path: '/work/ep0ch/scripts/test-budget.ts', old_string: 'a', new_string: 'b' } as never)).deny).toBeUndefined()
    expect(edited).toEqual(['Edit /work/ep0ch/scripts/test-budget.ts'])
  })

  test('the branch that first brings the budget (origin/main has none) may write it; once main has it, it is refused', async ($, on) => {
    let onMain = false
    mock.env(on, { EP0CH_FRESHNESS: 'off' })
    on('session.cwd', () => ({ value: '/work/ep0ch' }))
    on('session.root', () => ({ value: '/work/ep0ch' }))
    on('process.run', ($, e) => {
      const a = e.argv.join(' ')
      if (a === 'git -C /work/ep0ch rev-parse --verify -q origin/main') return { value: result(0, 'abc\n') }
      if (a === 'git -C /work/ep0ch cat-file -e origin/main:scripts/test-budget.json') return { value: result(onMain ? 0 : 128) }
      return { value: result(1) }
    })
    const edited: string[] = []
    on('tool.call', { tool: 'Write' }, ($, e) => { edited.push((e as { file_path?: string }).file_path!); return { result: {} } as never })
    const write = () => $.tool.call({ tool: 'Write', file_path: '/work/ep0ch/scripts/test-budget.json', content: '{}' } as never)
    expect((await write()).deny).toBeUndefined()
    onMain = true
    expect((await write()).deny).toContain('only Evan raises it')
    expect(edited).toEqual(['/work/ep0ch/scripts/test-budget.json'])
  })

  test('a slice into its wave branch takes its number later', async ($, on) => {
    const s = sessionIn(on, { main: 165, branch: 170, base: 'wave/margins' })
    expect((await bash($, 'gh pr merge 521 --merge')).deny).toBeUndefined()
    expect(s.ran).toEqual(['gh pr merge 521 --merge'])
  })
})

describe('what counts as the command', () => {
  const ctx = { hostname: 'float-2' }
  test('words in a commit message, a PR body heredoc or a grep pattern are not commands', () => {
    expect(guardOf('git commit -m "never pkill or git stash here"', ctx)).toBeNull()
    expect(guardOf("gh pr create --body-file - <<'EOF'\npkill -f door\ngit stash\nEOF\necho done", ctx)).toBeNull()
    expect(guardOf('grep -rn "gh pr merge -d" AGENTS.md', ctx)).toBeNull()
  })

  test('a command inside a substitution, an if, sudo -u, xargs or bash -lc is still the command', () => {
    expect(guardOf('echo "$(pkill -f victim)"', ctx)).toContain('pkill')
    expect(guardOf('if true; then pkill node; fi', ctx)).toContain('pkill')
    expect(guardOf('sudo -u root pkill node', ctx)).toContain('pkill')
    expect(guardOf('ls | xargs -r pkill', ctx)).toContain('pkill')
    expect(guardOf("bash -lc 'git stash'", ctx)).toContain('git stash')
    expect(guardOf('git \\\nstash', ctx)).toContain('git stash')
    // `<<` inside quotes opens no heredoc: the next line is still read.
    expect(guardOf('git commit -m "use <<EOF"\npkill foo', ctx)).toContain('pkill')
  })

  test('a merge whose body says -d is not a delete', () => {
    expect(guardOf("gh pr merge 512 --merge --body '-d'", ctx)).toBeNull()
  })

  test('a command inside bash -c, env or agent-env is still the command', () => {
    expect(guardOf("bash -c 'pkill -f x'", ctx)).toContain('pkill')
    expect(guardOf('env FOO=1 git stash', ctx)).toContain('git stash')
    expect(guardOf('scripts/agent-env loki --test -- bun test --parallel', ctx)).toContain('--parallel')
  })

  test('the PROTOCOL rule: equal and plus one pass, anything else names main plus one', () => {
    expect(protocolRefusal(165, 165, 165, '1')).toBeNull()
    expect(protocolRefusal(165, 166, 165, '1')).toBeNull()
    expect(protocolRefusal(166, 165, 165, '1')).toBeNull()
    expect(protocolRefusal(166, 166, 165, null)).toContain('use 167')
  })
})

describe('a shell string is refused, a mention of one is not (AGENTS.md: never write bash -c)', () => {
  test('bash -c, sh -lc and one behind timeout or agent-env are refused', () => {
    expect(shellStringRefusal("bash -c 'cd /tmp && ls'")).toContain('bash -c is refused')
    expect(shellStringRefusal("sh -lc 'echo hi'")).toContain('sh -c is refused')
    expect(shellStringRefusal("timeout 60 bash -c 'bun test'")).toContain('bash -c is refused')
    expect(shellStringRefusal("scripts/agent-env loki -- /bin/bash -c 'rm -r x'")).toContain('bash -c is refused')

  })
  test('options before -c do not hide it', () => {
    expect(shellStringRefusal("bash --noprofile -c 'echo hi'")).toContain('bash -c is refused')
    expect(shellStringRefusal("bash -eu -c 'echo hi'")).toContain('bash -c is refused')
    expect(shellStringRefusal("bash -o pipefail -c 'echo hi'")).toContain('bash -c is refused')
    expect(shellStringRefusal("bash --rcfile x.sh -c 'echo hi'")).toContain('bash -c is refused')
    expect(shellStringRefusal("bash --norc -x scripts/nightly-main")).toBeNull()
  })
  test('a quoted mention, a script run by path and bash with a file are allowed', () => {
    expect(shellStringRefusal('git commit -m "never write bash -c here"')).toBeNull()
    expect(shellStringRefusal('bash scripts/nightly-main')).toBeNull()
    expect(shellStringRefusal('grep -rn "sh -c" AGENTS.md')).toBeNull()
  })
})
