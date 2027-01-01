// Stand-ins for the browser's speech engine and speech recognition, put in before the app loads.

/** window.__said holds every sentence asked for. The test drives the current one with __boundary() and __end(),
 * or sets window.__auto (milliseconds per sentence) to have each one start and end by itself. */
export const fakeSpeech = (context: any, auto = 0) => context.addInitScript((auto: number) => {
  const w = window as any;
  w.__said = []; w.__auto = auto;
  let current: any = null;
  class Utterance { voice: any = null; lang = ''; rate = 1; pitch = 1; volume = 1; onstart: any; onend: any; onboundary: any; onerror: any; onpause: any; onresume: any; text: string; constructor(text = '') { this.text = text; } }
  const voices = [{ name: 'Stand-in English', lang: 'en-US', localService: true, default: true, voiceURI: 'Stand-in English' }];
  const engine = {
    speaking: false, pending: false, paused: false, onvoiceschanged: null,
    getVoices: () => voices,
    speak(u: any) {
      w.__said.push(u.text); current = u; engine.speaking = true;
      setTimeout(() => {
        if (current !== u) return;
        u.onstart?.({});
        if (w.__auto) setTimeout(() => { if (current !== u) return; current = null; engine.speaking = false; u.onend?.({}); }, w.__auto);
      }, 20);
    },
    cancel() { const u = current; current = null; engine.speaking = false; if (u) setTimeout(() => u.onerror?.({ error: 'interrupted' }), 0); },
    pause() {}, resume() {}, addEventListener() {}, removeEventListener() {},
  };
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: engine });
  Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: Utterance });
  w.__boundary = (charIndex: number, charLength: number) => current?.onboundary?.({ name: 'word', charIndex, charLength });
  w.__end = () => { const u = current; current = null; engine.speaking = false; u?.onend?.({}); };
}, auto);

/** Each start() is counted in window.__mic; it hears the next string of window.__hear. */
export const fakeRecognition = (context: any) => context.addInitScript(() => {
  const w = window as any;
  w.__mic = 0; w.__hear = [];
  class Recognition {
    lang = ''; interimResults = false; maxAlternatives = 1; continuous = false; onresult: any; onerror: any; onend: any; onstart: any; timer: any;
    start() {
      w.__mic++;
      this.timer = setTimeout(() => {
        this.onstart?.({});
        const said = w.__hear.shift();
        if (said !== undefined) {
          const result: any = [{ transcript: said, confidence: 0.95 }]; result.isFinal = true;
          this.onresult?.({ resultIndex: 0, results: [result] });
          this.onend?.({});
        }
      }, 300);
    }
    stop() { clearTimeout(this.timer); setTimeout(() => this.onend?.({}), 0); }
    abort() { clearTimeout(this.timer); setTimeout(() => this.onend?.({}), 0); }
  }
  w.SpeechRecognition = Recognition; w.webkitSpeechRecognition = Recognition;
});

export const marked = (page: any, name: string) => page.evaluate((name: string) => [...((CSS as any).highlights.get(name) ?? [])].map((r: Range) => r.toString()), name);
