import { useRef, useState } from 'react';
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

export function RehearsalBackupTab({
  appData,
  speedMultiplier,
  nextPendingCue,
  canTestNextAnnouncement,
  theme,
  onSetSpeedMultiplier,
  onJumpToNextCue,
  onTestNextAnnouncement,
  onResetClockToRealTime,
  onUpdatePreferences,
  onImportBackup,
  onRequestFactoryReset,
}: RehearsalBackupTabProps) {
  const isDark = theme === 'dark';
  const [backupMessage, setBackupMessage] = useState('');
  const [backupError, setBackupError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const canExportHtml = isRunningStandaloneBundle();

  const cardCls = `rounded-2xl border p-4 space-y-3.5 ${
    isDark ? 'bg-[#001F47]/90 border-[#1A4E8C]' : 'bg-[#F5F8FC] border-[#C5D5E8]'
  }`;

  const inputCls = `w-full rounded-xl border px-3 py-2 text-sm ${
    isDark
      ? 'bg-[#001028] border-[#1D5396] text-white'
      : 'bg-white border-[#B8CDE6] text-black'
  }`;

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
      const slug = appData.configMeta.termName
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
      {/* Publish & Distribute Updated Exam Settings (Teacher Workflow) */}
      <div className={cardCls}>
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-emerald-400" />
          <h3 className="text-sm font-bold uppercase tracking-wider">
            Publish &amp; Distribute Settings (Zero-Code Teacher Workflow)
          </h3>
        </div>
        <p className={`text-xs leading-relaxed ${isDark ? 'text-[#DCEBFF]' : 'text-slate-700'}`}>
          Current Pack: <strong>{appData.configMeta.schoolName}</strong> —{' '}
          <strong>{appData.configMeta.termName}</strong> ({appData.exams.length} exam papers,{' '}
          {appData.scripts.length} script templates).
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {/* Option 1: Hosted School Web Server */}
          <div
            className={`rounded-xl border p-3.5 space-y-2 ${
              isDark ? 'bg-[#00122A]/85 border-[#1D5396]' : 'bg-white border-[#C5D5E8]'
            }`}
          >
            <div className={`text-xs font-bold ${isDark ? 'text-[#7BB4F8]' : 'text-[#004898]'}`}>
              Option 1 — School Intranet / Web Hosting (Recommended)
            </div>
            <p className={`text-[11px] leading-relaxed ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
              Edit the timetable in the <strong>Exams &amp; CSV</strong> tab, click below to download{' '}
              <code className="font-mono">exam-config.json</code>, and replace that single file next to{' '}
              <code className="font-mono">index.html</code> on the school web server. All exam-room laptops auto-detect updates on next open (and stay cached offline).
            </p>
            <button
              type="button"
              onClick={handleExportPublishedJson}
              data-testid="export-backup-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#004898] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#0058B8] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Export exam-config.json
            </button>
          </div>

          {/* Option 2: Zero-Server Offline HTML */}
          <div
            className={`rounded-xl border p-3.5 space-y-2 ${
              isDark ? 'bg-[#00122A]/85 border-[#1D5396]' : 'bg-white border-[#C5D5E8]'
            }`}
          >
            <div className={`text-xs font-bold ${isDark ? 'text-emerald-400' : 'text-emerald-700'}`}>
              Option 2 — Pre-Configured Standalone Offline HTML (USB)
            </div>
            <p className={`text-[11px] leading-relaxed ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
              Packages the entire app + your latest edited timetable &amp; scripts into a single self-contained{' '}
              <code className="font-mono">.html</code> file. Copy onto USB sticks and double-click on any offline room laptop — no manual import needed.
            </p>
            <button
              type="button"
              onClick={handleExportPreconfiguredHtml}
              data-testid="export-offline-html-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-600 cursor-pointer"
            >
              <FileCode2 className="h-3.5 w-3.5" />
              Download Pre-Configured Offline HTML
            </button>
          </div>
        </div>

        {/* Import / Restore */}
        <div className="flex flex-wrap items-center gap-2.5 pt-1 border-t border-current/10">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            data-testid="import-backup-btn"
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold cursor-pointer ${
              isDark
                ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC] border border-[#2868B5]'
                : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#C5D5E8]'
            }`}
          >
            <Upload className="h-3.5 w-3.5" />
            Import exam-config.json / Backup
          </button>

          <button
            type="button"
            onClick={onRequestFactoryReset}
            className={`ml-auto inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer ${
              isDark
                ? 'text-[#FF7A82] hover:bg-[#D7000F]/20'
                : 'text-[#D7000F] hover:bg-[#FDF0F1]'
            }`}
          >
            Restore Built-In WYHK 2026–27 Defaults
          </button>
        </div>

        {backupMessage && (
          <p className="text-xs font-semibold text-emerald-400" data-testid="backup-status-msg">
            {backupMessage}
          </p>
        )}
        {backupError && <p className="text-xs font-semibold text-[#FF7A82]">{backupError}</p>}
      </div>

      {/* Rehearsal & Fast-Forward Testing */}
      <div className={cardCls}>
        <div className="flex items-center gap-2">
          <FastForward className="h-4 w-4 text-[#EFBD2D]" />
          <h3 className="text-sm font-bold uppercase tracking-wider">
            Exam Rehearsal / Fast-Forward Simulator
          </h3>
        </div>
        <p className={`text-xs ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
          Test an entire exam schedule, phase transition, and voice cue sequence in seconds before exam day. Remember to return to <strong>1x (Real Time)</strong> before a real examination.
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold mr-1">Simulation Speed:</span>
          {[1, 10, 60].map((speed) => (
            <button
              key={speed}
              type="button"
              onClick={() => {
                if (speed === 1) {
                  onResetClockToRealTime();
                } else {
                  onSetSpeedMultiplier(speed);
                }
              }}
              data-testid={`speed-${speed}x-btn`}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition cursor-pointer ${
                speedMultiplier === speed
                  ? speed > 1
                    ? 'bg-[#EFBD2D] text-[#001836]'
                    : 'bg-emerald-700 text-white'
                  : isDark
                    ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC]'
                    : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#C5D5E8]'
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
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#C59436] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#AE7E24] disabled:opacity-40 cursor-pointer"
          >
            <SkipForward className="h-3.5 w-3.5" />
            {nextPendingCue
              ? `Jump 2s Before ${nextPendingCue.cue.triggerTag}`
              : 'Jump to Next Timed Cue (Start Timer First)'}
          </button>

          <button
            type="button"
            disabled={!canTestNextAnnouncement}
            onClick={onTestNextAnnouncement}
            data-testid="test-next-announcement-btn"
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#004898] hover:bg-[#0058B8] px-3.5 py-2 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
          >
            <Volume2 className="h-3.5 w-3.5" />
            Test Next Announcement
          </button>

          <button
            type="button"
            onClick={onResetClockToRealTime}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold cursor-pointer ${
              isDark
                ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC] border border-[#2868B5]'
                : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#C5D5E8]'
            }`}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Sync Real Clock (1x)
          </button>
        </div>
      </div>

      {/* Display & Invigilator Preferences */}
      <div className={cardCls}>
        <div className="flex items-center gap-2">
          <Sliders className={`h-4 w-4 ${isDark ? 'text-[#7BB4F8]' : 'text-[#004898]'}`} />
          <h3 className="text-sm font-bold uppercase tracking-wider">Display &amp; Invigilator Preferences</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold mb-1 opacity-80">Theme Mode</label>
            <select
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
            <label className="block text-xs font-semibold mb-1 opacity-80">Clock Format (WYHK Style Guide §6.1)</label>
            <select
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
            <label className="inline-flex items-start gap-2.5 text-xs sm:text-sm cursor-pointer">
              <input
                type="checkbox"
                data-testid="toggle-announcement-captions"
                checked={appData.preferences.showAnnouncementCaptions}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...appData.preferences,
                    showAnnouncementCaptions: e.target.checked,
                  })
                }
                className="mt-0.5 h-4 w-4 accent-[#004898]"
              />
              <span>
                <strong className="block">Show Announcement Script on Screen While Speaking</strong>
                <span className={`text-xs ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
                  Off by default to keep the exam timer clean. Turn on to display live spoken announcement captions on the display and student projector.
                </span>
              </span>
            </label>
          </div>

          <div className="sm:col-span-2">
            <label className="inline-flex items-start gap-2.5 text-xs sm:text-sm cursor-pointer">
              <input
                type="checkbox"
                data-testid="toggle-invigilator-reminders"
                checked={appData.preferences.showInvigilatorReminders}
                onChange={(e) =>
                  onUpdatePreferences({
                    ...appData.preferences,
                    showInvigilatorReminders: e.target.checked,
                  })
                }
                className="mt-0.5 h-4 w-4 accent-[#004898]"
              />
              <span>
                <strong className="block">Show Invigilator-Only Notes in Cue Panel</strong>
                <span className={`text-xs ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
                  Off by default. Turn on to show invigilator-only handbook reminders and emergency contact in the Cue Panel; strictly hidden in Full-Screen Projector Mode and the Pop-Out Student Display window.
                </span>
              </span>
            </label>
          </div>

          <div className="sm:col-span-2">
            <label className="block text-xs font-semibold mb-1 opacity-80">
              Emergency Contact (Invigilator-Only)
            </label>
            <input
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
}
