import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  useRef,
} from "react";
import { login as loginRequest, refreshSession } from "../services/api";
import { setAccessToken } from "../services/apiClient";
import { invalidateApiCache } from "../services/apiCache";
import {
  clearAuthSession,
  readAuthSession,
  writeAuthSession,
} from "./authSession";

const AuthContext = createContext(null);
const REFRESH_BEFORE_EXPIRY_MS = 5 * 60 * 1000;
const ACTIVE_WINDOW_MS = 25 * 60 * 1000;

export function AuthProvider({ children }) {
  const [session, setSession] = useState(() => {
    const saved = readAuthSession();
    setAccessToken(saved?.accessToken);
    return saved;
  });

  const lastActivityAtRef = useRef(Date.now());
  const refreshingRef = useRef(false);

  const signOut = useCallback(() => {
    setAccessToken(null);
    clearAuthSession();
    invalidateApiCache();
    setSession(null);
  }, []);

  const signIn = useCallback(async (credentials) => {
    const result = await loginRequest(credentials);
    if (
      !result.accessToken ||
      !result.user?.id ||
      !result.user?.role ||
      !(Date.parse(result.expiresAt) > Date.now())
    ) {
      throw new Error("Phản hồi đăng nhập không hợp lệ.");
    }

    const nextSession = {
      accessToken: result.accessToken,
      expiresAt: result.expiresAt,
      user: result.user,
    };
    lastActivityAtRef.current = Date.now();
    invalidateApiCache();
    setAccessToken(result.accessToken);
    writeAuthSession(nextSession);
    setSession(nextSession);
    return result;
  }, []);
  useEffect(() => {
    if (!session) return;
    const markActive = () => {
      lastActivityAtRef.current = Date.now();
    };
    const events = ["pointerdown", "keydown", "scroll", "touchstart"];
    events.forEach((evt) =>
      window.addEventListener(evt, markActive, { passive: true }),
    );
    return () =>
      events.forEach((evt) => window.removeEventListener(evt, markActive));
  }, [session]);

  const tryRefresh = useCallback(async () => {
    if (refreshingRef.current) return;
    if (Date.now() - lastActivityAtRef.current > ACTIVE_WINDOW_MS) return;
    refreshingRef.current = true;

    try {
      const result = await refreshSession();
      if (!result?.accessToken || !(Date.parse(result.expiresAt) > Date.now()))
        return;
      const nextSession = {
        accessToken: result.accessToken,
        expiresAt: result.expiresAt,
        user: result.user,
      };

      setAccessToken(result.accessToken);
      writeAuthSession(nextSession);
      setSession(nextSession);
    } catch {
    } finally {
      refreshingRef.current = false;
    }
  }, []);
  useEffect(() => {
    if (!session) return;
    const expiresAtMs = Date.parse(session.expiresAt);
    const remainingMs = expiresAtMs - Date.now();
    if (remainingMs <= 0) {
      signOut();
      return;
    }
    // timer đăng xuất khi hết hạn
    const logoutTimer = setTimeout(signOut, remainingMs);
    // timer gọi gia hạn trước 5p
    const refreshDelayMs = Math.max(0, remainingMs - REFRESH_BEFORE_EXPIRY_MS);
    const refreshTimer = setTimeout(() => {
      void tryRefresh();
    }, refreshDelayMs);

    const handleResume = () => {
      if (document.visibilityState !== "visible") return;
      const left = expiresAtMs - Date.now();
      if (left <= 0) {
        signOut();
      } else if (left <= REFRESH_BEFORE_EXPIRY_MS) {
        void tryRefresh();
      }
    };
    document.addEventListener("visibilitychange", handleResume);
    window.addEventListener("focus", handleResume);
    return () => {
      clearTimeout(logoutTimer);
      clearTimeout(refreshTimer);
      document.removeEventListener("visibilitychange", handleResume);
      window.removeEventListener("focus", handleResume);
    };
  }, [session, signOut, tryRefresh]);

  useEffect(() => {
    window.addEventListener("auth:unauthorized", signOut);
    return () => window.removeEventListener("auth:unauthorized", signOut);
  }, [signOut]);

  const updateUser = useCallback((nextUser) => {
    setSession((current) => {
      if (!current) return current;
      const merged = {
        ...current,
        user:
          typeof nextUser === "function"
            ? nextUser(current.user)
            : { ...current.user, ...nextUser },
      };
      writeAuthSession(merged);
      return merged;
    });
  }, []);

  const user = session?.user ?? null;

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: Boolean(user && session?.accessToken),
        signIn,
        signOut,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context)
    throw new Error("useAuth phải được sử dụng bên trong AuthProvider.");
  return context;
}
