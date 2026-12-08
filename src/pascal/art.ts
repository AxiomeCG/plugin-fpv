const FPV_ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">
  <rect width="64" height="64" rx="14" fill="#18181B"/>
  <rect x="1.5" y="1.5" width="61" height="61" rx="12.5" stroke="#27272A" stroke-width="2"/>
  <circle cx="17" cy="17" r="9" stroke="#E4E4E7" stroke-width="2.2" stroke-opacity="0.72"/>
  <circle cx="47" cy="17" r="9" stroke="#E4E4E7" stroke-width="2.2" stroke-opacity="0.72"/>
  <circle cx="17" cy="47" r="9" stroke="#E4E4E7" stroke-width="2.2" stroke-opacity="0.72"/>
  <circle cx="47" cy="47" r="9" stroke="#E4E4E7" stroke-width="2.2" stroke-opacity="0.72"/>
  <path d="M21 21L27 27M43 21L37 27M21 43L27 37M43 43L37 37" stroke="#A1A1AA" stroke-width="3" stroke-linecap="round"/>
  <rect x="25.5" y="25.5" width="13" height="13" rx="3.5" fill="#27272A" stroke="#E4E4E7" stroke-width="2"/>
  <circle cx="32" cy="32" r="3" fill="#8B5CF6"/>
</svg>`

export const FPV_ICON = `data:image/svg+xml;utf8,${encodeURIComponent(FPV_ICON_SVG)}`
