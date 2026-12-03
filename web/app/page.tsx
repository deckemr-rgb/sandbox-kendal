
import { Kabupaten } from "./kabupaten/dashboard";
import { KondisiKendal } from "./kondisi/overview";

export default async function Page({searchParams}: {searchParams: Promise<{run?: string | string[]}>}) {
  const {run} = await searchParams;
  if (typeof run === "string" && run.startsWith("county-")) return <Kabupaten />;
  return <KondisiKendal />;
}
