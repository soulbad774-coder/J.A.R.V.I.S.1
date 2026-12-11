import React, { useState } from 'react';
import {
  Zap,
  Brain,
  Play,
  Pause,
  Trash2,
  Plus,
  Search,
  Edit3,
  Globe,
  Check,
} from 'lucide-react';
import { MemoryEntry, RoutineItem } from '../types/jarvis';

interface RoutinesMemoryHubProps {
  routines: RoutineItem[];
  memories: MemoryEntry[];
  memoryEnabled: boolean;
  onUpdateRoutines: (next: RoutineItem[]) => void;
  onRunRoutine: (routine: RoutineItem) => void;
  onUpdateMemories: (next: MemoryEntry[]) => void;
  onToggleMemoryEnabled: () => void;
  onLogActivity: (action: string, detail: string, outcome: 'success' | 'info' | 'blocked') => void;
}

export const RoutinesMemoryHub: React.FC<RoutinesMemoryHubProps> = ({
  routines,
  memories,
  memoryEnabled,
  onUpdateRoutines,
  onRunRoutine,
  onUpdateMemories,
  onToggleMemoryEnabled,
  onLogActivity,
}) => {
  const [activeTab, setActiveTab] = useState<'routines' | 'memory'>('routines');

  // Routine form
  const [rName, setRName] = useState('');
  const [rTrigger, setRTrigger] = useState('');
  const [rSchedule, setRSchedule] = useState('On voice command');
  const [rCondition, setRCondition] = useState('Anytime');
  const [rActions, setRActions] = useState('');

  // Safe browser URL helper
  const [webUrl, setWebUrl] = useState('');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [validatedUrl, setValidatedUrl] = useState<string | null>(null);

  // Memory form & search
  const [memSearch, setMemSearch] = useState('');
  const [memProjectFilter, setMemProjectFilter] = useState('All');
  const [mTitle, setMTitle] = useState('');
  const [mContent, setMContent] = useState('');
  const [mProject, setMProject] = useState('Personal');
  const [mCategory, setMCategory] = useState<MemoryEntry['category']>('preference');
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editMemContent, setEditMemContent] = useState('');

  const handleAddRoutine = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rName.trim() || !rTrigger.trim()) return;
    const actions = rActions
      .split('\n')
      .map((a) => a.trim())
      .filter(Boolean);
    const created: RoutineItem = {
      id: `routine-${Date.now()}`,
      name: rName.trim(),
      trigger: rTrigger.trim(),
      schedule: rSchedule.trim() || 'Manual',
      condition: rCondition.trim() || 'Anytime',
      actions: actions.length > 0 ? actions : ['Log verified routine execution'],
      enabled: true,
      lastRunAt: null,
      runCount: 0,
    };
    onUpdateRoutines([created, ...routines]);
    setRName('');
    setRTrigger('');
    setRActions('');
    onLogActivity('Routine Created', created.name, 'success');
  };

  const handleValidateWebUrl = (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    setValidatedUrl(null);
    const raw = webUrl.trim();
    if (!raw) return;
    try {
      const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      const parsed = new URL(normalized);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        setUrlError('Only standard http:// and https:// URLs are permitted.');
        onLogActivity('Unsafe URL Blocked', raw, 'blocked');
        return;
      }
      setValidatedUrl(parsed.toString());
      onLogActivity('Safe URL Verified', parsed.hostname, 'info');
    } catch {
      setUrlError('Please enter a valid web address (e.g., https://docs.python.org).');
    }
  };

  const handleAddMemory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!mTitle.trim() || !mContent.trim()) return;
    const entry: MemoryEntry = {
      id: `mem-${Date.now()}`,
      title: mTitle.trim(),
      content: mContent.trim(),
      project: mProject.trim() || 'Personal',
      category: mCategory,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    onUpdateMemories([entry, ...memories]);
    setMTitle('');
    setMContent('');
    onLogActivity('Memory Stored', `[${entry.project}] ${entry.title}`, 'success');
  };

  const projects = Array.from(new Set(['All', ...memories.map((m) => m.project)]));
  const filteredMemories = memories.filter((m) => {
    if (memProjectFilter !== 'All' && m.project !== memProjectFilter) return false;
    if (memSearch.trim()) {
      const q = memSearch.trim().toLowerCase();
      return (
        m.title.toLowerCase().includes(q) ||
        m.content.toLowerCase().includes(q) ||
        m.project.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-800 bg-[#080E1E] p-5">
        <div>
          <h2 className="font-display text-lg font-semibold text-slate-100">
            Smart Routines, Safe Browser Workflows & Project Memory
          </h2>
          <p className="text-xs text-slate-400">
            Automate multi-step local routines and maintain strictly scoped, inspectable project memories.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Routines and Memory view"
          className="flex items-center gap-1 rounded-lg border border-slate-800 bg-[#050811] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'routines'}
            onClick={() => setActiveTab('routines')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'routines'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            <Zap className="h-3.5 w-3.5" />
            <span>Routines ({routines.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'memory'}
            onClick={() => setActiveTab('memory')}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'memory'
                ? 'bg-sky-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:text-slate-100'
            }`}
          >
            <Brain className="h-3.5 w-3.5" />
            <span>Memory ({memories.length})</span>
          </button>
        </div>
      </div>

      {activeTab === 'routines' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Create Routine + Safe Browser Automation Launcher */}
          <div className="lg:col-span-4 space-y-6">
            <form
              onSubmit={handleAddRoutine}
              className="rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-3"
            >
              <h3 className="font-display text-base font-semibold text-slate-100">
                Create Smart Routine
              </h3>
              <div>
                <label htmlFor="routine-name" className="block text-xs text-slate-400 mb-1">
                  Routine Name
                </label>
                <input
                  id="routine-name"
                  type="text"
                  required
                  value={rName}
                  onChange={(e) => setRName(e.target.value)}
                  placeholder="e.g., Study Mode"
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="routine-trigger" className="block text-xs text-slate-400 mb-1">
                  Voice Trigger
                </label>
                <input
                  id="routine-trigger"
                  type="text"
                  required
                  value={rTrigger}
                  onChange={(e) => setRTrigger(e.target.value)}
                  placeholder='e.g., Hey Jarvis, Study Mode'
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label htmlFor="routine-schedule" className="block text-xs text-slate-400 mb-1">
                    Schedule
                  </label>
                  <input
                    id="routine-schedule"
                    type="text"
                    value={rSchedule}
                    onChange={(e) => setRSchedule(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#050811] px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="routine-condition" className="block text-xs text-slate-400 mb-1">
                    Condition
                  </label>
                  <input
                    id="routine-condition"
                    type="text"
                    value={rCondition}
                    onChange={(e) => setRCondition(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-[#050811] px-2.5 py-1.5 text-xs text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="routine-actions" className="block text-xs text-slate-400 mb-1">
                  Actions (one per line)
                </label>
                <textarea
                  id="routine-actions"
                  rows={3}
                  value={rActions}
                  onChange={(e) => setRActions(e.target.value)}
                  placeholder={'Open Dev Studio\nEnable Privacy Mode\nSummarize pending tasks'}
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] p-2.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-sky-500 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Save Routine</span>
              </button>
            </form>

            {/* Safe Browser Workflow Verifier */}
            <form
              onSubmit={handleValidateWebUrl}
              className="rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <Globe className="h-4 w-4 text-sky-400" />
                <h3 className="font-display text-sm font-semibold text-slate-100">
                  Safe Browser Workflow Architecture
                </h3>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Validate target HTTPS URLs safely. Full desktop form-filling or remote PC automation requires pairing the optional PC Companion and never bypasses CAPTCHAs or login barriers.
              </p>
              <div className="flex gap-2">
                <label htmlFor="safe-url-input" className="sr-only">
                  Website URL to validate
                </label>
                <input
                  id="safe-url-input"
                  type="text"
                  value={webUrl}
                  onChange={(e) => setWebUrl(e.target.value)}
                  placeholder="https://example.com"
                  className="flex-1 rounded-lg border border-slate-700 bg-[#050811] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-sky-400 cursor-pointer whitespace-nowrap"
                >
                  Verify URL
                </button>
              </div>
              {urlError && <p className="text-xs text-rose-400">{urlError}</p>}
              {validatedUrl && (
                <div className="text-xs text-emerald-300 flex items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2">
                  <span className="truncate font-mono">{validatedUrl}</span>
                  <a
                    href={validatedUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-sky-300 hover:underline whitespace-nowrap shrink-0"
                  >
                    Open Link
                  </a>
                </div>
              )}
            </form>
          </div>

          {/* Routines List */}
          <section className="lg:col-span-8 space-y-4">
            {routines.map((routine) => (
              <article
                key={routine.id}
                className="rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h4 className="font-display text-base font-semibold text-slate-100">
                      {routine.name}
                    </h4>
                    <div className="mt-0.5 text-xs text-slate-400">
                      <span>Trigger: &ldquo;{routine.trigger}&rdquo;</span>
                      <span aria-hidden="true"> · </span>
                      <span>{routine.schedule}</span>
                      <span aria-hidden="true"> · </span>
                      <span className={routine.enabled ? 'text-emerald-400' : 'text-slate-500'}>
                        {routine.enabled ? 'Active' : 'Paused'}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onRunRoutine(routine)}
                      className="flex items-center gap-1 rounded-md bg-sky-500/15 border border-sky-500/30 px-3 py-1.5 text-xs font-medium text-sky-300 hover:bg-sky-500/25 cursor-pointer"
                    >
                      <Play className="h-3 w-3" />
                      <span>Run Now</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateRoutines(
                          routines.map((r) =>
                            r.id === routine.id ? { ...r, enabled: !r.enabled } : r
                          )
                        )
                      }
                      className="flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 cursor-pointer"
                    >
                      <Pause className="h-3 w-3" />
                      <span>{routine.enabled ? 'Pause' : 'Resume'}</span>
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete routine ${routine.name}`}
                      onClick={() =>
                        onUpdateRoutines(routines.filter((r) => r.id !== routine.id))
                      }
                      className="rounded-md border border-slate-800 p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <ol className="list-decimal list-inside space-y-1 text-xs text-slate-300 pl-1">
                  {routine.actions.map((act, idx) => (
                    <li key={idx}>{act}</li>
                  ))}
                </ol>

                <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 border-t border-slate-800/80 pt-2">
                  <span>Condition: {routine.condition}</span>
                  <span className="tabular-nums">
                    Runs: {routine.runCount}
                    {routine.lastRunAt ? ` · Last: ${routine.lastRunAt}` : ''}
                  </span>
                </div>
              </article>
            ))}
          </section>
        </div>
      ) : (
        /* Project Memory & Self-Improvement Store */
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleAddMemory}
            className="lg:col-span-4 rounded-xl border border-slate-800 bg-[#080E1E] p-5 space-y-3 h-fit"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-100">
                Add Project Memory
              </h3>
              <button
                type="button"
                onClick={onToggleMemoryEnabled}
                className={`text-xs font-medium cursor-pointer ${
                  memoryEnabled ? 'text-emerald-400' : 'text-amber-400'
                }`}
              >
                {memoryEnabled ? 'Context Active' : 'Context Disabled'}
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Memories are scoped per project and never shared with external integrations.
            </p>
            <div>
              <label htmlFor="mem-title" className="block text-xs text-slate-400 mb-1">
                Title
              </label>
              <input
                id="mem-title"
                type="text"
                required
                value={mTitle}
                onChange={(e) => setMTitle(e.target.value)}
                placeholder="e.g., API architecture decision"
                className="w-full rounded-lg border border-slate-700 bg-[#050811] px-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="mem-project" className="block text-xs text-slate-400 mb-1">
                  Project Scope
                </label>
                <input
                  id="mem-project"
                  type="text"
                  value={mProject}
                  onChange={(e) => setMProject(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] px-2.5 py-1.5 text-xs text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="mem-category" className="block text-xs text-slate-400 mb-1">
                  Type
                </label>
                <select
                  id="mem-category"
                  value={mCategory}
                  onChange={(e) => setMCategory(e.target.value as MemoryEntry['category'])}
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] px-2.5 py-1.5 text-xs text-slate-100"
                >
                  <option value="preference">Preference</option>
                  <option value="decision">Decision</option>
                  <option value="project">Project Note</option>
                  <option value="lesson">Correction / Lesson</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="mem-content" className="block text-xs text-slate-400 mb-1">
                Details
              </label>
              <textarea
                id="mem-content"
                rows={3}
                required
                value={mContent}
                onChange={(e) => setMContent(e.target.value)}
                placeholder="Approved rule, reusable pattern, or preference..."
                className="w-full rounded-lg border border-slate-700 bg-[#050811] p-2.5 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-sky-500 py-2 text-xs font-semibold text-slate-950 hover:bg-sky-400 cursor-pointer"
            >
              Store Approved Memory
            </button>
          </form>

          <section className="lg:col-span-8 space-y-4">
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-[#080E1E] p-4">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                <label htmlFor="memory-search" className="sr-only">
                  Search stored memories
                </label>
                <input
                  id="memory-search"
                  type="search"
                  value={memSearch}
                  onChange={(e) => setMemSearch(e.target.value)}
                  placeholder="Search memories by keyword or project..."
                  className="w-full rounded-lg border border-slate-700 bg-[#050811] pl-9 pr-3 py-2 text-xs text-slate-100 focus:border-sky-400 focus:outline-none"
                />
              </div>
              <select
                aria-label="Filter memories by project"
                value={memProjectFilter}
                onChange={(e) => setMemProjectFilter(e.target.value)}
                className="rounded-lg border border-slate-700 bg-[#050811] px-3 py-2 text-xs text-slate-200"
              >
                {projects.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {filteredMemories.length === 0 ? (
              <div className="rounded-xl border border-slate-800 bg-[#080E1E] p-8 text-center text-xs text-slate-400">
                No memories match your filter.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredMemories.map((mem) => (
                  <article
                    key={mem.id}
                    className="rounded-xl border border-slate-800 bg-[#080E1E] p-4 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h4 className="font-display text-sm font-semibold text-slate-100">
                          {mem.title}
                        </h4>
                        <div className="text-[11px] text-slate-400">
                          <span>{mem.project}</span>
                          <span aria-hidden="true"> · </span>
                          <span className="capitalize">{mem.category}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          aria-label={`Edit memory ${mem.title}`}
                          onClick={() => {
                            setEditingMemId(mem.id);
                            setEditMemContent(mem.content);
                          }}
                          className="text-slate-400 hover:text-sky-300 cursor-pointer"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete memory ${mem.title}`}
                          onClick={() =>
                            onUpdateMemories(memories.filter((x) => x.id !== mem.id))
                          }
                          className="text-slate-400 hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {editingMemId === mem.id ? (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={editMemContent}
                          onChange={(e) => setEditMemContent(e.target.value)}
                          className="w-full rounded-md border border-sky-400 bg-[#050811] p-2 text-xs text-slate-100"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setEditingMemId(null)}
                            className="text-xs text-slate-400 cursor-pointer"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateMemories(
                                memories.map((x) =>
                                  x.id === mem.id
                                    ? {
                                        ...x,
                                        content: editMemContent.trim() || x.content,
                                        updatedAt: new Date().toISOString(),
                                      }
                                    : x
                                )
                              );
                              setEditingMemId(null);
                            }}
                            className="flex items-center gap-1 rounded bg-sky-500 px-2.5 py-1 text-xs font-semibold text-slate-950 cursor-pointer"
                          >
                            <Check className="h-3 w-3" />
                            <span>Save</span>
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-xs leading-relaxed text-slate-300">{mem.content}</p>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
