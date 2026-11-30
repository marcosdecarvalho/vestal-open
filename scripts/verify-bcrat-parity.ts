/**
 * Local parity harness for the pinned WP-07 BCRAT reference outputs.
 *
 * The approved parameter bundle must be supplied from outside the repository.
 * This script never embeds upstream constants and never enables numeric output
 * in the application; it only compares an injected engine with evidence CSVs.
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  BcratCoreError,
  BcratParityFixtureError,
  parseBcratParityFixtures,
  verifyBcratParity,
} from '../src/domain/instruments/bcrat-core/index.ts'
import type { BcratParameterBundle } from '../src/domain/instruments/bcrat-core/index.ts'

const USAGE = `Usage: npm run verify:bcrat -- --bundle <approved-parameters.json> [options]

Options:
  --profiles <path>                 default verification/bcrat/profiles.tsv
  --outputs <path>                  default verification/bcrat/reference-output.csv
  --recoding <path>                 default verification/bcrat/reference-recoding.csv
  --tolerance <probability>         default 0.000001
  --allow-test-parameters           local synthetic-bundle self-test only
  --help                            show this message
`

interface CliArgs {
  readonly bundle?: string
  readonly profiles: string
  readonly outputs: string
  readonly recoding: string
  readonly tolerance?: number
  readonly allowTestParameters: boolean
  readonly help: boolean
}

const parseArgs = (argv: readonly string[]): CliArgs => {
  const result: {
    bundle?: string
    profiles: string
    outputs: string
    recoding: string
    tolerance?: number
    allowTestParameters: boolean
    help: boolean
  } = {
    profiles: 'verification/bcrat/profiles.tsv',
    outputs: 'verification/bcrat/reference-output.csv',
    recoding: 'verification/bcrat/reference-recoding.csv',
    allowTestParameters: false,
    help: false,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--help' || argument === '-h') {
      result.help = true
      continue
    }
    if (argument === '--allow-test-parameters') {
      result.allowTestParameters = true
      continue
    }
    const value = argv[index + 1]
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`missing value for ${argument}`)
    }
    switch (argument) {
      case '--bundle':
        result.bundle = value
        break
      case '--profiles':
        result.profiles = value
        break
      case '--outputs':
        result.outputs = value
        break
      case '--recoding':
        result.recoding = value
        break
      case '--tolerance':
        result.tolerance = Number(value)
        if (!Number.isFinite(result.tolerance)) throw new Error(`invalid tolerance ${value}`)
        break
      default:
        throw new Error(`unknown option ${argument}`)
    }
    index += 1
  }
  return result
}

const main = (): void => {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    process.stdout.write(USAGE)
    return
  }
  if (args.bundle === undefined) {
    throw new Error('--bundle is required; supply an operator-approved parameter bundle')
  }

  const bundle = JSON.parse(readFileSync(resolve(args.bundle), 'utf8')) as BcratParameterBundle
  const fixtures = parseBcratParityFixtures(
    readFileSync(resolve(args.profiles), 'utf8'),
    readFileSync(resolve(args.outputs), 'utf8'),
    readFileSync(resolve(args.recoding), 'utf8'),
  )
  const report = verifyBcratParity(bundle, fixtures, {
    tolerance: args.tolerance,
    allowTestOnlyParameters: args.allowTestParameters,
  })
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  if (!report.ok) process.exitCode = 1
}

try {
  main()
} catch (error) {
  const code =
    error instanceof BcratCoreError || error instanceof BcratParityFixtureError ? error.code : 'harness.error'
  const message = error instanceof Error ? error.message : String(error)
  process.stderr.write(`${JSON.stringify({ ok: false, error: { code, message } }, null, 2)}\n`)
  process.exitCode = 1
}
