/**
 * Canonical assessment domain public surface.
 *
 * WP-05 (pedigree editor) and the instrument adapters should import only from
 * here. The module is dependency-free: no React, Worker bindings, database
 * drivers or AI providers appear in this subtree.
 */

export * from './types'
export * from './ids'
export * from './invariants'
export * from './read-model'
export * from './input-identity'
export * from './commands'
export * from './adapter'
export * from './fixture'
