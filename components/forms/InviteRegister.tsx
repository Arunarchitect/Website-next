"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "react-toastify";
import RegisterForm from "./RegisterForm";
import { Spinner } from "@/components/common";
import { useAppDispatch, useAppSelector } from "@/redux/hooks";
import { logout as clearAuth } from "@/redux/features/authSlice";
import { useLogoutMutation } from "@/redux/features/authApiSlice";
import {
  apiErrorMessage,
  useAcceptInviteMutation,
  useGetInviteQuery,
} from "@/redux/features/orgAdminApiSlice";
import { fetchAreacalcRole, fetchOrgRole, resolveDestination } from "@/lib/resolveUserDestination";

const buttonClass =
  "flex w-full justify-center rounded-md bg-indigo-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:opacity-50";

/**
 * Register page opened from an invite link (/auth/register?invite=CODE).
 * New people get the form with the promo code filled in; people who already
 * have an account can join with it.
 */
export default function InviteRegister({ code }: { code: string }) {
  const router = useRouter();
  const dispatch = useAppDispatch();
  const { isAuthenticated, isLoading: isAuthLoading, user } = useAppSelector((state) => state.auth);
  const { data: invite, error, isLoading } = useGetInviteQuery(code);
  const [accept, { isLoading: isJoining }] = useAcceptInviteMutation();
  const [logout] = useLogoutMutation();

  if (isLoading || isAuthLoading) {
    return (
      <div className="flex justify-center py-8" role="status" aria-label="Checking your invite">
        <Spinner lg />
      </div>
    );
  }

  if (!invite) {
    return (
      <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-sm text-red-800">
        <p className="font-semibold">This link can&apos;t be used</p>
        <p className="mt-1">{apiErrorMessage(error, "The invite could not be checked. Please try again.")}</p>
      </div>
    );
  }

  const target = invite.project ? `${invite.project} (${invite.organisation})` : invite.organisation;

  const banner = (
    <div className="mb-8 rounded-md border border-indigo-200 bg-indigo-50 p-4 text-sm text-indigo-900">
      <p className="font-semibold">You&apos;re invited to {target}</p>
      <p className="mt-1">You will join as: {invite.role_label}.</p>
    </div>
  );

  if (!isAuthenticated) {
    return (
      <>
        {banner}
        <RegisterForm key={invite.code} invite={invite} />
      </>
    );
  }

  const join = async () => {
    try {
      const result = await accept(code).unwrap();
      toast.success(result.joined ? `You joined ${target}` : "You already have access to this");
      if (result.joined && result.role === "client") {
        router.push("/main/client");
        return;
      }
      const access = localStorage.getItem("access") ?? "";
      const [orgRole, areacalcRole] = await Promise.all([fetchOrgRole(access), fetchAreacalcRole(access)]);
      router.push(resolveDestination({ orgRole, areacalcRole }));
    } catch (e) {
      toast.error(apiErrorMessage(e, "Couldn't join. Please try again."));
    }
  };

  // Signing out keeps this page open, now with the form for a new account.
  const signOut = async () => {
    await logout().unwrap().catch(() => undefined);
    dispatch(clearAuth());
  };

  return (
    <>
      {banner}
      <p className="mb-4 text-center text-sm text-gray-700 dark:text-gray-300">
        You are signed in as <strong>{user?.email ?? "an existing user"}</strong>.
      </p>
      <button type="button" className={buttonClass} disabled={isJoining} onClick={join}>
        {isJoining ? <Spinner sm /> : "Join with this account"}
      </button>
      <button
        type="button"
        onClick={signOut}
        className="mt-3 w-full py-2 text-center text-sm font-semibold text-indigo-600 hover:text-indigo-500"
      >
        Sign out and create a new account
      </button>
      <p className="mt-3 text-center text-sm text-gray-500">
        <Link href="/" className="hover:underline">
          Not now
        </Link>
      </p>
    </>
  );
}
