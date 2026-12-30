import { DocumentCompareScreen } from "@/features/compare/document-compare-screen";

export default async function DocumentComparePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DocumentCompareScreen documentId={id} />;
}
