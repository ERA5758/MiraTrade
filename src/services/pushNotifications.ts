// Web Push registration for order-close notifications.
// The server sends the push when a broker position disappears, so the
// notification arrives even when the app is fully closed.

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function keysEqual(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const viewA = new Uint8Array(a);
  if (viewA.length !== b.length) return false;
  for (let i = 0; i < viewA.length; i += 1) {
    if (viewA[i] !== b[i]) return false;
  }
  return true;
}

async function getReadyServiceWorker(timeoutMs = 8000): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  let existing = await navigator.serviceWorker.getRegistration();
  if (!existing) {
    existing = await navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
  }
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<ServiceWorkerRegistration | null>((resolve) =>
      setTimeout(() => resolve(existing ?? null), timeoutMs)
    ),
  ]);
}

export interface PushSubscribeResult {
  ok: boolean;
  error?: string;
}

/**
 * Subscribe this device to Web Push and register the subscription with the
 * server, bound to the signed-in user. Automatically re-subscribes if the
 * existing browser subscription belongs to a different VAPID public key.
 */
export async function subscribeToOrderPushDetailed(
  idToken: string
): Promise<PushSubscribeResult> {
  if (!isPushSupported()) {
    return {
      ok: false,
      error: 'Browser/perangkat ini belum mendukung Web Push (di iOS harus dipasang ke Layar Utama dulu).',
    };
  }
  if (Notification.permission !== 'granted') {
    return {
      ok: false,
      error: 'Izin notifikasi belum aktif di browser/HP.',
    };
  }
  if (!idToken) {
    return {
      ok: false,
      error: 'Masuk dengan Google dulu sebelum mengaktifkan notifikasi.',
    };
  }
  try {
    const keyRes = await fetch('/api/push/vapid-public-key');
    if (!keyRes.ok) {
      return { ok: false, error: `Gagal mengambil kunci push server (${keyRes.status}).` };
    }
    const { publicKey, configured } = (await keyRes.json()) as {
      publicKey?: string;
      configured?: boolean;
    };
    if (!configured || !publicKey) {
      return { ok: false, error: 'Push belum terkonfigurasi di server (VAPID kosong).' };
    }

    const registration = await getReadyServiceWorker();
    if (!registration || !registration.pushManager) {
      return {
        ok: false,
        error: 'Service Worker belum siap. Coba muat ulang halaman lalu ulangi.',
      };
    }

    const expectedKeyBytes = urlBase64ToUint8Array(publicKey);
    let subscription = await registration.pushManager.getSubscription();
    // If the server's VAPID public key rotated (e.g. after redeploy), replace the stale subscription
    // Only replace when the existing key is readable AND different. Some
    // browsers report applicationServerKey as null; unsubscribing a healthy
    // subscription then failing to re-subscribe loses push entirely.
    if (
      subscription &&
      subscription.options?.applicationServerKey &&
      !keysEqual(subscription.options.applicationServerKey, expectedKeyBytes)
    ) {
      await subscription.unsubscribe().catch(() => false);
      subscription = null;
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: expectedKeyBytes as BufferSource,
      });
    }

    const res = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ subscription: subscription.toJSON() }),
    });
    if (!res.ok) {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      return {
        ok: false,
        error: errBody.error || `Pendaftaran perangkat gagal (${res.status}).`,
      };
    }
    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    return {
      ok: false,
      error: msg
        ? `Gagal mendaftarkan push: ${msg}`
        : 'Gagal mendaftarkan perangkat ke layanan push.',
    };
  }
}

export async function subscribeToOrderPush(idToken: string): Promise<boolean> {
  const res = await subscribeToOrderPushDetailed(idToken);
  return res.ok;
}

/** Remove this device's push subscription locally and on the server. */
export async function unsubscribeFromOrderPush(idToken: string): Promise<void> {
  if (!isPushSupported()) return;
  try {
    const registration = await getReadyServiceWorker();
    if (!registration) return;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    const endpoint = subscription.endpoint;
    await subscription.unsubscribe().catch(() => false);
    if (idToken) {
      await fetch('/api/push/unsubscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ endpoint }),
      }).catch(() => undefined);
    }
  } catch {
    // best effort only
  }
}

export interface PushTestResult {
  ok: boolean;
  configured?: boolean;
  registered?: number;
  sent?: number;
  failed?: number;
  expired?: number;
  lastStatusCode?: number;
  lastError?: string;
  message?: string;
  error?: string;
}

/** Ask the server to send a test Web Push to this user's registered devices. */
export async function sendTestOrderPush(idToken: string): Promise<PushTestResult> {
  const res = await fetch('/api/push/test', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({}),
  });
  const data = (await res.json().catch(() => ({}))) as PushTestResult;
  if (!res.ok && !data.message && !data.error) {
    return { ok: false, error: `Server membalas ${res.status}.` };
  }
  return data;
}
