import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  FileImage,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Pencil,
  Star,
  Trash2,
  Upload,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { useIdeStore } from '../../store/useIdeStore.ts';
import { isBinaryExtension } from '../../vfs/pathGuard.ts';
import type { VfsEntry } from '../../vfs/vfs.ts';

interface TreeNode {
  name: string;
  path: string;
  type: 'file' | 'dir';
  children: TreeNode[];
}

function buildTree(entries: VfsEntry[]): TreeNode[] {
  const root: TreeNode[] = [];
  const dirMap = new Map<string, TreeNode>();

  const ensureDir = (dirPath: string): TreeNode => {
    const existing = dirMap.get(dirPath);
    if (existing) return existing;
    const parts = dirPath.split('/');
    const name = parts[parts.length - 1];
    const node: TreeNode = { name, path: dirPath, type: 'dir', children: [] };
    dirMap.set(dirPath, node);
    if (parts.length === 1) {
      root.push(node);
    } else {
      const parent = ensureDir(parts.slice(0, -1).join('/'));
      parent.children.push(node);
    }
    return node;
  };

  for (const e of entries) {
    if (e.type === 'dir') {
      ensureDir(e.path);
    } else {
      const parts = e.path.split('/');
      const name = parts[parts.length - 1];
      const fileNode: TreeNode = { name, path: e.path, type: 'file', children: [] };
      if (parts.length === 1) {
        root.push(fileNode);
      } else {
        const parent = ensureDir(parts.slice(0, -1).join('/'));
        parent.children.push(fileNode);
      }
    }
  }

  const sortNodes = (nodes: TreeNode[]) => {
    nodes.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const n of nodes) sortNodes(n.children);
  };
  sortNodes(root);
  return root;
}

export function FileTree() {
  const entries = useIdeStore((s) => s.entries);
  const activeProject = useIdeStore((s) => s.activeProject);
  const activeTabPath = useIdeStore((s) => s.activeTabPath);
  const driveFolderUrl = useIdeStore((s) => s.driveFolderUrl);
  const openFile = useIdeStore((s) => s.openFile);
  const createNewFile = useIdeStore((s) => s.createNewFile);
  const createNewFolder = useIdeStore((s) => s.createNewFolder);
  const renameVfsPath = useIdeStore((s) => s.renameVfsPath);
  const deleteVfsPath = useIdeStore((s) => s.deleteVfsPath);
  const setProjectRootFile = useIdeStore((s) => s.setProjectRootFile);
  const uploadAssetFiles = useIdeStore((s) => s.uploadAssetFiles);

  const [expanded, setExpanded] = useState<Record<string, boolean>>({ sections: true, figures: true });
  const [creatingMode, setCreatingMode] = useState<'file' | 'folder' | null>(null);
  const [creatingValue, setCreatingValue] = useState('');
  const [renamingPath, setRenamingPath] = useState<string | null>(null);
  const [renamingValue, setRenamingValue] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const tree = useMemo(() => buildTree(entries), [entries]);
  const isReadOnly = activeProject?.shareRole === 'viewer';
  const canManageProject = !activeProject?.shareRole || activeProject.shareRole === 'owner';

  const submitCreate = async () => {
    const val = creatingValue.trim();
    setCreatingMode(null);
    setCreatingValue('');
    if (!val) return;
    if (creatingMode === 'file') {
      await createNewFile(val, '');
    } else if (creatingMode === 'folder') {
      await createNewFolder(val);
      setExpanded((e) => ({ ...e, [val]: true }));
    }
  };

  const submitRename = async () => {
    const oldPath = renamingPath;
    const nextPath = renamingValue.trim();
    setRenamingPath(null);
    setRenamingValue('');
    if (oldPath && nextPath && oldPath !== nextPath) {
      await renameVfsPath(oldPath, nextPath);
    }
  };

  const renderNode = (node: TreeNode, depth: number) => {
    const isExpanded = expanded[node.path] ?? true;
    const isActive = node.path === activeTabPath;
    const isRootTex = activeProject?.rootFile === node.path;
    const isRenaming = !isReadOnly && renamingPath === node.path;

    return (
      <div key={node.path}>
        <div
          className={`group flex h-7 items-center justify-between pr-1.5 text-xs transition-colors ${
            isActive ? 'bg-[#18181B] text-[#FAFAFA]' : 'text-[#A1A1AA] hover:bg-[#18181B]/60 hover:text-[#FAFAFA]'
          }`}
          style={{ paddingLeft: `${8 + depth * 12}px` }}
        >
          {isRenaming ? (
            <input
              autoFocus
              value={renamingValue}
              onChange={(e) => setRenamingValue(e.target.value)}
              onBlur={() => void submitRename()}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void submitRename();
                if (e.key === 'Escape') setRenamingPath(null);
              }}
              className="h-5 w-full rounded border border-[#3F3F46] bg-[#09090B] px-1.5 font-mono text-xs text-[#FAFAFA] outline-none"
            />
          ) : (
            <>
              <button
                type="button"
                onClick={() => {
                  if (node.type === 'dir') {
                    setExpanded((s) => ({ ...s, [node.path]: !isExpanded }));
                  } else {
                    void openFile(node.path);
                  }
                }}
                className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              >
                {node.type === 'dir' ? (
                  <>
                    {isExpanded ? (
                      <ChevronDown className="h-3 w-3 shrink-0 text-[#71717A]" />
                    ) : (
                      <ChevronRight className="h-3 w-3 shrink-0 text-[#71717A]" />
                    )}
                    {isExpanded ? (
                      <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
                    ) : (
                      <Folder className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
                    )}
                  </>
                ) : isBinaryExtension(node.path) ? (
                  <FileImage className="ml-4 h-3.5 w-3.5 shrink-0 text-[#71717A]" />
                ) : node.path.endsWith('.bib') ? (
                  <FileCode2 className="ml-4 h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
                ) : (
                  <FileText className="ml-4 h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
                )}
                <span className="truncate">{node.name}</span>
                {isRootTex && (
                  <span title="Root TeX file" className="inline-flex shrink-0">
                    <Star className="h-2.5 w-2.5 fill-[#FAFAFA] text-[#FAFAFA]" />
                  </span>
                )}
              </button>

              <div className="hidden items-center gap-0.5 group-hover:flex">
                {canManageProject && node.type === 'file' && node.path.endsWith('.tex') && !isRootTex && (
                  <button
                    type="button"
                    onClick={() => void setProjectRootFile(node.path)}
                    title="Set as root .tex file"
                    className="rounded p-1 text-[#71717A] hover:bg-[#27272A] hover:text-[#FAFAFA]"
                  >
                    <Star className="h-3 w-3" />
                  </button>
                )}
                {!isReadOnly && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setRenamingPath(node.path);
                        setRenamingValue(node.path);
                      }}
                      title="Rename"
                      className="rounded p-1 text-[#71717A] hover:bg-[#27272A] hover:text-[#FAFAFA]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteVfsPath(node.path)}
                      title="Delete"
                      className="rounded p-1 text-[#71717A] hover:bg-[#27272A] hover:text-[#EF4444]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>

        {node.type === 'dir' && isExpanded && node.children.map((child) => renderNode(child, depth + 1))}
      </div>
    );
  };

  return (
    <div
      onDragOver={(e) => {
        if (isReadOnly) return;
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (!isReadOnly && e.dataTransfer.files.length > 0) {
          void uploadAssetFiles(e.dataTransfer.files);
        }
      }}
      className={`flex h-full flex-col bg-[#111113] transition-colors ${isDragging ? 'ring-1 ring-inset ring-[#FAFAFA]' : ''}`}
    >
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-[#27272A] px-3">
        <span className="text-xs font-semibold text-[#FAFAFA]">Explorer</span>
        {!isReadOnly && (
          <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => {
              setCreatingMode('file');
              setCreatingValue('sections/new.tex');
            }}
            title="New File"
            className="rounded p-1 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <FilePlus2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setCreatingMode('folder');
              setCreatingValue('appendix');
            }}
            title="New Folder"
            className="rounded p-1 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <FolderPlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Upload Asset or ZIP"
            className="rounded p-1 text-[#A1A1AA] transition-colors hover:bg-[#18181B] hover:text-[#FAFAFA]"
          >
            <Upload className="h-3.5 w-3.5" />
          </button>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files?.length) {
                void uploadAssetFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          </div>
        )}
      </div>

      {creatingMode && !isReadOnly && (
        <div className="border-b border-[#27272A] bg-[#09090B] p-2">
          <input
            autoFocus
            value={creatingValue}
            onChange={(e) => setCreatingValue(e.target.value)}
            onBlur={() => void submitCreate()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submitCreate();
              if (e.key === 'Escape') setCreatingMode(null);
            }}
            placeholder={creatingMode === 'file' ? 'path/file.tex' : 'folder/name'}
            className="w-full rounded border border-[#3F3F46] bg-[#111113] px-2 py-1 font-mono text-xs text-[#FAFAFA] outline-none"
          />
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-1">
        {tree.map((node) => renderNode(node, 0))}
      </div>

      <div className="border-t border-[#27272A] px-3 py-2 text-[11px] text-[#71717A]">
        {driveFolderUrl ? (
          <a
            href={driveFolderUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-between text-[#A1A1AA] transition-colors hover:text-[#FAFAFA]"
          >
            <span className="truncate">Open Drive Folder</span>
            <ExternalLink className="h-3 w-3 shrink-0" />
          </a>
        ) : (
          <span>{isReadOnly ? 'View-only shared project' : 'Drop images, .tex, or .zip here'}</span>
        )}
      </div>
    </div>
  );
}
