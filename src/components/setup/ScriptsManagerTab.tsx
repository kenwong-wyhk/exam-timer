import { useEffect, useRef, useState } from 'react';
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
];

export function ScriptsManagerTab({
  scripts,
  initialExamType = null,
  voices,
  theme,
  onUpdateScript,
  onAddScript,
  onDeleteScript,
}: ScriptsManagerTabProps) {
  const isDark = theme === 'dark';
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

  const activeScript =
    scripts.find((s) => s.examType === selectedType) ?? scripts[0] ?? null;
  const parsed = activeScript ? parseScript(activeScript.rawScript) : { cues: [], warnings: [] };
  const voiceGroups = groupVoicesByLanguage(voices);

  const inputCls = `w-full rounded-xl border px-3 py-2 text-sm transition focus:outline-none focus:ring-2 focus:ring-[#004898] ${
    isDark
      ? 'bg-[#001028] border-[#1D5396] text-white placeholder:text-[#7DA4D4]'
      : 'bg-white border-[#B8CDE6] text-black placeholder:text-slate-400'
  }`;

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
        ? `[PRE-1:檢查頁數] 請檢查試卷有無漏印題目。[PAUSE:10] 檢查完畢後，請合上試卷。\n[START:宣布開考] 根據時鐘，現在時間是{start_time}。考試的完結時間為{end_time}。考生可以開始作答。\n[REMAIN-15:尚餘 15 分鐘] 考試時間尚餘 15 分鐘。\n[REMAIN-5:尚餘 5 分鐘] 考試時間尚餘 5 分鐘。\n[END:停止作答] 現在時間是{end_time}。考試現已完結。停止作答。請放下所有文具。\n[MANUAL:G.5 離場宣布] 請收拾自己的個人物品。現在可以離開試場。`
        : `[PRE-1] Check your question paper to make sure there are no missing pages. [PAUSE:10] Close the question paper after checking.\n[START] According to the clock, the time is {start_time}. The finishing time is {end_time}. You may now start.\n[REMAIN-15] You have 15 minutes left.\n[REMAIN-5] You have 5 minutes left.\n[END] The time now is {end_time}. Time is up. Stop working. Put down all your stationery.\n[MANUAL:G.5 Dismissal] You may now pack your personal belongings. You may now leave.`,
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
      <div
        className={`rounded-2xl border p-4 space-y-3 ${
          isDark ? 'bg-[#001F47]/90 border-[#1A4E8C]' : 'bg-[#F5F8FC] border-[#C5D5E8]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {scripts.map((s) => (
              <button
                key={s.examType}
                type="button"
                onClick={() => {
                  setSelectedType(s.examType);
                  setUploadStatus('');
                  setUploadError('');
                }}
                className={`rounded-xl px-3.5 py-2 text-xs font-bold transition cursor-pointer ${
                  activeScript?.examType === s.examType
                    ? 'bg-[#004898] text-white shadow-xs'
                    : isDark
                      ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC]'
                      : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border border-[#C5D5E8]'
                }`}
              >
                {s.examType}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newTypeName}
              onChange={(e) => setNewTypeName(e.target.value)}
              placeholder="New Exam Type (e.g. Listening)"
              className={`rounded-xl border px-3 py-1.5 text-xs ${
                isDark
                  ? 'bg-[#001028] border-[#1D5396] text-white placeholder:text-[#7DA4D4]'
                  : 'bg-white border-[#B8CDE6] text-black'
              }`}
            />
            <button
              type="button"
              onClick={handleCreateScript}
              className="inline-flex items-center gap-1 rounded-xl bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-600 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Type
            </button>
          </div>
        </div>
      </div>

      {activeScript && (
        <div className="space-y-4">
          {/* Per-Script Voice & Language Settings + File Upload */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold mb-1 opacity-80">
                Script Default Language
              </label>
              <select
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
              <p className={`mt-1 text-[11px] ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
                Note: Exams marked Putonghua (or named Putonghua / 普通話) automatically override to Putonghua (zh-CN).
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1 opacity-80">
                Preferred Voice for &ldquo;{activeScript.examType}&rdquo;
              </label>
              <select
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
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC] border border-[#2868B5]'
                    : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898] border border-[#C5D5E8]'
                }`}
              >
                <Upload className="h-3.5 w-3.5" />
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
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC] border border-[#2868B5]'
                    : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898] border border-[#C5D5E8]'
                }`}
              >
                <Download className="h-3.5 w-3.5" />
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
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'bg-[#00285C] hover:bg-[#00397A] text-[#D7E8FC] border border-[#2868B5]'
                    : 'bg-[#F0F5FB] hover:bg-[#E1ECF8] text-[#004898] border border-[#C5D5E8]'
                }`}
              >
                <FileText className="h-3.5 w-3.5" />
                Export .json
              </button>
            </div>

            {scripts.length > 1 && (
              <button
                type="button"
                onClick={() => setPendingDeleteType(activeScript.examType)}
                className={`inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                  isDark
                    ? 'text-[#FF7A82] hover:bg-[#D7000F]/20'
                    : 'text-[#D7000F] hover:bg-[#FDF0F1]'
                }`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Exam Type
              </button>
            )}
          </div>

          {uploadStatus && <p className="text-xs font-semibold text-emerald-400">{uploadStatus}</p>}
          {uploadError && <p className="text-xs font-semibold text-[#FF7A82]">{uploadError}</p>}

          {/* Quick-Insert Tag & Placeholder Chips */}
          <div>
            <div className={`text-[11px] font-semibold mb-1.5 ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
              Click to insert trigger, pause, or placeholder at cursor:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {INSERT_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => handleInsertChip(chip)}
                  className={`rounded-md px-2 py-1 font-mono text-[11px] font-semibold transition cursor-pointer ${
                    isDark
                      ? 'bg-[#00285C] hover:bg-[#004898] text-[#9EC6F5] hover:text-white border border-[#2868B5]'
                      : 'bg-[#F0F5FB] hover:bg-[#004898] text-[#004898] hover:text-white border border-[#C5D5E8]'
                  }`}
                >
                  {chip.trim()}
                </button>
              ))}
            </div>
          </div>

          {/* Script Editor */}
          <textarea
            ref={editorRef}
            rows={13}
            value={activeScript.rawScript}
            onChange={(e) =>
              onUpdateScript({ ...activeScript, rawScript: e.target.value })
            }
            data-testid="script-editor-textarea"
            spellCheck={false}
            className={`${inputCls} font-mono text-xs leading-relaxed`}
          />

          {/* Parse Validation Summary */}
          <div
            className={`rounded-xl border p-3.5 text-xs ${
              parsed.warnings.length > 0
                ? isDark
                  ? 'bg-amber-950/30 border-amber-500/50'
                  : 'bg-amber-50 border-amber-400'
                : isDark
                  ? 'bg-emerald-950/25 border-emerald-500/40'
                  : 'bg-emerald-50 border-emerald-300'
            }`}
          >
            <div className="flex items-center gap-2 font-bold">
              {parsed.warnings.length > 0 ? (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                  <span>
                    Parsed {parsed.cues.length} valid cues ({parsed.warnings.length} warning
                    {parsed.warnings.length === 1 ? '' : 's'})
                  </span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span>Script valid — {parsed.cues.length} announcement cues ready.</span>
                </>
              )}
            </div>

            {parsed.warnings.length > 0 && (
              <ul className="mt-2 space-y-1 list-disc list-inside opacity-90">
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
}
