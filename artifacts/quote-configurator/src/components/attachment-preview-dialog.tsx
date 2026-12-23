import { useEffect, useState } from "react";
import { Download, ExternalLink, FileText, Paperclip } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { attachmentDownloadUrl, type ProposalAttachment } from "@/lib/proposals-api";

type PreviewKind = "pdf" | "image" | "text" | "unsupported";

function detectPreviewKind(att: ProposalAttachment): PreviewKind {
  const mime = (att.contentType || "").toLowerCase();
  const name = (att.fileName || "").toLowerCase();
  if (mime === "application/pdf" || name.endsWith(".pdf")) return "pdf";
  if (
    (mime.startsWith("image/") && mime !== "image/svg+xml") ||
    /\.(png|jpe?g|gif|webp|bmp)$/.test(name)
  ) {
    return "image";
  }
  if (
    mime.startsWith("text/") ||
    mime === "application/json" ||
    mime === "application/xml" ||
    /\.(txt|csv|json|xml|md|log|tsv)$/.test(name)
  ) {
    return "text";
  }
  return "unsupported";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function withInlineParam(url: string): string {
  return url.includes("?") ? `${url}&inline=1` : `${url}?inline=1`;
}

export function AttachmentPreviewDialog({
  attachment,
  onClose,
}: {
  attachment: ProposalAttachment | null;
  onClose: () => void;
}) {
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [textError, setTextError] = useState<string | null>(null);

  const kind = attachment ? detectPreviewKind(attachment) : "unsupported";
  const downloadUrl = attachment ? attachmentDownloadUrl(attachment.downloadPath) : "";
  const inlineUrl = downloadUrl ? withInlineParam(downloadUrl) : "";

  useEffect(() => {
    if (!attachment || kind !== "text" || !inlineUrl) {
      setTextContent(null);
      setTextLoading(false);
      setTextError(null);
      return;
    }
    let cancelled = false;
    setTextLoading(true);
    setTextError(null);
    setTextContent(null);
    fetch(inlineUrl, { credentials: "include" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`Could not load file preview (${res.status}).`);
        return res.text();
      })
      .then((content) => {
        if (!cancelled) setTextContent(content);
      })
      .catch((err) => {
        if (!cancelled) {
          setTextError(err instanceof Error ? err.message : "Could not load file preview.");
        }
      })
      .finally(() => {
        if (!cancelled) setTextLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [attachment, kind, inlineUrl]);

  return (
    <Dialog open={attachment !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent
        data-testid="dialog-attachment-preview"
        className="flex h-[85vh] max-w-5xl flex-col gap-3 p-0 overflow-hidden"
      >
        <DialogHeader className="flex flex-row items-center justify-between gap-3 border-b border-border px-5 py-3.5 pr-12 text-left">
          <div className="min-w-0 flex-1">
            <DialogTitle className="flex items-center gap-2 truncate text-sm font-semibold">
              <Paperclip aria-hidden="true" className="h-4 w-4 shrink-0 text-primary" />
              <span className="truncate">{attachment?.fileName}</span>
            </DialogTitle>
            {attachment && (
              <DialogDescription className="mt-0.5 text-xs text-muted-foreground">
                {formatBytes(attachment.sizeBytes)}
                {attachment.contentType ? ` · ${attachment.contentType}` : ""}
                {attachment.uploadedBy ? ` · Uploaded by ${attachment.uploadedBy}` : ""}
              </DialogDescription>
            )}
          </div>
          {attachment && (
            <div className="flex shrink-0 items-center gap-2">
              <a
                href={inlineUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border bg-background px-3 text-xs font-medium text-foreground hover:bg-muted"
              >
                <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
                Open in Tab
              </a>
              <a
                href={downloadUrl}
                className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Download aria-hidden="true" className="h-3.5 w-3.5" />
                Download
              </a>
            </div>
          )}
        </DialogHeader>

        <div className="flex-1 min-h-0 overflow-auto bg-muted/20 p-4">
          {attachment && kind === "pdf" && (
            <iframe
              src={inlineUrl}
              title={attachment.fileName}
              data-testid="attachment-preview-pdf"
              className="h-full w-full rounded-sm border border-border bg-white"
            />
          )}

          {attachment && kind === "image" && (
            <div className="flex h-full w-full items-center justify-center">
              <img
                src={inlineUrl}
                alt={attachment.fileName}
                data-testid="attachment-preview-image"
                className="max-h-full max-w-full rounded-sm border border-border bg-white object-contain shadow-xs"
              />
            </div>
          )}

          {attachment && kind === "text" && (
            <div className="h-full w-full rounded-sm border border-border bg-background p-4 overflow-auto">
              {textLoading && (
                <p className="text-xs text-muted-foreground">Loading preview…</p>
              )}
              {textError && (
                <p role="alert" className="text-xs text-destructive">{textError}</p>
              )}
              {textContent !== null && (
                <pre
                  data-testid="attachment-preview-text"
                  className="whitespace-pre-wrap break-words font-mono text-xs text-foreground"
                >
                  {textContent}
                </pre>
              )}
            </div>
          )}

          {attachment && kind === "unsupported" && (
            <div
              data-testid="attachment-preview-unsupported"
              className="flex h-full flex-col items-center justify-center gap-3 rounded-sm border border-dashed border-border bg-background p-8 text-center"
            >
              <FileText aria-hidden="true" className="h-10 w-10 text-muted-foreground/70" />
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  Inline preview isn&apos;t available for this file type
                </p>
                <p className="text-xs text-muted-foreground">
                  Download <strong>{attachment.fileName}</strong> to open it with your local application.
                </p>
              </div>
              <a
                href={downloadUrl}
                className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                <Download aria-hidden="true" className="h-3.5 w-3.5" />
                Download File
              </a>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
