import React, { useState, useRef, useEffect } from 'react';
import {
  FolderPlus,
  Upload,
  Search,
  Download,
  Trash2,
  Eye,
  Camera,
  Image as ImageIcon,
  FileText,
  Sparkles,
  Edit3,
  StopCircle,
  RefreshCw,
} from 'lucide-react';
import { ManagedFile } from '../types/jarvis';
import { fetchApiJson } from '../utils/serverConfig';

export interface SurroundingsRequest {
  id: number;
  prompt: string;
  facing: 'environment' | 'user';
}

interface FilesVisionHubProps {
  files: ManagedFile[];
  cameraAllowed: boolean;
  fileAccessAllowed: boolean;
  surroundingsRequest?: SurroundingsRequest | null;
  onSurroundingsResult?: (result: { ok: boolean; text: string }) => void;
  onUpdateFiles: (next: ManagedFile[]) => void;
  onLogActivity: (action: string, detail: string, outcome: 'success' | 'error' | 'info') => void;
  onRecordUsage: (promptTokens: number, outputTokens: number) => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const FilesVisionHub: React.FC<FilesVisionHubProps> = ({
  files,
  cameraAllowed,
  fileAccessAllowed,
  surroundingsRequest,
  onSurroundingsResult,
  onUpdateFiles,
  onLogActivity,
  onRecordUsage,
}) => {
  const [activeTab, setActiveTab] = useState<'files' | 'vision'>('files');
  const [folders, setFolders] = useState<string[]>(['General', 'Images', 'Documents', 'Code']);
  const [activeFolder, setActiveFolder] = useState<string>('All');
  const [newFolderName, setNewFolderName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewFile, setPreviewFile] = useState<ManagedFile | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  // Vision Lab state
  const [visionImageUrl, setVisionImageUrl] = useState<string | null>(null);
  const [visionMime, setVisionMime] = useState<string>('image/png');
  const [visionPrompt, setVisionPrompt] = useState(
    'Analyze this image in detail, extract all visible text (OCR), and highlight any errors or key items.'
  );
  const [visionResult, setVisionResult] = useState<string | null>(null);
  const [visionError, setVisionError] = useState<string | null>(null);
  const [visionLoading, setVisionLoading] = useState(false);

  // Camera capture state (activated on user click or explicit surroundings request)
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraFacing, setCameraFacing] = useState<'environment' | 'user'>('environment');
  const [surroundingsStatus, setSurroundingsStatus] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const handledSurroundingsIdRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files;
    if (!picked || picked.length === 0) return;

    const targetFolder = activeFolder === 'All' ? 'General' : activeFolder;
    const added: ManagedFile[] = [];

    for (let i = 0; i < picked.length; i++) {
      const f = picked[i];
      setUploadStatus(`Reading ${f.name} (${i + 1}/${picked.length})...`);
      const isText =
        f.type.startsWith('text/') ||
        /\.(html|css|js|ts|tsx|kt|java|py|json|xml|md|gradle|txt)$/i.test(f.name);
      const isMedia =
        f.type.startsWith('image/') || f.type.startsWith('audio/') || f.type.startsWith('video/');

      let dataUrl: string | undefined;
      let textContent: string | undefined;

      if (isText && f.size <= 512 * 1024) {
        textContent = await f.text();
      } else if (isMedia && f.size <= 4 * 1024 * 1024) {
        dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result ?? ''));
          reader.readAsDataURL(f);
        });
      }

      added.push({
        id: `file-${Date.now()}-${i}`,
        name: f.name,
        folder: targetFolder,
        mimeType: f.type || 'application/octet-stream',
        size: f.size,
        source: 'device',
        createdAt: new Date().toISOString(),
        dataUrl,
        textContent,
      });
    }

    onUpdateFiles([...added, ...files]);
    setUploadStatus(`Added ${added.length} file${added.length === 1 ? '' : 's'} to ${targetFolder}.`);
    onLogActivity('Files Imported', `${added.map((a) => a.name).join(', ')}`, 'success');
    e.target.value = '';
  };

  const handleCreateFolder = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || folders.includes(trimmed)) return;
    setFolders((prev) => [...prev, trimmed]);
    setActiveFolder(trimmed);
    setNewFolderName('');
    onLogActivity('Folder Created', `Created folder "${trimmed}"`, 'info');
  };

  const handleDownload = (file: ManagedFile) => {
    const a = document.createElement('a');
    if (file.dataUrl) {
      a.href = file.dataUrl;
    } else {
      const blob = new Blob([file.textContent ?? `Metadata record for ${file.name}`], {
        type: file.mimeType || 'text/plain',
      });
      a.href = URL.createObjectURL(blob);
    }
    a.download = file.name;
    a.click();
    onLogActivity('File Downloaded', file.name, 'success');
  };

  const handleDeleteSelected = () => {
    if (selectedIds.size === 0) return;
    const remaining = files.filter((f) => !selectedIds.has(f.id));
    onUpdateFiles(remaining);
    if (previewFile && selectedIds.has(previewFile.id)) setPreviewFile(null);
    onLogActivity('Files Deleted', `Removed ${selectedIds.size} selected file(s)`, 'info');
    setSelectedIds(new Set());
  };

  const handleConfirmRename = (id: string) => {
    const cleaned = renameDraft.trim();
    if (!cleaned) {
      setRenamingId(null);
      return;
    }
    onUpdateFiles(files.map((f) => (f.id === id ? { ...f, name: cleaned } : f)));
    if (previewFile?.id === id) setPreviewFile({ ...previewFile, name: cleaned });
    setRenamingId(null);
    onLogActivity('File Renamed', `Renamed to ${cleaned}`, 'success');
  };

  const filteredFiles = files.filter((f) => {
    if (activeFolder !== 'All' && f.folder !== activeFolder) return false;
    if (searchQuery.trim() && !f.name.toLowerCase().includes(searchQuery.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  // Vision Lab handlers
  const handleVisionFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setVisionMime(file.type || 'image/png');
    const reader = new FileReader();
    reader.onload = () => {
      setVisionImageUrl(String(reader.result ?? ''));
      setVisionResult(null);
      setVisionError(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCameraActive(false);
  };

  const startCamera = async (
    facingOverride?: 'environment' | 'user'
  ): Promise<{ ok: boolean; error?: string }> => {
    if (!cameraAllowed) {
      const msg = 'Camera access is currently disabled in Settings & Security.';
      setVisionError(msg);
      return { ok: false, error: msg };
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      const msg = 'Camera API is unavailable on this device or browser context.';
      setVisionError(msg);
      return { ok: false, error: msg };
    }

    const desiredFacing = facingOverride ?? cameraFacing;
    stopCamera();

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: desiredFacing } },
          audio: false,
        });
      } catch {
        // Graceful fallback for laptops or devices without a rear camera selector
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      }
      streamRef.current = stream;
      setCameraFacing(desiredFacing);
      setCameraActive(true);
      setVisionError(null);

      await new Promise<void>((resolve) => {
        setTimeout(() => {
          if (videoRef.current) {
            videoRef.current.srcObject = stream;
            void videoRef.current.play().catch(() => {});
          }
          resolve();
        }, 120);
      });
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Camera permission denied or camera unavailable.';
      setVisionError(msg);
      return { ok: false, error: msg };
    }
  };

  const runVisionAnalysis = async (override?: {
    imageUrl?: string;
    mimeType?: string;
    prompt?: string;
  }): Promise<{ ok: boolean; text: string }> => {
    const targetImage = override?.imageUrl ?? visionImageUrl;
    const targetMime = override?.mimeType ?? visionMime;
    const targetPrompt = override?.prompt ?? visionPrompt;

    if (!targetImage) {
      const msg = 'Select an image, screenshot, or camera frame first.';
      setVisionError(msg);
      return { ok: false, text: msg };
    }
    setVisionLoading(true);
    setVisionError(null);
    setVisionResult(null);

    try {
      const base64 = targetImage.split(',')[1] ?? '';
      const res = await fetchApiJson<{
        analysis?: string;
        error?: string;
        usage?: { promptTokens?: number; outputTokens?: number };
      }>('/api/vision/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType: targetMime,
          prompt: targetPrompt,
        }),
        timeoutMs: 30000,
      });
      if (!res.ok || !res.data?.analysis) {
        const errMsg =
          res.error ??
          'Vision analysis server is offline. Connect a Server URL in Settings to describe live camera surroundings.';
        setVisionError(errMsg);
        onLogActivity('Vision Analysis Error', errMsg, 'error');
        return { ok: false, text: errMsg };
      } else {
        setVisionResult(res.data.analysis);
        if (res.data.usage) {
          onRecordUsage(res.data.usage.promptTokens ?? 0, res.data.usage.outputTokens ?? 0);
        }
        onLogActivity('Vision Analysis Complete', targetPrompt.slice(0, 80), 'success');
        return { ok: true, text: res.data.analysis };
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Network error during Vision analysis.';
      setVisionError(errMsg);
      return { ok: false, text: errMsg };
    } finally {
      setVisionLoading(false);
    }
  };

  const captureCameraFrame = (autoAnalyzePrompt?: string): string | null => {
    if (!videoRef.current) return null;
    const canvas = document.createElement('canvas');
    canvas.width = videoRef.current.videoWidth || 640;
    canvas.height = videoRef.current.videoHeight || 480;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(videoRef.current, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
    setVisionImageUrl(dataUrl);
    setVisionMime('image/jpeg');
    stopCamera();
    onLogActivity('Camera Frame Captured', `${canvas.width}x${canvas.height} JPEG`, 'success');
    if (autoAnalyzePrompt) {
      void runVisionAnalysis({ imageUrl: dataUrl, mimeType: 'image/jpeg', prompt: autoAnalyzePrompt });
    }
    return dataUrl;
  };

  // Voice/text-triggered surroundings capture flow ("Look around", "View my surroundings", "What do you see?")
  useEffect(() => {
    if (!surroundingsRequest || surroundingsRequest.id === handledSurroundingsIdRef.current) {
      return;
    }
    handledSurroundingsIdRef.current = surroundingsRequest.id;
    let cancelled = false;

    const executeSurroundingsScan = async () => {
      setActiveTab('vision');
      setVisionPrompt(surroundingsRequest.prompt);
      setSurroundingsStatus('Opening mobile camera to view your surroundings...');

      const cam = await startCamera(surroundingsRequest.facing);
      if (cancelled) return;
      if (!cam.ok) {
        setSurroundingsStatus(null);
        onLogActivity('Surroundings Camera Unavailable', cam.error ?? 'Camera unavailable', 'error');
        onSurroundingsResult?.({
          ok: false,
          text: `Unable to open the camera to view your surroundings: ${cam.error ?? 'permission denied or no camera detected.'}`,
        });
        return;
      }

      setSurroundingsStatus('Camera active — focusing and capturing surroundings...');
      // Wait briefly for camera auto-exposure & video frames to stabilize
      await new Promise((resolve) => setTimeout(resolve, 900));
      if (cancelled) return;

      const dataUrl = captureCameraFrame();
      if (!dataUrl) {
        setSurroundingsStatus(null);
        const msg = 'Camera opened, but no video frame could be captured.';
        setVisionError(msg);
        onSurroundingsResult?.({ ok: false, text: msg });
        return;
      }

      setSurroundingsStatus('Analyzing your surroundings with J.A.R.V.I.S. Vision...');
      const analysis = await runVisionAnalysis({
        imageUrl: dataUrl,
        mimeType: 'image/jpeg',
        prompt: surroundingsRequest.prompt,
      });
      if (cancelled) return;
      setSurroundingsStatus(null);
      onSurroundingsResult?.(analysis);
    };

    void executeSurroundingsScan();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surroundingsRequest]);

  return (
    <div className="space-y-6">
      {/* Header & Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#080E1E] p-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Universal File Manager & Optical Vision Lab
          </h2>
          <p className="text-xs text-slate-400">
            Operates strictly on user-selected files via the system file picker. Cloud sync awaits provider OAuth in Marketplace.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Files and Vision view"
          className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#050811] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'files'}
            onClick={() => setActiveTab('files')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'files'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            <span>File Manager ({files.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'vision'}
            onClick={() => setActiveTab('vision')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'vision'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            <span>AI Vision & OCR</span>
          </button>
        </div>
      </div>

      {activeTab === 'files' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Folders Sidebar */}
          <aside className="lg:col-span-3 rounded-xl border border-slate-800 bg-[#080E1E] p-4 space-y-4">
            <h3 className="font-display text-sm font-semibold text-slate-200">Folders</h3>
            <div className="space-y-1">
              {['All', ...folders].map((folder) => {
                const count =
                  folder === 'All'
                    ? files.length
                    : files.filter((f) => f.folder === folder).length;
                return (
                  <button
                    key={folder}
                    type="button"
                    onClick={() => setActiveFolder(folder)}
                    className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      activeFolder === folder
                        ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                        : 'text-slate-300 hover:bg-slate-900'
                    }`}
                  >
                    <span className="truncate">{folder}</span>
                    <span className="font-mono tabular-nums text-slate-400">{count}</span>
                  </button>
                );
              })}
            </div>

            <form onSubmit={handleCreateFolder} className="pt-2 border-t border-slate-800 space-y-2">
              <label htmlFor="new-folder-input" className="text-xs text-slate-400 block">
                New Folder
              </label>
              <div className="flex gap-1.5">
                <input
                  id="new-folder-input"
                  type="text"
                  value={newFolderName}
                  onChange={(e) => setNewFolderName(e.target.value)}
                  placeholder="Folder name"
                  className="min-w-0 flex-1 rounded-md border border-slate-700 bg-[#050811] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Create folder"
                  className="rounded-md bg-slate-800 p-1.5 text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  <FolderPlus className="h-4 w-4" />
                </button>
              </div>
            </form>
          </aside>

          {/* Main File Table & Preview */}
          <section className="lg:col-span-9 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-[#080E1E] p-4">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <label htmlFor="file-search-input" className="sr-only">
                  Search files
                </label>
                <input
                  id="file-search-input"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search selected files..."
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] pl-9 pr-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div className="flex items-center gap-2">
                {selectedIds.size > 0 && (
                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/25 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete ({selectedIds.size})</span>
                  </button>
                )}

                <label
                  className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    fileAccessAllowed
                      ? 'bg-sky-500 text-slate-950 hover:bg-sky-400 cursor-pointer'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Select Files</span>
                  <input
                    type="file"
                    multiple
                    disabled={!fileAccessAllowed}
                    onChange={handleFilePick}
                    className="sr-only"
                    accept="image/*,video/*,audio/*,.pdf,.doc,.docx,.zip,.html,.css,.js,.ts,.tsx,.kt,.java,.py,.json,.xml,.txt,.md"
                  />
                </label>
              </div>
            </div>

            {uploadStatus && (
              <p className="text-xs font-mono text-sky-300 px-1">{uploadStatus}</p>
            )}

            {filteredFiles.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-10 text-center">
                <p className="text-sm font-medium text-slate-200">
                  No files in {activeFolder === 'All' ? 'your vault yet' : `folder "${activeFolder}"`}.
                </p>
                <p className="mt-1 text-xs text-slate-400">
                  Click &ldquo;Select Files&rdquo; to inspect, preview, organize, rename, or send images to Vision OCR.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-[#080E1E] overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-800 bg-[#060B18] text-slate-400">
                      <tr>
                        <th className="py-2.5 pl-4 w-8">
                          <span className="sr-only">Select</span>
                        </th>
                        <th className="py-2.5 px-3 font-medium">Filename</th>
                        <th className="py-2.5 px-3 font-medium">Folder</th>
                        <th className="py-2.5 px-3 font-medium text-right">Size</th>
                        <th className="py-2.5 pr-4 pl-3 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70">
                      {filteredFiles.map((file) => {
                        const checked = selectedIds.has(file.id);
                        return (
                          <tr key={file.id} className="hover:bg-slate-900/50">
                            <td className="py-2.5 pl-4">
                              <input
                                type="checkbox"
                                aria-label={`Select ${file.name}`}
                                checked={checked}
                                onChange={() => {
                                  const next = new Set(selectedIds);
                                  if (checked) next.delete(file.id);
                                  else next.add(file.id);
                                  setSelectedIds(next);
                                }}
                                className="accent-sky-400 cursor-pointer"
                              />
                            </td>
                            <td className="py-2.5 px-3 font-medium text-slate-200">
                              {renamingId === file.id ? (
                                <div className="flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={renameDraft}
                                    onChange={(e) => setRenameDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') handleConfirmRename(file.id);
                                      if (e.key === 'Escape') setRenamingId(null);
                                    }}
                                    className="rounded border border-sky-400 bg-[#050811] px-2 py-0.5 text-xs text-slate-100"
                                    autoFocus
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleConfirmRename(file.id)}
                                    className="text-sky-400 hover:underline cursor-pointer"
                                  >
                                    Save
                                  </button>
                                </div>
                              ) : (
                                <span>{file.name}</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-slate-400">{file.folder}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-400">
                              {formatBytes(file.size)}
                            </td>
                            <td className="py-2.5 pr-4 pl-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                <button
                                  type="button"
                                  aria-label={`Preview ${file.name}`}
                                  onClick={() => setPreviewFile(file)}
                                  className="text-slate-300 hover:text-sky-300 cursor-pointer"
                                >
                                  <Eye className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Rename ${file.name}`}
                                  onClick={() => {
                                    setRenamingId(file.id);
                                    setRenameDraft(file.name);
                                  }}
                                  className="text-slate-300 hover:text-sky-300 cursor-pointer"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Download ${file.name}`}
                                  onClick={() => handleDownload(file)}
                                  className="text-slate-300 hover:text-sky-300 cursor-pointer"
                                >
                                  <Download className="h-3.5 w-3.5" />
                                </button>
                                {file.dataUrl && file.mimeType.startsWith('image/') && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setVisionImageUrl(file.dataUrl!);
                                      setVisionMime(file.mimeType);
                                      setActiveTab('vision');
                                    }}
                                    className="text-sky-400 hover:text-sky-300 font-medium cursor-pointer"
                                  >
                                    Analyze
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {previewFile && (
              <div className="rounded-xl border border-slate-700 bg-[#080E1E] p-4 space-y-3">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <div className="text-xs font-medium text-slate-200">
                    Preview: {previewFile.name} ·{' '}
                    <span className="font-mono text-slate-400">{previewFile.mimeType}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPreviewFile(null)}
                    className="text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    Close Preview
                  </button>
                </div>
                {previewFile.dataUrl && previewFile.mimeType.startsWith('image/') ? (
                  <img
                    src={previewFile.dataUrl}
                    alt={previewFile.name}
                    className="max-h-72 rounded-lg border border-slate-800 object-contain"
                  />
                ) : previewFile.dataUrl && previewFile.mimeType.startsWith('audio/') ? (
                  <audio controls src={previewFile.dataUrl} className="w-full" />
                ) : previewFile.dataUrl && previewFile.mimeType.startsWith('video/') ? (
                  <video controls src={previewFile.dataUrl} className="max-h-72 rounded-lg" />
                ) : previewFile.textContent !== undefined ? (
                  <pre className="max-h-64 overflow-auto rounded-lg bg-[#050811] p-3 text-xs font-mono text-slate-300">
                    {previewFile.textContent}
                  </pre>
                ) : (
                  <p className="text-xs text-slate-400">
                    Binary file stored ({formatBytes(previewFile.size)}). Use Download to open externally.
                  </p>
                )}
              </div>
            )}
          </section>
        </div>
      ) : (
        /* AI Vision & Camera Lab */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <section className="lg:col-span-6 rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-slate-100">
                Optical Input & Screenshot Capture
              </h3>
              <div className="flex items-center gap-2">
                <label className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-400 cursor-pointer whitespace-nowrap">
                  <ImageIcon className="h-3.5 w-3.5" />
                  <span>Load Image</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    onChange={handleVisionFileChange}
                    className="sr-only"
                  />
                </label>

                {!cameraActive ? (
                  <button
                    type="button"
                    onClick={() => void startCamera('environment')}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-400 cursor-pointer whitespace-nowrap"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>Open Camera</span>
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        void startCamera(cameraFacing === 'environment' ? 'user' : 'environment')
                      }
                      className="flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-400 cursor-pointer whitespace-nowrap"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>{cameraFacing === 'environment' ? 'Rear Cam' : 'Front Cam'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={stopCamera}
                      className="flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/15 px-3 py-1.5 text-xs font-medium text-rose-200 cursor-pointer whitespace-nowrap"
                    >
                      <StopCircle className="h-3.5 w-3.5" />
                      <span>Close</span>
                    </button>
                  </>
                )}
              </div>
            </div>

            {surroundingsStatus && (
              <div className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
                {surroundingsStatus}
              </div>
            )}

            {cameraActive ? (
              <div className="space-y-3">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full max-h-72 rounded-lg border border-sky-500/30 bg-black object-cover"
                />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => captureCameraFrame()}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 py-2 text-xs font-semibold text-slate-100 hover:border-sky-400 cursor-pointer"
                  >
                    Capture Snapshot
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const prompt =
                        'Describe the user surroundings clearly: objects, people, environment, text signs, and anything notable.';
                      setVisionPrompt(prompt);
                      captureCameraFrame(prompt);
                    }}
                    className="w-full rounded-lg bg-sky-500 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
                  >
                    Capture & Describe Surroundings
                  </button>
                </div>
              </div>
            ) : visionImageUrl ? (
              <img
                src={visionImageUrl}
                alt="Selected visual frame for J.A.R.V.I.S. Vision"
                className="w-full max-h-72 rounded-lg border border-slate-800 bg-[#050811] object-contain"
              />
            ) : (
              <div className="flex h-56 flex-col items-center justify-center rounded-lg border border-dashed border-slate-700 bg-[#050811] text-center p-6">
                <Eye className="h-7 w-7 text-slate-500 mb-2" />
                <p className="text-sm text-slate-300">No visual frame loaded</p>
                <p className="mt-1 text-xs text-slate-500">
                  Say &ldquo;Look around&rdquo; or tap Open Camera to view your surroundings, or load an image.
                </p>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex flex-wrap gap-2">
                {[
                  'Describe my surroundings, objects, and environment clearly',
                  'Extract all text (OCR) accurately',
                  'Diagnose any error shown in this screenshot',
                  'Identify objects, layout, and key details',
                ].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setVisionPrompt(preset)}
                    className="rounded border border-slate-800 bg-[#060B18] px-2.5 py-1 text-xs text-slate-300 hover:border-sky-500/40 cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <label htmlFor="vision-prompt" className="sr-only">
                Vision analysis instruction
              </label>
              <textarea
                id="vision-prompt"
                rows={2}
                value={visionPrompt}
                onChange={(e) => setVisionPrompt(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-[#050811] p-3 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void runVisionAnalysis()}
                disabled={visionLoading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 py-2.5 text-sm font-semibold text-slate-950 hover:bg-sky-400 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                <span>{visionLoading ? 'Analyzing Visual Frame...' : 'Analyze with J.A.R.V.I.S. Vision'}</span>
              </button>
            </div>
          </section>

          <section className="lg:col-span-6 rounded-xl border border-slate-800 bg-[#080E1E] p-5 flex flex-col">
            <h3 className="font-display text-base font-semibold text-slate-100 border-b border-slate-800 pb-3">
              Optical Analysis & Extracted Text
            </h3>
            <div className="flex-1 pt-4">
              {visionError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3.5 text-xs text-rose-200">
                  {visionError}
                </div>
              )}
              {visionResult ? (
                <div className="rounded-lg border border-slate-800 bg-[#060B18] p-4 text-sm leading-relaxed text-slate-200 whitespace-pre-wrap">
                  {visionResult}
                </div>
              ) : !visionError ? (
                <p className="text-xs text-slate-400 leading-relaxed">
                  Load an image or capture a camera frame, then run J.A.R.V.I.S. Vision to inspect documents, extract OCR text, or debug error screenshots.
                </p>
              ) : null}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
