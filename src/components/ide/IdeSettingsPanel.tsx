import { Settings } from 'lucide-react';
import type { IdeSettings, RunMode } from '@/ide/types';
import { RUNTIMES, runtimeInfo } from '@/ide/runtimes';
import { DEFAULT_SETTINGS } from '@/ide/themes';
import { AgentBrainSettings } from './AgentBrainSettings';

interface Props {
  settings: IdeSettings;
  onChange: (s: IdeSettings) => void;
  runMode?: RunMode;
  effectiveRunMode?: RunMode;
  runModeNote?: string;
  onSetRunMode?: (mode: RunMode) => void;
}

const FONT_FAMILIES = ['Geist Mono', 'JetBrains Mono', 'Fira Code', 'Source Code Pro', 'Consolas', 'monospace'];
const THEMES = [
  { id: 'dark',     label: 'Graphite Ink (Dark)',  color: 'linear-gradient(135deg,#0e100f,#1f7a5a)' },
  { id: 'light',    label: 'Warm Paper (Light)',   color: 'linear-gradient(135deg,#f6f4ef,#ffffff)' },
  { id: 'midnight', label: 'Obsidian Carbon',      color: 'linear-gradient(135deg,#0a0a0a,#c8ff29)' },
  { id: 'sky',      label: 'Verdigris Pine',       color: 'linear-gradient(135deg,#0f1716,#22c58b)' },
  { id: 'sunset',   label: 'Terracotta Espresso',  color: 'linear-gradient(135deg,#17110e,#e8742a)' },
];

export function IdeSettingsPanel({ settings, onChange, runMode = 'interpreter', effectiveRunMode = runMode, runModeNote, onSetRunMode }: Props) {
  const set = <K extends keyof IdeSettings>(key: K, val: IdeSettings[K]) =>
    onChange({ ...settings, [key]: val });

  return (
    <div className="flex flex-col h-full select-none">
      {/* Header */}
      <div className="flex items-center gap-2 px-3 h-9 border-b border-border/50 bg-muted/15 shrink-0">
        <Settings className="w-3.5 h-3.5 text-primary" />
        <span className="text-[11px] font-mono font-semibold text-muted-foreground uppercase tracking-[0.12em]">
          Settings
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-5">
        {/* Theme */}
        <div>
          <label className="block text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-2">
            Workshop Theme
          </label>
          <div className="space-y-1.5">
            {THEMES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => set('theme', t.id as IdeSettings['theme'])}
                className={`w-full flex items-center gap-2.5 p-2 rounded-md border transition-colors ${
                  settings.theme === t.id
                    ? 'border-primary bg-primary/10'
                    : 'border-border/50 hover:border-foreground/30 hover:bg-muted/30'
                }`}
              >
                <div className="w-5 h-5 rounded border border-border shadow-inner" style={{ background: t.color }} />
                <span className="text-xs font-mono text-foreground">{t.label}</span>
                {settings.theme === t.id && <span className="ml-auto text-xs text-primary font-bold">✓</span>}
              </button>
            ))}
          </div>
        </div>

        {/* Execution Runtime */}
        <div>
          <label className="block text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-2">
            Default Execution Engine
          </label>
          <div className="grid grid-cols-3 gap-1">
            {RUNTIMES.map((r) => ({ id: r.id, label: r.short.toUpperCase(), desc: r.tip }))
            .map((rt) => {
              const active = runMode === rt.id;
              return (
                <button
                  key={rt.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`ide-default-runtime-${rt.id}`}
                  title={rt.desc}
                  onClick={() => {
                    onSetRunMode?.(rt.id);
                  }}
                  className={`text-[10px] font-mono py-1.5 rounded border transition-colors ${
                    active
                      ? 'border-primary text-primary bg-primary/12 font-semibold'
                      : 'border-border/50 text-muted-foreground hover:border-foreground/30'
                  }`}
                >
                  {rt.label}
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-muted-foreground/75 mt-1.5 leading-snug">
            Files starting with <code className="font-mono">#!sdev v2</code> or an active dialect automatically run on the self-hosted WebAssembly seed VM.
          </p>
          <p className="text-[11px] text-foreground mt-2" data-testid="ide-effective-runtime">
            Active file: {runtimeInfo(effectiveRunMode).label}
            {runModeNote && <span className="block text-muted-foreground mt-1">{runModeNote}</span>}
          </p>
        </div>

        {/* Font Size */}
        <div>
          <label className="block text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-2">
            Editor Font Size
          </label>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={11}
              max={24}
              value={settings.fontSize}
              onChange={(e) => set('fontSize', Number(e.target.value))}
              className="flex-1 accent-primary"
            />
            <span className="text-xs font-mono text-foreground w-8 text-right">{settings.fontSize}px</span>
          </div>
        </div>

        {/* Tab Size */}
        <div>
          <label className="block text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-2">
            Indentation
          </label>
          <div className="flex gap-1.5">
            {[2, 4, 8].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => set('tabSize', n)}
                className={`flex-1 py-1 text-xs font-mono rounded border transition-colors ${
                  settings.tabSize === n
                    ? 'bg-primary/15 border-primary text-primary font-semibold'
                    : 'border-border/50 text-muted-foreground hover:text-foreground'
                }`}
              >
                {n} spaces
              </button>
            ))}
          </div>
        </div>

        {/* Font Family */}
        <div>
          <label className="block text-[10px] font-mono text-muted-foreground uppercase tracking-wider mb-2">
            Code Font Family
          </label>
          <select
            value={settings.fontFamily}
            onChange={(e) => set('fontFamily', e.target.value)}
            className="w-full bg-background border border-border/60 rounded px-2 py-1.5 text-xs font-mono text-foreground outline-none focus:border-primary"
          >
            {FONT_FAMILIES.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
        </div>

        {/* Toggles */}
        <div className="space-y-2">
          <label className="block text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
            Editor Behavior
          </label>
          {(
            [
              ['lineNumbers', 'Line Numbers'] as [keyof IdeSettings, string],
              ['wordWrap', 'Soft Word Wrap'] as [keyof IdeSettings, string],
              ['autoSave', 'Auto Save Workspace'] as [keyof IdeSettings, string],
            ]
          ).map(([key, label]) => (
            <div key={String(key)} className="flex items-center justify-between py-0.5">
              <span className="text-xs font-mono text-muted-foreground">{label}</span>
              <button
                type="button"
                onClick={() => set(key, (!settings[key]) as IdeSettings[typeof key])}
                className={`w-8 h-4 rounded-full transition-colors relative ${settings[key] ? 'bg-primary' : 'bg-muted'}`}
              >
                <span
                  className={`absolute top-0.5 w-3 h-3 rounded-full bg-background transition-transform shadow ${
                    settings[key] ? 'translate-x-4' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>
          ))}
        </div>

        <AgentBrainSettings />

        <button
          type="button"
          onClick={() => onChange(DEFAULT_SETTINGS)}
          className="w-full py-1.5 text-xs font-mono text-muted-foreground border border-border/60 rounded hover:border-destructive/50 hover:text-destructive transition-colors"
        >
          Reset Preferences
        </button>
      </div>
    </div>
  );
}
