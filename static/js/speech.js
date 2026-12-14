import { icon } from './icons.js';

let active = null;
export const tourSpeakLabel = `${icon('volume-2', 14)} 朗读`;

export function stopSpeech() {
  if (!active) return;
  const { controller, audio, url, button, label, utterance } = active;
  active = null;
  controller.abort();
  audio?.pause();
  if (utterance) window.speechSynthesis.cancel();
  if (url) URL.revokeObjectURL(url);
  button.classList.remove('speaking', 'playing');
  if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', 'false');
  if (label) button.innerHTML = label;
}

export async function toggleSpeech(content, button, onError, { plainText = false } = {}) {
  const sameButton = active?.button === button;
  stopSpeech();
  const text = (plainText ? content : content.replace(/!?\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/<[^>]*>/g, '').replace(/[*#_~`]/g, '')).trim();
  if (sameButton || !text) return;
  const label = button.classList.contains('tour-tts-btn') ? tourSpeakLabel : '';
  const session = { controller: new AbortController(), button, label };
  active = session;
  button.classList.add(label ? 'playing' : 'speaking');
  if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', 'true');
  if (label) button.textContent = '正在准备…';
  const fail = () => {
    if (active !== session) return;
    stopSpeech();
    onError('语音合成或播放失败，请重试');
  };
  const finish = () => { if (active === session) stopSpeech(); };
  const fallback = () => {
    if (active !== session || session.utterance) return;
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return fail();
    try {
      session.audio?.pause();
      const speech = new window.SpeechSynthesisUtterance(text);
      speech.lang = 'zh-CN';
      speech.onend = finish;
      speech.onerror = fail;
      session.utterance = speech;
      if (label) button.textContent = '停止朗读';
      window.speechSynthesis.speak(speech);
    } catch {
      fail();
    }
  };
  const timeout = setTimeout(() => session.controller.abort(), 15000);
  try {
    const response = await fetch('/api/tts', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }), signal: session.controller.signal
    });
    if (!response.ok) throw new Error();
    const blob = await response.blob();
    if (active !== session) return;
    session.url = URL.createObjectURL(blob);
    session.audio = new Audio(session.url);
    session.audio.onended = finish;
    session.audio.onerror = fallback;
    if (label) button.textContent = '停止朗读';
    await session.audio.play();
  } catch {
    fallback();
  } finally {
    clearTimeout(timeout);
  }
}
