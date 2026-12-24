import { type FormEvent, useEffect, useState } from "react";
import { LoginActions } from "../components/LoginActions";
import { Portrait } from "../components/Portrait";
import { Hero } from "../components/sheet";
import { Button, Field, INPUT_CLASS, Section } from "../components/ui";
import { useApp } from "../context/AppContext";

export function SettingsPage() {
  const { user, isGuest, isRegistered, authBusy, loginAsGuest, updateDisplayName, logout } =
    useApp();

  const [name, setName] = useState(user?.displayName ?? "");
  useEffect(() => {
    setName(user?.displayName ?? "");
  }, [user?.displayName]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void (user ? updateDisplayName(name) : loginAsGuest(name.trim() || undefined));
  };

  return (
    <>
      <Hero
        tone="night"
        title={user?.displayName ?? "ログイン"}
        lead={
          isRegistered
            ? "つくったカードと戦績は、このアカウントに保存されます。"
            : isGuest
              ? "仮の名前で参加しています。ログインすると、カードづくりと大会にも参加できます。"
              : "遊ぶだけなら登録はいりません。ログインすると、カードづくりと大会に参加できます。"
        }
        art={
          user ? (
            <Portrait
              name={user.displayName}
              className="aspect-[3/4] !rounded-b-none lg:aspect-[4/5]"
            />
          ) : undefined
        }
      >
        {isRegistered ? (
          <Button disabled={authBusy} onClick={() => void logout()}>
            ログアウトする
          </Button>
        ) : (
          <LoginActions returnTo="/settings" />
        )}
      </Hero>

      <Section title={user ? "名前を変える" : "仮の名前で遊ぶ"}>
        <form onSubmit={handleSubmit} className="flex max-w-xl flex-wrap items-end gap-3">
          <div className="min-w-60 flex-1">
            <Field label="対戦相手に見える名前" htmlFor="display-name">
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
          </div>
          <Button
            type="submit"
            variant={user ? "primary" : "secondary"}
            className="!py-3"
            disabled={authBusy || (user !== null && (!name.trim() || name === user.displayName))}
          >
            {user ? "保存する" : "この名前ではじめる"}
          </Button>
        </form>
      </Section>
    </>
  );
}
