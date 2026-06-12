import { useEffect, useMemo, useRef, useState } from 'react'
import type { TreeNode } from '@shared/types'
import { useStore } from '../store'
import { ContextMenu, type MenuEntry } from './ContextMenu'
import {
  ChevronIcon,
  ClearIcon,
  CollapseAllIcon,
  FileIcon,
  FolderIcon,
  NewFileIcon,
  NewFolderIcon,
  RefreshIcon,
  SearchIcon
} from './FileIcon'

interface Row {
  node: TreeNode
  depth: number
  parent: string | null
}

interface EditState {
  mode: 'create-file' | 'create-dir' | 'rename'
  /** Dir the edit happens in ('' = project root). */
  dirPath: string
  /** Original path, rename only. */
  path?: string
}

function parentDirOf(path: string): string {
  const at = path.lastIndexOf('/')
  return at < 0 ? '' : path.slice(0, at)
}

/** Keeps files whose name matches; keeps a dir when it has matching descendants,
 *  or its own name matches (then its whole subtree stays visible). */
function filterTree(nodes: TreeNode[], query: string): TreeNode[] {
  const out: TreeNode[] = []
  for (const node of nodes) {
    const selfMatch = node.name.toLowerCase().includes(query)
    if (node.type === 'file') {
      if (selfMatch) out.push(node)
    } else {
      const children = filterTree(node.children ?? [], query)
      if (children.length > 0) out.push({ ...node, children })
      else if (selfMatch) out.push(node)
    }
  }
  return out
}

function countFiles(nodes: TreeNode[]): number {
  let n = 0
  for (const node of nodes) {
    if (node.type === 'file') n += 1
    else n += countFiles(node.children ?? [])
  }
  return n
}

function Highlight({ text, query }: { text: string; query: string }): React.JSX.Element {
  const at = text.toLowerCase().indexOf(query)
  if (!query || at < 0) return <>{text}</>
  return (
    <>
      {text.slice(0, at)}
      <span className="match">{text.slice(at, at + query.length)}</span>
      {text.slice(at + query.length)}
    </>
  )
}

export function FileTree(): React.JSX.Element {
  const tree = useStore((s) => s.tree)
  const project = useStore((s) => s.project)
  const refreshTree = useStore((s) => s.refreshTree)
  const openFile = useStore((s) => s.openFile)
  const activePath = useStore((s) => s.activePath)
  const createEntry = useStore((s) => s.createEntry)
  const renameEntry = useStore((s) => s.renameEntry)
  const deleteEntry = useStore((s) => s.deleteEntry)
  const pasteEntry = useStore((s) => s.pasteEntry)
  const dirtyKey = useStore((s) =>
    s.openFiles
      .filter((f) => f.dirty)
      .map((f) => f.path)
      .sort()
      .join('|')
  )
  const dirtySet = useMemo(() => new Set(dirtyKey ? dirtyKey.split('|') : []), [dirtyKey])

  const [filter, setFilter] = useState('')
  // Expansion is default-open at the root, default-closed below; overrides record toggles.
  const [openOverrides, setOpenOverrides] = useState<ReadonlyMap<string, boolean>>(new Map())
  // While filtering everything is expanded; collapses there are ephemeral per query.
  const [filterCollapsed, setFilterCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [focusedPath, setFocusedPath] = useState<string | null>(null)
  const [menu, setMenu] = useState<{ x: number; y: number; row: Row | null } | null>(null)
  const [clipboard, setClipboard] = useState<{ path: string; cut: boolean } | null>(null)
  const [editing, setEditing] = useState<EditState | null>(null)
  const [editName, setEditName] = useState('')
  const rowRefs = useRef(new Map<string, HTMLButtonElement>())
  const filterInputRef = useRef<HTMLInputElement>(null)
  const revealRef = useRef<string | null>(null)

  const isMac = window.tdex.platform === 'darwin'
  const isWin = window.tdex.platform === 'win32'
  const mod = isMac ? '⌘' : 'Ctrl+'
  const trashName = isWin ? 'Recycle Bin' : 'Trash'
  const revealLabel = isWin
    ? 'Reveal in File Explorer'
    : isMac
      ? 'Reveal in Finder'
      : 'Reveal in File Manager'

  const query = filter.trim().toLowerCase()
  const filtering = query.length > 0

  useEffect(() => {
    setOpenOverrides(new Map())
    setFilter('')
    setFocusedPath(null)
    setClipboard(null)
    setEditing(null)
  }, [project?.dir])

  useEffect(() => setFilterCollapsed(new Set()), [query])

  // Reveal the active file: expand its ancestors, then scroll its row into view.
  useEffect(() => {
    if (!activePath) return
    revealRef.current = activePath
    if (activePath.includes('/')) {
      setOpenOverrides((prev) => {
        const next = new Map(prev)
        let acc = ''
        for (const part of activePath.split('/').slice(0, -1)) {
          acc = acc ? `${acc}/${part}` : part
          next.set(acc, true)
        }
        return next
      })
    }
  }, [activePath])

  const displayTree = useMemo(
    () => (filtering ? filterTree(tree, query) : tree),
    [tree, query, filtering]
  )
  const matchCount = useMemo(
    () => (filtering ? countFiles(displayTree) : 0),
    [displayTree, filtering]
  )

  const isOpen = (path: string, depth: number): boolean =>
    filtering ? !filterCollapsed.has(path) : (openOverrides.get(path) ?? depth === 0)

  const rows = useMemo(() => {
    const out: Row[] = []
    const walk = (nodes: TreeNode[], depth: number, parent: string | null): void => {
      for (const node of nodes) {
        out.push({ node, depth, parent })
        if (node.type === 'dir' && isOpen(node.path, depth)) {
          walk(node.children ?? [], depth + 1, node.path)
        }
      }
    }
    walk(displayTree, 0, null)
    return out
    // isOpen reads only state listed here
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayTree, openOverrides, filterCollapsed, filtering])

  useEffect(() => {
    const pending = revealRef.current
    if (!pending) return
    const el = rowRefs.current.get(pending)
    if (el) {
      el.scrollIntoView({ block: 'nearest' })
      revealRef.current = null
    }
  }, [rows])

  const expandTo = (dirPath: string): void => {
    if (!dirPath) return
    setOpenOverrides((prev) => {
      const next = new Map(prev)
      let acc = ''
      for (const part of dirPath.split('/')) {
        acc = acc ? `${acc}/${part}` : part
        next.set(acc, true)
      }
      return next
    })
  }

  const toggleDir = (path: string, depth: number): void => {
    if (filtering) {
      setFilterCollapsed((prev) => {
        const next = new Set(prev)
        if (next.has(path)) next.delete(path)
        else next.add(path)
        return next
      })
    } else {
      setOpenOverrides((prev) => new Map(prev).set(path, !isOpen(path, depth)))
    }
  }

  const collapseAll = (): void => {
    const dirs: string[] = []
    const walk = (nodes: TreeNode[]): void => {
      for (const node of nodes) {
        if (node.type === 'dir') {
          dirs.push(node.path)
          walk(node.children ?? [])
        }
      }
    }
    walk(displayTree)
    if (filtering) setFilterCollapsed(new Set(dirs))
    else setOpenOverrides(new Map(dirs.map((p) => [p, false])))
  }

  /* ---------- file operations ---------- */

  const startCreate = (dirPath: string, kind: 'file' | 'dir'): void => {
    setFilter('')
    expandTo(dirPath)
    setEditName('')
    setEditing({ mode: kind === 'file' ? 'create-file' : 'create-dir', dirPath })
  }

  const startRename = (node: TreeNode): void => {
    setEditName(node.name)
    setEditing({ mode: 'rename', dirPath: parentDirOf(node.path), path: node.path })
  }

  const commitEdit = (): void => {
    const edit = editing
    if (!edit) return
    setEditing(null)
    const name = editName.trim()
    if (!name) return
    const target = edit.dirPath ? `${edit.dirPath}/${name}` : name
    if (edit.mode === 'rename' && edit.path) {
      if (target !== edit.path) void renameEntry(edit.path, target)
    } else {
      void createEntry(target, edit.mode === 'create-file' ? 'file' : 'dir').then((created) => {
        if (created && edit.mode === 'create-dir') {
          setOpenOverrides((prev) => new Map(prev).set(created, true))
        }
      })
    }
  }

  const confirmDelete = (node: TreeNode): void => {
    const kind = node.type === 'dir' ? 'folder' : 'file'
    if (window.confirm(`Delete ${kind} "${node.name}"?\nIt will be moved to the ${trashName}.`)) {
      void deleteEntry(node.path)
    }
  }

  const doPaste = (targetDir: string): void => {
    if (!clipboard) return
    const wasCut = clipboard.cut
    void pasteEntry(clipboard.path, targetDir, wasCut).then((ok) => {
      if (ok && wasCut) setClipboard(null)
    })
  }

  const copyAbsolutePath = (rel: string): void => {
    const sep = isWin ? '\\' : '/'
    const abs = project ? project.dir + sep + rel.split('/').join(sep) : rel
    void navigator.clipboard.writeText(abs)
  }

  /** Paste lands in the dir itself, or beside a file. */
  const pasteDirFor = (node: TreeNode | null): string =>
    !node ? '' : node.type === 'dir' ? node.path : parentDirOf(node.path)

  const menuEntries = (target: Row | null): MenuEntry[] => {
    const node = target?.node ?? null
    const entries: MenuEntry[] = []
    if (!node || node.type === 'dir') {
      entries.push(
        { label: 'New File…', onClick: () => startCreate(node?.path ?? '', 'file') },
        { label: 'New Folder…', onClick: () => startCreate(node?.path ?? '', 'dir') },
        {}
      )
    }
    entries.push({ label: revealLabel, onClick: () => void window.tdex.revealPath(node?.path ?? '') }, {})
    if (node) {
      entries.push(
        {
          label: 'Cut',
          shortcut: `${mod}X`,
          onClick: () => setClipboard({ path: node.path, cut: true })
        },
        {
          label: 'Copy',
          shortcut: `${mod}C`,
          onClick: () => setClipboard({ path: node.path, cut: false })
        }
      )
    }
    entries.push(
      {
        label: 'Paste',
        shortcut: `${mod}V`,
        disabled: !clipboard,
        onClick: () => doPaste(pasteDirFor(node))
      },
      {}
    )
    if (node) {
      entries.push(
        { label: 'Copy Path', onClick: () => copyAbsolutePath(node.path) },
        { label: 'Copy Relative Path', onClick: () => void navigator.clipboard.writeText(node.path) },
        {},
        { label: 'Rename…', shortcut: 'F2', onClick: () => startRename(node) },
        { label: 'Delete', shortcut: isMac ? '⌫' : 'Del', danger: true, onClick: () => confirmDelete(node) }
      )
    }
    return entries
  }

  /* ---------- focus & keyboard ---------- */

  const effectiveFocus =
    focusedPath && rows.some((r) => r.node.path === focusedPath)
      ? focusedPath
      : (rows[0]?.node.path ?? null)

  const focusRow = (path: string | null | undefined): void => {
    if (!path) return
    setFocusedPath(path)
    const el = rowRefs.current.get(path)
    el?.focus()
    el?.scrollIntoView({ block: 'nearest' })
  }

  const onTreeKeyDown = (e: React.KeyboardEvent<HTMLDivElement>): void => {
    if (rows.length === 0 || editing) return
    const idx = rows.findIndex((r) => r.node.path === effectiveFocus)
    if (idx < 0) return
    const row = rows[idx]
    const clamp = (i: number): number => Math.min(Math.max(i, 0), rows.length - 1)

    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
      const key = e.key.toLowerCase()
      if (key === 'c' || key === 'x') {
        e.preventDefault()
        setClipboard({ path: row.node.path, cut: key === 'x' })
        return
      }
      if (key === 'v') {
        e.preventDefault()
        doPaste(pasteDirFor(row.node))
        return
      }
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        focusRow(rows[clamp(idx + 1)].node.path)
        break
      case 'ArrowUp':
        e.preventDefault()
        focusRow(rows[clamp(idx - 1)].node.path)
        break
      case 'Home':
        e.preventDefault()
        focusRow(rows[0].node.path)
        break
      case 'End':
        e.preventDefault()
        focusRow(rows[rows.length - 1].node.path)
        break
      case 'ArrowRight':
        e.preventDefault()
        if (row.node.type !== 'dir') break
        if (!isOpen(row.node.path, row.depth)) toggleDir(row.node.path, row.depth)
        else if (rows[idx + 1]?.parent === row.node.path) focusRow(rows[idx + 1].node.path)
        break
      case 'ArrowLeft':
        e.preventDefault()
        if (row.node.type === 'dir' && isOpen(row.node.path, row.depth)) {
          toggleDir(row.node.path, row.depth)
        } else if (row.parent) {
          focusRow(row.parent)
        }
        break
      case 'Enter':
      case ' ':
        e.preventDefault()
        if (row.node.type === 'dir') toggleDir(row.node.path, row.depth)
        else void openFile(row.node.path)
        break
      case 'F2':
        e.preventDefault()
        startRename(row.node)
        break
      case 'Delete':
        e.preventDefault()
        confirmDelete(row.node)
        break
    }
  }

  const onFilterKeyDown = (e: React.KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === 'Escape' && filter) {
      e.preventDefault()
      setFilter('')
    } else if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault()
      focusRow(rows[0]?.node.path)
    }
  }

  /* ---------- rendering ---------- */

  const renderEditRow = (depth: number): React.JSX.Element => {
    const isDirEdit =
      editing?.mode === 'create-dir' ||
      (editing?.mode === 'rename' && editing.path !== undefined &&
        rows.find((r) => r.node.path === editing.path)?.node.type === 'dir')
    return (
      <div key="__edit__" className="tree-row tree-edit-row">
        {Array.from({ length: depth }, (_, i) => (
          <span key={i} className="indent-guide" />
        ))}
        <span className="chevron-spacer" />
        {isDirEdit ? <FolderIcon open={false} /> : <FileIcon name={editName} />}
        <input
          ref={(el) => {
            if (el && el.dataset.init !== '1') {
              el.dataset.init = '1'
              el.focus()
              const dot = editing?.mode === 'rename' && !isDirEdit ? editName.lastIndexOf('.') : -1
              el.setSelectionRange(0, dot > 0 ? dot : editName.length)
            }
          }}
          value={editName}
          spellCheck={false}
          onChange={(e) => setEditName(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') commitEdit()
            else if (e.key === 'Escape') setEditing(null)
          }}
        />
      </div>
    )
  }

  const renderRow = (row: Row): React.JSX.Element => {
    const { node, depth } = row
    const open = node.type === 'dir' && isOpen(node.path, depth)
    const active = activePath === node.path
    const isCut = clipboard?.cut === true && clipboard.path === node.path
    return (
      <button
        key={node.path}
        ref={(el) => {
          if (el) rowRefs.current.set(node.path, el)
          else rowRefs.current.delete(node.path)
        }}
        role="treeitem"
        aria-level={depth + 1}
        aria-expanded={node.type === 'dir' ? open : undefined}
        aria-selected={active}
        tabIndex={node.path === effectiveFocus ? 0 : -1}
        title={node.path}
        className={`tree-row ${active ? 'active' : ''} ${isCut ? 'cut' : ''}`}
        onFocus={() => setFocusedPath(node.path)}
        onClick={() => {
          if (node.type === 'dir') toggleDir(node.path, depth)
          else void openFile(node.path)
        }}
        onContextMenu={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setFocusedPath(node.path)
          setMenu({ x: e.clientX, y: e.clientY, row })
        }}
      >
        {Array.from({ length: depth }, (_, i) => (
          <span key={i} className="indent-guide" />
        ))}
        {node.type === 'dir' ? <ChevronIcon open={open} /> : <span className="chevron-spacer" />}
        {node.type === 'dir' ? <FolderIcon open={open} /> : <FileIcon name={node.name} />}
        <span className="tree-label">
          {filtering ? <Highlight text={node.name} query={query} /> : node.name}
        </span>
        {node.type === 'file' && dirtySet.has(node.path) && (
          <span className="tree-dirty" title="Unsaved changes" />
        )}
      </button>
    )
  }

  const treeChildren: React.ReactNode[] = []
  if (editing && editing.mode !== 'rename' && editing.dirPath === '') {
    treeChildren.push(renderEditRow(0))
  }
  for (const row of rows) {
    if (editing?.mode === 'rename' && editing.path === row.node.path) {
      treeChildren.push(renderEditRow(row.depth))
    } else {
      treeChildren.push(renderRow(row))
    }
    if (
      editing &&
      editing.mode !== 'rename' &&
      row.node.type === 'dir' &&
      editing.dirPath === row.node.path
    ) {
      treeChildren.push(renderEditRow(row.depth + 1))
    }
  }

  const focusedDir = (): string => {
    if (!focusedPath) return ''
    const row = rows.find((r) => r.node.path === focusedPath)
    return row ? pasteDirFor(row.node) : ''
  }

  return (
    <div className="file-tree">
      <div className="file-tree-header">
        <span className="file-tree-title" title={project?.dir}>
          {project?.name ?? 'files'}
        </span>
        <div className="file-tree-actions">
          <button
            className="icon-button"
            title="New file"
            onClick={() => startCreate(focusedDir(), 'file')}
          >
            <NewFileIcon />
          </button>
          <button
            className="icon-button"
            title="New folder"
            onClick={() => startCreate(focusedDir(), 'dir')}
          >
            <NewFolderIcon />
          </button>
          <button className="icon-button" title="Collapse all" onClick={collapseAll}>
            <CollapseAllIcon />
          </button>
          <button className="icon-button" title="Refresh explorer" onClick={() => void refreshTree()}>
            <RefreshIcon />
          </button>
        </div>
      </div>

      <div className="file-filter">
        <SearchIcon />
        <input
          ref={filterInputRef}
          type="text"
          placeholder="Filter files…"
          spellCheck={false}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          onKeyDown={onFilterKeyDown}
        />
        {filter && (
          <button
            className="file-filter-clear"
            title="Clear filter (Esc)"
            onClick={() => {
              setFilter('')
              filterInputRef.current?.focus()
            }}
          >
            <ClearIcon />
          </button>
        )}
      </div>
      {filtering && (
        <div className="file-filter-meta">
          {matchCount === 1 ? '1 match' : `${matchCount} matches`}
        </div>
      )}

      <div
        className="file-tree-body"
        role="tree"
        onKeyDown={onTreeKeyDown}
        onContextMenu={(e) => {
          e.preventDefault()
          setMenu({ x: e.clientX, y: e.clientY, row: null })
        }}
      >
        {treeChildren}
        {rows.length === 0 && !editing && (
          <div className="file-tree-empty">
            {filtering ? <>No files match &ldquo;{filter.trim()}&rdquo;</> : 'No files in this project'}
          </div>
        )}
      </div>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y} entries={menuEntries(menu.row)} onClose={() => setMenu(null)} />
      )}
    </div>
  )
}
