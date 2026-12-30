import { DocumentReviewScreen } from "@/features/review/document-review-screen";

export default async function DocumentReviewPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <DocumentReviewScreen documentId={id} />;
}
