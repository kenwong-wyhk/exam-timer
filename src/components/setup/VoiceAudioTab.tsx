import { AlertTriangle, Bell, Info, RotateCcw, ShieldCheck, Volume2, VolumeX } from 'lucide-react';
import type { ChimeStyle, ResolvedLanguage, VoiceSettings } from '../../types';
import { groupVoicesByLanguage, hasVoiceForLanguage } from '../../lib/speechEngine';

interface VoiceAudioTabProps {
  voiceSettings: VoiceSettings;
  voices: SpeechSynthesisVoice[];
  isSpeechSupported: boolean;
  theme: 'dark' | 'light';
  onUpdateVoiceSettings: (next: VoiceSettings) => void;
  onTestLanguageVoice: (lang: ResolvedLanguage) => void;
  onTestActiveExamVoice: () => void;
}

export function VoiceAudioTab({
  voiceSettings,
  voices,
  isSpeechSupported,
  theme,
  onUpdateVoiceSettings,
  onTestLanguageVoice,
  onTestActiveExamVoice,
}: VoiceAudioTabProps) {
  const isDark = theme === 'dark';
  const voiceGroups = groupVoicesByLanguage(voices);

  const hasNonDefaultDelivery =
    Math.abs(voiceSettings.rate - 1.0) > 0.001 ||
    Math.abs(voiceSettings.pitch - 1.0) > 0.001 ||
    Math.abs(voiceSettings.volume - 1.0) > 0.001 ||
    Math.abs(voiceSettings.chimeVolume - 0.7) > 0.001;

  const selectCls = `w-full rounded-xl border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#004898] ${
    isDark
      ? 'bg-[#001028] border-[#1D5396] text-white'
      : 'bg-white border-[#B8CDE6] text-black'
  }`;

  const cardCls = `rounded-2xl border p-4 space-y-4 ${
    isDark ? 'bg-[#001F47]/90 border-[#1A4E8C]' : 'bg-[#F5F8FC] border-[#C5D5E8]'
  }`;

  const renderVoiceDropdown = (
    label: string,
    value: string,
    onChange: (uri: string) => void,
    testLang?: ResolvedLanguage,
  ) => {
    const availability = testLang ? hasVoiceForLanguage(voices, testLang) : null;
    return (
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <label className="text-xs font-semibold opacity-85">{label}</label>
            {availability && !availability.hasAny && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  isDark
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                    : 'bg-amber-100 text-amber-900 border border-amber-400'
                }`}
              >
                <AlertTriangle className="h-2.5 w-2.5" />
                Voice Pack Missing
              </span>
            )}
            {availability && availability.hasAny && !availability.hasLocal && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  isDark
                    ? 'bg-[#004898]/50 text-[#CFE4FF] border border-[#3B82D6]/50'
                    : 'bg-[#EBF2FA] text-[#004898] border border-[#004898]/40'
                }`}
              >
                Online Only
              </span>
            )}
          </div>
          {testLang && (
            <button
              type="button"
              onClick={() => onTestLanguageVoice(testLang)}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                isDark
                  ? 'bg-[#00285C] text-[#CFE4FF] hover:bg-[#004898] border border-[#2868B5]'
                  : 'bg-[#EBF2FA] text-[#004898] hover:bg-[#D8E7F7] border border-[#B8CDE6]'
              }`}
            >
              <Volume2 className="h-3 w-3" />
              Test
            </button>
          )}
        </div>
        <select value={value} onChange={(e) => onChange(e.target.value)} className={selectCls}>
          <option value="">Auto-detect best available browser/OS voice</option>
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
    );
  };

  return (
    <div className="space-y-5">
      {/* Speech Support & Offline Voice Inventory Status */}
      <div
        className={`flex items-start gap-3 rounded-xl border p-3.5 text-xs ${
          isSpeechSupported
            ? isDark
              ? 'bg-[#00285C]/55 border-[#2868B5]/60 text-[#DCEBFF]'
              : 'bg-[#EBF2FA] border-[#B8CDE6] text-[#00326E]'
            : isDark
              ? 'bg-rose-950/40 border-[#FF5A65]/50 text-rose-200'
              : 'bg-rose-50 border-[#D7000F]/50 text-rose-900'
        }`}
      >
        <Info className="h-4 w-4 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-bold">
            {isSpeechSupported
              ? `${voices.length} speech voice${voices.length === 1 ? '' : 's'} detected (${voices.filter((v) => v.localService).length} offline local OS, ${voices.filter((v) => !v.localService).length} online).`
              : 'Web Speech API is not supported in this browser.'}
          </p>
          <p className="opacity-85">
            Cantonese (zh-HK) is used for Chinese exams by default; Putonghua (zh-CN) is only used for Putonghua exams/tests. If a Cantonese or Putonghua voice pack is marked missing, install Chinese (Hong Kong / PRC) speech packs in Windows Settings → Time &amp; Language → Speech.
          </p>
        </div>
      </div>

      {/* Offline Safety & Quick Silent Toggle */}
      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-start gap-2.5 text-xs sm:text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={voiceSettings.preferOfflineVoices !== false}
              onChange={(e) =>
                onUpdateVoiceSettings({
                  ...voiceSettings,
                  preferOfflineVoices: e.target.checked,
                })
              }
              className="mt-0.5 h-4 w-4 accent-emerald-500"
            />
            <span>
              <strong className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Prefer Offline Local OS Voices (Recommended for Exam Halls)
              </strong>
              <span className={`block text-xs ${isDark ? 'text-[#9EC4F0]' : 'text-slate-600'}`}>
                Prioritizes locally installed Windows/macOS voices over cloud voices that can fail or hang on flaky hall Wi-Fi. Cloud voices also automatically fall back to local OS voices if an error occurs.
              </span>
            </span>
          </label>

          <button
            type="button"
            onClick={() =>
              onUpdateVoiceSettings({ ...voiceSettings, muted: !voiceSettings.muted })
            }
            className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold cursor-pointer ${
              voiceSettings.muted
                ? 'bg-[#D7000F] text-white'
                : isDark
                  ? 'bg-[#002D63] text-white border border-[#2868B5]'
                  : 'bg-white text-[#004898] border border-[#B8CDE6]'
            }`}
          >
            {voiceSettings.muted ? (
              <>
                <VolumeX className="h-4 w-4" />
                Silent Mode: ON (Audio Muted)
              </>
            ) : (
              <>
                <Volume2 className="h-4 w-4" />
                Audio Active
              </>
            )}
          </button>
        </div>
      </div>

      {/* Per-Language Voice Selectors */}
      <div className={cardCls}>
        <h3 className="text-sm font-bold uppercase tracking-wider">Voice Selection by Language</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {renderVoiceDropdown(
            'English Voice (en)',
            voiceSettings.voiceByLanguage.en,
            (uri) =>
              onUpdateVoiceSettings({
                ...voiceSettings,
                voiceByLanguage: { ...voiceSettings.voiceByLanguage, en: uri },
              }),
            'en',
          )}

          {renderVoiceDropdown(
            'Cantonese Voice (zh-HK — Default Chinese)',
            voiceSettings.voiceByLanguage['zh-HK'],
            (uri) =>
              onUpdateVoiceSettings({
                ...voiceSettings,
                voiceByLanguage: { ...voiceSettings.voiceByLanguage, 'zh-HK': uri },
              }),
            'zh-HK',
          )}

          {renderVoiceDropdown(
            'Putonghua Voice (zh-CN — Putonghua Exams Only)',
            voiceSettings.voiceByLanguage['zh-CN'],
            (uri) =>
              onUpdateVoiceSettings({
                ...voiceSettings,
                voiceByLanguage: { ...voiceSettings.voiceByLanguage, 'zh-CN': uri },
              }),
            'zh-CN',
          )}

          {renderVoiceDropdown(
            'Global Fallback Voice',
            voiceSettings.defaultVoiceURI,
            (uri) =>
              onUpdateVoiceSettings({
                ...voiceSettings,
                defaultVoiceURI: uri,
              }),
          )}
        </div>
      </div>

      {/* Speech Rate, Pitch, Volume */}
      <div className={cardCls}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold uppercase tracking-wider">Speech Delivery &amp; Chime</h3>
          <div className="flex flex-wrap items-center gap-2">
            {hasNonDefaultDelivery && (
              <button
                type="button"
                data-testid="reset-voice-defaults-btn"
                onClick={() =>
                  onUpdateVoiceSettings({
                    ...voiceSettings,
                    rate: 1.0,
                    pitch: 1.0,
                    volume: 1.0,
                    chimeVolume: 0.7,
                  })
                }
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition cursor-pointer ${
                  isDark
                    ? 'bg-[#00285C] hover:bg-[#00397A] text-[#FCE28A] border-[#2868B5]'
                    : 'bg-white hover:bg-[#EBF2FA] text-[#004898] border-[#B8CDE6]'
                }`}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset Defaults
              </button>
            )}
            <button
              type="button"
              onClick={onTestActiveExamVoice}
              data-testid="test-audio-btn"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#004898] px-4 py-2 text-xs font-bold text-white hover:bg-[#0058B8] cursor-pointer"
            >
              <Volume2 className="h-4 w-4" />
              Test Audio (Active Exam)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <div className="flex justify-between text-xs font-semibold mb-1">
              <span>Speech Rate</span>
              <span className="tabular-nums">{voiceSettings.rate.toFixed(2)}x</span>
            </div>
            <input
              type="range"
              min={0.7}
              max={1.3}
              step={0.05}
              value={voiceSettings.rate}
              onChange={(e) =>
                onUpdateVoiceSettings({ ...voiceSettings, rate: Number(e.target.value) })
              }
              className="w-full accent-[#004898]"
            />
            <div className="flex justify-between text-[10px] opacity-60">
              <span>0.7x Slower</span>
              <span>1.0x (Default)</span>
              <span>1.3x Faster</span>
            </div>
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold mb-1">
              <span>Pitch</span>
              <span className="tabular-nums">{voiceSettings.pitch.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={1.5}
              step={0.05}
              value={voiceSettings.pitch}
              onChange={(e) =>
                onUpdateVoiceSettings({ ...voiceSettings, pitch: Number(e.target.value) })
              }
              className="w-full accent-[#004898]"
            />
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold mb-1">
              <span>Voice Volume</span>
              <span className="tabular-nums">{Math.round(voiceSettings.volume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={voiceSettings.volume}
              onChange={(e) =>
                onUpdateVoiceSettings({ ...voiceSettings, volume: Number(e.target.value) })
              }
              className="w-full accent-[#004898]"
            />
          </div>
        </div>

        {/* Web Audio Chime Controls */}
        <div className="border-t border-current/10 pt-4 grid grid-cols-1 sm:grid-cols-3 gap-4 items-center">
          <label className="inline-flex items-center gap-2.5 text-sm font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={voiceSettings.chimeEnabled}
              onChange={(e) =>
                onUpdateVoiceSettings({ ...voiceSettings, chimeEnabled: e.target.checked })
              }
              className="h-4 w-4 accent-[#004898]"
            />
            <Bell className={`h-4 w-4 ${isDark ? 'text-[#7BB4F8]' : 'text-[#004898]'}`} />
            Pre-Announcement Chime
          </label>

          <div>
            <label className="block text-xs font-semibold mb-1 opacity-80">Chime Tone</label>
            <select
              disabled={!voiceSettings.chimeEnabled}
              value={voiceSettings.chimeStyle}
              onChange={(e) =>
                onUpdateVoiceSettings({
                  ...voiceSettings,
                  chimeStyle: e.target.value as ChimeStyle,
                })
              }
              className={`${selectCls} disabled:opacity-40`}
            >
              <option value="two-tone">Two-Tone Exam Hall Chime</option>
              <option value="gentle-bell">Gentle Single Bell</option>
              <option value="soft-chime">Soft Ascending Chime</option>
            </select>
          </div>

          <div>
            <div className="flex justify-between text-xs font-semibold mb-1">
              <span>Chime Volume</span>
              <span className="tabular-nums">{Math.round(voiceSettings.chimeVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              disabled={!voiceSettings.chimeEnabled}
              value={voiceSettings.chimeVolume}
              onChange={(e) =>
                onUpdateVoiceSettings({ ...voiceSettings, chimeVolume: Number(e.target.value) })
              }
              className="w-full accent-[#004898] disabled:opacity-40"
            />
          </div>
        </div>
      </div>
    </div>
  );
}

