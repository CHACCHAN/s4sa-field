import { type FormEvent, useEffect, useState } from "react";
import { LoginActions } from "../components/LoginActions";
import { Button, Field, INPUT_CLASS, PageHeader, Section } from "../components/ui";
import { useApp } from "../context/AppContext";

const ABILITIES: ReadonlyArray<{ label: string; guest: boolean }> = [
  { label: "練習", guest: true },
  { label: "合言葉でのオンライン対戦", guest: true },
  { label: "図鑑と大会の閲覧", guest: true },
  { label: "大会の開催と参加、ランキングへの記録", guest: false },
  { label: "工房でのカードづくりと画像の追加", guest: false },
];

export function SettingsPage() {
  const {
    publicConfig,
    user,
    isGuest,
    isRegistered,
    authBusy,
    loginAsGuest,
    updateDisplayName,
    logout,
  } = useApp();

  const [name, setName] = useState(user?.displayName ?? "");
  useEffect(() => {
    setName(user?.displayName ?? "");
  }, [user?.displayName]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void (user ? updateDisplayName(name) : loginAsGuest(name.trim() || undefined));
  };

  const showServerSettings = Boolean(
    publicConfig && (user?.role === "admin" || publicConfig.auth.devMockEnabled),
  );

  return (
    <>
      <PageHeader title={user ? "アカウント" : "ログイン"}>
        {isRegistered
          ? "ログイン中です。つくったカードと戦績は保存されます。"
          : isGuest
            ? "仮の名前で参加しています。しばらく使わないと名前は消えます。"
            : "ログインするとカードづくりと大会に参加できます。遊ぶだけなら登録はいりません。"}
      </PageHeader>

      <div className="grid gap-x-14 lg:grid-cols-2">
        <div>
          {!isRegistered ? (
            <Section title="アカウントで入る">
              <LoginActions returnTo="/settings" />
            </Section>
          ) : null}

          <Section title={user ? "名前" : "仮の名前で遊ぶ"}>
            <form onSubmit={handleSubmit} className="max-w-md space-y-4">
              <Field
                label="表示名"
                htmlFor="display-name"
                hint="対戦相手に見える名前です。32文字まで。"
              >
                <input
                  id="display-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={32}
                  placeholder={user ? "" : "空欄なら「ゲスト」になります"}
                  className={INPUT_CLASS}
                />
              </Field>
              <Button
                type="submit"
                variant={user ? "primary" : "secondary"}
                disabled={
                  authBusy || (user !== null && (!name.trim() || name === user.displayName))
                }
              >
                {user ? "名前を保存" : "この名前ではじめる"}
              </Button>
            </form>
          </Section>

          {user ? (
            <Section title="ログアウト">
              <Button variant="danger" disabled={authBusy} onClick={() => void logout()}>
                ログアウトする
              </Button>
            </Section>
          ) : null}
        </div>

        <Section title="できること">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-ink/40 text-ink-faint">
              <tr>
                <th className="py-2 font-normal">
                  <span className="sr-only">内容</span>
                </th>
                <th className="w-20 py-2 text-center font-normal">登録なし</th>
                <th className="w-20 py-2 text-center font-normal">ログイン</th>
              </tr>
            </thead>
            <tbody>
              {ABILITIES.map((row) => (
                <tr key={row.label} className="border-b border-rule">
                  <td className="py-3 pr-3">{row.label}</td>
                  <td className="py-3 text-center">
                    {row.guest ? "できる" : <span className="text-ink-faint">—</span>}
                  </td>
                  <td className="py-3 text-center">できる</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>

      {showServerSettings ? (
        <details className="border-t border-rule pt-4 text-sm">
          <summary className="cursor-pointer text-ink-soft">サーバー設定（管理者・開発用）</summary>
          <pre className="mt-3 max-h-96 overflow-auto rounded-lg bg-paper-deep p-4 font-mono text-xs leading-relaxed">
            {JSON.stringify(publicConfig, null, 2)}
          </pre>
        </details>
      ) : null}
    </>
  );
}
