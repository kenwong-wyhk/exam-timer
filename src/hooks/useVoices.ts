import { useEffect, useState } from 'react';

/**
 * Loads available Web Speech API voices reliably across Chrome, Edge, Safari, and Firefox.
 * Listens for `voiceschanged` and retries briefly for browsers that hydrate voices lazily.
 */
export function useVoices(): {
  voices: SpeechSynthesisVoice[];
  isSupported: boolean;
} {
  const isSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof SpeechSynthesisUtterance !== 'undefined';

  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => {
    if (!isSupported) return [];
    try {
      return window.speechSynthesis.getVoices();
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!isSupported) return;

    const refresh = () => {
      try {
        const list = window.speechSynthesis.getVoices();
        if (list.length > 0) {
          setVoices(list);
        }
      } catch {
        // Ignore browser errors
      }
    };

    refresh();

    const synth = window.speechSynthesis;
    if (typeof synth.addEventListener === 'function') {
      synth.addEventListener('voiceschanged', refresh);
    } else {
      synth.onvoiceschanged = refresh;
    }

    // Fallback retries in case voiceschanged fires before mount or not at all
    const timers = [150, 500, 1500, 3000].map((delay) => window.setTimeout(refresh, delay));

    return () => {
      if (typeof synth.removeEventListener === 'function') {
        synth.removeEventListener('voiceschanged', refresh);
      }
      for (const id of timers) window.clearTimeout(id);
    };
  }, [isSupported]);

  return { voices, isSupported };
}
