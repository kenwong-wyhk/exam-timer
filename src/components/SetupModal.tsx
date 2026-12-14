import { memo, useId, useRef, useState, type KeyboardEvent } from 'react';
import { BookOpen, FileText, Sliders, Volume2, X } from 'lucide-react';
import type {
  AppPreferences,
  ConfigMetadata,
  ExamItem,
  ParsedCue,
  PersistedAppData,
  ResolvedLanguage,
  ScriptConfig,
  VoiceSettings,
} from '../types';
import { useModalDialog } from '../hooks/useModalDialog';
import { ExamsManagerTab } from './setup/ExamsManagerTab';
import { ScriptsManagerTab } from './setup/ScriptsManagerTab';
import { VoiceAudioTab } from './setup/VoiceAudioTab';
import { RehearsalBackupTab } from './setup/RehearsalBackupTab';

export type SetupTabId = 'exams' | 'scripts' | 'voice' | 'rehearsal';

interface SetupModalProps {
  isOpen: boolean;
  initialTab: SetupTabId;
  activeExamType?: string | null;
  appData: PersistedAppData;
  voices: SpeechSynthesisVoice[];
  isSpeechSupported: boolean;
  speedMultiplier: number;
  nextPendingCue: { cue: ParsedCue; triggerAtMs: number } | null;
  canTestNextAnnouncement: boolean;
  onClose: () => void;
  onUpdateConfigMeta: (next: ConfigMetadata) => void;
  onSaveExam: (exam: ExamItem) => void;
  onBulkUpdateExams: (examIds: string[], patch: Partial<ExamItem>) => void;
  onDeleteExam: (examId: string) => void;
  onDeleteExams: (examIds: string[]) => void;
  onSelectExam: (examId: string) => void;
  onBulkImportExams: (exams: ExamItem[], replaceExisting: boolean) => void;
  onUpdateScript: (script: ScriptConfig) => void;
  onAddScript: (script: ScriptConfig) => void;
  onDeleteScript: (examType: string) => void;
  onUpdateVoiceSettings: (next: VoiceSettings) => void;
  onTestLanguageVoice: (lang: ResolvedLanguage) => void;
  onTestActiveExamVoice: () => void;
  onSetSpeedMultiplier: (speed: number) => void;
  onJumpToNextCue: () => void;
  onTestNextAnnouncement: () => void;
  onResetClockToRealTime: () => void;
  onUpdatePreferences: (next: AppPreferences) => void;
  onImportBackup: (data: PersistedAppData) => void;
  onRequestFactoryReset: () => void;
}

const TAB_ORDER: SetupTabId[] = ['exams', 'scripts', 'voice', 'rehearsal'];

export const SetupModal = memo(function SetupModal({
  isOpen,
  initialTab,
  activeExamType = null,
  appData,
  voices,
  isSpeechSupported,
  speedMultiplier,
  nextPendingCue,
  canTestNextAnnouncement,
  onClose,
  onUpdateConfigMeta,
  onSaveExam,
  onBulkUpdateExams,
  onDeleteExam,
  onDeleteExams,
  onSelectExam,
  onBulkImportExams,
  onUpdateScript,
  onAddScript,
  onDeleteScript,
  onUpdateVoiceSettings,
  onTestLanguageVoice,
  onTestActiveExamVoice,
  onSetSpeedMultiplier,
  onJumpToNextCue,
  onTestNextAnnouncement,
  onResetClockToRealTime,
  onUpdatePreferences,
  onImportBackup,
  onRequestFactoryReset,
}: SetupModalProps) {
  const [activeTab, setActiveTab] = useState<SetupTabId>(initialTab);
  const [lastInitialTab, setLastInitialTab] = useState<SetupTabId>(initialTab);
  const tabRefs = useRef<Record<SetupTabId, HTMLButtonElement | null>>({
    exams: null,
    scripts: null,
    voice: null,
    rehearsal: null,
  });

  if (initialTab !== lastInitialTab) {
    setLastInitialTab(initialTab);
    setActiveTab(initialTab);
  }

  const titleId = useId();
  const tabIdPrefix = useId();
  const dialogRef = useModalDialog({
    isOpen,
    onClose,
    allowBackdropDismiss: true,
    allowEscape: true,
  });

  const tabs: Array<{
    id: SetupTabId;
    label: string;
    shortLabel: string;
    icon: typeof BookOpen;
  }> = [
    {
      id: 'exams',
      label: `Timetable & Exams (${appData.exams.length})`,
      shortLabel: `Exams (${appData.exams.length})`,
      icon: BookOpen,
    },
    { id: 'scripts', label: 'Scripts', shortLabel: 'Scripts', icon: FileText },
    { id: 'voice', label: 'Voice & Audio', shortLabel: 'Voice', icon: Volume2 },
    {
      id: 'rehearsal',
      label: 'Publish, Rehearsal & Backup',
      shortLabel: 'Publish',
      icon: Sliders,
    },
  ];

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, currentIdx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % TAB_ORDER.length;
    else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TAB_ORDER.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const nextId = TAB_ORDER[nextIdx];
      setActiveTab(nextId);
      tabRefs.current[nextId]?.focus();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      data-theme={appData.preferences.theme}
      aria-labelledby={titleId}
      className="wyhk-modal w-[calc(100vw-1.5rem)] max-w-6xl"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      {isOpen && (
        <div className="instrument-frame flex max-h-[92dvh] w-full flex-col overflow-hidden border-edge-strong! text-ink">
          {/* Modal Header — WYHK Royal Blue / White with Crimson Accent */}
          <div className="flex items-center justify-between gap-3 border-b-2 border-wyhk-red bg-header px-5 py-3.5 text-header-text">
            <div className="min-w-0">
              <h2 id={titleId} className="text-lg font-bold leading-snug">
                Exam Timetable &amp; Settings Manager
              </h2>
              <p className="text-xs opacity-90 truncate">
                {appData.configMeta.schoolName} · {appData.configMeta.termName}
              </p>
            </div>
            <button
              type="button"
              data-autofocus=""
              onClick={onClose}
              data-testid="close-setup-modal-btn"
              aria-label="Close settings"
              className="btn-instrument inline-flex h-10 w-10 shrink-0 items-center justify-center border border-header-btn-border bg-header-btn text-header-btn-text hover:bg-header-btn-hover cursor-pointer"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          {/* WAI-ARIA Tablist — Clean Architectural Tabs */}
          <div
            role="tablist"
            aria-label="Settings sections"
            className="flex flex-wrap gap-1 border-b border-edge-subtle bg-canvas px-4 py-2 sm:px-5"
          >
            {tabs.map((tab, idx) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  ref={(node) => {
                    tabRefs.current[tab.id] = node;
                  }}
                  id={`${tabIdPrefix}-tab-${tab.id}`}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  aria-controls={`${tabIdPrefix}-panel-${tab.id}`}
                  tabIndex={active ? 0 : -1}
                  onClick={() => setActiveTab(tab.id)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  data-testid={`setup-tab-${tab.id}`}
                  className={`btn-instrument inline-flex min-h-10 items-center gap-1.5 px-3.5 py-2 text-xs sm:text-sm font-bold cursor-pointer ${
                    active
                      ? 'bg-brand text-brand-on'
                      : 'text-ink-secondary hover:bg-surface-hover hover:text-ink'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="hidden sm:inline">{tab.label}</span>
                  <span className="sm:hidden">{tab.shortLabel}</span>
                </button>
              );
            })}
          </div>

          {/* Active Tabpanel Body */}
          <div
            id={`${tabIdPrefix}-panel-${activeTab}`}
            role="tabpanel"
            aria-labelledby={`${tabIdPrefix}-tab-${activeTab}`}
            className="flex-1 overflow-y-auto p-4 sm:p-5"
          >
            {activeTab === 'exams' && (
              <ExamsManagerTab
                configMeta={appData.configMeta}
                exams={appData.exams}
                scripts={appData.scripts}
                selectedExamId={appData.selectedExamId}
                voices={voices}
                theme={appData.preferences.theme}
                clockFormat={appData.preferences.clockFormat}
                onUpdateConfigMeta={onUpdateConfigMeta}
                onSaveExam={onSaveExam}
                onBulkUpdateExams={onBulkUpdateExams}
                onDeleteExam={onDeleteExam}
                onDeleteExams={onDeleteExams}
                onSelectExam={onSelectExam}
                onBulkImportExams={onBulkImportExams}
              />
            )}

            {activeTab === 'scripts' && (
              <ScriptsManagerTab
                scripts={appData.scripts}
                initialExamType={activeExamType}
                voices={voices}
                theme={appData.preferences.theme}
                onUpdateScript={onUpdateScript}
                onAddScript={onAddScript}
                onDeleteScript={onDeleteScript}
              />
            )}

            {activeTab === 'voice' && (
              <VoiceAudioTab
                voiceSettings={appData.voiceSettings}
                voices={voices}
                isSpeechSupported={isSpeechSupported}
                theme={appData.preferences.theme}
                onUpdateVoiceSettings={onUpdateVoiceSettings}
                onTestLanguageVoice={onTestLanguageVoice}
                onTestActiveExamVoice={onTestActiveExamVoice}
              />
            )}

            {activeTab === 'rehearsal' && (
              <RehearsalBackupTab
                appData={appData}
                speedMultiplier={speedMultiplier}
                nextPendingCue={nextPendingCue}
                canTestNextAnnouncement={canTestNextAnnouncement}
                theme={appData.preferences.theme}
                onSetSpeedMultiplier={onSetSpeedMultiplier}
                onJumpToNextCue={onJumpToNextCue}
                onTestNextAnnouncement={onTestNextAnnouncement}
                onResetClockToRealTime={onResetClockToRealTime}
                onUpdatePreferences={onUpdatePreferences}
                onImportBackup={onImportBackup}
                onRequestFactoryReset={onRequestFactoryReset}
              />
            )}
          </div>
        </div>
      )}
    </dialog>
  );
});
