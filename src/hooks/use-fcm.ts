'use client';

import { useState, useEffect } from 'react';
import { getToken, onMessage } from 'firebase/messaging';
import { getFirebaseMessaging } from '@/firebase/messaging';
import { useUser, useFirestore } from '@/firebase';
import { doc, updateDoc, arrayUnion } from 'firebase/firestore';
import { useToast } from '@/hooks/use-toast';

const VAPID_KEY = 'BNSak5PEIVpo5WhPuJezKvOkyFrylJyJEU0bohT78_0pZW9LA7YjiTNCT3nTDWGYMxwdTip00jFqLSP8MgGumjM';

export function useFCM() {
  const { user } = useUser();
  const db = useFirestore();
  const { toast } = useToast();
  const [permissionStatus, setPermissionStatus] = useState<NotificationPermission>('default');
  const [isRegistering, setIsRegistering] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && 'Notification' in window) {
      setPermissionStatus(Notification.permission);
    }
  }, []);

  useEffect(() => {
    const messaging = getFirebaseMessaging();
    if (!messaging) return;

    const unsubscribe = onMessage(messaging, (payload) => {
      toast({
        title: payload.notification?.title || 'Notification',
        description: payload.notification?.body || '',
      });
    });

    return () => unsubscribe();
  }, [toast]);

  const requestPermission = async () => {
    if (!user || !db || isRegistering) return false;

    setIsRegistering(true);
    try {
      if (!('Notification' in window)) {
        throw new Error('Notifications not supported.');
      }

      const messaging = getFirebaseMessaging();
      if (!messaging) throw new Error('FCM not initialized.');

      const permission = await Notification.requestPermission();
      setPermissionStatus(permission);

      if (permission === 'granted') {
        // ✅ Proper service worker registration with scope
        const registration = await navigator.serviceWorker.register('/firebase-messaging-sw.js', {
          scope: '/'
        });

        // ✅ Ensure service worker is active
        await navigator.serviceWorker.ready;

        // ✅ Get token with VAPID key
        const token = await getToken(messaging, {
          vapidKey: VAPID_KEY,
          serviceWorkerRegistration: registration
        });

        if (token) {
          console.log("✅ FCM Token:", token);

          await updateDoc(doc(db, 'users', user.uid), {
            fcmTokens: arrayUnion(token)
          });

          toast({
            title: "Notifications Enabled",
            description: "You will now receive real-time alerts."
          });

          return true;
        } else {
          throw new Error("No FCM token received.");
        }
      }
    } catch (error: any) {
      console.error('❌ FCM Error:', error);

      toast({
        variant: "destructive",
        title: "Setup Error",
        description: error.message
      });
    } finally {
      setIsRegistering(false);
    }

    return false;
  };

  return {
    permissionStatus,
    requestPermission,
    isRegistering,
    hasToken: false
  };
}