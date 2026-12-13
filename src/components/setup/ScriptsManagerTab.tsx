import { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import type { ResolvedLanguage, ScriptConfig } from '../../types';
import {
  exportScriptToJson,
  importScriptFileContent,
  parseScript,
} from '../../lib/scriptParser';
import { groupVoicesByLanguage } from '../../lib/speechEngine';
import { ConfirmModal } from '../ConfirmModal';

interface ScriptsManagerTabProps {
  scripts: ScriptConfig[];
  initialExamType?: string | null;
  voices: SpeechSynthesisVoice[];
  theme: 'dark' | 'light';
  onUpdateScript: (script: ScriptConfig) => void;
  onAddScript: (script: ScriptConfig) => void;
  onDeleteScript: (examType: string) => void;
}

const INSERT_CHIPS = [
  '[MANUAL:Label] ',
  '[PRE-5] ',
  '[PRE-1] ',
  '[READING_START] ',
  '[START] ',
  '[REMAIN-15] ',
  '[REMAIN-5] ',
  '[END] ',
  '[PAUSE:3]',
  '[PAUSE:10]',
  '[PAUSE:15]',
  '{subject}',
  '{exam_type}',
  '{duration}',
  '{reading_time}',
  '{start_time}',
  '{end_time}',
  '{materials}',
  '{paper}',
  '{papers}',
  '{paper_and_answer}',
  '{answer_book}',
];

export const ScriptsManagerTab = memo(function ScriptsManagerTab({
  scripts,
  initialExamType = null,
  voices,
  theme,
  onUpdateScript,
  onAddScript,
  onDeleteScript,
}: ScriptsManagerTabProps) {
  const idPrefix = useId();
  const [selectedType, setSelectedType] = useState<string>(() => {
    if (initialExamType && scripts.some((s) => s.examType === initialExamType)) {
      return initialExamType;
    }
    return scripts[0]?.examType ?? 'Standard Written';
  });
  const [newTypeName, setNewTypeName] = useState('');
  const [uploadStatus, setUploadStatus] = useState<string>('');
  const [uploadError, setUploadError] = useState<string>('');
  const [pendingDeleteType, setPendingDeleteType] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const editorRef = useRef<HTMLTextAreaElement | null>(null);
  const scriptsRef = useRef(scripts);
  scriptsRef.current = scripts;

  useEffect(() => {
    if (initialExamType && scriptsRef.current.some((s) => s.examType === initialExamType)) {
      setSelectedType(initialExamType);
    }
  }, [initialExamType]);

  const activeScript = scripts.find((s) => s.examType === selectedType) ?? scripts[0] ?? null;
  const parsed = useMemo(
    () => (activeScript ? parseScript(activeScript.rawScript) : { cues: [], warnings: [] }),
    [activeScript],
  );
  const voiceGroups = useMemo(() => groupVoicesByLanguage(voices), [voices]);

  const inputCls =
    'w-full min-h-9 rounded-control border border-input-border bg-input px-3 py-2 text-sm text-ink placeholder:text-ink-muted transition';

  const handleCreateScript = () => {
    const trimmed = newTypeName.trim();
    if (!trimmed) return;
    if (scripts.some((s) => s.examType.toLowerCase() === trimmed.toLowerCase())) {
      setUploadError(`Exam Type "${trimmed}" already exists.`);
      return;
    }
    const isZh = /[\u4e00-\u9fff]|chinese|中文|普通話|putonghua/i.test(trimmed);
    const created: ScriptConfig = {
      examType: trimmed,
      defaultLanguage: isZh ? 'zh-HK' : 'en',
      preferredVoiceURI: '',
      rawScript: isZh
        ? `[PRE-1:檢查頁數] 請檢查{paper}有無漏印題目。[PAUSE:10] 檢查完畢後，請合上{paper}。\n[START:宣布開考] 根據時鐘，現在時間是{start_time}。考試的完結時間為{end_time}。考生可以開始作答。\n[REMAIN-15:尚餘 15 分鐘] 考試時間尚餘 15 分鐘。\n[REMAIN-5:尚餘 5 分鐘] 考試時間尚餘 5 分鐘。\n[END:停止作答] 現在時間是{end_time}。考試現已完結。停止作答。請放下所有文具。\n[MANUAL:G.5 離場宣布] 請收拾自己的個人物品。現在可以離開試場。`
        : `[PRE-1] Check your {paper} to make sure that there are no missing pages. [PAUSE:10] Close the {paper} after checking.\n[START] According to the clock, the time is {start_time}. The finishing time is {end_time}. You may now start.\n[REMAIN-15] You have 15 minutes left.\n[REMAIN-5] You have 5 minutes left.\n[END] The time now is {end_time}. Time is up. Stop working. Put down all your stationery.\n[MANUAL:G.5 Dismissal] You may now pack your personal belongings. You may now leave.`,
    };
    onAddScript(created);
    setSelectedType(trimmed);
    setNewTypeName('');
    setUploadError('');
  };

  const handleInsertChip = (token: string) => {
    if (!activeScript) return;
    const el = editorRef.current;
    if (!el) {
      onUpdateScript({ ...activeScript, rawScript: `${activeScript.rawScript}\n${token}` });
      return;
    }
    const start = el.selectionStart ?? activeScript.rawScript.length;
    const end = el.selectionEnd ?? activeScript.rawScript.length;
    const next =
      activeScript.rawScript.slice(0, start) + token + activeScript.rawScript.slice(end);
    onUpdateScript({ ...activeScript, rawScript: next });
    window.requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activeScript) return;
    setUploadError('');
    setUploadStatus('');
    try {
      const content = await file.text();
      const imported = importScriptFileContent(content, file.name, activeScript.examType);
      onUpdateScript({
        ...activeScript,
        defaultLanguage: imported.defaultLanguage ?? activeScript.defaultLanguage,
        preferredVoiceURI: imported.preferredVoiceURI ?? activeScript.preferredVoiceURI,
        rawScript: imported.rawScript,
      });
      setUploadStatus(`Loaded "${file.name}" into "${activeScript.examType}".`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to parse script file.');
    }
    e.target.value = '';
  };

  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Exam Type selector & creation */}
      <div className="rounded-frame border border-edge bg-surface-elevated p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Select script template"
          >
            {scripts.map((s) => (
              <button
                key={s.examType}
                type="button"
                aria-pressed={activeScript?.examType === s.examType}
                onClick={() => {
                  setSelectedType(s.examType);
                  setUploadStatus('');
                  setUploadError('');
                }}
                className={`btn-instrument inline-flex min-h-9 items-center px-3.5 py-2 text-xs font-bold cursor-pointer ${
                  activeScript?.examType === s.examType
                    ? 'bg-brand text-brand-on'
                    : 'border border-secondary-btn-border bg-secondary-btn text-secondary-btn-text hover:bg-secondary-btn-hover'
                }`}
              >
                {s.examType}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`${idPrefix}-new-type`} className="sr-only">
              New exam script type name
            </label>
            <input
              id={`${idPrefix}-new-type`}
              type="text"
              value={newTypeName}
              onChange={(e) => setNewTypeName(e.target.value)}
              placeholder="New type (e.g. Listening)"
              className="w-52 sm:w-56 min-h-9 rounded-control border border-input-border bg-input px-3 py-1.5 text-xs text-ink placeholder:text-ink-muted"
            />
            <button
              type="button"
              onClick={handleCreateScript}
              className="btn-instrument inline-flex min-h-9 items-center gap-1 bg-success px-3 py-1.5 text-xs font-bold text-success-on hover:bg-success-hover cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Type
            </button>
          </div>
        </div>
      </div>

      {activeScript && (
        <div className="space-y-4">
          {/* Per-Script Voice & Language Settings */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor={`${idPrefix}-script-lang`}
                className="block text-xs font-semibold mb-1 text-ink-secondary"
              >
                Script Default Language
              </label>
              <select
                id={`${idPrefix}-script-lang`}
                aria-describedby={`${idPrefix}-script-lang-hint`}
                value={activeScript.defaultLanguage}
                onChange={(e) =>
                  onUpdateScript({
                    ...activeScript,
                    defaultLanguage: e.target.value as ResolvedLanguage,
                  })
                }
                className={inputCls}
              >
                <option value="en">English (en)</option>
                <option value="zh-HK">Cantonese (zh-HK)</option>
                <option value="zh-CN">Putonghua (zh-CN)</option>
              </select>
              <p
                id={`${idPrefix}-script-lang-hint`}
                className="mt-1 text-xs leading-relaxed text-ink-muted max-w-prose"
              >
                Note: Exams marked Putonghua (or named Putonghua / 普通話) automatically override to
                Putonghua (zh-CN).
              </p>
            </div>

            <div>
              <label
                htmlFor={`${idPrefix}-script-voice`}
                className="block text-xs font-semibold mb-1 text-ink-secondary"
              >
                Preferred Voice for &ldquo;{activeScript.examType}&rdquo;
              </label>
              <select
                id={`${idPrefix}-script-voice`}
                value={activeScript.preferredVoiceURI}
                onChange={(e) =>
                  onUpdateScript({ ...activeScript, preferredVoiceURI: e.target.value })
                }
                className={inputCls}
              >
                <option value="">Auto-select best voice for exam language</option>
                {voiceGroups.map((group) => (
                  <optgroup key={group.groupLabel} label={group.groupLabel}>
                    {group.voices.map((v) => (
                      <option key={v.voiceURI} value={v.voiceURI}>
                        [{v.localService ? 'Offline' : 'Online'}] {v.name} ({v.lang})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>

          {/* Upload / Download toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,.json,text/plain,application/json"
                onChange={(e) => void handleFileUpload(e)}
                className="hidden"
                aria-label="Upload script file"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="btn-instrument inline-flex min-h-9 items-center gap-1.5 border border-secondary-btn-border bg-secondary-btn px-3 py-1.5 text-xs font-semibold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Upload .txt / .json Script
              </button>

              <button
                type="button"
                onClick={() =>
                  downloadFile(
                    activeScript.rawScript,
                    `${activeScript.examType.toLowerCase().replace(/\s+/g, '-')}.txt`,
                    'text/plain;charset=utf-8',
                  )
                }
                className="btn-instrument inline-flex min-h-9 items-center gap-1.5 border border-secondary-btn-border bg-secondary-btn px-3 py-1.5 text-xs font-semibold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export .txt
              </button>

              <button
                type="button"
                onClick={() =>
                  downloadFile(
                    exportScriptToJson(activeScript),
                    `${activeScript.examType.toLowerCase().replace(/\s+/g, '-')}.json`,
                    'application/json;charset=utf-8',
                  )
                }
                className="btn-instrument inline-flex min-h-9 items-center gap-1.5 border border-secondary-btn-border bg-secondary-btn px-3 py-1.5 text-xs font-semibold text-secondary-btn-text hover:bg-secondary-btn-hover cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                Export .json
              </button>
            </div>

            {scripts.length > 1 && (
              <button
                type="button"
                onClick={() => setPendingDeleteType(activeScript.examType)}
                className="btn-instrument inline-flex min-h-9 items-center gap-1 px-3 py-1.5 text-xs font-semibold text-danger-text hover:bg-status-crit-bg cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Delete Exam Type
              </button>
            )}
          </div>

          {uploadStatus && (
            <p role="status" aria-live="polite" className="text-xs font-semibold text-success-text">
              {uploadStatus}
            </p>
          )}
          {uploadError && (
            <p role="alert" className="text-xs font-semibold text-danger-text">
              {uploadError}
            </p>
          )}

          {/* Quick-Insert Tag & Placeholder Chips */}
          <div>
            <div className="text-xs font-semibold mb-1.5 text-ink-muted">
              Click to insert trigger, pause, or placeholder at cursor:{' '}
              <span className="font-normal">
                (<code className="font-mono">{'{paper}'}</code>,{' '}
                <code className="font-mono">{'{papers}'}</code>,{' '}
                <code className="font-mono">{'{paper_and_answer}'}</code>, and{' '}
                <code className="font-mono">{'{answer_book}'}</code> auto-adapt to Question-Answer
                Book vs. Question Paper from each exam&apos;s Desk Materials)
              </span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {INSERT_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleInsertChip(chip)}
                  className="btn-instrument inline-flex min-h-8 items-center border border-secondary-btn-border bg-secondary-btn px-2 py-1 font-mono text-xs font-semibold text-secondary-btn-text hover:bg-brand hover:text-brand-on cursor-pointer"
                >
                  {chip.trim()}
                </button>
              ))}
            </div>
          </div>

          {/* Script Editor */}
          <div>
            <label
              htmlFor={`${idPrefix}-script-editor`}
              className="block text-xs font-semibold mb-1 text-ink-secondary"
            >
              Announcement Script ({activeScript.examType})
            </label>
            <textarea
              id={`${idPrefix}-script-editor`}
              ref={editorRef}
              rows={13}
              value={activeScript.rawScript}
              onChange={(e) => onUpdateScript({ ...activeScript, rawScript: e.target.value })}
              data-testid="script-editor-textarea"
              spellCheck={false}
              className={`${inputCls} font-mono text-xs leading-relaxed`}
            />
          </div>

          {/* Parse Validation Summary */}
          <div
            role="status"
            aria-live="polite"
            className={`rounded-control border p-3.5 text-xs ${
              parsed.warnings.length > 0
                ? 'border-status-warn-border bg-status-warn-bg text-status-warn-text'
                : 'border-status-success-border bg-status-success-bg text-status-success-text'
            }`}
          >
            <div className="flex items-center gap-2 font-bold">
              {parsed.warnings.length > 0 ? (
                <>
                  <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Parsed {parsed.cues.length} valid cues ({parsed.warnings.length} warning
                    {parsed.warnings.length === 1 ? '' : 's'})
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>Script valid — {parsed.cues.length} announcement cues ready.</span>
                </>
              )}
            </div>

            {parsed.warnings.length > 0 && (
              <ul className="mt-2 space-y-1 list-disc list-inside">
                {parsed.warnings.map((w) => (
                  <li key={`${w.lineNumber}-${w.line}`}>
                    Line {w.lineNumber}: {w.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={pendingDeleteType !== null}
        title="Delete Announcement Script?"
        message={`Delete the "${pendingDeleteType ?? ''}" script template? Any exams assigned to this script type will fall back to the first remaining script until reassigned.`}
        confirmLabel="Delete Script"
        theme={theme}
        onConfirm={() => {
          if (pendingDeleteType) {
            const nextOther = scripts.find((s) => s.examType !== pendingDeleteType);
            onDeleteScript(pendingDeleteType);
            if (nextOther) setSelectedType(nextOther.examType);
          }
          setPendingDeleteType(null);
        }}
        onCancel={() => setPendingDeleteType(null)}
      />
    </div>
  );
});
