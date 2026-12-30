import { HistoryScreen } from "@/features/history/history-screen";

export default async function DocumentHistoryPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <HistoryScreen documentId={id} />;
}
