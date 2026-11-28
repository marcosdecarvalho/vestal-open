/** Accessible, dependency-free SVG pedigree with pan, zoom and fit. */

import { useMemo, useRef, useState } from 'react'
import type { Person } from '../../domain/assessment'
import { layoutPedigree } from './layout'
import type { PedigreeNodeLayout } from './layout'
import type { StudioMessageKey } from './messages'

interface Props {
  readonly assessment: Parameters<typeof layoutPedigree>[0]
  readonly selectedId?: string
  readonly onSelect: (id: Person['id']) => void
  readonly t: (key: StudioMessageKey) => string
}

type View = { readonly scale: number; readonly x: number; readonly y: number }
const INITIAL_VIEW: View = { scale: 1, x: 0, y: 0 }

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

export function PedigreeChart({ assessment, selectedId, onSelect, t }: Props) {
  const layout = useMemo(() => layoutPedigree(assessment), [assessment])
  const [view, setView] = useState<View>(INITIAL_VIEW)
  const drag = useRef<{ x: number; y: number; originX: number; originY: number } | null>(null)

  const zoom = (factor: number): void => {
    setView((current) => ({
      ...current,
      scale: Math.min(2.5, Math.max(0.55, Math.round(current.scale * factor * 100) / 100)),
    }))
  }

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
          <button type="button" onClick={() => setView(INITIAL_VIEW)}>
            {t('studio.graph.fit')}
          </button>
        </div>
      </div>

      <div
        className="studio-graph__viewport"
        onPointerDown={(event) => {
          if ((event.target as Element).closest('.pedigree-node') !== null) return
          drag.current = { x: event.clientX, y: event.clientY, originX: view.x, originY: view.y }
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          const start = drag.current
          if (start === null) return
          const deltaX = event.clientX - start.x
          const deltaY = event.clientY - start.y
          setView((current) => ({
            ...current,
            x: start.originX + deltaX,
            y: start.originY + deltaY,
          }))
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
                  aria-label={`${node.person.displayName ?? node.person.id}, ${t(statusKey(node))}`}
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
                    {node.person.displayName ?? node.person.id}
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
