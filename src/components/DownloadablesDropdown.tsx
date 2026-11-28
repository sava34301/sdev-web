import { Button } from '@/components/ui/button';
import RELEASE from '../../release.json';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Download, FileCode, Terminal, Monitor, BookOpen, Code2, ChevronDown, Puzzle, Cpu } from 'lucide-react';
import { toast } from 'sonner';
import { downloadBlob, downloadText } from '@/lib/download';
import { buildStandaloneHtmlApp, buildWindowsInstallerBat } from './downloadTemplates';

interface DownloadablesDropdownProps {
  code: string;
}

export function DownloadablesDropdown({ code }: DownloadablesDropdownProps) {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://web.sdev.codes';

  const downloadSdevFile = () => {
    downloadText(code, 'main.sdev');
    toast.success('Downloaded main.sdev');
  };

  const generateHTML = () => {
    downloadText(buildStandaloneHtmlApp(code, origin), 'sdev-app.html', 'text/html');
    toast.success('Downloaded sdev-app.html');
  };

  const downloadWindowsInstaller = () => {
    downloadText(buildWindowsInstallerBat(origin), 'sdev-installer.bat', 'application/bat');
    toast.success('Downloaded Windows installer v2.0', {
      description: 'Includes both interpreters with built-in 26-language translator',
      duration: 6000,
    });
  };

  const downloadPythonInterpreter = () => {
    window.open('/sdev-interpreter.py', '_blank');
    toast.success('Opening Python interpreter');
  };

  const downloadJavaScriptInterpreter = () => {
    window.open('/sdev-interpreter.js', '_blank');
    toast.success('Opening JavaScript interpreter');
  };

  const openDocumentation = () => {
    window.open('/docs', '_blank');
  };
  const downloadBookEn = () => {
    const a = document.createElement('a'); a.href = '/sdev-book-en.pdf'; a.download = 'sdev-book-en.pdf'; a.click();
    toast.success('Downloaded sdev Book (EN, PDF)');
  };
  const downloadBookBg = () => {
    const a = document.createElement('a'); a.href = '/sdev-book-bg.pdf'; a.download = 'sdev-book-bg.pdf'; a.click();
    toast.success('Изтеглена книга на sdev (BG)');
  };

  const downloadVsix = () => {
    fetch('/downloads/sdev-language.vsix')
      .then((res) => { if (!res.ok) throw new Error(`Download failed: ${res.status}`); return res.blob(); })
      .then((blob) => {
        downloadBlob(blob, 'sdev-language.vsix');
        toast.success('Downloaded VS Code extension (.vsix)', {
          description: 'In VS Code: Extensions ⋯ → Install from VSIX…',
          duration: 6000,
        });
      })
      .catch((err) => toast.error(err.message));
  };

  const downloadVsixZip = () => {
    fetch('/sdev-vscode-extension.zip')
      .then((res) => { if (!res.ok) throw new Error(`Download failed: ${res.status}`); return res.blob(); })
      .then((blob) => {
        downloadBlob(blob, 'sdev-vscode-extension.zip');
        toast.success('Downloaded extension source (.zip)');
      })
      .catch((err) => toast.error(err.message));
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="gap-2 border-border hover:border-foreground/40 transition-colors">
          <Download className="w-4 h-4" />
          <span className="hidden sm:inline">Downloads &amp; Tools</span>
          <span className="sm:hidden">Downloads</span>
          <ChevronDown className="w-3 h-3 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 bg-card border-border z-50">
        <DropdownMenuLabel className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
          Code Exports
        </DropdownMenuLabel>
        <DropdownMenuItem onClick={downloadSdevFile} className="gap-3 cursor-pointer">
          <FileCode className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">Download .sdev</div>
            <div className="text-[11px] text-muted-foreground">Current source file</div>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={generateHTML} className="gap-3 cursor-pointer">
          <Code2 className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">Export as HTML</div>
            <div className="text-[11px] text-muted-foreground">Standalone browser app</div>
          </div>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuLabel className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
          Runtimes &amp; CLI
        </DropdownMenuLabel>
        <DropdownMenuItem onClick={downloadPythonInterpreter} className="gap-3 cursor-pointer">
          <Terminal className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">Python Interpreter</div>
            <div className="text-[11px] text-muted-foreground">Single-file CLI</div>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={downloadJavaScriptInterpreter} className="gap-3 cursor-pointer">
          <Code2 className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">JavaScript Interpreter</div>
            <div className="text-[11px] text-muted-foreground">Node.js &amp; browser</div>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={downloadWindowsInstaller} className="gap-3 cursor-pointer">
          <Monitor className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">Windows Installer (.bat)</div>
            <div className="text-[11px] text-muted-foreground">PATH + file associations</div>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            fetch('/sdev-compiler.mjs')
              .then((r) => { if (!r.ok) throw new Error(`Download failed: ${r.status}`); return r.blob(); })
              .then((blob) => {
                downloadBlob(blob, 'sdev-compiler.mjs');
                toast.success('Downloaded sdev compiler CLI', {
                  description: 'Run: node sdev-compiler.mjs run file.sdev',
                });
              })
              .catch((e) => toast.error(e.message));
          }}
          className="gap-3 cursor-pointer"
        >
          <Cpu className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">Bytecode Compiler (.mjs)</div>
            <div className="text-[11px] text-muted-foreground">Compiler + stack VM CLI</div>
          </div>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuLabel className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
          Editor Tooling
        </DropdownMenuLabel>
        <DropdownMenuItem onClick={downloadVsix} className="gap-3 cursor-pointer">
          <Puzzle className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">VS Code Extension · v{RELEASE.version}</div>
            <div className="text-[11px] text-muted-foreground">Install from .vsix</div>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={() => {
            fetch('/downloads/sdev.mjs').then((r) => { if (!r.ok) throw new Error(`Download failed: ${r.status}`); return r.blob(); })
              .then((b) => {
                downloadBlob(b, 'sdev.mjs');
                toast.success('Downloaded sdev.mjs CLI');
              })
              .catch((e) => toast.error(e.message));
          }}
          className="gap-3 cursor-pointer"
        >
          <FileCode className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">CLI (sdev.mjs) · v{RELEASE.version}</div>
            <div className="text-[11px] text-muted-foreground">Auto-updating Node CLI</div>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={downloadVsixZip} className="gap-3 cursor-pointer">
          <FileCode className="w-4 h-4 text-muted-foreground" />
          <div>
            <div className="font-medium text-xs">Extension Source (.zip)</div>
            <div className="text-[11px] text-muted-foreground">Unpacked folder</div>
          </div>
        </DropdownMenuItem>

        <DropdownMenuSeparator />

        <DropdownMenuLabel className="text-[10px] font-mono text-muted-foreground uppercase tracking-widest">
          Books &amp; Docs
        </DropdownMenuLabel>
        <DropdownMenuItem onClick={openDocumentation} className="gap-3 cursor-pointer">
          <BookOpen className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">Documentation</div>
            <div className="text-[11px] text-muted-foreground">Browse /docs</div>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={downloadBookEn} className="gap-3 cursor-pointer">
          <BookOpen className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">The sdev Book (EN)</div>
            <div className="text-[11px] text-muted-foreground">PDF monograph</div>
          </div>
        </DropdownMenuItem>
        <DropdownMenuItem onClick={downloadBookBg} className="gap-3 cursor-pointer">
          <BookOpen className="w-4 h-4 text-primary" />
          <div>
            <div className="font-medium text-xs">Книга за sdev (BG)</div>
            <div className="text-[11px] text-muted-foreground">PDF издание</div>
          </div>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
