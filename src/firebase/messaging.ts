
'use client';

import { getMessaging, Messaging } from 'firebase/messaging';
import { getApp } from 'firebase/app';

export function getFirebaseMessaging(): Messaging | null {
  try {
    // Messaging only works in the browser
    if (typeof window !== 'undefined') {
      return getMessaging(getApp());
    }
  } catch (error) {
    console.error('Firebase Messaging could not be initialized:', error);
  }
  return null;
}
