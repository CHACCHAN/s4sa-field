import {
  Check,
  Code2,
  LogOut,
  RefreshCw,
  Save,
  Server,
  Shield,
  Sparkles,
  UserCheck,
  UserRound,
  X,
} from "lucide-react";
import { type FormEvent, useEffect, useState } from "react";
import {
  formatBytes,
  formatDurationSec,
  formatPercent,
  Panel,
  StatusBadge,
} from "../components/StatusBadge";
import { useApp } from "../context/AppContext";

interface MatrixRow {
  area: string;
  guest: string;
  registered: string;
  permKey?:
    | "canPlayPractice"
    | "canPlayOnline"
    | "canViewTournaments"
    | "canParticipateTournaments"
    | "canUseEditor"
    | "canUploadAssets";
}

const RBAC_MATRIX: MatrixRow[] = [
  {
    area: "練習（CPU 対戦）",
    guest: "可（公式カード + 一時設定）",
    registered: "可（自作カード試運転含む）",
    permKey: "canPlayPractice",
  },
  {
    area: "オンライン（合言葉ルーム）",
    guest: "可（参加・対戦）",
    registered: "可（作成・カスタムルール適用）",
    permKey: "canPlayOnline",
  },
  {
    area: "トーナメント & ランキング（閲覧）",
    guest: "閲覧のみ可",
    registered: "閲覧可",
    permKey: "canViewTournaments",
  },
  {
    area: "トーナメント（作成・参加）",
    guest: "不可",
    registered: "可（永続化）",
    permKey: "canParticipateTournaments",
  },
  {
    area: "エディタ（ノード + AI）",
    guest: "不可（Authentik 誘導）",
    registered: "可（限定機能・DB 永続化）",
    permKey: "canUseEditor",
  },
  {
    area: "画像アップロード（SeaweedFS）",
    guest: "不可",
    registered: "可（WebP 変換・保存）",
    permKey: "canUploadAssets",
  },
  {
    area: "設定（アカウント）",
    guest: "表示名など一時設定",
    registered: "プロフィール・Authentik 連携情報",
  },
];

export function SettingsPage() {
  const {
    publicConfig,
    configLoading,
    user,
    permissions,
    isAuthenticated,
    isGuest,
    isRegistered,
    authBusy,
    loginAsGuest,
    loginWithAuthentik,
    loginAsDevUser,
    updateDisplayName,
    logout,
    refreshConfig,
    refreshSession,
  } = useApp();

  const [guestName, setGuestName] = useState("");
  const [devName, setDevName] = useState("");
  const [profileName, setProfileName] = useState(user?.displayName ?? "");
  const [showRawJson, setShowRawJson] = useState(false);

  useEffect(() => {
    setProfileName(user?.displayName ?? "");
  }, [user?.displayName]);

  const handleUpdateProfile = (e: FormEvent) => {
    e.preventDefault();
    void updateDisplayName(profileName);
  };

  return (
    <div className="space-y-6">
      {/* Account & Session Management */}
      <Panel highlight className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-slate-50">アカウント・セッション管理</h2>
            <p className="mt-1 text-xs text-slate-400">
              署名付き HttpOnly Cookie（ゲスト / Authentik OIDC）でセッション状態を管理します。
            </p>
          </div>
          <div className="flex items-center gap-2">
            <StatusBadge tone={isRegistered ? "amber" : isGuest ? "cyan" : "slate"}>
              {isRegistered ? "Authentik 登録済" : isGuest ? "ゲスト一時参加" : "未ログイン"}
            </StatusBadge>
            <button
              type="button"
              onClick={() => void refreshSession()}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] text-slate-300 transition hover:border-slate-500"
            >
              <RefreshCw className="h-3 w-3" />
              <span>再確認</span>
            </button>
          </div>
        </div>

        {user ? (
          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <div className="rounded-xl border border-slate-800 bg-[#141b28]/75 p-4 text-xs">
              <div className="flex items-center gap-2.5">
                {isRegistered ? (
                  <UserCheck className="h-5 w-5 text-amber-300" />
                ) : (
                  <UserRound className="h-5 w-5 text-sky-300" />
                )}
                <div>
                  <div className="text-sm font-bold text-slate-100">{user.displayName}</div>
                  <div className="font-mono text-[11px] text-slate-400">
                    kind: {user.kind} / role: {user.role}
                  </div>
                </div>
              </div>

              <dl className="mt-4 space-y-2 border-t border-slate-800 pt-3">
                <div className="flex justify-between gap-2">
                  <dt className="text-slate-400">セッション ID</dt>
                  <dd className="truncate font-mono text-slate-200">{user.id}</dd>
                </div>
                {user.kind === "registered" ? (
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">Authentik sub</dt>
                    <dd className="truncate font-mono text-amber-200">{user.authentikSub}</dd>
                  </div>
                ) : (
                  <div className="flex justify-between gap-2">
                    <dt className="text-slate-400">有効期限</dt>
                    <dd className="font-mono text-sky-200">
                      {new Date(user.expiresAt).toLocaleString("ja-JP")}
                    </dd>
                  </div>
                )}
              </dl>

              <div className="mt-4 flex flex-wrap gap-2">
                {isGuest ? (
                  <button
                    type="button"
                    disabled={authBusy}
                    onClick={() => loginWithAuthentik("/settings")}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
                  >
                    <Shield className="h-3.5 w-3.5" />
                    <span>Authentik でアップグレード</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void logout()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>ログアウト</span>
                </button>
              </div>
            </div>

            <form
              onSubmit={handleUpdateProfile}
              className="flex flex-col justify-between gap-4 rounded-xl border border-slate-800 bg-[#141b28]/75 p-4"
            >
              <div>
                <label
                  htmlFor="profile-display-name"
                  className="block text-xs font-bold text-slate-200"
                >
                  表示名の変更（PATCH /api/auth/profile）
                </label>
                <p className="mt-1 text-[11px] text-slate-400">
                  {isRegistered
                    ? "PostgreSQL users テーブルと Redis セッションに反映されます。"
                    : "現在のゲスト Redis セッションに一時保存されます。"}
                </p>
                <input
                  id="profile-display-name"
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  maxLength={32}
                  placeholder="新しい表示名"
                  className="mt-3 w-full rounded-xl border border-slate-700 bg-[#0b0f17] px-3.5 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-amber-400/60 focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={authBusy || profileName.trim().length === 0}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{authBusy ? "保存中..." : "表示名を保存"}</span>
              </button>
            </form>
          </div>
        ) : (
          <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {/* Guest Join */}
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-slate-800 bg-[#141b28]/75 p-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-sky-300">
                  <UserRound className="h-4 w-4" />
                  <span>ゲストとして参加</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  POST /api/auth/guest（TTL:{" "}
                  {formatDurationSec(publicConfig?.auth.guestSessionTtlSec)}）
                </p>
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="表示名（任意）"
                  maxLength={32}
                  className="mt-3 w-full rounded-lg border border-slate-700 bg-[#0b0f17] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-sky-400/60 focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void loginAsGuest(guestName)}
                className="w-full rounded-lg bg-sky-500 py-2 text-xs font-bold text-slate-950 transition hover:bg-sky-400 disabled:opacity-50"
              >
                ゲスト開始
              </button>
            </div>

            {/* Authentik Login */}
            <div className="flex flex-col justify-between gap-3 rounded-xl border border-amber-400/25 bg-[#141b28]/75 p-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                  <Shield className="h-4 w-4" />
                  <span>Authentik OIDC ログイン</span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  Authorization Code + PKCE
                  (S256)。エディタ・大会作成・画像アップロードが解放されます。
                </p>
                <div className="mt-2">
                  <StatusBadge tone={publicConfig?.auth.authentikEnabled ? "emerald" : "slate"}>
                    {publicConfig?.auth.authentikEnabled ? "有効" : "未構成（ENV 未設定）"}
                  </StatusBadge>
                </div>
              </div>
              <button
                type="button"
                disabled={authBusy}
                onClick={() => loginWithAuthentik("/settings")}
                className="w-full rounded-lg bg-amber-500 py-2 text-xs font-bold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
              >
                Authentik でログイン
              </button>
            </div>

            {/* Dev Mock Login (strictly gated) */}
            {publicConfig?.auth.devMockEnabled ? (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-violet-500/35 bg-violet-950/20 p-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold text-violet-300">
                    <Sparkles className="h-4 w-4" />
                    <span>Dev Mock 登録ログイン</span>
                  </div>
                  <p className="mt-1 text-[11px] text-slate-400">
                    開発環境限定（AUTH_DEV_MOCK_ENABLED=true）
                  </p>
                  <input
                    type="text"
                    value={devName}
                    onChange={(e) => setDevName(e.target.value)}
                    placeholder="テスト表示名（任意）"
                    maxLength={32}
                    className="mt-3 w-full rounded-lg border border-violet-500/30 bg-[#0b0f17] px-3 py-2 text-xs text-slate-100 placeholder-slate-500 focus:border-violet-400 focus:outline-none"
                  />
                </div>
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void loginAsDevUser(devName)}
                  className="w-full rounded-lg border border-violet-400/50 bg-violet-500/25 py-2 text-xs font-bold text-violet-100 transition hover:bg-violet-500/35 disabled:opacity-50"
                >
                  開発ユーザーでログイン
                </button>
              </div>
            ) : null}
          </div>
        )}

        {/* Allow switching to dev mock even when logged in as guest */}
        {isGuest && publicConfig?.auth.devMockEnabled ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-violet-500/30 bg-violet-950/20 px-4 py-3 text-xs">
            <span className="text-violet-200">
              開発モック有効時: ゲスト状態から登録ユーザー権限をテストできます。
            </span>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void loginAsDevUser()}
              className="rounded-lg border border-violet-400/50 bg-violet-500/25 px-3 py-1.5 text-xs font-semibold text-violet-100 transition hover:bg-violet-500/35 disabled:opacity-50"
            >
              Dev Mock 登録ログイン
            </button>
          </div>
        ) : null}
      </Panel>

      {/* Live RBAC Matrix */}
      <Panel className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-5 py-4">
          <div>
            <h3 className="text-sm font-bold text-slate-100">認証・認可マトリクス（Live RBAC）</h3>
            <p className="text-xs text-slate-400">
              設計仕様 docs/01-architecture.md Section 4 準拠
            </p>
          </div>
          <StatusBadge tone={isAuthenticated ? "emerald" : "slate"}>
            {isAuthenticated
              ? `現在: ${isRegistered ? "登録ユーザー" : "ゲスト"}`
              : "現在: 未ログイン"}
          </StatusBadge>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs">
            <thead className="border-b border-slate-800 bg-[#0b0f17]/80 text-[11px] text-slate-400">
              <tr>
                <th className="px-5 py-3 font-semibold">機能領域</th>
                <th className={`px-4 py-3 font-semibold ${isGuest ? "text-sky-300" : ""}`}>
                  ゲスト（Cookie / Redis）
                </th>
                <th className={`px-4 py-3 font-semibold ${isRegistered ? "text-amber-300" : ""}`}>
                  Authentik 登録（OIDC / PG）
                </th>
                <th className="px-4 py-3 text-center font-semibold">現在の権限</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {RBAC_MATRIX.map((row) => {
                const allowed =
                  row.permKey !== undefined ? permissions?.[row.permKey] === true : isAuthenticated;
                return (
                  <tr key={row.area} className="transition hover:bg-slate-800/30">
                    <td className="px-5 py-3 font-medium text-slate-200">{row.area}</td>
                    <td
                      className={`px-4 py-3 ${
                        isGuest ? "bg-sky-500/5 text-slate-100" : "text-slate-400"
                      }`}
                    >
                      {row.guest}
                    </td>
                    <td
                      className={`px-4 py-3 ${
                        isRegistered ? "bg-amber-500/5 text-slate-100" : "text-slate-400"
                      }`}
                    >
                      {row.registered}
                    </td>
                    <td className="px-4 py-3 text-center">
                      {row.permKey === undefined && !isAuthenticated ? (
                        <StatusBadge tone="slate">—</StatusBadge>
                      ) : allowed ? (
                        <StatusBadge tone="emerald">
                          <Check className="h-3 w-3" />
                          許可
                        </StatusBadge>
                      ) : (
                        <StatusBadge tone="rose">
                          <X className="h-3 w-3" />
                          制限
                        </StatusBadge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>

      {/* Live Server Public Config Inspector */}
      <Panel className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Server className="h-4.5 w-4.5 text-amber-300" />
            <div>
              <h3 className="text-sm font-bold text-slate-100">サーバー公開設定インスペクタ</h3>
              <p className="text-xs text-slate-400">
                GET /api/config/public（非機密項目のみ・フロント側ハードコードなし）
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowRawJson((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-slate-500"
            >
              <Code2 className="h-3.5 w-3.5" />
              <span>{showRawJson ? "サマリー表示" : "JSON 表示"}</span>
            </button>
            <button
              type="button"
              disabled={configLoading}
              onClick={() => void refreshConfig()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-semibold text-slate-300 transition hover:border-amber-400/40 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${configLoading ? "animate-spin" : ""}`} />
              <span>再取得</span>
            </button>
          </div>
        </div>

        {configLoading && !publicConfig ? (
          <div className="h-40 animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />
        ) : !publicConfig ? (
          <p className="text-xs text-slate-400">公開設定を読み込めませんでした。</p>
        ) : showRawJson ? (
          <pre className="max-h-96 overflow-auto rounded-xl border border-slate-800 bg-[#090c12] p-4 font-mono text-[11px] leading-relaxed text-amber-100/90">
            {JSON.stringify(publicConfig, null, 2)}
          </pre>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            <ConfigGroup
              title="Auth / App"
              rows={[
                ["appBaseUrl", publicConfig.appBaseUrl],
                ["authentikEnabled", String(publicConfig.auth.authentikEnabled)],
                ["devMockEnabled", String(publicConfig.auth.devMockEnabled)],
                ["guestSessionTtlSec", formatDurationSec(publicConfig.auth.guestSessionTtlSec)],
              ]}
            />
            <ConfigGroup
              title="AI (LiteLLM)"
              rows={[
                ["enabled", String(publicConfig.ai.enabled)],
                ["devMockEnabled", String(publicConfig.ai.devMockEnabled)],
                ["rateLimitPerMin", `${publicConfig.ai.rateLimitPerMin} / min`],
              ]}
            />
            <ConfigGroup
              title="Game Defaults"
              rows={[
                [
                  "defaultHp / maxHpCap",
                  `${publicConfig.game.defaultHp} / ${publicConfig.game.maxHpCap}`,
                ],
                [
                  "defaultMp / maxMpCap",
                  `${publicConfig.game.defaultMp} / ${publicConfig.game.maxMpCap}`,
                ],
                ["defaultGold", `¥${publicConfig.game.defaultGold}`],
                [
                  "initialHand / maxHand",
                  `${publicConfig.game.initialHandSize} / ${publicConfig.game.maxHandSize}`,
                ],
                ["maxPlayers", `${publicConfig.game.maxPlayers}`],
                [
                  "turn / defense timeout",
                  `${publicConfig.game.turnTimeoutSec}s / ${publicConfig.game.defenseTimeoutSec}s`,
                ],
                [
                  "allowExceptionCardsDefault",
                  String(publicConfig.game.allowExceptionCardsDefault),
                ],
                [
                  "engineMaxSteps / Chain",
                  `${publicConfig.game.engineMaxSteps} / ${publicConfig.game.engineMaxChainDepth}`,
                ],
              ]}
            />
            <ConfigGroup
              title="Balance Guardrails"
              rows={[
                ["standardHpRatioCap", formatPercent(publicConfig.balance.standardHpRatioCap)],
                ["maxStandardPower", String(publicConfig.balance.maxStandardPower)],
                ["exceptionMaxProcRate", formatPercent(publicConfig.balance.exceptionMaxProcRate)],
                ["exceptionMinCost", String(publicConfig.balance.exceptionMinCost)],
                ["exceptionMaxDrawWeight", String(publicConfig.balance.exceptionMaxDrawWeight)],
              ]}
            />
            <ConfigGroup
              title="Upload (SeaweedFS)"
              rows={[
                ["maxBytes", formatBytes(publicConfig.upload.maxBytes)],
                ["maxDimension", `${publicConfig.upload.maxDimension} px`],
              ]}
            />
            <ConfigGroup
              title="WebSocket"
              rows={[
                ["heartbeatIntervalMs", `${publicConfig.ws.heartbeatIntervalMs} ms`],
                ["idleTimeoutMs", `${publicConfig.ws.idleTimeoutMs} ms`],
              ]}
            />
          </div>
        )}
      </Panel>
    </div>
  );
}

function ConfigGroup({ title, rows }: { title: string; rows: Array<[string, string]> }) {
  return (
    <div className="rounded-xl border border-slate-800/80 bg-[#141b28]/65 p-3.5">
      <div className="mb-2 text-[11px] font-bold tracking-wide text-amber-300 uppercase">
        {title}
      </div>
      <dl className="space-y-1.5 text-[11px]">
        {rows.map(([key, value]) => (
          <div key={key} className="flex items-start justify-between gap-2">
            <dt className="shrink-0 text-slate-400">{key}</dt>
            <dd className="truncate text-right font-mono text-slate-100" title={value}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
