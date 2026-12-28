// app/bills/my/page.tsx: old address of the client bills page
import { redirect } from "next/navigation";

export default function Page() {
  redirect("/main/client/bills");
}
