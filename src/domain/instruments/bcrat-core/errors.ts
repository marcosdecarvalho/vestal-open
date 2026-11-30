export type BcratCoreErrorCode =
  | 'input.invalid'
  | 'input.inconsistent'
  | 'input.unsupportedPopulation'
  | 'parameter.missing'
  | 'parameter.invalid'
  | 'parameter.unapproved'
  | 'parameter.testOnly'
  | 'calculation.invalid'
  | 'calculation.outOfRange'

/** A stable, machine-readable failure from the numerical core. */
export class BcratCoreError extends Error {
  readonly code: BcratCoreErrorCode

  constructor(code: BcratCoreErrorCode, message: string) {
    super(message)
    this.name = 'BcratCoreError'
    this.code = code
  }
}

export function fail(code: BcratCoreErrorCode, message: string): never {
  throw new BcratCoreError(code, message)
}
