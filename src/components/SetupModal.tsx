import { useState } from 'react';
import {
  BookOpen,
  FileText,
  Sliders,
  Volume2,
  X,
} from 'lucide-react';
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

export function SetupModal({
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

  if (initialTab !== lastInitialTab) {
    setLastInitialTab(initialTab);
    setActiveTab(initialTab);
  }

  if (!isOpen) return null;

  const isDark = appData.preferences.theme === 'dark';

  const tabs: Array<{ id: SetupTabId; label: string; icon: typeof BookOpen }> = [
    { id: 'exams', label: `Timetable & Exams (${appData.exams.length})`, icon: BookOpen },
    { id: 'scripts', label: 'Scripts', icon: FileText },
    { id: 'voice', label: 'Voice & Audio', icon: Volume2 },
    { id: 'rehearsal', label: 'Publish, Rehearsal & Backup', icon: Sliders },
  ];

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/75 p-2 sm:p-5 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Exam Timer Setup"
    >
      <div
        className={`flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border shadow-2xl ${
          isDark
            ? 'bg-[#001736] border-[#2868B5] text-white'
            : 'bg-white border-[#B8CDE6] text-black'
        }`}
      >
        {/* Modal Header — WYHK Royal Blue / White with Crimson Accent */}
        <div
          className={`flex items-center justify-between border-b-2 border-[#D7000F] px-5 py-3.5 ${
            isDark ? 'bg-[#004898] text-white' : 'bg-[#F5F8FC] text-[#004898]'
          }`}
        >
          <div>
            <h2 className="text-lg font-bold">Exam Timetable &amp; Settings Manager</h2>
            <p className={`text-xs ${isDark ? 'text-[#DCEBFF]' : 'text-slate-600'}`}>
              {appData.configMeta.schoolName} • {appData.configMeta.termName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="close-setup-modal-btn"
            className={`rounded-xl p-2 cursor-pointer ${
              isDark ? 'hover:bg-white/15 text-white' : 'hover:bg-[#E1ECF8] text-[#004898]'
            }`}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tabs */}
        <div
          className={`flex flex-wrap gap-1.5 border-b px-5 py-2.5 ${
            isDark
              ? 'bg-[#00122A] border-[#1A4E8C]'
              : 'bg-[#F4F7FB] border-[#D3E0EE]'
          }`}
        >
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                data-testid={`setup-tab-${tab.id}`}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs sm:text-sm font-bold transition cursor-pointer ${
                  active
                    ? 'bg-[#004898] text-white shadow-xs'
                    : isDark
                      ? 'text-[#B8D4F6] hover:bg-[#00285C]'
                      : 'text-[#004898] hover:bg-[#E1ECF8]'
                }`}
              >
                <Icon className="h-4 w-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5">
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
              onSelectExam={(id) => {
                onSelectExam(id);
              }}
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
    </div>
  );
}
