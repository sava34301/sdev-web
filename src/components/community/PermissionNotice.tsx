import { useMemo } from 'react';
import { ShieldCheck, ShieldAlert, KeyRound } from 'lucide-react';
import { checkPermissions, needsLine, PERMISSION_LABELS, type Permission } from '@/lang/permissions';

/** What someone else's shared program may reach, read from its `// needs …` header. */
export function usePermissions(code: string) {
  return useMemo(() => checkPermissions(code), [code]);
}

/** The grants a shared program runs with: exactly what its header declares. */
export function grantsOf(code: string): readonly Permission[] {
  return checkPermissions(code).needs;
}

/** Shown before a shared program runs: what it asks for, or why it will not run. */
export function PermissionNotice({ code, compact = false }: { code: string; compact?: boolean }) {
  const report = usePermissions(code);
  const missing = [...new Set(report.missing.map((u) => u.permission))];
  const pad = compact ? 'px-3 py-2 text-[11px]' : 'px-4 py-3 text-sm';

  if (!report.ok) {
    return (
      <div data-testid="permission-refused" role="alert" className={`flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/5 ${pad}`}>
        <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
        <div>
          <p className="font-medium text-destructive">This program will not run here.</p>
          <p className="text-muted-foreground">
            It tries to {missing.map((p) => PERMISSION_LABELS[p]).join(' and ')} but its first lines do not say so
            {report.missing[0] ? ` (line ${report.missing[0].line}: ${report.missing[0].what})` : ''}.
            The author can add <code className="font-mono">{needsLine(code, [...new Set([...report.needs, ...missing])])}</code> at the top.
          </p>
        </div>
      </div>
    );
  }

  if (report.needs.length) {
    return (
      <div data-testid="permission-asks" className={`flex items-start gap-2 rounded-xl border border-border bg-muted/40 ${pad}`}>
        <KeyRound className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          <span className="font-medium">Running it lets this program </span>
          {report.needs.map((p) => PERMISSION_LABELS[p]).join(', ')}.
          <span className="text-muted-foreground"> Nothing else outside it.</span>
        </p>
      </div>
    );
  }

  return (
    <div data-testid="permission-sealed" className={`flex items-center gap-2 text-muted-foreground ${compact ? 'text-[11px]' : 'text-xs'}`}>
      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
      Runs sealed: no files, network, devices or AI.
    </div>
  );
}
