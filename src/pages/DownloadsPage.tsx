import { useCallback, useEffect, useState } from 'react';
import {
  Download,
  FolderOpen,
  Loader2,
  Trash2,
  XCircle,
} from 'lucide-react';
import * as api from '../api/tauri';
import { useApp } from '../context/AppContext';
import type { DownloadTask } from '../types/cloudstream';
import { extractErrorMessage, formatBytes } from '../utils/format';

export function DownloadsPage() {
  const { notify } = useApp();
  const [tasks, setTasks] = useState<DownloadTask[]>([]);
  const [loading, setLoading] = useState(true);

  const loadDownloads = useCallback(async () => {
    try {
      const list = await api.listDownloads();
      setTasks(list);
    } catch {
      // ignore in browser preview
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDownloads();
    const id = window.setInterval(loadDownloads, 1500);
    return () => window.clearInterval(id);
  }, [loadDownloads]);

  const handleCancel = async (taskId: string) => {
    try {
      await api.cancelDownload(taskId);
      await loadDownloads();
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    }
  };

  const handleDelete = async (taskId: string) => {
    try {
      await api.deleteDownload(taskId);
      await loadDownloads();
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    }
  };

  const handleOpenFolder = async () => {
    try {
      await api.openDownloadsFolder();
    } catch (err) {
      notify(extractErrorMessage(err), 'error');
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.06] bg-[var(--bg-stage)] px-6 py-4">
        <div>
          <h1 className="text-xl font-bold text-white">Downloads</h1>
          <p className="mt-0.5 text-xs text-slate-400">
            Track active MP4 & HLS stream downloads saved to disk.
          </p>
        </div>

        <button
          type="button"
          onClick={handleOpenFolder}
          className="inline-flex items-center gap-2 rounded-full bg-[var(--bg-control)] px-4 py-2 text-xs font-medium text-white hover:bg-[var(--bg-control-hover)]"
        >
          <FolderOpen className="h-4 w-4 text-[var(--accent-brand)]" />
          Open Downloads Folder
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-5">
        {loading ? (
          <div className="flex items-center justify-center py-20 text-slate-400">
            <Loader2 className="mr-2 h-6 w-6 animate-spin text-blue-400" />
            <span className="text-sm">Loading download queue...</span>
          </div>
        ) : tasks.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-24 text-center text-slate-500">
            <Download className="mb-3 h-10 w-10 opacity-30" />
            <p className="text-sm font-medium text-slate-300">No downloads yet</p>
            <p className="mt-1 text-xs">
              Choose any movie or episode source and click Download to save it locally.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {tasks.map((task) => {
              const isActive =
                task.status === 'queued' || task.status === 'downloading';

              return (
                <div
                  key={task.id}
                  className="rounded-2xl border border-white/[0.06] bg-[var(--bg-sidebar)] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <h3 className="truncate text-sm font-semibold text-white">
                          {task.title}
                        </h3>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            task.status === 'completed'
                              ? 'bg-emerald-500/15 text-emerald-300'
                              : task.status === 'failed'
                              ? 'bg-red-500/15 text-red-300'
                              : task.status === 'cancelled'
                              ? 'bg-slate-500/20 text-slate-400'
                              : 'bg-blue-500/20 text-blue-300'
                          }`}
                        >
                          {task.status}
                        </span>
                      </div>
                      {task.episodeName && (
                        <p className="mt-0.5 text-xs text-slate-400">
                          {task.episodeName}
                        </p>
                      )}
                      <p className="mt-1 truncate font-mono text-[11px] text-slate-500">
                        {task.outputPath}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {isActive && (
                        <button
                          type="button"
                          onClick={() => handleCancel(task.id)}
                          title="Cancel Download"
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDelete(task.id)}
                        title="Remove from list"
                        className="rounded-lg p-2 text-slate-400 hover:bg-red-500/10 hover:text-red-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        {formatBytes(task.bytesDownloaded)}
                        {task.totalBytes
                          ? ` / ${formatBytes(task.totalBytes)}`
                          : ''}
                      </span>
                      <span>{task.percent.toFixed(1)}%</span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full transition-all duration-300 ${
                          task.status === 'completed'
                            ? 'bg-emerald-500'
                            : task.status === 'failed'
                            ? 'bg-red-500'
                            : 'bg-blue-500'
                        }`}
                        style={{
                          width: `${Math.min(100, Math.max(0, task.percent))}%`,
                        }}
                      />
                    </div>
                  </div>

                  {task.error && (
                    <p className="mt-2 text-xs text-red-300">{task.error}</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
