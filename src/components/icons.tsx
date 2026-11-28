import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

export function BrandMark(props: IconProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      width="28"
      height="28"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="M16 5v7M8 19v-7h16v7M8 19v8M24 19v8M8 27h16"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <circle cx="16" cy="4" r="2.4" fill="currentColor" />
      <circle cx="8" cy="19" r="2.4" fill="currentColor" />
      <circle cx="24" cy="19" r="2.4" fill="currentColor" />
      <circle cx="8" cy="27" r="2.4" fill="currentColor" />
      <circle cx="24" cy="27" r="2.4" fill="currentColor" />
    </svg>
  )
}

export function ArrowIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="M4 10h11M10.5 5.5 15 10l-4.5 4.5"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function ExternalLinkIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="15"
      height="15"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="M8 4H4.8A.8.8 0 0 0 4 4.8v10.4c0 .44.36.8.8.8h10.4a.8.8 0 0 0 .8-.8V12M11 3h6v6M17 3l-7.2 7.2"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function CheckIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="16"
      height="16"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path
        d="m4 10.5 4 4 8-9"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export function GlobeIcon(props: IconProps) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="16"
      height="16"
      fill="none"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeWidth="1.4" />
      <path
        d="M3.4 10h13.2M10 3c1.8 1.8 2.8 4.4 2.8 7s-1 5.2-2.8 7c-1.8-1.8-2.8-4.4-2.8-7s1-5.2 2.8-7Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  )
}
