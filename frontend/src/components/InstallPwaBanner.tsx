"use client";

import React, { useEffect, useState } from "react";
import { Download, Smartphone, X } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function InstallPwaBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isIosTip, setIsIosTip] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    if (isStandalone) return;

    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);

    const ua = window.navigator.userAgent.toLowerCase();
    const isIos = /iphone|ipad|ipod/.test(ua);
    if (isIos) {
      setIsIosTip(true);
    }

    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  if (dismissed || (!deferredPrompt && !isIosTip)) {
    return null;
  }

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice.outcome === "accepted") {
      setDeferredPrompt(null);
    }
  };

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-navy-800/20 bg-navy-900 px-4 py-2.5 text-sm text-white shadow-sm">
      <div className="flex items-center gap-2.5">
        <Smartphone className="h-4 w-4 shrink-0 text-gold-500" />
        {deferredPrompt ? (
          <span>Instala el CRM en tu computador o celular para acceso directo tipo aplicación.</span>
        ) : (
          <span>
            Para instalar en iPhone/iPad: toca <strong>Compartir</strong> y luego{" "}
            <strong>Añadir a pantalla de inicio</strong>.
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        {deferredPrompt && (
          <button
            onClick={handleInstall}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 px-3 py-1.5 text-xs font-semibold text-navy-950 transition hover:bg-gold-600"
          >
            <Download className="h-3.5 w-3.5" />
            Instalar App
          </button>
        )}
        <button
          onClick={() => setDismissed(true)}
          aria-label="Cerrar aviso de instalación"
          className="rounded-lg p-1 text-slate-300 hover:bg-white/10 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
