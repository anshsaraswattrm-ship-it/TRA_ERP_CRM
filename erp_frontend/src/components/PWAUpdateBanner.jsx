import { useEffect } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { RefreshCw, X } from 'lucide-react';

export default function PWAUpdateBanner() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;

      // Har 15 minute mein background check
      setInterval(() => {
        registration.update();
      }, 15 * 60 * 1000);

      // iPad / iPhone par app wapas open karte hi update check kare
      const handleVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
          registration.update();
        }
      };
      document.addEventListener('visibilitychange', handleVisibilityChange);
    },
    onRegisterError(error) {
      console.error('SW registration error:', error);
    },
  });

  useEffect(() => {
    if (!needRefresh) return;
  }, [needRefresh]);

  if (!needRefresh) return null;

  const handleUpdate = async () => {
    await updateServiceWorker(true);
    // Fallback hard reload (especially iOS/iPadOS ke liye)
    window.location.reload();
  };

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[9999] w-[calc(100%-1.5rem)] max-w-md">
      <div className="bg-[#084e8d] text-white px-4 py-3 rounded-2xl shadow-2xl border border-white/15 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="bg-white/15 p-1.5 rounded-lg shrink-0">
            <RefreshCw size={16} className="animate-spin" style={{ animationDuration: '4s' }} />
          </div>
          <div className="min-w-0">
            <p className="text-xs sm:text-sm font-bold leading-tight">
              New Version Available
            </p>
            <p className="text-[11px] text-blue-100 leading-tight mt-0.5 truncate">
              Update now to get the latest fixes.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleUpdate}
            className="px-3 py-1.5 bg-white text-[#084e8d] hover:bg-blue-50 text-xs font-extrabold rounded-xl shadow-sm transition-colors cursor-pointer"
          >
            Update Now
          </button>
          <button
            type="button"
            onClick={() => setNeedRefresh(false)}
            aria-label="Dismiss"
            className="p-1.5 text-blue-100 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
          >
            <X size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}