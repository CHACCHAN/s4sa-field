/** この端末だけに覚えておく設定。保存できない環境では、その場限りで有効になる。 */
export function readPref(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writePref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // 覚えられなくても、遊ぶことはできる
  }
}
