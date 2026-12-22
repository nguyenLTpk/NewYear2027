export const FONT = '"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

/** Resolves once the display weights are usable, or after `ms` so a blocked font host never holds the game back. */
export async function fontsReady(ms: number): Promise<boolean> {
  if (!document.fonts?.load) return false;
  const load = Promise.all([document.fonts.load(`900 64px "Be Vietnam Pro"`, 'NHỮNG ĐÊM'), document.fonts.load(`600 18px "Be Vietnam Pro"`, 'Giữ để lùi')]).then(
    (r) => r.every((f) => f.length > 0),
    () => false,
  );
  const timeout = new Promise<boolean>((res) => window.setTimeout(() => res(false), ms));
  return Promise.race([load, timeout]);
}
