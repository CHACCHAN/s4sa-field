import type {
  AuthMeResponse,
  PublicConfig,
  SessionPermissions,
  SessionUser,
} from "@s4sa-field/shared";
import {
  createContext,
  type ReactNode,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api } from "../lib/api";
import { describeError } from "../lib/errors";
import { mayLeave } from "../lib/leaveGuard";
import { type AppRoute, getCurrentRoute, normalizeRoute } from "../lib/router";

export interface NoticeMessage {
  kind: "success" | "error" | "info";
  text: string;
}

export interface AppContextValue {
  route: AppRoute;
  navigate: (to: AppRoute) => void;
  /** 対戦中や工房では、サイトの見出しや行き先を隠して画面いっぱいに使う */
  fullScreen: boolean;
  setFullScreen: (fullScreen: boolean) => void;
  publicConfig: PublicConfig | null;
  configLoading: boolean;
  configError: string | null;
  auth: AuthMeResponse;
  user: SessionUser | null;
  permissions: SessionPermissions | null;
  isAuthenticated: boolean;
  isGuest: boolean;
  isRegistered: boolean;
  authLoading: boolean;
  authBusy: boolean;
  authError: string | null;
  notice: NoticeMessage | null;
  clearNotice: () => void;
  loginAsGuest: (displayName?: string) => Promise<boolean>;
  loginWithAuthentik: (returnTo?: AppRoute) => void;
  loginAsDevUser: (displayName?: string) => Promise<boolean>;
  updateDisplayName: (displayName: string) => Promise<boolean>;
  logout: () => Promise<boolean>;
  refreshSession: () => Promise<void>;
  refreshConfig: () => Promise<void>;
}

const EMPTY_AUTH: AuthMeResponse = {
  authenticated: false,
  user: null,
};

const AppContext = createContext<AppContextValue | null>(null);

function formatError(err: unknown): string {
  return describeError(err, "うまくいきませんでした。時間をおいてもう一度お試しください。");
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<AppRoute>(() => getCurrentRoute());
  const [fullScreen, setFullScreen] = useState(false);
  const [publicConfig, setPublicConfig] = useState<PublicConfig | null>(null);
  const [configLoading, setConfigLoading] = useState<boolean>(true);
  const [configError, setConfigError] = useState<string | null>(null);

  const [auth, setAuth] = useState<AuthMeResponse>(EMPTY_AUTH);
  const [authLoading, setAuthLoading] = useState<boolean>(true);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [notice, setNotice] = useState<NoticeMessage | null>(null);

  const clearNotice = useCallback(() => {
    setNotice(null);
  }, []);

  /** 次のページを読み終えるまでは、いまのページを見せておく */
  const showRoute = useCallback((target: AppRoute) => {
    startTransition(() => setRoute(target));
  }, []);

  const navigate = useCallback(
    (to: AppRoute) => {
      const target = normalizeRoute(to);
      if (window.location.pathname !== target) {
        window.history.pushState(null, "", target);
      }
      showRoute(target);
    },
    [showRoute],
  );

  // ページが入れ替わってから、いちばん上へ戻す
  const shownRoute = useRef(route);
  useLayoutEffect(() => {
    if (shownRoute.current === route) return;
    shownRoute.current = route;
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [route]);

  useEffect(() => {
    const handlePopState = () => {
      if (mayLeave()) showRoute(getCurrentRoute());
      else window.history.pushState(null, "", shownRoute.current);
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [showRoute]);

  const refreshConfig = useCallback(async () => {
    setConfigLoading(true);
    setConfigError(null);
    try {
      const cfg = await api.getPublicConfig();
      setPublicConfig(cfg);
    } catch (err) {
      setConfigError(formatError(err));
    } finally {
      setConfigLoading(false);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const me = await api.getAuthMe();
      setAuth(me);
    } catch (err) {
      setAuthError(formatError(err));
      setAuth(EMPTY_AUTH);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.all([refreshConfig(), refreshSession()]);
  }, [refreshConfig, refreshSession]);

  const loginAsGuest = useCallback(async (displayName?: string): Promise<boolean> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const me = await api.loginAsGuest(displayName);
      setAuth(me);
      if (displayName) {
        setNotice({ kind: "success", text: `「${displayName}」として参加しました。` });
      }
      return true;
    } catch (err) {
      const message = formatError(err);
      setAuthError(message);
      setNotice({ kind: "error", text: message });
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const loginWithAuthentik = useCallback(
    (returnTo?: AppRoute) => {
      const target = normalizeRoute(returnTo ?? route);
      const url = `/api/auth/login?returnTo=${encodeURIComponent(target)}`;
      window.location.assign(url);
    },
    [route],
  );

  const loginAsDevUser = useCallback(async (displayName?: string): Promise<boolean> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      const me = await api.loginAsDevUser(displayName);
      setAuth(me);
      setNotice({
        kind: "success",
        text: `「${me.user?.displayName ?? "開発ユーザー"}」でログインしました。`,
      });
      return true;
    } catch (err) {
      const message = formatError(err);
      setAuthError(message);
      setNotice({ kind: "error", text: message });
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const updateDisplayName = useCallback(async (displayName: string): Promise<boolean> => {
    const trimmed = displayName.trim();
    if (!trimmed) {
      setNotice({ kind: "error", text: "表示名を入力してください。" });
      return false;
    }
    setAuthBusy(true);
    setAuthError(null);
    try {
      const me = await api.updateDisplayName(trimmed);
      setAuth(me);
      setNotice({
        kind: "success",
        text: `表示名を「${me.user?.displayName ?? trimmed}」に更新しました。`,
      });
      return true;
    } catch (err) {
      const message = formatError(err);
      setAuthError(message);
      setNotice({ kind: "error", text: message });
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const logout = useCallback(async (): Promise<boolean> => {
    setAuthBusy(true);
    setAuthError(null);
    try {
      await api.logout();
      setAuth(EMPTY_AUTH);
      setNotice({ kind: "info", text: "ログアウトしました。" });
      return true;
    } catch (err) {
      const message = formatError(err);
      setAuthError(message);
      setNotice({ kind: "error", text: message });
      return false;
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const value = useMemo<AppContextValue>(() => {
    const user = auth.authenticated ? auth.user : null;
    const isGuest = user?.kind === "guest";
    const isRegistered = user?.kind === "registered";
    return {
      route,
      navigate,
      fullScreen,
      setFullScreen,
      publicConfig,
      configLoading,
      configError,
      auth,
      user,
      permissions: user?.permissions ?? null,
      isAuthenticated: user !== null,
      isGuest,
      isRegistered,
      authLoading,
      authBusy,
      authError,
      notice,
      clearNotice,
      loginAsGuest,
      loginWithAuthentik,
      loginAsDevUser,
      updateDisplayName,
      logout,
      refreshSession,
      refreshConfig,
    };
  }, [
    auth,
    authBusy,
    authError,
    authLoading,
    clearNotice,
    configError,
    configLoading,
    fullScreen,
    loginAsDevUser,
    loginAsGuest,
    loginWithAuthentik,
    logout,
    navigate,
    notice,
    publicConfig,
    refreshConfig,
    refreshSession,
    route,
    updateDisplayName,
  ]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside AppProvider");
  }
  return ctx;
}
