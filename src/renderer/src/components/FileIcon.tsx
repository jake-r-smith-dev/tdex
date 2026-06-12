/**
 * Self-contained 16×16 SVG icon set for the explorer — VS Code-style file-type
 * icons without pulling in an icon font.
 */

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round'
} as const

export function ChevronIcon({ open }: { open: boolean }): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className={`chevron ${open ? 'open' : ''}`} aria-hidden="true">
      <path d="M6 4l4 4-4 4" {...stroke} strokeWidth={1.4} />
    </svg>
  )
}

export function FolderIcon({ open }: { open: boolean }): React.JSX.Element {
  if (open) {
    return (
      <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
        <path d="M1.8 4.1c0-.6.5-1.1 1.1-1.1h3l1.3 1.3h5.9c.6 0 1.1.5 1.1 1.1v.9H1.8z" fill="#5c6e89" />
        <path
          d="M2.7 6.2h11.8c.5 0 .9.5.8 1l-1 5c-.1.5-.6.9-1.1.9H4c-.5 0-1-.4-1.1-.9l-1-5c-.1-.5.3-1 .8-1z"
          fill="#7b8ca6"
        />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <path
        d="M1.8 4.1c0-.6.5-1.1 1.1-1.1h3l1.3 1.3h5.9c.6 0 1.1.5 1.1 1.1v6.4c0 .6-.5 1.1-1.1 1.1H2.9c-.6 0-1.1-.5-1.1-1.1z"
        fill="#7b8ca6"
      />
    </svg>
  )
}

/* ---------- header / filter UI icons ---------- */

export function SearchIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-filter-icon" aria-hidden="true">
      <circle cx="7" cy="7" r="4.3" {...stroke} />
      <path d="M10.3 10.3l3.2 3.2" {...stroke} />
    </svg>
  )
}

export function ClearIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" {...stroke} />
    </svg>
  )
}

export function CollapseAllIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1" {...stroke} />
      <path d="M7.5 9.5h4" {...stroke} />
      <path d="M2.5 10.5v-7c0-.55.45-1 1-1h7" {...stroke} />
    </svg>
  )
}

export function RefreshIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M13.3 8A5.3 5.3 0 1 1 11.7 4.2" {...stroke} />
      <path d="M13.5 1.6v3.1h-3.1" {...stroke} />
    </svg>
  )
}

export function NewFileIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 1v4M1 3h4" {...stroke} />
      <path d="M7 2.7h2.6l2.9 2.9v7.7a.6.6 0 0 1-.6.6H7a.6.6 0 0 1-.6-.6V6.5" {...stroke} />
      <path d="M9.4 2.8v2.9h2.9" {...stroke} />
    </svg>
  )
}

export function NewFolderIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d="M3 1v4M1 3h4" {...stroke} />
      <path
        d="M6.6 4.5h1.6l1 1h4c.5 0 .9.4.9.9v5.7c0 .5-.4.9-.9.9H4.4a.9.9 0 0 1-.9-.9V7.5"
        {...stroke}
      />
    </svg>
  )
}

/* ---------- file-type icons ---------- */

function Badge({ label, bg, fg }: { label: string; bg: string; fg: string }): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <rect x="1.8" y="1.8" width="12.4" height="12.4" rx="2.6" fill={bg} />
      <text x="8" y="10.6" textAnchor="middle" fontSize="6.8" fontWeight={700} fill={fg}>
        {label}
      </text>
    </svg>
  )
}

function Glyph({ label, color, size = 8.5 }: { label: string; color: string; size?: number }): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <text x="8" y="11" textAnchor="middle" fontSize={size} fontWeight={700} fill={color}>
        {label}
      </text>
    </svg>
  )
}

function BeakerIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <g {...stroke} stroke="#3fb950">
        <path d="M6.2 1.8h3.6" />
        <path d="M6.8 2v4.3l-3.4 5.6a1.5 1.5 0 0 0 1.3 2.3h6.6a1.5 1.5 0 0 0 1.3-2.3L9.2 6.3V2" />
        <path d="M5.1 10.4h5.8" />
      </g>
    </svg>
  )
}

function ReactIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <circle cx="8" cy="8" r="1.4" fill="#58c4dc" />
      <g {...stroke} stroke="#58c4dc" strokeWidth={0.9}>
        <ellipse cx="8" cy="8" rx="6.2" ry="2.4" />
        <ellipse cx="8" cy="8" rx="6.2" ry="2.4" transform="rotate(60 8 8)" />
        <ellipse cx="8" cy="8" rx="6.2" ry="2.4" transform="rotate(120 8 8)" />
      </g>
    </svg>
  )
}

function PackageIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <g {...stroke} stroke="#cb3837">
        <path d="M8 1.9L14 5.1v5.8L8 14.1 2 10.9V5.1z" />
        <path d="M2 5.1l6 3.2 6-3.2" />
        <path d="M8 8.3v5.8" />
      </g>
    </svg>
  )
}

function LockIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <path d="M5.6 7V5a2.4 2.4 0 0 1 4.8 0v2" {...stroke} stroke="#8b95a5" />
      <rect x="3.8" y="7" width="8.4" height="6.2" rx="1.2" fill="#8b95a5" />
    </svg>
  )
}

function GearIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <g {...stroke} stroke="#8b95a5">
        <circle cx="8" cy="8" r="2.1" />
        <path d="M8 2.4v2M8 11.6v2M2.4 8h2M11.6 8h2M4 4l1.4 1.4M10.6 10.6L12 12M12 4l-1.4 1.4M5.4 10.6L4 12" />
      </g>
    </svg>
  )
}

function ImageIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <g {...stroke} stroke="#a371f7">
        <rect x="2" y="2.8" width="12" height="10.4" rx="1.4" />
        <path d="M3.6 11.2l2.9-3.1 2.2 2.3 1.8-1.9 2 2.2" />
      </g>
      <circle cx="5.7" cy="6.3" r="1.1" fill="#a371f7" />
    </svg>
  )
}

function ShellIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <g {...stroke} stroke="#8b95a5">
        <rect x="1.8" y="3" width="12.4" height="10" rx="1.4" />
        <path d="M4.4 6.2l2.4 2.1-2.4 2.1" />
        <path d="M8.6 10.4h3" />
      </g>
    </svg>
  )
}

function DocIcon(): React.JSX.Element {
  return (
    <svg viewBox="0 0 16 16" className="file-icon" aria-hidden="true">
      <g {...stroke} stroke="#8b95a5">
        <path d="M4.4 1.8h4.9l3.3 3.3v8.4a.7.7 0 0 1-.7.7H4.4a.7.7 0 0 1-.7-.7V2.5a.7.7 0 0 1 .7-.7z" />
        <path d="M9.1 2v3.3h3.4" />
      </g>
    </svg>
  )
}

const TEST_FILE_RE = /\.(test|spec)\.[cm]?[jt]sx?$/i
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'ico', 'bmp', 'avif', 'svg'])
const SHELL_EXTS = new Set(['sh', 'bash', 'zsh', 'ps1', 'psm1', 'bat', 'cmd'])
const CONFIG_EXTS = new Set(['yml', 'yaml', 'toml', 'ini', 'conf'])

export function FileIcon({ name }: { name: string }): React.JSX.Element {
  const lower = name.toLowerCase()
  if (TEST_FILE_RE.test(lower)) return <BeakerIcon />
  if (lower === 'package.json') return <PackageIcon />
  if (lower === 'package-lock.json' || lower === 'pnpm-lock.yaml' || lower.endsWith('.lock')) return <LockIcon />
  if (lower.startsWith('.env')) return <GearIcon />

  const ext = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : ''
  if (IMAGE_EXTS.has(ext)) return <ImageIcon />
  if (SHELL_EXTS.has(ext)) return <ShellIcon />
  if (CONFIG_EXTS.has(ext)) return <GearIcon />

  switch (ext) {
    case 'ts':
    case 'mts':
    case 'cts':
      return <Badge label="TS" bg="#3178c6" fg="#ffffff" />
    case 'tsx':
    case 'jsx':
      return <ReactIcon />
    case 'js':
    case 'mjs':
    case 'cjs':
      return <Badge label="JS" bg="#e8d44d" fg="#1c2330" />
    case 'json':
    case 'jsonc':
      return <Glyph label="{}" color="#d29922" size={8} />
    case 'css':
      return <Glyph label="#" color="#519aba" />
    case 'scss':
    case 'sass':
    case 'less':
      return <Glyph label="#" color="#cd6799" />
    case 'html':
    case 'htm':
      return <Glyph label="<>" color="#e07b53" size={7.5} />
    case 'md':
    case 'mdx':
    case 'markdown':
      return <Glyph label="M↓" color="#58a6ff" size={7.5} />
    case 'py':
      return <Glyph label="py" color="#3572a5" />
    case 'rs':
      return <Glyph label="rs" color="#dea584" />
    case 'go':
      return <Glyph label="go" color="#00add8" />
    case 'java':
      return <Glyph label="J" color="#b07219" />
    case 'rb':
      return <Glyph label="rb" color="#cc342d" />
    default:
      return <DocIcon />
  }
}
