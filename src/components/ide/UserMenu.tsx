import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { DialogDescription } from '@/components/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { LogIn, LogOut, UserCircle, Cloud, Share2, Loader2, FolderOpen, Eye, Layers, KeyRound, Search, CopyPlus } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { useCloudFiles } from '@/hooks/useCloudFiles';
import { initialsFrom } from '@/lib/avatar';

interface Props {
  currentName: string;
  currentContent: string;
  currentCloudId?: string | null;
  onCloudIdChange?: (id: string) => void;
  onLoadFile: (name: string, content: string, cloudId: string) => void;
}

export function UserMenu({ currentName, currentContent, currentCloudId, onCloudIdChange, onLoadFile }: Props) {
  const navigate = useNavigate();
  const { user, profile, username, signOut } = useAuth();
  const { files, saveFile, refresh } = useCloudFiles();
  const [openSave, setOpenSave] = useState(false);
  const [saveAsCopy, setSaveAsCopy] = useState(false);
  const [openShare, setOpenShare] = useState(false);
  const [openOpen, setOpenOpen] = useState(false);
  const [cloudQuery, setCloudQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveName, setSaveName] = useState(currentName);
  const [gistTitle, setGistTitle] = useState(currentName);
  const [gistDesc, setGistDesc] = useState('');

  const filteredCloudFiles = useMemo(() => {
    const q = cloudQuery.trim().toLowerCase();
    return files.filter((f) => !q || f.name.toLowerCase().includes(q) || f.content.toLowerCase().includes(q));
  }, [files, cloudQuery]);

  const handleCloudSave = async () => {
    if (!user) { navigate('/auth?next=/ide'); return; }
    setBusy(true);
    try {
      const targetId = saveAsCopy ? undefined : (currentCloudId ?? undefined);
      const result = await saveFile(saveName || 'untitled.sdev', currentContent, targetId);
      if (result && onCloudIdChange && currentCloudId !== result.id) onCloudIdChange(result.id);
      toast.success(saveAsCopy ? 'Saved new copy to cloud' : 'Saved to cloud');
      setOpenSave(false);
    } catch {
      toast.error('Failed to save');
    } finally {
      setBusy(false);
    }
  };

  const handleOpenCloud = async () => {
    if (!user) { navigate('/auth?next=/ide'); return; }
    setBusy(true);
    try {
      await refresh();
      setCloudQuery('');
      setOpenOpen(true);
    } catch {
      toast.error('Failed to load cloud files');
    } finally {
      setBusy(false);
    }
  };

  const handleShareGist = async () => {
    if (!user) { navigate('/auth?next=/ide'); return; }
    setBusy(true);
    try {
      const { data, error } = await supabase
        .from('gists')
        .insert({ user_id: user.id, title: gistTitle || 'Untitled snippet', description: gistDesc || null, content: currentContent })
        .select()
        .single();
      if (error) throw error;
      const url = `${window.location.origin}/g/${data.slug}`;
      await navigator.clipboard.writeText(url);
      toast.success('Public link copied: ' + url);
      setOpenShare(false);
    } catch {
      toast.error('Failed to create gist');
    } finally {
      setBusy(false);
    }
  };

  if (!user) {
    return (
      <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5" onClick={() => navigate('/auth?next=/ide')}>
        <LogIn className="w-3 h-3" /> Sign in
      </Button>
    );
  }

  const displayName = profile?.display_name || (username ? `@${username}` : user.email);
  const avatarUrl = profile?.avatar_url ?? null;
  const initials = initialsFrom(profile?.display_name || username || user.email || 'SD');

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="h-7 text-xs gap-1.5 px-2">
            {avatarUrl ? (
              <img
                src={avatarUrl}
                alt={displayName || 'avatar'}
                className="w-4 h-4 rounded-full object-cover"
              />
            ) : (
              <div className="w-4 h-4 rounded-full bg-primary text-primary-foreground flex items-center justify-center text-[8px] font-mono font-bold">
                {initials}
              </div>
            )}
            <span className="hidden sm:inline truncate max-w-[110px] font-mono text-[11px]">
              {username ? `@${username}` : displayName}
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60 bg-card border-border">
          <DropdownMenuLabel className="space-y-0.5">
            <div className="text-xs font-semibold text-foreground truncate">{profile?.display_name || user.email}</div>
            <div className="text-[10px] font-mono font-normal text-muted-foreground truncate">
              {username ? `@${username} · ` : ''}{user.email}
            </div>
          </DropdownMenuLabel>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            onClick={() => { setSaveAsCopy(false); setSaveName(currentName); setOpenSave(true); }}
            className="gap-2 text-xs cursor-pointer"
          >
            <Cloud className="w-3.5 h-3.5 text-primary" /> {currentCloudId ? 'Update in cloud' : 'Save to cloud'}
          </DropdownMenuItem>
          {currentCloudId && (
            <DropdownMenuItem
              onClick={() => { setSaveAsCopy(true); setSaveName(`copy-${currentName}`); setOpenSave(true); }}
              className="gap-2 text-xs cursor-pointer"
            >
              <CopyPlus className="w-3.5 h-3.5 text-primary" /> Save as new cloud copy
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={handleOpenCloud} className="gap-2 text-xs cursor-pointer" disabled={busy}>
            <FolderOpen className="w-3.5 h-3.5 text-primary" /> Open from cloud ({files.length})
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => { setGistTitle(currentName); setOpenShare(true); }} className="gap-2 text-xs cursor-pointer">
            <Share2 className="w-3.5 h-3.5 text-primary" /> Share as public gist
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {username && (
            <DropdownMenuItem onClick={() => navigate(`/u/${username}`)} className="gap-2 text-xs cursor-pointer">
              <Eye className="w-3.5 h-3.5" /> Public profile (@{username})
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => navigate('/my')} className="gap-2 text-xs cursor-pointer">
            <Layers className="w-3.5 h-3.5" /> My workshop
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => navigate('/account')} className="gap-2 text-xs cursor-pointer">
            <UserCircle className="w-3.5 h-3.5" /> Account &amp; history
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => navigate('/account?tab=security')} className="gap-2 text-xs cursor-pointer">
            <KeyRound className="w-3.5 h-3.5" /> Security &amp; backup
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => void signOut('local')} className="gap-2 text-xs cursor-pointer text-destructive">
            <LogOut className="w-3.5 h-3.5" /> Sign out
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {/* Save dialog */}
      <Dialog open={openSave} onOpenChange={setOpenSave}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{saveAsCopy ? 'Save copy to cloud' : currentCloudId ? 'Update cloud file' : 'Save to cloud'}</DialogTitle>
            <DialogDescription>Store the current file in your synced sdev cloud workspace.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>File name</Label>
            <Input value={saveName} onChange={(e) => setSaveName(e.target.value)} className="font-mono" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenSave(false)}>Cancel</Button>
            <Button onClick={handleCloudSave} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Open dialog */}
      <Dialog open={openOpen} onOpenChange={setOpenOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Open from cloud</DialogTitle>
            <DialogDescription>Search and load any file from your synced workspace.</DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="h-3.5 w-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={cloudQuery}
              onChange={(e) => setCloudQuery(e.target.value)}
              placeholder="Search cloud files…"
              className="pl-9 font-mono text-xs"
            />
          </div>
          <div className="max-h-80 overflow-y-auto space-y-1">
            {busy && <p className="text-sm text-muted-foreground text-center py-6">Loading saved files…</p>}
            {!busy && filteredCloudFiles.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-6">
                {files.length === 0 ? 'No saved files yet.' : 'No files match your filter.'}
              </p>
            )}
            {filteredCloudFiles.map((f) => (
              <button
                key={f.id}
                onClick={() => {
                  onLoadFile(f.name, f.content, f.id);
                  setOpenOpen(false);
                  toast.success('Loaded ' + f.name);
                }}
                className="w-full text-left p-2.5 rounded-lg border border-transparent hover:border-border hover:bg-muted/40 text-sm font-mono flex items-center justify-between gap-3"
              >
                <span className="truncate font-medium">{f.name}</span>
                <span className="text-[11px] text-muted-foreground shrink-0">
                  {new Date(f.updated_at).toLocaleDateString()}
                </span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* Share dialog */}
      <Dialog open={openShare} onOpenChange={setOpenShare}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Share as public gist</DialogTitle>
            <DialogDescription>Create a runnable public link under {username ? `@${username}` : 'your account'}.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label>Title</Label>
              <Input value={gistTitle} onChange={(e) => setGistTitle(e.target.value)} />
            </div>
            <div>
              <Label>Description (optional)</Label>
              <Textarea value={gistDesc} onChange={(e) => setGistDesc(e.target.value)} rows={2} />
            </div>
            <p className="text-xs text-muted-foreground">A public /g/ link will be generated and copied to your clipboard.</p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpenShare(false)}>Cancel</Button>
            <Button onClick={handleShareGist} disabled={busy}>
              {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />} Create gist
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
