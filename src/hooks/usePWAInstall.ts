import { useCallback, useEffect, useState } from 'react';
import { getDesktopBridge } from '../utils/gameSettings';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [isIOS, setIsIOS] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isDesktopExe = getDesktopBridge() !== null;
    const isStandalone =
      isDesktopExe ||
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const userAgent = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(userAgent));

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);

    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const install = useCallback(async () => {
    if (!deferredPrompt) return false;
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
        return true;
      }
      return false;
    } catch {
      // Browsers can reject the prompt when the click is not a trusted user gesture
      // (e.g. automated screenshots) or the installation is already in progress.
      return false;
    }
  }, [deferredPrompt]);

  return {
    isInstallable: deferredPrompt !== null,
    isInstalled,
    isIOS,
    install,
  };
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export function useFullscreenState() {
  const [isFullscreen, setIsFullscreen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    let active = true;
    const bridge = getDesktopBridge();
    let unsubscribe: (() => void) | null = null;
    if (bridge) {
      void bridge.isFullscreen().then((val) => {
        if (active) setIsFullscreen(Boolean(val));
      });
      // F11 / 系统级全屏切换由主进程推送，保证设置界面与真实窗口状态一致。
      if (typeof bridge.onFullscreenChanged === 'function') {
        unsubscribe = bridge.onFullscreenChanged((val) => {
          if (active) setIsFullscreen(Boolean(val));
        });
      }
    } else {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }

    const syncBrowserFs = () => {
      if (!getDesktopBridge()) {
        setIsFullscreen(Boolean(document.fullscreenElement));
      }
    };
    document.addEventListener('fullscreenchange', syncBrowserFs);
    return () => {
      active = false;
      unsubscribe?.();
      document.removeEventListener('fullscreenchange', syncBrowserFs);
    };
  }, []);

  /** 显式设置全屏 / 窗口（桌面版持久化由主进程负责；Web 仅当前会话生效）。 */
  const setFullscreen = useCallback(
    async (flag: boolean) => {
      const next = Boolean(flag);
      const bridge = getDesktopBridge();
      if (bridge) {
        const result = await bridge.setFullscreen(next);
        setIsFullscreen(Boolean(result));
        return Boolean(result);
      }
      try {
        if (next && !document.fullscreenElement) {
          await document.documentElement.requestFullscreen();
        } else if (!next && document.fullscreenElement) {
          await document.exitFullscreen();
        }
        const result = Boolean(document.fullscreenElement);
        setIsFullscreen(result);
        return result;
      } catch {
        return isFullscreen;
      }
    },
    [isFullscreen]
  );

  const toggleFullscreen = useCallback(async () => {
    const bridge = getDesktopBridge();
    if (bridge) {
      const next = await bridge.toggleFullscreen();
      setIsFullscreen(Boolean(next));
      return Boolean(next);
    }
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
        setIsFullscreen(false);
        return false;
      }
      await document.documentElement.requestFullscreen();
      setIsFullscreen(true);
      return true;
    } catch {
      return isFullscreen;
    }
  }, [isFullscreen]);

  return { isFullscreen, toggleFullscreen, setFullscreen };
}
