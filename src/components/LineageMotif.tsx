import { useLocale } from '../i18n/use-locale'

/**
 * Original inline SVG. No third-party artwork, font or icon set is used.
 * The motion is decorative; the caption and the page copy carry the meaning.
 */
export function LineageMotif() {
  const { t } = useLocale()
  const titleId = 'lineage-motif-title'
  const descId = 'lineage-motif-desc'

  return (
    <svg
      className="lineage-svg"
      viewBox="0 0 560 520"
      role="img"
      aria-labelledby={`${titleId} ${descId}`}
      focusable="false"
    >
      <title id={titleId}>{t('landing.motifTitle')}</title>
      <desc id={descId}>{t('landing.motifAlt')}</desc>

      <g className="lineage-grid" aria-hidden="true">
        <path d="M40 40H520M40 170H520M40 330H520M40 480H520" />
        <path d="M40 40V480M280 40V480M520 40V480" />
      </g>

      <g className="lineage-links" aria-hidden="true" fill="none">
        <path d="M190 90C190 165 120 175 120 250" />
        <path d="M190 90C190 165 280 175 280 250" />
        <path d="M370 90C370 165 280 175 280 250" />
        <path d="M370 90C370 165 440 175 440 250" />
        <path d="M120 250C120 335 200 325 200 410" />
        <path d="M280 250C280 335 200 325 200 410" />
        <path d="M280 250C280 335 360 325 360 410" />
        <path d="M440 250C440 335 360 325 360 410" />
      </g>

      <path
        className="lineage-trace"
        aria-hidden="true"
        d="M370 90C370 165 280 175 280 250C280 335 360 325 360 410"
        fill="none"
      />

      <g className="lineage-nodes" aria-hidden="true">
        <circle cx="190" cy="90" r="14" />
        <circle cx="120" cy="250" r="14" />
        <circle cx="440" cy="250" r="14" />
        <circle cx="200" cy="410" r="14" />
        <circle className="lineage-node--accent" cx="370" cy="90" r="14" />
        <circle className="lineage-node--accent" cx="280" cy="250" r="14" />
        <circle className="lineage-node--accent" cx="360" cy="410" r="14" />
        <circle className="lineage-core" cx="190" cy="90" r="4" />
        <circle className="lineage-core" cx="120" cy="250" r="4" />
        <circle className="lineage-core" cx="440" cy="250" r="4" />
        <circle className="lineage-core" cx="200" cy="410" r="4" />
        <circle className="lineage-core lineage-core--accent" cx="370" cy="90" r="4" />
        <circle className="lineage-core lineage-core--accent" cx="280" cy="250" r="4" />
        <circle className="lineage-core lineage-core--accent" cx="360" cy="410" r="4" />
      </g>

      <g aria-hidden="true">
        <circle className="lineage-evidence-ring" cx="360" cy="410" r="24" fill="none" />
        <path
          className="lineage-evidence-link"
          d="M376 396C408 381 430 366 455 350"
          fill="none"
        />
        <rect
          className="lineage-evidence"
          x="449"
          y="344"
          width="12"
          height="12"
          rx="2"
          transform="rotate(45 455 350)"
        />
      </g>
    </svg>
  )
}
