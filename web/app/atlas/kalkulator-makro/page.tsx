import { permanentRedirect } from "next/navigation";

export default function LegacyCalculatorPage() {
  permanentRedirect("/atlas/simulasi/klasik");
}
