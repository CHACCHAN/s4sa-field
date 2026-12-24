import { useApp } from "../context/AppContext";
import type { AppRoute } from "../lib/router";
import { Button } from "./ui";

/** ログインを促す場面で共通して使うボタン群。 */
export function LoginActions({ returnTo }: { returnTo: AppRoute }) {
  const { publicConfig, authBusy, loginWithAuthentik, loginAsDevUser } = useApp();
  return (
    <div className="flex flex-wrap gap-2">
      {publicConfig?.auth.authentikEnabled !== false ? (
        <Button variant="primary" disabled={authBusy} onClick={() => loginWithAuthentik(returnTo)}>
          ログイン
        </Button>
      ) : null}
      {publicConfig?.auth.devMockEnabled ? (
        <Button disabled={authBusy} onClick={() => void loginAsDevUser()}>
          開発用アカウントで入る
        </Button>
      ) : null}
    </div>
  );
}
