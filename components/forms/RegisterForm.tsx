"use client";

import { useRegister } from "@/hooks";
import { Form } from "@/components/forms";
import type { InviteInfo } from "@/redux/features/orgAdminApiSlice";

/** With an invite, the promo code (and the email, if the invite names one) is filled in and locked. */
export default function RegisterForm({ invite }: { invite?: InviteInfo }) {
  const {
    first_name,
    last_name,
    email,
    password,
    re_password,
    promo_code,
    isLoading,
    onChange,
    onSubmit,
  } = useRegister(invite);

  const config = [
    {
      labelText: "First Name",
      labelId: "first_name",
      type: "text",
      value: first_name,
      required: true,
    },
    {
      labelText: "Last Name",
      labelId: "last_name",
      type: "text",
      value: last_name,
      required: true,
    },
    {
      labelText: "Email",
      labelId: "email",
      type: "email",
      value: email,
      required: true,
      readOnly: !!invite?.email,
    },
    {
      labelText: "Password",
      labelId: "password",
      type: "password",
      value: password,
      required: true,
    },
    {
      labelText: "Confirm Password",
      labelId: "re_password",
      type: "password",
      value: re_password,
      required: true,
    },
    {
      labelText: "Promo Code",
      labelId: "promo_code",
      type: "text",
      value: promo_code,
      required: true,
      readOnly: !!invite,
    },
  ];

  return (
    <Form
      config={config}
      isLoading={isLoading}
      btnText="Sign Up"
      onChange={onChange}
      onSubmit={onSubmit}
      btnDisabled={!promo_code.trim()}
    />
  );
}