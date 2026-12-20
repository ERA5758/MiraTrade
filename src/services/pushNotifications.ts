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

/**
 * Subscribe this device to Web Push and register the subscription with the
 * server, bound to the signed-in user. Safe to call repeatedly: an existing
 * subscription is reused and simply re-registered (the server keeps
 * subscriptions in memory, so re-registering after a server restart or a
 * fresh app open is what keeps push alive).
 * Returns true when push is active for this device.
 */
export async function subscribeToOrderPush(idToken: string): Promise<boolean> {
  if (!isPushSupported() || Notification.permission !== 'granted' || !idToken) {
    return false;
  }
  try {
    const keyRes = await fetch('/api/push/vapid-public-key');
    if (!keyRes.ok) return false;
    const { publicKey, configured } = (await keyRes.json()) as {
      publicKey?: string;
      configured?: boolean;
    };
    if (!configured || !publicKey) return false;

    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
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
    return res.ok;
  } catch {
    return false;
  }
}

/** Remove this device's push subscription locally and on the server. */
export async function unsubscribeFromOrderPush(idToken: string): Promise<void> {
  if (!isPushSupported()) return;
  try {
    const registration = await navigator.serviceWorker.ready;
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
