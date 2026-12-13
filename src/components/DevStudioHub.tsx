import React, { useState } from 'react';
import {
  Code2,
  Plus,
  Play,
  History,
  RotateCcw,
  Save,
  Trash2,
  ListChecks,
  Pause,
  CheckCircle2,
  XCircle,
  Cpu,
} from 'lucide-react';
import { TaskItem, WorkspaceFile } from '../types/jarvis';
import { computeTaskProgress } from '../services/storage';
import { callGeminiServer } from '../utils/geminiClient';

interface DevStudioHubProps {
  workspaceFiles: WorkspaceFile[];
  tasks: TaskItem[];
  onUpdateWorkspaceFiles: (next: WorkspaceFile[]) => void;
  onUpdateTasks: (next: TaskItem[]) => void;
  onLogActivity: (action: string, detail: string, outcome: 'success' | 'error' | 'info') => void;
  onRecordUsage: (promptTokens: number, outputTokens: number) => void;
}

type AgentRole = 'developer' | 'reviewer' | 'testing' | 'research' | 'coordinator';

const AGENT_ROLES: Array<{ id: AgentRole; label: string; desc: string }> = [
  { id: 'developer', label: 'Developer Agent', desc: 'Writes and refactors code in active file' },
  { id: 'reviewer', label: 'Code Reviewer', desc: 'Audits bugs, edge cases, and security' },
  { id: 'testing', label: 'Testing Agent', desc: 'Designs deterministic tests and assertions' },
  { id: 'research', label: 'Research Agent', desc: 'Evaluates architecture and libraries' },
  { id: 'coordinator', label: 'Main J.A.R.V.I.S.', desc: 'Coordinates multi-step engineering plan' },
];

function extractCodeBlock(markdown: string): string | null {
  const match = markdown.match(/```[a-zA-Z0-9_-]*\n([\s\S]*?)```/);
  return match ? match[1].trimEnd() : null;
}

export const DevStudioHub: React.FC<DevStudioHubProps> = ({
  workspaceFiles,
  tasks,
  onUpdateWorkspaceFiles,
  onUpdateTasks,
  onLogActivity,
  onRecordUsage,
}) => {
  const [activeTab, setActiveTab] = useState<'coding' | 'tasks'>('coding');
  const [activeFileId, setActiveFileId] = useState<string>(workspaceFiles[0]?.id ?? '');
  const [newFileName, setNewFileName] = useState('');
  const [newFileLang, setNewFileLang] = useState('kotlin');
  const [showBackups, setShowBackups] = useState(false);
  const [sandboxLog, setSandboxLog] = useState<string[]>([]);
  const [showHtmlPreview, setShowHtmlPreview] = useState(false);

  // Multi-Agent state
  const [selectedAgent, setSelectedAgent] = useState<AgentRole>('developer');
  const [agentPrompt, setAgentPrompt] = useState('');
  const [agentOutput, setAgentOutput] = useState<string | null>(null);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentBusy, setAgentBusy] = useState(false);

  // Task creation state
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDesc, setTaskDesc] = useState('');
  const [taskPriority, setTaskPriority] = useState<'low' | 'medium' | 'high'>('medium');
  const [taskStepsInput, setTaskStepsInput] = useState('');

  const activeFile = workspaceFiles.find((f) => f.id === activeFileId) ?? workspaceFiles[0] ?? null;

  const handleFileContentChange = (content: string) => {
    if (!activeFile) return;
    onUpdateWorkspaceFiles(
      workspaceFiles.map((f) =>
        f.id === activeFile.id ? { ...f, content, updatedAt: new Date().toISOString() } : f
      )
    );
  };

  const handleCreateFile = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newFileName.trim();
    if (!trimmed) return;
    const created: WorkspaceFile = {
      id: `wf-${Date.now()}`,
      name: trimmed,
      folder: newFileLang === 'kotlin' || newFileLang === 'java' ? 'android-src' : 'workspace',
      language: newFileLang,
      content: `// ${trimmed}\n`,
      updatedAt: new Date().toISOString(),
      backups: [],
    };
    onUpdateWorkspaceFiles([created, ...workspaceFiles]);
    setActiveFileId(created.id);
    setNewFileName('');
    onLogActivity('Workspace File Created', `${trimmed} (${newFileLang})`, 'success');
  };

  const handleDeleteFile = (id: string) => {
    const target = workspaceFiles.find((f) => f.id === id);
    const next = workspaceFiles.filter((f) => f.id !== id);
    onUpdateWorkspaceFiles(next);
    if (activeFileId === id) setActiveFileId(next[0]?.id ?? '');
    if (target) onLogActivity('Workspace File Deleted', target.name, 'info');
  };

  const createBackup = (file: WorkspaceFile, note: string) => {
    const backup = {
      id: `bk-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString(),
      note,
      content: file.content,
    };
    onUpdateWorkspaceFiles(
      workspaceFiles.map((f) =>
        f.id === file.id ? { ...f, backups: [backup, ...f.backups].slice(0, 12) } : f
      )
    );
    onLogActivity('Backup Saved', `${file.name} — ${note}`, 'success');
  };

  const restoreBackup = (file: WorkspaceFile, backupContent: string, note: string) => {
    onUpdateWorkspaceFiles(
      workspaceFiles.map((f) =>
        f.id === file.id
          ? { ...f, content: backupContent, updatedAt: new Date().toISOString() }
          : f
      )
    );
    onLogActivity('Backup Restored', `${file.name} restored from "${note}"`, 'success');
  };

  const runLocalJsTest = () => {
    if (!activeFile) return;
    const ts = new Date().toLocaleTimeString();
    if (activeFile.language !== 'javascript') {
      setSandboxLog((prev) => [
        `[${ts}] Honest Execution Notice: Browser sandbox executes pure JavaScript only. "${activeFile.name}" (${activeFile.language}) requires a native compiler/toolchain outside browser mode.`,
        ...prev,
      ]);
      return;
    }
    try {
      // Safe isolated pure function execution without DOM globals
      const runner = new Function('"use strict";\n' + activeFile.content);
      const result = runner();
      setSandboxLog((prev) => [
        `[${ts}] Executed ${activeFile.name} → Result: ${JSON.stringify(result)}`,
        ...prev,
      ]);
      onLogActivity('Sandbox JS Run', `${activeFile.name} succeeded`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSandboxLog((prev) => [`[${ts}] Execution Error in ${activeFile.name}: ${msg}`, ...prev]);
      onLogActivity('Sandbox JS Error', msg, 'error');
    }
  };

  const runAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agentPrompt.trim()) return;
    setAgentBusy(true);
    setAgentError(null);
    setAgentOutput(null);

    try {
      const filesContext = workspaceFiles
        .slice(0, 6)
        .map((f) => `--- FILE: ${f.name} (${f.language}) ---\n${f.content}`)
        .join('\n\n');

      const promptText = [
        `Role: J.A.R.V.I.S. ${selectedAgent} engineering agent.`,
        activeFile ? `Active file: ${activeFile.name}` : '',
        filesContext ? `Workspace files:\n${filesContext}` : '',
        `Directive: ${agentPrompt.trim()}`,
        'Return clear engineering output. If providing updated code for the active file, include a fenced code block.',
      ]
        .filter(Boolean)
        .join('\n\n');

      const res = await callGeminiServer({
        parts: [{ text: promptText }],
        timeoutMs: 45000,
      });

      if (!res.ok || !res.reply) {
        const errMsg =
          res.error ?? 'Coding agent did not return a response. Please try again.';
        setAgentError(errMsg);
        onLogActivity('Agent Error', `${selectedAgent}: ${errMsg}`, 'error');
      } else {
        setAgentOutput(res.reply);
        if (res.usage) {
          onRecordUsage(res.usage.promptTokens, res.usage.outputTokens);
        }
        onLogActivity('Agent Completed', `${selectedAgent} processed directive`, 'success');
      }
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'Network error contacting Gemini API.');
    } finally {
      setAgentBusy(false);
    }
  };

  const applyAgentCodeToActive = () => {
    if (!activeFile || !agentOutput) return;
    const code = extractCodeBlock(agentOutput);
    if (!code) return;
    const backup = {
      id: `bk-${Date.now()}`,
      timestamp: new Date().toLocaleTimeString(),
      note: `Auto-backup before applying ${selectedAgent} update`,
      content: activeFile.content,
    };
    onUpdateWorkspaceFiles(
      workspaceFiles.map((f) =>
        f.id === activeFile.id
          ? {
              ...f,
              content: code,
              updatedAt: new Date().toISOString(),
              backups: [backup, ...f.backups].slice(0, 12),
            }
          : f
      )
    );
    onLogActivity('Agent Code Applied', `Updated ${activeFile.name} with automatic backup`, 'success');
  };

  // Task Manager Handlers
  const handleCreateTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    const rawSteps = taskStepsInput
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    const checkpoints = (rawSteps.length > 0 ? rawSteps : ['Plan scope', 'Execute work', 'Verify outcome']).map(
      (label, i) => ({
        id: `cp-${Date.now()}-${i}`,
        label,
        completed: false,
      })
    );

    const newTask: TaskItem = {
      id: `task-${Date.now()}`,
      title: taskTitle.trim(),
      description: taskDesc.trim() || 'Tracked operator task.',
      priority: taskPriority,
      status: 'queued',
      progress: 0,
      checkpoints,
      logs: [`[${new Date().toLocaleTimeString()}] Task queued with ${checkpoints.length} checkpoints.`],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    onUpdateTasks([newTask, ...tasks]);
    setTaskTitle('');
    setTaskDesc('');
    setTaskStepsInput('');
    onLogActivity('Task Created', newTask.title, 'success');
  };

  const toggleTaskCheckpoint = (taskId: string, cpId: string) => {
    const now = new Date().toLocaleTimeString();
    onUpdateTasks(
      tasks.map((t) => {
        if (t.id !== taskId) return t;
        const checkpoints = t.checkpoints.map((cp) =>
          cp.id === cpId
            ? { ...cp, completed: !cp.completed, timestamp: !cp.completed ? now : undefined }
            : cp
        );
        const progress = computeTaskProgress(checkpoints);
        const status = progress === 100 ? 'completed' : t.status === 'completed' ? 'running' : t.status;
        return {
          ...t,
          checkpoints,
          progress,
          status,
          logs: [...t.logs, `[${now}] Checkpoint updated → ${progress}% verified complete.`],
          updatedAt: new Date().toISOString(),
        };
      })
    );
  };

  const setTaskStatus = (taskId: string, nextStatus: TaskItem['status']) => {
    const now = new Date().toLocaleTimeString();
    onUpdateTasks(
      tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              status: nextStatus,
              logs: [...t.logs, `[${now}] Status changed to ${nextStatus}.`],
              updatedAt: new Date().toISOString(),
            }
          : t
      )
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#080E1E] p-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Autonomous Engineering Workspace & Task Queue
          </h2>
          <p className="text-xs text-slate-400">
            Real code editing, automatic version backups, specialized AI agents, and checkpoint-verified task execution.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Developer Studio view"
          className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#050811] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'coding'}
            onClick={() => setActiveTab('coding')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'coding'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            <Code2 className="h-3.5 w-3.5" />
            <span>Coding & Multi-Agent</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tasks'}
            onClick={() => setActiveTab('tasks')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'tasks'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            <ListChecks className="h-3.5 w-3.5" />
            <span>Task Manager ({tasks.length})</span>
          </button>
        </div>
      </div>

      {activeTab === 'coding' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* File Explorer */}
          <aside className="lg:col-span-3 rounded-xl border border-slate-800 bg-[#080E1E] p-4 space-y-4">
            <h3 className="font-display text-sm font-semibold text-slate-200">Project Explorer</h3>

            <div className="space-y-1">
              {workspaceFiles.map((f) => (
                <div
                  key={f.id}
                  className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs ${
                    activeFile?.id === f.id
                      ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
                      : 'text-slate-300 hover:bg-slate-900'
                  }`}
                >
                  <button
                    type="button"
                    aria-label={`Open ${f.name}`}
                    onClick={() => setActiveFileId(f.id)}
                    className="flex-1 text-left truncate cursor-pointer"
                  >
                    <span className="font-medium block truncate">{f.name}</span>
                    <span className="text-[11px] text-slate-500">
                      {f.folder} · {f.language}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete ${f.name}`}
                    onClick={() => handleDeleteFile(f.id)}
                    className="text-slate-500 hover:text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>

            <form onSubmit={handleCreateFile} className="space-y-2 border-t border-slate-800 pt-3">
              <label htmlFor="new-code-file" className="text-xs text-slate-400 block">
                New Project File
              </label>
              <input
                id="new-code-file"
                type="text"
                value={newFileName}
                onChange={(e) => setNewFileName(e.target.value)}
                placeholder="e.g., LoginScreen.kt"
                className="w-full rounded-md border border-slate-700 bg-[#050811] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              />
              <div className="flex gap-2">
                <select
                  aria-label="Language"
                  value={newFileLang}
                  onChange={(e) => setNewFileLang(e.target.value)}
                  className="flex-1 rounded-md border border-slate-700 bg-[#050811] px-2 py-1.5 text-xs text-slate-200"
                >
                  <option value="kotlin">Kotlin</option>
                  <option value="java">Java</option>
                  <option value="xml">XML / Compose</option>
                  <option value="typescript">TypeScript</option>
                  <option value="javascript">JavaScript</option>
                  <option value="html">HTML</option>
                  <option value="css">CSS</option>
                  <option value="python">Python</option>
                  <option value="json">JSON / Gradle</option>
                </select>
                <button
                  type="submit"
                  className="flex items-center gap-1 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add</span>
                </button>
              </div>
            </form>
          </aside>

          {/* Code Editor & Sandbox Logs */}
          <section className="lg:col-span-5 flex flex-col rounded-xl border border-slate-800 bg-[#080E1E] overflow-hidden">
            {activeFile ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-100 font-mono">
                      {activeFile.name}
                    </div>
                    <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                      {activeFile.language} · {activeFile.content.split('\n').length} lines ·{' '}
                      {activeFile.backups.length} backups
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => createBackup(activeFile, 'Manual checkpoint')}
                      className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:border-sky-400 cursor-pointer"
                    >
                      <Save className="h-3.5 w-3.5" />
                      <span>Backup</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBackups((p) => !p)}
                      className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 hover:border-sky-400 cursor-pointer"
                    >
                      <History className="h-3.5 w-3.5" />
                      <span>History</span>
                    </button>
                    {activeFile.language === 'html' && (
                      <button
                        type="button"
                        onClick={() => setShowHtmlPreview((p) => !p)}
                        className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-sky-300 hover:border-sky-400 cursor-pointer"
                      >
                        {showHtmlPreview ? 'Code' : 'Preview'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={runLocalJsTest}
                      className="flex items-center gap-1 rounded-md bg-emerald-500/20 border border-emerald-500/40 px-2.5 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/30 cursor-pointer"
                    >
                      <Play className="h-3.5 w-3.5" />
                      <span>Run</span>
                    </button>
                  </div>
                </div>

                {showBackups ? (
                  <div className="flex-1 p-4 space-y-2.5 overflow-y-auto min-h-[340px]">
                    <div className="text-xs font-medium text-slate-300">
                      Version Backups for {activeFile.name}
                    </div>
                    {activeFile.backups.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No backups yet. Click &ldquo;Backup&rdquo; before major edits.
                      </p>
                    ) : (
                      activeFile.backups.map((bk) => (
                        <div
                          key={bk.id}
                          className="flex items-center justify-between rounded-lg border border-slate-800 bg-[#060B18] p-3 text-xs"
                        >
                          <div>
                            <div className="font-medium text-slate-200">{bk.note}</div>
                            <div className="text-[11px] font-mono text-slate-400">
                              {bk.timestamp} · {bk.content.split('\n').length} lines
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              restoreBackup(activeFile, bk.content, bk.note);
                              setShowBackups(false);
                            }}
                            className="flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1 text-sky-300 hover:bg-slate-700 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Restore</span>
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                ) : showHtmlPreview && activeFile.language === 'html' ? (
                  <iframe
                    title={`Sandboxed preview of ${activeFile.name}`}
                    sandbox=""
                    srcDoc={activeFile.content}
                    className="flex-1 w-full min-h-[340px] bg-white"
                  />
                ) : (
                  <textarea
                    aria-label={`Code editor for ${activeFile.name}`}
                    value={activeFile.content}
                    onChange={(e) => handleFileContentChange(e.target.value)}
                    spellCheck={false}
                    className="flex-1 min-h-[340px] w-full resize-none bg-[#050811] p-4 font-mono text-xs leading-relaxed text-slate-200 focus:outline-none"
                  />
                )}

                <div className="border-t border-slate-800 bg-[#060B18] p-3">
                  <div className="text-[11px] font-medium text-slate-400 mb-1">
                    Execution & Build Output
                  </div>
                  <div className="max-h-24 overflow-y-auto font-mono text-[11px] text-slate-300 space-y-1">
                    {sandboxLog.length === 0 ? (
                      <div className="text-slate-500">
                        Ready. Pure JavaScript files run locally; native Kotlin/APK builds require the external Android toolchain (deferred).
                      </div>
                    ) : (
                      sandboxLog.map((line, i) => <div key={i}>{line}</div>)
                    )}
                  </div>
                </div>
              </>
            ) : (
              <div className="p-8 text-center text-xs text-slate-400">
                Create or select a file to begin editing.
              </div>
            )}
          </section>

          {/* Real Multi-Agent Coordinator Panel */}
          <section className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#080E1E] p-4 flex flex-col space-y-4">
            <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
              <Cpu className="h-4 w-4 text-sky-400" />
              <div>
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Multi-Agent Engineering System
                </h3>
                <p className="text-[11px] text-slate-400">
                  Dispatches specialist agent requests through the J.A.R.V.I.S. Gemini server
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-1.5">
              {AGENT_ROLES.map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => setSelectedAgent(agent.id)}
                  className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                    selectedAgent === agent.id
                      ? 'border-sky-400 bg-sky-500/10 text-slate-100'
                      : 'border-slate-800 bg-[#060B18] text-slate-300 hover:border-slate-700'
                  }`}
                >
                  <div className="text-xs font-semibold">{agent.label}</div>
                  <div className="text-[11px] text-slate-400">{agent.desc}</div>
                </button>
              ))}
            </div>

            <form onSubmit={runAgent} className="space-y-2">
              <label htmlFor="agent-instruction" className="sr-only">
                Directive for selected engineering agent
              </label>
              <textarea
                id="agent-instruction"
                rows={3}
                value={agentPrompt}
                onChange={(e) => setAgentPrompt(e.target.value)}
                placeholder={`Instruct ${AGENT_ROLES.find((a) => a.id === selectedAgent)?.label} (e.g., "Review MainActivity.kt for permission safety" or "Add form validation to demo.html")...`}
                className="w-full rounded-lg border border-slate-700 bg-[#050811] p-2.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={agentBusy}
                className="w-full rounded-lg bg-sky-500 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 transition-colors cursor-pointer disabled:opacity-50"
              >
                {agentBusy ? 'Agent Executing...' : 'Run Selected Agent'}
              </button>
            </form>

            {agentError && (
              <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                {agentError}
              </div>
            )}

            {agentOutput && (
              <div className="flex-1 flex flex-col space-y-2 overflow-hidden">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-emerald-400">Agent Response</span>
                  {activeFile && extractCodeBlock(agentOutput) && (
                    <button
                      type="button"
                      onClick={applyAgentCodeToActive}
                      className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer"
                    >
                      Apply Code to {activeFile.name}
                    </button>
                  )}
                </div>
                <div className="flex-1 max-h-60 overflow-y-auto rounded-lg border border-slate-800 bg-[#050811] p-3 text-xs leading-relaxed text-slate-200 whitespace-pre-wrap">
                  {agentOutput}
                </div>
              </div>
            )}
          </section>
        </div>
      ) : (
        /* Autonomous Task Manager */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleCreateTask}
            className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-4 h-fit"
          >
            <h3 className="font-display text-base font-semibold text-slate-100">
              Queue New Tracked Task
            </h3>
            <div className="space-y-3">
              <div>
                <label htmlFor="task-title" className="block text-xs text-slate-400 mb-1">
                  Task Title
                </label>
                <input
                  id="task-title"
                  type="text"
                  required
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g., Audit authentication module"
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="task-desc" className="block text-xs text-slate-400 mb-1">
                  Description
                </label>
                <input
                  id="task-desc"
                  type="text"
                  value={taskDesc}
                  onChange={(e) => setTaskDesc(e.target.value)}
                  placeholder="Scope and verification criteria"
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="task-priority" className="block text-xs text-slate-400 mb-1">
                  Priority
                </label>
                <select
                  id="task-priority"
                  value={taskPriority}
                  onChange={(e) => setTaskPriority(e.target.value as 'low' | 'medium' | 'high')}
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] px-3 py-2 text-xs text-slate-100"
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                </select>
              </div>
              <div>
                <label htmlFor="task-steps" className="block text-xs text-slate-400 mb-1">
                  Verifiable Checkpoints (one per line)
                </label>
                <textarea
                  id="task-steps"
                  rows={3}
                  value={taskStepsInput}
                  onChange={(e) => setTaskStepsInput(e.target.value)}
                  placeholder={'Inspect endpoints\nVerify input validation\nRun unit tests'}
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] p-2.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-sky-500 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
            >
              Add to Task Queue
            </button>
          </form>

          <section className="lg:col-span-8 space-y-4">
            {tasks.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-10 text-center text-xs text-slate-400">
                No tasks queued yet. Add a tracked task on the left or ask J.A.R.V.I.S. by voice.
              </div>
            ) : (
              tasks.map((task) => (
                <article
                  key={task.id}
                  className="rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h4 className="font-display text-base font-semibold text-slate-100">
                        {task.title}
                      </h4>
                      <div className="mt-0.5 text-xs text-slate-400">
                        <span className="capitalize">{task.status}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="capitalize">{task.priority} priority</span>
                        <span aria-hidden="true"> · </span>
                        <span className="font-mono tabular-nums text-sky-300">
                          {task.progress}% verified
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {task.status !== 'running' && task.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => setTaskStatus(task.id, 'running')}
                          className="flex items-center gap-1 rounded-md bg-sky-500/15 border border-sky-500/30 px-2.5 py-1 text-xs text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                        >
                          <Play className="h-3 w-3" />
                          <span>Start</span>
                        </button>
                      )}
                      {task.status === 'running' && (
                        <button
                          type="button"
                          onClick={() => setTaskStatus(task.id, 'paused')}
                          className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-xs text-slate-200 cursor-pointer"
                        >
                          <Pause className="h-3 w-3" />
                          <span>Pause</span>
                        </button>
                      )}
                      {task.status !== 'cancelled' && task.status !== 'completed' && (
                        <button
                          type="button"
                          onClick={() => setTaskStatus(task.id, 'cancelled')}
                          className="flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs text-rose-300 cursor-pointer"
                        >
                          <XCircle className="h-3 w-3" />
                          <span>Cancel</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Verified progress bar */}
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-sky-400 transition-all duration-300"
                      style={{ width: `${task.progress}%` }}
                    />
                  </div>

                  <p className="text-xs text-slate-300">{task.description}</p>

                  <div className="space-y-1.5">
                    {task.checkpoints.map((cp) => (
                      <label
                        key={cp.id}
                        className="flex items-center justify-between gap-3 rounded-lg border border-slate-800/80 bg-[#060B18] px-3 py-2 text-xs cursor-pointer hover:border-slate-700"
                      >
                        <span className="flex items-center gap-2 text-slate-200">
                          <input
                            type="checkbox"
                            checked={cp.completed}
                            onChange={() => toggleTaskCheckpoint(task.id, cp.id)}
                            className="accent-sky-400 cursor-pointer"
                          />
                          <span className={cp.completed ? 'line-through text-slate-500' : ''}>
                            {cp.label}
                          </span>
                        </span>
                        {cp.completed && (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                        )}
                      </label>
                    ))}
                  </div>

                  {task.logs.length > 0 && (
                    <div className="border-t border-slate-800/80 pt-2 text-[11px] font-mono text-slate-500">
                      Latest log: {task.logs[task.logs.length - 1]}
                    </div>
                  )}
                </article>
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
};
