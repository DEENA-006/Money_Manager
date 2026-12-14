"use client";

import * as React from "react";
import type { UserPlan } from "@/lib/account/plan";

export interface AccountStatusValue {
  displayName: string | null;
  avatarUrl: string | null;
  plan: UserPlan;
  deletionScheduledFor: string | null;
  isOwner: boolean;
}

interface AccountStatusContextValue extends AccountStatusValue {
  updateAccountStatus: (patch: Partial<AccountStatusValue>) => void;
}

const DEFAULT_VALUE: AccountStatusValue = {
  displayName: null,
  avatarUrl: null,
  plan: "free",
  deletionScheduledFor: null,
  isOwner: false,
};

const AccountStatusContext = React.createContext<AccountStatusContextValue>({
  ...DEFAULT_VALUE,
  updateAccountStatus: () => {},
});

export function AccountStatusProvider({
  value,
  children,
}: {
  value: AccountStatusValue;
  children: React.ReactNode;
}) {
  const [override, setOverride] = React.useState<Partial<AccountStatusValue>>({});

  const updateAccountStatus = React.useCallback(
    (patch: Partial<AccountStatusValue>) => {
      setOverride((prev) => ({ ...prev, ...patch }));
    },
    []
  );

  const merged = React.useMemo<AccountStatusContextValue>(
    () => ({
      displayName:
        override.displayName !== undefined ? override.displayName : value.displayName,
      avatarUrl:
        override.avatarUrl !== undefined ? override.avatarUrl : value.avatarUrl,
      plan: override.plan !== undefined ? override.plan : value.plan,
      deletionScheduledFor:
        override.deletionScheduledFor !== undefined
          ? override.deletionScheduledFor
          : value.deletionScheduledFor,
      isOwner: override.isOwner !== undefined ? override.isOwner : value.isOwner,
      updateAccountStatus,
    }),
    [override, value, updateAccountStatus]
  );

  return (
    <AccountStatusContext.Provider value={merged}>
      {children}
    </AccountStatusContext.Provider>
  );
}

export function useAccountStatus(): AccountStatusContextValue {
  return React.useContext(AccountStatusContext);
}
