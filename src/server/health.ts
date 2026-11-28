/**
 * Pure health contract.
 *
 * The dependency is injected so local tests can exercise success and failure
 * without a database. The HTTP layer only sees `ok` or `unavailable`; vendor
 * errors and connection details never cross this boundary.
 */
export interface HealthDependency {
  ping(): Promise<void>
}

export type HealthResult =
  | { status: 'ok' }
  | { status: 'unavailable' }

export type HealthCheck = () => Promise<HealthResult>

export type HealthDependencyLoader = () => HealthDependency | null

export function createHealthCheck(
  dependency: HealthDependency | null,
): HealthCheck {
  return async () => {
    if (dependency === null) {
      return { status: 'unavailable' }
    }

    try {
      await dependency.ping()
      return { status: 'ok' }
    } catch {
      return { status: 'unavailable' }
    }
  }
}

/**
 * Guards dependency construction as well as the check itself. An invalid
 * connection string must not escape as a framework error page.
 */
export function createSafeHealthCheck(
  loadDependency: HealthDependencyLoader,
): HealthCheck {
  return async () => {
    try {
      return await createHealthCheck(loadDependency())()
    } catch {
      return { status: 'unavailable' }
    }
  }
}
