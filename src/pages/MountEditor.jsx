import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Upload, Download, Swords, AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useSharedFileState } from '@/hooks/useSharedModFile';
import { modeldbStore } from '@/lib/modeldbStore';
import { subscribeSharedModFiles } from '@/lib/sharedModFiles';
import {
  emptyMount, mountIssues, parseDescrMount, renameMount, serializeDescrMount, unknownLines,
} from '@/components/mounts/descrMountCodec';
import MountList from '@/components/mounts/MountList';
import MountForm from '@/components/mounts/MountForm';

const EMPTY = [];

export default function MountEditor() {
  const [mounts, setMounts] = useSharedFileState('m2tw_mount_file', parseDescrMount, serializeDescrMount, EMPTY);
  const [selected, setSelected] = useState(null);
  const [search, setSearch] = useState('');
  const [modeldb, setModeldb] = useState(() => modeldbStore.get());
  const fileRef = useRef(null);

  const list = mounts || EMPTY;

  useEffect(() => {
    const stop = subscribeSharedModFiles(['m2tw_modeldb_file'], () => setModeldb(modeldbStore.get()));
    const onModeldb = event => setModeldb(event.detail ?? modeldbStore.get());
    window.addEventListener('modeldb-loaded', onModeldb);
    return () => { stop(); window.removeEventListener('modeldb-loaded', onModeldb); };
  }, []);

  useEffect(() => {
    if (!list.length) { if (selected) setSelected(null); return; }
    if (!list.some(mount => mount.name === selected)) setSelected(list[0].name);
  }, [list, selected]);

  const mount = useMemo(() => list.find(item => item.name === selected) || null, [list, selected]);

  const updateMount = (name, mutate) => setMounts(previous => (previous || EMPTY).map(item => {
    if (item.name !== name) return item;
    const draft = structuredClone(item);
    mutate(draft);
    return draft;
  }));

  const handleFile = async file => {
    if (!file) return;
    const text = await file.text();
    const parsed = parseDescrMount(text);
    setMounts(parsed);
    setSelected(parsed[0]?.name ?? null);
  };

  const addMount = () => {
    let name = 'new mount';
    for (let i = 2; list.some(item => item.name === name); i++) name = `new mount ${i}`;
    setMounts(previous => [...(previous || EMPTY), emptyMount(name)]);
    setSelected(name);
  };

  const duplicate = () => {
    if (!mount) return;
    let name = `${mount.name}_copy`;
    for (let i = 2; list.some(item => item.name === name); i++) name = `${mount.name}_copy${i}`;
    setMounts(previous => [...(previous || EMPTY), renameMount(structuredClone(mount), name)]);
    setSelected(name);
  };

  const remove = () => {
    if (!mount) return;
    if (!window.confirm(`Delete the mount "${mount.name}"?`)) return;
    setMounts(previous => (previous || EMPTY).filter(item => item.name !== mount.name));
    setSelected(null);
  };

  const rename = name => {
    if (!mount) return;
    const clean = name.trim();
    updateMount(mount.name, draft => renameMount(draft, clean || mount.name));
    if (clean && !list.some(item => item.name === clean && item !== mount)) setSelected(clean);
  };

  const exportFile = () => {
    const text = serializeDescrMount(list);
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = 'descr_mount.txt';
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const issues = mount ? mountIssues(mount, modeldb) : [];
  const errorCount = issues.filter(issue => issue.level === 'error').length;

  return (
    <div className="h-screen flex flex-col">
      <div className="h-10 border-b border-border flex items-center gap-3 px-4 shrink-0 bg-card/50">
        <Swords className="w-4 h-4 text-muted-foreground" />
        <span className="text-xs font-medium text-foreground">Mount Editor</span>
        <span className="text-[10px] text-muted-foreground font-mono hidden lg:block">
          descr_mount.txt — {list.length} mount{list.length === 1 ? '' : 's'}
        </span>
        {errorCount > 0 && (
          <span className="text-[10px] text-destructive flex items-center gap-1">
            <AlertCircle className="w-3 h-3" /> {errorCount} error{errorCount === 1 ? '' : 's'}
          </span>
        )}
        <div className="ml-auto flex items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".txt,text/plain"
            className="hidden"
            onChange={event => handleFile(event.target.files?.[0])}
          />
          <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={() => fileRef.current?.click()}>
            <Upload className="w-3.5 h-3.5 mr-1" /> Load file
          </Button>
          <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={exportFile} disabled={!list.length}>
            <Download className="w-3.5 h-3.5 mr-1" /> Export
          </Button>
        </div>
      </div>

      {list.length === 0 ? (
        <div className="flex-1 flex items-center justify-center p-6">
          <div className="max-w-md text-center space-y-3">
            <Swords className="w-8 h-8 mx-auto text-muted-foreground" />
            <h2 className="text-sm font-semibold text-foreground">No descr_mount.txt loaded</h2>
            <p className="text-[11px] text-muted-foreground">
              Load the campaign's descr_mount.txt to edit horse, camel, elephant and chariot mounts, including REx model pools.
            </p>
            <div className="flex justify-center gap-2">
              <Button size="sm" className="h-7 text-[11px]" onClick={() => fileRef.current?.click()}>
                <Upload className="w-3.5 h-3.5 mr-1" /> Load descr_mount.txt
              </Button>
              <Button size="sm" variant="outline" className="h-7 text-[11px]" onClick={addMount}>Start empty</Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex min-h-0">
          <MountList
            mounts={list}
            selected={selected}
            search={search}
            onSearch={setSearch}
            onSelect={setSelected}
            onAdd={addMount}
            onDuplicate={duplicate}
            onDelete={remove}
          />
          {mount ? (
            <MountForm
              mount={mount}
              modeldb={modeldb}
              issues={issues}
              preserved={unknownLines(mount)}
              onChange={mutate => updateMount(mount.name, mutate)}
              onRename={rename}
            />
          ) : (
            <div className="flex-1 flex items-center justify-center text-[11px] text-muted-foreground">
              Pick a mount on the left.
            </div>
          )}
        </div>
      )}
    </div>
  );
}