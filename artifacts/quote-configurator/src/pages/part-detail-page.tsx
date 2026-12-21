import { Link, useParams } from "wouter";
import { ArrowLeft } from "lucide-react";
import { PartDetailPanel } from "@/components/part-detail";

export default function PartDetailPage() {
  const params = useParams<{ itemNumber?: string }>();
  const itemNumber = params.itemNumber ? decodeURIComponent(params.itemNumber) : "";

  return (
    <div className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="mb-4">
        <Link
          href="/database"
          data-testid="link-back-database"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" /> Back to Product Database
        </Link>
      </div>
      <div className="rounded-md border border-border bg-card overflow-hidden">
        {itemNumber ? (
          <PartDetailPanel itemNumber={itemNumber} />
        ) : (
          <div className="p-8 text-center text-sm text-muted-foreground">Part not found.</div>
        )}
      </div>
    </div>
  );
}
