let active = null;

export function stopSpeech() {
  if (!active) return;
  const { controller, audio, url, button, label } = active;
  active = null;
  controller.abort();
  audio?.pause();
  if (url) URL.revokeObjectURL(url);
  button.classList.remove('speaking', 'playing');
  if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', 'false');
  if (label) button.textContent = label;
}

export async function toggleSpeech(content, button, onError, { plainText = false } = {}) {
  const sameButton = active?.button === button;
  stopSpeech();
  const text = (plainText ? content : content.replace(/!?\[(.*?)\]\(.*?\)/g, '$1')
    .replace(/<[^>]*>/g, '').replace(/[*#_~`]/g, '')).trim();
  if (sameButton || !text) return;
  const label = button.classList.contains('tour-tts-btn') ? '🔊 朗读' : '';
  const session = { controller: new AbortController(), button, label };
  active = session;
  button.classList.add(label ? 'playing' : 'speaking');
  if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', 'true');
  if (label) button.textContent = '🔊 播放中...';
  const fail = () => {
    if (active !== session) return;
    stopSpeech();
    onError('语音合成或播放失败，请重试');
  };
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
    session.audio.onended = () => { if (active === session) stopSpeech(); };
    session.audio.onerror = fail;
    await session.audio.play();
  } catch {
    fail();
  }
}
