"use client";

import * as React from "react";

export interface AppLockInitialContextValue {
  appLockEnabled: boolean;
  biometricEnabled: boolean;
  timeoutSeconds: number;
  initialLocked: boolean;
  canResetViaReauth: boolean;
}

const DEFAULT_LOCK_VALUE: AppLockInitialContextValue = {
  appLockEnabled: false,
  biometricEnabled: false,
  timeoutSeconds: 300,
  initialLocked: false,
  canResetViaReauth: false,
};

const AppLockContext =
  React.createContext<AppLockInitialContextValue>(DEFAULT_LOCK_VALUE);

export function AppLockProvider({
  value,
  children,
}: {
  value: AppLockInitialContextValue;
  children: React.ReactNode;
}) {
  return <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>;
}

export function useAppLockInitial(): AppLockInitialContextValue {
  return React.useContext(AppLockContext);
}
