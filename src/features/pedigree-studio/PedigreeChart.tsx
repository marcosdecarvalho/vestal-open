/** Accessible, dependency-free SVG pedigree with contained pan, zoom and fit. */

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Person } from '../../domain/assessment'
import type { Locale } from '../../i18n/locale'
import { layoutPedigree, NODE_HALF_HEIGHT } from './layout'
import type { PedigreeNodeLayout } from './layout'
import type { StudioMessageKey } from './messages'
import { personLabel } from './person-labels'

interface Props {
  readonly assessment: Parameters<typeof layoutPedigree>[0]
  readonly locale: Locale
  readonly selectedId?: string
  readonly onSelect: (id: Person['id']) => void
  readonly t: (key: StudioMessageKey) => string
  /** Keep the whole chart visible until the reader chooses a manual view. */
  readonly autoFit?: boolean
}

export type ChartView = { readonly scale: number; readonly x: number; readonly y: number }
interface ChartViewport {
  readonly width: number
  readonly height: number
}
type ChartLayout = ReturnType<typeof layoutPedigree>

const INITIAL_VIEW: ChartView = { scale: 1, x: 0, y: 0 }
const MIN_SCALE = 0.55
const MAX_SCALE = 4

export const chartFit = (layout: ChartLayout, viewport: ChartViewport): number =>
  Math.max(0.1, Math.min(viewport.width / layout.width, viewport.height / layout.height))

/** Extra room around the drawn marks so they never touch the SVG edge. */
const CONTENT_PADDING = 8

/** Pixels per SVG unit when only the rendered family content is framed. */
export const contentFit = (layout: ChartLayout, viewport: ChartViewport): number => {
  const width = layout.bounds.maxX - layout.bounds.minX + CONTENT_PADDING * 2
  const height = layout.bounds.maxY - layout.bounds.minY + CONTENT_PADDING * 2
  return Math.max(0.1, Math.min(viewport.width / width, viewport.height / height))
}

/** Center the rendered content in the viewport instead of the padded canvas. */
export const contentFitView = (layout: ChartLayout, viewport: ChartViewport): ChartView => {
  const fit = chartFit(layout, viewport)
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, contentFit(layout, viewport) / fit))
  const centerX = (layout.bounds.minX + layout.bounds.maxX) / 2
  const centerY = (layout.bounds.minY + layout.bounds.maxY) / 2
  return {
    scale,
    x: scale * (layout.width / 2 - centerX),
    y: scale * (layout.height / 2 - centerY),
  }
}

/** Like containView, but measured against visible marks for the patient tree. */
export const containContentView = (
  layout: ChartLayout,
  viewport: ChartViewport,
  next: ChartView,
): ChartView => {
  const fit = chartFit(layout, viewport)
  const slack = 28 / fit
  const centerX = (layout.bounds.minX + layout.bounds.maxX) / 2
  const centerY = (layout.bounds.minY + layout.bounds.maxY) / 2
  const targetX = next.scale * (layout.width / 2 - centerX)
  const targetY = next.scale * (layout.height / 2 - centerY)
  const radiusX = Math.max(
    0,
    viewport.width / (2 * fit) - (next.scale * (layout.bounds.maxX - layout.bounds.minX)) / 2 - slack,
  )
  const radiusY = Math.max(
    0,
    viewport.height / (2 * fit) - (next.scale * (layout.bounds.maxY - layout.bounds.minY)) / 2 - slack,
  )
  return {
    scale: next.scale,
    x: Math.min(targetX + radiusX, Math.max(targetX - radiusX, next.x)),
    y: Math.min(targetY + radiusY, Math.max(targetY - radiusY, next.y)),
  }
}

/** Focus a person at a readable scale when the patient tree drives the view. */
export const contentFocusView = (
  layout: ChartLayout,
  viewport: ChartViewport,
  focusId?: string,
): ChartView => {
  const fit = chartFit(layout, viewport)
  const target =
    layout.nodes.find((node) => node.person.id === focusId) ??
    layout.nodes.find((node) => node.person.isProband) ??
    layout.nodes[0]
  if (target === undefined) return contentFitView(layout, viewport)
  const scale = Math.min(MAX_SCALE, Math.max(contentFit(layout, viewport) / fit, 1 / fit))
  return containContentView(layout, viewport, {
    scale,
    x: scale * (layout.width / 2 - target.x),
    y: scale * (layout.height / 2 - target.y),
  })
}

/** Keep at least part of the chart visible at every width and zoom level. */
export const containView = (
  layout: ChartLayout,
  viewport: ChartViewport,
  next: ChartView,
): ChartView => {
  const fit = chartFit(layout, viewport)
  const slack = 28 / fit
  const limitX = Math.max(slack, (layout.width * next.scale - viewport.width / fit) / 2 + slack)
  const limitY = Math.max(slack, (layout.height * next.scale - viewport.height / fit) / 2 + slack)
  return {
    scale: next.scale,
    x: Math.min(limitX, Math.max(-limitX, next.x)),
    y: Math.min(limitY, Math.max(-limitY, next.y)),
  }
}

/**
 * At narrow widths fit-to-view shrinks SVG labels below reading size. Focus
 * the selected person (or the proband) at a readable scale and keep the
 * result contained in the viewport.
 */
export const focusView = (
  layout: ChartLayout,
  viewport: ChartViewport,
  focusId?: string,
): ChartView => {
  const fit = chartFit(layout, viewport)
  const readable = Math.min(MAX_SCALE, Math.max(1, 1.15 / fit))
  const target =
    layout.nodes.find((node) => node.person.id === focusId) ??
    layout.nodes.find((node) => node.person.isProband) ??
    layout.nodes[0]
  if (target === undefined) return containView(layout, viewport, INITIAL_VIEW)
  return containView(layout, viewport, {
    scale: readable,
    x: readable * (layout.width / 2 - target.x),
    y: readable * (layout.height / 2 - target.y),
  })
}

function statusKey(node: PedigreeNodeLayout): StudioMessageKey {
  if (node.person.status === 'proposed') return 'studio.list.proposed'
  if (node.person.status === 'rejected') return 'studio.list.rejected'
  return 'studio.list.confirmed'
}

function shapeOf(node: PedigreeNodeLayout) {
  const common = {
    className: 'pedigree-node__shape',
    'aria-hidden': true as const,
  }
  if (node.person.sexAssignedAtBirth === 'male') {
    return <rect {...common} x={-19} y={-15} width={38} height={30} rx={3} />
  }
  if (
    node.person.sexAssignedAtBirth === 'female' ||
    node.person.sexAssignedAtBirth === undefined
  ) {
    return <circle {...common} r={18} />
  }
  return <polygon {...common} points="0,-19 19,0 0,19 -19,0" />
}

export function PedigreeChart({ assessment, locale, selectedId, onSelect, t, autoFit = false }: Props) {
  const layout = useMemo(() => layoutPedigree(assessment), [assessment])
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const [viewport, setViewport] = useState({ width: 800, height: 430 })
  const [view, setView] = useState<ChartView>(INITIAL_VIEW)
  const drag = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null)
  const autoFocusedRef = useRef<string | undefined>(undefined)
  const manualViewRef = useRef(false)

  useEffect(() => {
    const node = viewportRef.current
    if (node === null) return
    const update = (): void => {
      setViewport({ width: node.clientWidth || 800, height: node.clientHeight || 430 })
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const fit = chartFit(layout, viewport)

  /**
   * Narrow screens start on a readable, focused view. Selecting someone in the
   * synchronized list moves the chart focus without trapping page scroll.
   */
  const contain = (next: ChartView): ChartView =>
    autoFit ? containContentView(layout, viewport, next) : containView(layout, viewport, next)

  useEffect(() => {
    if (autoFit) {
      if (!manualViewRef.current) setView(contentFitView(layout, viewport))
      return
    }
    if (viewport.width >= 560) {
      autoFocusedRef.current = undefined
      return
    }
    const key =
      selectedId ?? layout.nodes.find((node) => node.person.isProband)?.person.id ?? 'none'
    if (autoFocusedRef.current === key) return
    autoFocusedRef.current = key
    setView(focusView(layout, viewport, selectedId))
  }, [autoFit, layout, selectedId, viewport])

  const focusSelected = (): void => {
    manualViewRef.current = true
    setView(autoFit ? contentFocusView(layout, viewport, selectedId) : focusView(layout, viewport, selectedId))
  }

  const zoom = (factor: number): void => {
    manualViewRef.current = true
    setView((current) =>
      contain({
        ...current,
        scale: Math.min(
          MAX_SCALE,
          Math.max(MIN_SCALE, Math.round(current.scale * factor * 100) / 100),
        ),
      }),
    )
  }

  const generationMarkers = layout.generations.map((generation) => {
    const sample = layout.nodes.find((node) => node.generation === generation)
    return {
      generation,
      y: sample === undefined ? 48 : sample.y - NODE_HALF_HEIGHT - 10,
    }
  })

  return (
    <section className="studio-card studio-card--graph" aria-labelledby="studio-graph-title">
      <div className="studio-card__head">
        <div>
          <h2 id="studio-graph-title">{t('studio.graph.title')}</h2>
          <p>{t('studio.graph.hint')}</p>
        </div>
        <div className="studio-graph__controls" role="group" aria-label={t('studio.graph.title')}>
          <button type="button" onClick={() => zoom(1.2)} aria-label={t('studio.graph.zoomIn')}>
            +
          </button>
          <button type="button" onClick={() => zoom(1 / 1.2)} aria-label={t('studio.graph.zoomOut')}>
            −
          </button>
          <button type="button" onClick={focusSelected} aria-label={t('studio.graph.focus')}>
            {t('studio.graph.focus')}
          </button>
          <button
            type="button"
            onClick={() => {
              manualViewRef.current = false
              setView(autoFit ? contentFitView(layout, viewport) : INITIAL_VIEW)
            }}
          >
            {t('studio.graph.fit')}
          </button>
          <output className="visually-hidden" role="status">
            {t('studio.graph.zoomLevel')} {Math.round(view.scale * 100)}%
          </output>
        </div>
      </div>

      <div
        ref={viewportRef}
        className="studio-graph__viewport"
        role="group"
        aria-label={t('studio.graph.hint')}
        tabIndex={0}
        onPointerDown={(event) => {
          if ((event.target as Element).closest('.pedigree-node') !== null) return
          manualViewRef.current = true
          drag.current = { x: event.clientX, y: event.clientY, originX: view.x, originY: view.y }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          const start = drag.current
          if (start === null) return
          const deltaX = (event.clientX - start.x) / fit
          const deltaY = (event.clientY - start.y) / fit
          setView((current) =>
            contain({ ...current, x: start.originX + deltaX, y: start.originY + deltaY }),
          )
        }}
        onPointerUp={() => {
          drag.current = null
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
        onWheel={(event) => {
          event.preventDefault()
          zoom(event.deltaY < 0 ? 1.1 : 1 / 1.1)
        }}
        onKeyDown={(event) => {
          if (event.target !== event.currentTarget) return
          const step = 48 / fit
          const moves: Record<string, ChartView> = {
            ArrowLeft: { ...view, x: view.x + step },
            ArrowRight: { ...view, x: view.x - step },
            ArrowUp: { ...view, y: view.y + step },
            ArrowDown: { ...view, y: view.y - step },
          }
          const next = moves[event.key]
          if (next === undefined) return
          event.preventDefault()
          manualViewRef.current = true
          setView(contain(next))
        }}
      >
        <svg
          className="pedigree-svg"
          viewBox={`0 0 ${layout.width} ${layout.height}`}
          role="img"
          aria-labelledby="studio-graph-title studio-graph-desc"
        >
          <desc id="studio-graph-desc">{t('studio.graph.hint')}</desc>
          <g
            transform={`translate(${layout.width / 2 + view.x} ${layout.height / 2 + view.y}) scale(${view.scale}) translate(${-layout.width / 2} ${-layout.height / 2})`}
          >
            {generationMarkers.map((marker) => (
              <text
                key={marker.generation}
                className="pedigree-generation"
                x={autoFit ? layout.bounds.minX : 16}
                y={marker.y}
                aria-hidden="true"
              >
                {t('studio.graph.generation')} {marker.generation + 1}
              </text>
            ))}
            {layout.unions.map((union) => (
              <line
                key={union.id}
                className="pedigree-union"
                x1={union.x1}
                x2={union.x2}
                y1={union.y}
                y2={union.y}
              />
            ))}
            {layout.descents.map((descent) => (
              <path
                key={descent.id}
                className="pedigree-descent"
                d={descent.path}
                aria-hidden="true"
              />
            ))}
            {layout.edges.map((edge) => (
              <g
                key={edge.relationship.id}
                className={[
                  'pedigree-edge',
                  edge.dashed ? 'pedigree-edge--dashed' : '',
                  edge.dotted ? 'pedigree-edge--dotted' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <path d={edge.path} />
                {edge.label !== undefined ? (
                  <text x={edge.labelX + 8} y={edge.labelY - 8} className="pedigree-edge__label">
                    {edge.label}
                  </text>
                ) : null}
              </g>
            ))}
            {layout.nodes.map((node) => {
              const selected = node.person.id === selectedId
              const label = personLabel(node.person, locale)
              const classes = [
                'pedigree-node',
                node.person.isProband ? 'pedigree-node--proband' : '',
                node.person.status !== 'confirmed' ? 'pedigree-node--proposed' : '',
                node.person.status === 'rejected' ? 'pedigree-node--rejected' : '',
                node.uncertain ? 'pedigree-node--uncertain' : '',
                node.cancerSites.length > 0 ? 'pedigree-node--cancer' : '',
                selected ? 'pedigree-node--selected' : '',
              ]
                .filter(Boolean)
                .join(' ')
              return (
                <g
                  key={node.person.id}
                  className={classes}
                  transform={`translate(${node.x} ${node.y})`}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected}
                  aria-label={`${label}, ${t(statusKey(node))}`}
                  onClick={() => onSelect(node.person.id)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onSelect(node.person.id)
                    }
                  }}
                >
                  {node.person.isProband ? <circle className="pedigree-node__halo" r={23} /> : null}
                  {shapeOf(node)}
                  <text className="pedigree-node__name" y={35} textAnchor="middle">
                    {label}
                  </text>
                  {node.cancerSites.length > 0 ? (
                    <text className="pedigree-node__marker" x={20} y={-15} textAnchor="middle">
                      ●
                    </text>
                  ) : null}
                </g>
              )
            })}
          </g>
        </svg>
      </div>

      <ul className="studio-legend" aria-label={t('studio.graph.legend')}>
        <li><span className="legend-shape legend-shape--proband" />{t('studio.graph.proband')}</li>
        <li><span className="legend-line legend-line--solid" />{t('studio.graph.confirmed')}</li>
        <li><span className="legend-line legend-line--dashed" />{t('studio.graph.uncertain')}</li>
        <li><span className="legend-line legend-line--dotted" />{t('studio.graph.adoptive')}</li>
        <li><span className="legend-shape legend-shape--proposed" />{t('studio.graph.proposed')}</li>
        <li><span className="legend-shape legend-shape--cancer" />{t('studio.graph.cancer')}</li>
        <li><span className="legend-shape legend-shape--unknown" />{t('studio.graph.unknown')}</li>
      </ul>
    </section>
  )
}
