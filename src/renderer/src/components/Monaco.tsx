import { useEffect, useRef } from 'react'
import { monaco, languageForPath } from '../monacoSetup'

const COMMON_OPTIONS: Parameters<typeof monaco.editor.create>[1] = {
  theme: 'tdex-dark',
  fontSize: 13,
  fontFamily: "'Cascadia Code', 'JetBrains Mono', Consolas, 'SF Mono', monospace",
  fontLigatures: true,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  smoothScrolling: true,
  padding: { top: 10, bottom: 10 },
  renderLineHighlight: 'all',
  automaticLayout: true,
  scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 }
}

export function MonacoView(props: {
  path: string
  value: string
  readOnly?: boolean
  height?: string
  onChange?: (value: string) => void
  onSave?: (value: string) => void
}): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const callbacksRef = useRef({ onChange: props.onChange, onSave: props.onSave })
  callbacksRef.current = { onChange: props.onChange, onSave: props.onSave }

  useEffect(() => {
    if (!hostRef.current) return
    const editor = monaco.editor.create(hostRef.current, {
      ...COMMON_OPTIONS,
      value: props.value,
      language: languageForPath(props.path),
      readOnly: props.readOnly ?? false
    })
    editorRef.current = editor

    editor.onDidChangeModelContent(() => {
      callbacksRef.current.onChange?.(editor.getValue())
    })
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      callbacksRef.current.onSave?.(editor.getValue())
    })

    return () => {
      editor.dispose()
      editorRef.current = null
    }
    // Recreate only when switching files — content updates flow through below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.path])

  useEffect(() => {
    const editor = editorRef.current
    if (editor && editor.getValue() !== props.value) {
      editor.setValue(props.value)
    }
  }, [props.value])

  useEffect(() => {
    editorRef.current?.updateOptions({ readOnly: props.readOnly ?? false })
  }, [props.readOnly])

  return <div ref={hostRef} className="monaco-host" style={{ height: props.height ?? '100%' }} />
}

export function MonacoDiff(props: {
  path: string
  before: string
  after: string
  height?: string
}): React.JSX.Element {
  const hostRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!hostRef.current) return
    const language = languageForPath(props.path)
    const original = monaco.editor.createModel(props.before, language)
    const modified = monaco.editor.createModel(props.after, language)
    const diff = monaco.editor.createDiffEditor(hostRef.current, {
      ...COMMON_OPTIONS,
      readOnly: true,
      renderSideBySide: false,
      hideUnchangedRegions: { enabled: true },
      renderOverviewRuler: false
    })
    diff.setModel({ original, modified })
    return () => {
      diff.dispose()
      original.dispose()
      modified.dispose()
    }
  }, [props.path, props.before, props.after])

  return <div ref={hostRef} className="monaco-host" style={{ height: props.height ?? '100%' }} />
}
