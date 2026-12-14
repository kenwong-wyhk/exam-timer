import { memo, useId, useRef, useState } from 'react';
import {
  Download,
  FastForward,
  FileCode2,
  Globe,
  RefreshCw,
  SkipForward,
  Sliders,
  Upload,
  Volume2,
} from 'lucide-react';
import type { AppPreferences, ParsedCue, PersistedAppData } from '../../types';
import {
  buildPreconfiguredOfflineHtml,
  exportBackupJson,
  isRunningStandaloneBundle,
  validateAndNormalizeBackup,
} from '../../lib/storage';

interface RehearsalBackupTabProps {
  appData: PersistedAppData;
  speedMultiplier: number;
  nextPendingCue: { cue: ParsedCue; triggerAtMs: number } | null;
  canTestNextAnnouncement: boolean;
  theme: 'dark' | 'light';
  onSetSpeedMultiplier: (speed: number) => void;
  onJumpToNextCue: () => void;
  onTestNextAnnouncement: () => void;
  onResetClockToRealTime: () => void;
  onUpdatePreferences: (next: AppPreferences) => void;
  onImportBackup: (data: PersistedAppData) => void;
  onRequestFactoryReset: () => void;
}

export const RehearsalBackupTab = memo(function RehearsalBackupTab({
  appData,
  speedMultiplier,
  nextPendingCue,
  canTestNextAnnouncement,
  onSetSpeedMultiplier,
  onJumpToNextCue,
  onTestNextAnnouncement,
  onResetClockToRealTime,
  onUpdatePreferences,
  onImportBackup,
  onRequestFactoryReset,
}: RehearsalBackupTabProps) {
  const idPrefix = useId();
  const [backupMessage, setBackupMessage] = useState('');
  const [backupError, setBackupError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canExportHtml = isRunningStandaloneBundle();

  const cardCls = 'rounded-frame border border-edge bg-surface-elevated p-4 space-y-3.5';
  const inputCls =
    'w-full min-h-9 rounded-control border border-input-border bg-input px-3 py-2 text-sm text-ink';

  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleExportPublishedJson = () => {
    const json = exportBackupJson(appData);
    triggerDownload(json, 'exam-config.json', 'application/json;charset=utf-8');
    setBackupError('');
    setBackupMessage(
      'Downloaded exam-config.json! Replace exam-config.json on your school web server or import it on any exam-room laptop.',
    );
  };

  const handleExportPreconfiguredHtml = () => {
    setBackupError('');
    setBackupMessage('');
    if (!canExportHtml) {
      setBackupError(
        'Pre-configured Offline HTML export is available when opened from the built single-file dist/index.html (not Vite dev server). You can still export exam-config.json here.',
      );
      return;
    }
    try {
      const html = buildPreconfiguredOfflineHtml(appData);
      const slug =
        appData.configMeta.termName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '')
          .slice(0, 40) || 'configured';
      triggerDownload(html, `SchoolExamTimer-${slug}.html`, 'text/html;charset=utf-8');
      setBackupMessage(
        `Downloaded standalone offline SchoolExamTimer-${slug}.html pre-loaded with all ${appData.exams.length} exams & scripts! Copy to USB and double-click on any room laptop.`,
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Unable to package offline HTML.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBackupError('');
    setBackupMessage('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const normalized = validateAndNormalizeBackup(parsed);
      onImportBackup(normalized);
      setBackupMessage(
        `Loaded "${normalized.configMeta.termName}" (${normalized.exams.length} exams, ${normalized.scripts.length} scripts) from "${file.name}".`,
      );
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : 'Invalid backup JSON file.');
    }
    e.target.value = '';
  };

  return (
    <div className="space-y-5">
      {/* Publish & Distribute Updated Exam Settings (flat 2-column layout without nested card frames) */}
      <div className={cardCls}>
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-success-text shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-ink">
            Publish &amp; Distribute Settings (Zero-Code Teacher Workflow)
          </h2>
        </div>
        <p className="text-xs leading-relaxed text-ink-secondary max-w-prose">
          Current Pack: <strong>{appData.configMeta.schoolName}</strong> —{' '}
          <strong>{appData.configMeta.termName}</strong> ({appData.exams.length} exam papers,{' '}
          {appData.scripts.length} script templates).
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-edge-subtle pt-1">
          {/* Option 1: Hosted School Web Server */}
          <div className="flex flex-col justify-between gap-3 pb-4 md:pb-0 md:pr-5">
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-brand-text">
                Option 1 — School Intranet / Web Hosting (Recommended)
              </h3>
              <p className="text-xs leading-relaxed text-ink-muted max-w-prose">
                Edit the timetable in the <strong>Timetable &amp; Exams</strong> tab, click below to
                download <code className="font-mono">exam-config.json</code>, and replace that single
                file next to <code className="font-mono">index.html</code> on the school web server.
                All exam-room laptops auto-detect updates on next open (and stay cached offline).
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportPublishedJson}
              data-testid="export-backup-btn"
              className="btn-instrument self-start inline-flex min-h-9 items-center gap-1.5 bg-brand px-3.5 py-2 text-xs font-bold text-brand-on hover:bg-brand-hover cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export exam-config.json
            </button>
          </div>

          {/* Option 2: Zero-Server Offline HTML */}
          <div className="flex flex-col justify-between gap-3 pt-4 md:pt-0 md:pl-5">
            <div className="space-y-2">
              <h3 className="text-xs font-bold text-success-text">
                Option 2 — Pre-Configured Standalone Offline HTML (USB)
              </h3>
              <p className="text-xs leading-relaxed text-ink-muted max-w-prose">
                Packages the entire app + your latest edited timetable &amp; scripts into a single
                self-contained <code className="font-mono">.html</code> file. Copy onto USB sticks and
                double-click on any offline room laptop — no manual import needed.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportPreconfiguredHtml}
              data-testid="export-offline-html-btn"
              className="btn-instrument self-start inline-flex min-h-9 items-center gap-1.5 bg-success px-3.5 py-2 text-xs font-bold text-success-on hover:bg-success-hover cursor-pointer"
            >
              <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
              Download Pre-Configured Offline HTML
            </button>
          </div>
        </div>

        {/* Import / Restore */}
        <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-edge-subtle">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
            aria-label="Import exam configuration JSON file"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            data-testid="import-backup-btn"
            className="btn-instrument inline-flex min-h-9 items-center gap-1.5 border border-secondary-btn-border bg-secondary-btn px-4 py-2 text-xs font-bold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" aria-hidden="true" />
            Import exam-config.json / Backup
          </button>

          <button
            type="button"
            onClick={onRequestFactoryReset}
            className="btn-instrument ml-auto inline-flex min-h-9 items-center gap-1.5 px-3 py-2 text-xs font-semibold text-danger-text hover:bg-status-crit-bg cursor-pointer"
          >
            Restore Built-In WYHK 2026–27 Defaults
          </button>
        </div>

        {backupMessage && (
          <p
            role="status"
            aria-live="polite"
            className="text-xs font-semibold text-success-text max-w-prose"
            data-testid="backup-status-msg"
          >
            {backupMessage}
          </p>
        )}
        {backupError && (
          <p role="alert" className="text-xs font-semibold text-danger-text max-w-prose">
            {backupError}
          </p>
        )}
      </div>

      {/* Rehearsal & Fast-Forward Testing */}
      <div className={cardCls}>
        <div className="flex items-center gap-2">
          <FastForward className="h-4 w-4 text-gold-text shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-ink">
            Exam Rehearsal / Fast-Forward Simulator
          </h2>
        </div>
        <p className="text-xs leading-relaxed text-ink-muted max-w-prose">
          Test an entire exam schedule, phase transition, and voice cue sequence in seconds before
          exam day. Remember to return to <strong>1x (Real Time)</strong> before a real examination.
        </p>

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Simulation speed">
          <span className="text-xs font-semibold text-ink-secondary mr-1">Simulation Speed:</span>
          {[1, 10, 60].map((speed) => (
            <button
              key={speed}
              type="button"
              aria-pressed={speedMultiplier === speed}
              onClick={() => {
                if (speed === 1) {
                  onResetClockToRealTime();
                } else {
                  onSetSpeedMultiplier(speed);
                }
              }}
              data-testid={`speed-${speed}x-btn`}
              className={`btn-instrument inline-flex min-h-9 items-center px-3.5 py-1.5 text-xs font-bold cursor-pointer ${
                speedMultiplier === speed
                  ? speed > 1
                    ? 'bg-gold-btn text-gold-btn-text'
                    : 'bg-success text-success-on'
                  : 'border border-secondary-btn-border bg-secondary-btn text-secondary-btn-text hover:bg-secondary-btn-hover'
              }`}
            >
              {speed === 1 ? '1x (Real Time)' : `${speed}x Fast-Forward`}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={!nextPendingCue}
            onClick={onJumpToNextCue}
            data-testid="jump-next-cue-btn"
            className="btn-instrument inline-flex min-h-9 items-center gap-1.5 bg-gold-btn px-3.5 py-2 text-xs font-bold text-gold-btn-text hover:bg-gold-btn-hover disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <SkipForward className="h-3.5 w-3.5" aria-hidden="true" />
            {nextPendingCue
              ? `Jump 2s Before ${nextPendingCue.cue.triggerTag}`
              : 'Jump to Next Timed Cue (Start Timer First)'}
          </button>

          <button
            type="button"
            disabled={!canTestNextAnnouncement}
            onClick={onTestNextAnnouncement}
            data-testid="test-next-announcement-btn"
            className="btn-instrument inline-flex min-h-9 items-center gap-1.5 bg-brand hover:bg-brand-hover px-3.5 py-2 text-xs font-bold text-brand-on disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
            Test Next Announcement
          </button>

          <button
            type="button"
            onClick={onResetClockToRealTime}
            className="btn-instrument inline-flex min-h-9 items-center gap-1.5 border border-secondary-btn-border bg-secondary-btn px-3 py-2 text-xs font-semibold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Sync Real Clock (1x)
          </button>
        </div>
      </div>

      {/* Display & Invigilator Preferences */}
      <div className={cardCls}>
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 text-brand-text shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold uppercase tracking-wider text-ink">
            Display &amp; Invigilator Preferences
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor={`${idPrefix}-pref-theme`}
              className="block text-xs font-semibold mb-1 text-ink-secondary"
            >
              Theme Mode
            </label>
            <select
              id={`${idPrefix}-pref-theme`}
              value={appData.preferences.theme}
              onChange={(e) =>
                onUpdatePreferences({
                  ...appData.preferences,
                  theme: e.target.value as 'dark' | 'light',
                })
              }
              className={inputCls}
            >
              <option value="dark">WYHK Royal Blue — Dark (Recommended for Projectors)</option>
              <option value="light">WYHK Classic White — Light (Bright Classrooms)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor={`${idPrefix}-pref-clock`}
              className="block text-xs font-semibold mb-1 text-ink-secondary"
            >
              Clock Format (WYHK Style Guide §6.1)
            </label>
            <select
              id={`${idPrefix}-pref-clock`}
              value={appData.preferences.clockFormat}
              onChange={(e) =>
                onUpdatePreferences({
                  ...appData.preferences,
                  clockFormat: e.target.value as '24h' | '12h',
                })
              }
              className={inputCls}
            >
              <option value="12h">12-Hour WYHK Standard (8:15 am / 4:30 pm)</option>
              <option value="24h">24-Hour (08:15 / 16:30)</option>
            </select>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor={`${idPrefix}-pref-captions`}
              className="inline-flex items-start gap-2.5 text-xs sm:text-sm cursor-pointer max-w-prose"
            >
              <input
                id={`${idPrefix}-pref-captions`}
                type="checkbox"
                data-testid="toggle-announcement-captions"
                checked={appData.preferences.showAnnouncementCaptions}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...appData.preferences,
                    showAnnouncementCaptions: e.target.checked,
                  })
                }
                className="mt-1 h-4 w-4 shrink-0"
              />
              <span>
                <strong className="block text-ink">
                  Show Announcement Script on Screen While Speaking
                </strong>
                <span className="text-xs leading-relaxed text-ink-muted">
                  Off by default to keep the exam timer clean. Turn on to display live spoken
                  announcement captions on the display and student projector.
                </span>
              </span>
            </label>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor={`${idPrefix}-pref-reminders`}
              className="inline-flex items-start gap-2.5 text-xs sm:text-sm cursor-pointer max-w-prose"
            >
              <input
                id={`${idPrefix}-pref-reminders`}
                type="checkbox"
                data-testid="toggle-invigilator-reminders"
                checked={appData.preferences.showInvigilatorReminders}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...appData.preferences,
                    showInvigilatorReminders: e.target.checked,
                  })
                }
                className="mt-1 h-4 w-4 shrink-0"
              />
              <span>
                <strong className="block text-ink">
                  Show Invigilator-Only Notes on Console
                </strong>
                <span className="text-xs leading-relaxed text-ink-muted">
                  Off by default. Turn on to show invigilator-only handbook reminders and emergency
                  contact below the console controls; strictly hidden in Full-Screen Projector Mode
                  and the Pop-Out Student Display window.
                </span>
              </span>
            </label>
          </div>

          <div className="sm:col-span-2">
            <label
              htmlFor={`${idPrefix}-pref-emergency`}
              className="block text-xs font-semibold mb-1 text-ink-secondary"
            >
              Emergency Contact (Invigilator-Only)
            </label>
            <input
              id={`${idPrefix}-pref-emergency`}
              type="text"
              value={appData.preferences.emergencyContact}
              onChange={(e) =>
                onUpdatePreferences({
                  ...appData.preferences,
                  emergencyContact: e.target.value,
                })
              }
              className={inputCls}
            />
          </div>
        </div>
      </div>
    </div>
  );
});
