import { useLayoutEffect, useState, useSyncExternalStore } from 'react';

export function useFramelyTheme() {
  const [choice, setChoice] = useState(() => {
    try { return localStorage.getItem('framely.homeTheme'); } catch { return null; }
  });
  const [system] = useState(() => matchMedia('(prefers-color-scheme: dark)'));
  const prefersDark = useSyncExternalStore(
    (notify) => {
      system.addEventListener('change', notify);
      return () => system.removeEventListener('change', notify);
    },
    () => system.matches,
  );
  const dark = choice === 'dark' || (choice !== 'light' && prefersDark);
  const theme: 'dark' | 'light' = dark ? 'dark' : 'light';
  useLayoutEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (!meta) return;
    const previous = meta.content;
    meta.content = dark ? '#101014' : '#faf9f6';
    return () => { meta.content = previous; };
  }, [dark]);

  function toggleTheme() {
    const next = dark ? 'light' : 'dark';
    setChoice(next);
    try { localStorage.setItem('framely.homeTheme', next); } catch { /* Session only */ }
  }

  return { theme, dark, toggleTheme } as const;
}
