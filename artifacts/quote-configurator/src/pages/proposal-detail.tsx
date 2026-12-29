import { useEffect, useMemo, useRef, useState } from "react";
import { ProposalEtoRequests } from "@/components/proposal-eto-requests";
import { attachEtoSummaries, etoLineSyncMessage, syncEtoLines } from "@/lib/eto-request";
import { Link, useLocation, useRoute } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle, Archive, ArrowLeft, Check, CheckCircle2, Copy, Download, Eye, GitBranch, Link2, Lock, Mail, MailCheck, MessageSquarePlus,
  PackageCheck, Paperclip, Pencil, RotateCcw, Save, Search, SlidersHorizontal, Trash2, Upload,
} from "lucide-react";
import {
  addProposalNote, attachmentDownloadUrl, createProposalRevision, deleteProposalAttachment,
  deleteProposalNote, EMPTY_SHIPPING_ADDRESS, formatProposalScope, getProposal, missingShippingAddressFields,
  PROPOSALS_QUERY_KEY, ProposalValidationError, SALES_ORDER_NOTE_RESTRICTIONS, SALES_ORDER_NOTE_TYPES,
  updateProposal, updateProposalNote, updateProposalStatus, uploadProposalAttachment,
  type ProposalAttachment, type ProposalDetail, type ProposalRevision, type ProposalStatus, type ShippingAddress,
} from "@/lib/proposals-api";
import {
  companyCodeFromUsUkIn, fetchProposalSalesGroups, fetchProspectTermOptions,
  getOpportunity, getOpportunityFilters, listAccountAddresses, listAccountContacts, listOpportunities, OPPORTUNITIES_QUERY_KEY,
  type AccountAddress, type AccountContact, type Opportunity, type ProspectTermOption,
} from "@/lib/opportunities-api";
import { PRICE_LIST_REGION } from "@/lib/quote-items";
import { currencyFor } from "@/lib/format";
import { resumeDraftProposal } from "@/lib/proposal-draft-session";
import {
  buildQuoteDocument, DEFAULT_WARRANTY_PERIOD, DELIVERY_TERMS_OPTIONS, deriveSalesPool, formatCustomerAddress, formatNamedPlaceFromAddress, PAYMENT_TERMS_OPTIONS,
  BANK_DOCUMENT_DETAILS, BANK_DOCUMENT_OPTIONS, DEFAULT_BANK_DOCUMENT, DEFAULT_LETTER_OF_CREDIT,
  LETTER_OF_CREDIT_DETAILS, LETTER_OF_CREDIT_OPTIONS, letterOfCreditFromPaymentAndUsUkIn, SHIP_METHOD_OPTIONS,
  SHIPPING_DOCUMENT_OPTIONS, WARRANTY_PERIOD_OPTIONS, WARRANTY_TERMS_OPTIONS, normalizeShippingDocuments,
  toggleShippingDocument, warrantyTermsFromUsUkIn, type QuoteDocumentDetails,
} from "@/lib/quote-document";
import { AddressLookupCombobox } from "@/components/address-lookup-combobox";
import { ContactLookupCombobox } from "@/components/contact-lookup-combobox";
import { AttachmentPreviewDialog } from "@/components/attachment-preview-dialog";
import { CreateOrderDialog } from "@/components/create-order-dialog";
import { FinalizeAcceptDialog } from "@/components/finalize-accept-dialog";
import { SendProposalEmailDialog } from "@/components/send-proposal-email-dialog";
import { isAgentSellingEntity } from "@/lib/proposal-email-helpers";
import { getCustomerLockState } from "@/lib/quote-customer-lock";
import { MarkProposalSentDialog } from "@/components/mark-proposal-sent-dialog";
import { QuoteDocument } from "@/components/quote-document";
import { QuoteDocumentViewer } from "@/components/quote-document-generator";
import { OrderAgencySheetViewer } from "@/components/order-agency-sheet";
import { proposalPdfBaseName } from "@/lib/quote-document-pdf";
import { ProposalPrintOptionsDialog, type ProposalPrintOptions } from "@/components/proposal-print-options-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkingAs } from "@/hooks/use-working-as";
import { useAuthState } from "@/lib/auth-session";

const STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: "Draft",
  sent: "Active",
  accepted: "Accepted",
  ordered: "Ordered",
  archived: "Archived",
};

const STATUS_BADGE: Record<ProposalStatus, string> = {
  draft: "border-slate-500/60 bg-slate-100 text-slate-800",
  sent: "border-amber-500/70 bg-amber-500/15 text-amber-900",
  accepted: "border-emerald-600/70 bg-emerald-500/15 text-emerald-900",
  ordered: "border-teal-600/70 bg-teal-600/15 text-teal-900",
  archived: "border-muted-foreground/40 bg-muted text-muted-foreground",
};

const STATUS_DOT: Record<ProposalStatus, string> = {
  draft: "bg-slate-600",
  sent: "bg-amber-500",
  accepted: "bg-emerald-600",
  ordered: "bg-teal-600",
  archived: "bg-muted-foreground",
};

const SHIPPING_FIELDS: { key: keyof ShippingAddress; label: string; required: boolean; span?: boolean; placeholder?: string }[] = [
  { key: "street1", label: "Street 1", required: true, span: true, placeholder: "Street address, P.O. box" },
  { key: "street2", label: "Street 2", required: false, span: true, placeholder: "Suite, building, floor (optional)" },
  { key: "street3", label: "Street 3", required: false, span: true, placeholder: "Additional address line (optional)" },
  { key: "city", label: "City", required: true },
  { key: "state", label: "State / Province", required: true },
  { key: "postalCode", label: "Postal Code", required: true },
  { key: "country", label: "Country", required: true },
];

const CUSTOMER_ADDRESS_FIELDS: { key: keyof QuoteDocumentDetails; label: string; span?: boolean }[] = [
  { key: "addressStreet1", label: "Street 1", span: true },
  { key: "addressStreet2", label: "Street 2", span: true },
  { key: "addressStreet3", label: "Street 3", span: true },
  { key: "addressCity", label: "City" },
  { key: "addressState", label: "State / Province" },
  { key: "addressPostalCode", label: "Postal Code" },
  { key: "addressCountry", label: "Country" },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-US", {
      month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getRevisionSendInfo(revision: ProposalRevision, proposal: ProposalDetail) {
  const detailSentFrom = revision.details.sentFrom ||
    (revision.revisionId === proposal.revisionId ? proposal.details.sentFrom : undefined);
  const detailSentTo = revision.details.sentTo ||
    (revision.revisionId === proposal.revisionId ? proposal.details.sentTo : undefined);
  const detailSentAt = revision.details.sentAt ||
    (revision.revisionId === proposal.revisionId ? proposal.details.sentAt : undefined);
  const detailSentDate = revision.details.sentDate ||
    (revision.revisionId === proposal.revisionId ? proposal.details.sentDate : undefined);
  const detailSentEmail = revision.details.sentEmail ||
    (revision.revisionId === proposal.revisionId ? proposal.details.sentEmail : undefined);
  const chronologicalRevisions = [...proposal.revisions].sort((a, b) => a.revisionId - b.revisionId);
  const index = chronologicalRevisions.findIndex((item) => item.id === revision.id);
  const nextRevisionAt = index >= 0 ? chronologicalRevisions[index + 1]?.createdAt : undefined;
  const start = Date.parse(revision.createdAt);
  const end = nextRevisionAt ? Date.parse(nextRevisionAt) : Number.POSITIVE_INFINITY;
  const sentNote = proposal.notes
    .filter((note) => /^\[(?:Marked as Sent|Email Sent\b)/i.test(note.body))
    .filter((note) => {
      const createdAt = Date.parse(note.createdAt);
      return createdAt >= start && createdAt < end;
    })
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const noteSentTo = sentNote?.body.match(/^(?:Sent To|To):\s*(.+)$/im)?.[1]?.trim();
  const noteSentDate = sentNote?.body.match(/^Sent Date:\s*(.+)$/im)?.[1]?.trim();

  return {
    sentFrom: detailSentFrom || detailSentEmail?.from || undefined,
    sentTo: detailSentTo || (detailSentEmail?.to?.length ? detailSentEmail.to.join(", ") : undefined) || noteSentTo,
    sentAt: detailSentAt || detailSentEmail?.sentAt || sentNote?.createdAt,
    sentDate: detailSentDate || noteSentDate,
    sentEmail: detailSentEmail,
  };
}

function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

const inputClass =
  "w-full rounded-sm border border-input bg-background px-2.5 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-[invalid=true]:border-destructive";

export default function ProposalDetailPage() {
  const [, params] = useRoute("/proposals/:id");
  const [, navigate] = useLocation();
  const proposalId = Number(params?.id);
  const queryClient = useQueryClient();
  const { user } = useWorkingAs();
  const auth = useAuthState();
  const signedInEmail =
    auth.status === "signed-in"
      ? auth.user.email
      : ((user as { email?: string | null } | null)?.email ?? null);

  const query = useQuery({
    queryKey: [...PROPOSALS_QUERY_KEY, "detail", proposalId],
    queryFn: () => getProposal(proposalId),
    enabled: Number.isInteger(proposalId) && proposalId > 0,
  });

  const [status, setStatus] = useState<ProposalStatus>("draft");
  const [details, setDetails] = useState<QuoteDocumentDetails | null>(null);
  const [shipping, setShipping] = useState<ShippingAddress>(EMPTY_SHIPPING_ADDRESS);
  const [dirty, setDirty] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [missingShipping, setMissingShipping] = useState<string[]>([]);

  // Revision modal state
  const [revModalOpen, setRevModalOpen] = useState(false);
  const [revSummary, setRevSummary] = useState("");

  // Sales notes modal state
  const [noteModalOpen, setNoteModalOpen] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState<number | null>(null);
  const [salesOrderNoteId, setSalesOrderNoteId] = useState("");
  const [notesType, setNotesType] = useState("");
  const [noteRestrictions, setNoteRestrictions] = useState("");
  const [noteDetails, setNoteDetails] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);

  // Attachment upload, send email & finalize wizard state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"header" | "lines" | "addresses">("header");
  const [sendEmailOpen, setSendEmailOpen] = useState(false);
  const [markSentOpen, setMarkSentOpen] = useState(false);
  const [finalizeOpen, setFinalizeOpen] = useState(false);
  const [createOrderOpen, setCreateOrderOpen] = useState(false);
  const [archiveModalOpen, setArchiveModalOpen] = useState(false);
  const [agencySheetOpen, setAgencySheetOpen] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<ProposalAttachment | null>(null);
  const [previewSentEmail, setPreviewSentEmail] = useState<{
    revisionId: number;
    from?: string | null;
    to: string[];
    cc: string[];
    subject?: string;
    body?: string;
    attachments: string[];
    sentAt?: string;
    sentDate?: string;
    hasFullEmail: boolean;
  } | null>(null);
  const [pendingAction, setPendingAction] = useState<{ label: string; run: () => void } | null>(null);

  const archiveMutation = useMutation({
    mutationFn: () => updateProposalStatus(proposalId, "archived"),
    onSuccess: (updated) => {
      queryClient.setQueryData([...PROPOSALS_QUERY_KEY, "detail", proposalId], updated);
      queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
      setStatus(updated.status);
      setDirty(false);
      setFormError(null);
      setArchiveModalOpen(false);
      setSaveMessage("Proposal archived");
      setTimeout(() => setSaveMessage(null), 3500);
    },
    onError: (err) => {
      setArchiveModalOpen(false);
      setFormError(err instanceof Error ? err.message : "Could not archive proposal.");
    },
  });

  const reopenAsDraftMutation = useMutation({
    mutationFn: () => updateProposalStatus(proposalId, "draft"),
    onSuccess: (updated) => {
      queryClient.setQueryData([...PROPOSALS_QUERY_KEY, "detail", proposalId], updated);
      queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
      setStatus(updated.status);
      setDirty(false);
      setFormError(null);
      setSaveMessage(`Re-opened Rev ${updated.revisionId} as Draft`);
      setTimeout(() => setSaveMessage(null), 3500);
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : "Could not re-open proposal as Draft.");
    },
  });

  const returnToActiveMutation = useMutation({
    mutationFn: () => updateProposalStatus(proposalId, "sent"),
    onSuccess: (updated) => {
      queryClient.setQueryData([...PROPOSALS_QUERY_KEY, "detail", proposalId], updated);
      queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
      setStatus(updated.status);
      setDirty(false);
      setFormError(null);
      setSaveMessage(`Returned Rev ${updated.revisionId} to Active`);
      setTimeout(() => setSaveMessage(null), 3500);
    },
    onError: (err) => {
      setFormError(err instanceof Error ? err.message : "Could not return proposal to Active.");
    },
  });

  // Opportunity picker modal state (for pulling Customer Address from an Opportunity)
  const [oppPickerOpen, setOppPickerOpen] = useState(false);
  const [oppSearch, setOppSearch] = useState("");
  const autoPulledOppRef = useRef<string | null>(null);

  const oppListQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "picker"],
    queryFn: () => listOpportunities({ page: 1, pageSize: 200 }),
    enabled: oppPickerOpen,
  });

  const accountContactsQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "account-contacts", details?.customerId ?? "", details?.customerCompany ?? ""],
    queryFn: () =>
      listAccountContacts({
        accountId: details?.customerId,
        accountName: details?.customerCompany,
      }),
    enabled: Boolean(details && (details.customerId?.trim() || details.customerCompany?.trim())),
  });

  const accountAddressesQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "account-addresses", details?.customerId ?? "", details?.customerCompany ?? ""],
    queryFn: () =>
      listAccountAddresses({
        accountId: details?.customerId,
        accountName: details?.customerCompany,
      }),
    enabled: Boolean(details && (details.customerId?.trim() || details.customerCompany?.trim())),
  });

  const foSalesOrder = (
    details as { foSalesOrder?: { salesOrderNumber?: string; environment?: string; dataAreaId?: string } } | null
  )?.foSalesOrder;
  const hasFoSalesOrder = Boolean(foSalesOrder?.salesOrderNumber?.trim());
  const isOrderLocked = status === "ordered" || query.data?.status === "ordered" || hasFoSalesOrder;

  // Once a proposal is Active (sent) or later, its commercial terms are fixed: they were sent to the customer.
  const lockActiveFields = isOrderLocked || (status !== "draft" && query.data?.status !== "draft");
  // On Active, Accepted and Ordered proposals, a lock after a field's label marks the fields that cannot be edited.
  const showFieldLocks = status !== "draft" && status !== "archived";
  const lockMark = (locked: boolean) =>
    showFieldLocks && locked ? (
      <Lock aria-label="Not editable" data-testid="field-lock" className="ml-1 inline-block h-3 w-3 -translate-y-px align-middle text-muted-foreground" />
    ) : null;
  const isProspect = (details?.customerProspect ?? "").trim().toLowerCase() === "prospect";
  const isCustomerAccount = (details?.customerProspect ?? "").trim().toLowerCase() === "customer";
  const lockState = useMemo(
    () =>
      details
        ? getCustomerLockState({
            details,
            shipping,
            accountAddresses: accountAddressesQuery.data?.addresses,
          })
        : null,
    [details, shipping, accountAddressesQuery.data?.addresses],
  );
  const lockCustomerFields = isOrderLocked || Boolean(lockState?.lockCustomerFields);
  const lockContactFields = isOrderLocked || Boolean(lockState?.lockContactFields);
  const lockBillingAddressFields = isOrderLocked || Boolean(lockState?.lockBillingAddressFields);
  const lockShippingAddressFields = isOrderLocked || Boolean(lockState?.lockShippingAddressFields);
  const resolvedBillingMappedToAx = lockState?.billingMappedToAx ?? details?.billingMappedToAx ?? null;
  const resolvedShippingMappedToAx = lockState?.shippingMappedToAx ?? details?.shippingMappedToAx ?? null;
  const effectiveCompanyCode =
    companyCodeFromUsUkIn(details?.companyCode) ||
    (query.data?.priceListId === "cn" ? "TOCN" : query.data?.priceListId === "us" ? "TOUS" : "");

  const linkedOpportunityId = (details?.opportunityId || query.data?.opportunityId || "").trim();
  const linkedOpportunityQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "detail", linkedOpportunityId],
    queryFn: () => getOpportunity(linkedOpportunityId),
    enabled: Boolean(linkedOpportunityId),
    staleTime: 60_000,
    retry: false,
  });
  const effectiveSellingEntity =
    linkedOpportunityQuery.data?.sellingEntity != null
      ? String(linkedOpportunityQuery.data.sellingEntity)
      : (details?.sellingEntity ?? null);
  const showOrderAgencySheet = isAgentSellingEntity(effectiveSellingEntity);

  const prospectTermsQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "prospect-terms", details?.opportunityId ?? "", effectiveCompanyCode],
    queryFn: () =>
      fetchProspectTermOptions({
        opportunityId: details?.opportunityId,
        company: effectiveCompanyCode || undefined,
      }),
    enabled: isProspect && Boolean(details?.opportunityId || effectiveCompanyCode),
  });

  const salesGroupsQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "sales-groups"],
    queryFn: fetchProposalSalesGroups,
    enabled: isProspect,
    staleTime: 10 * 60 * 1000,
  });

  const opportunityFiltersQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "filters"],
    queryFn: getOpportunityFilters,
    staleTime: 5 * 60_000,
  });

  const preparedByOptions = useMemo(() => {
    const owners = opportunityFiltersQuery.data?.owner ?? [];
    const current = details?.preparedBy?.trim() ?? "";
    if (current && !owners.includes(current)) {
      return [current, ...owners];
    }
    return owners;
  }, [opportunityFiltersQuery.data, details?.preparedBy]);

  function renderStandardTermSelect(
    id: string,
    fieldKey: "paymentTerms" | "shipMethod" | "deliveryTerms",
    options: readonly string[],
    placeholder: string,
  ) {
    if (!details) return null;
    const value = (details[fieldKey] as string | undefined) ?? "";
    const list = value && !options.includes(value) ? [value, ...options] : options;
    return (
      <select
        id={id}
        data-testid={`select-proposal-${fieldKey}`}
        disabled={isOrderLocked}
        value={value}
        onChange={(e) => updateDetail(fieldKey, e.target.value)}
        className={`${inputClass} cursor-pointer disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground`}
      >
        <option value="">{placeholder}</option>
        {list.map((opt) => (
          <option key={opt} value={opt}>{opt}</option>
        ))}
      </select>
    );
  }

  function renderProspectTermSelect(
    fieldKey: "paymentMethod" | "paymentTerms" | "shipMethod" | "deliveryTerms",
    optionKey: "methodofpayment" | "paymentterms" | "modeofdelivery" | "deliveryterms",
    label: string,
  ) {
    if (!isProspect || !details) return null;
    const opts = prospectTermsQuery.data?.options;
    const company = opts?.dataareaid || effectiveCompanyCode;
    const list: ProspectTermOption[] = opts?.fields?.[optionKey] ?? [];
    const current = (details[fieldKey] as string | undefined) ?? "";

    if (prospectTermsQuery.isError) {
      return (
        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11px] text-destructive">
          <span>Could not load {label} options.</span>
          <button type="button" onClick={() => void prospectTermsQuery.refetch()} className="underline hover:no-underline">
            Retry
          </button>
        </div>
      );
    }

    return (
      <select
        aria-label={`Select ${label}`}
        data-testid={`select-prospect-${optionKey}`}
        disabled={isOrderLocked || prospectTermsQuery.isLoading || !list.length}
        value={list.some((o) => o.value === current) ? current : current ? current : ""}
        onChange={(e) => updateDetail(fieldKey, e.target.value)}
        className={`${inputClass} mb-1.5 cursor-pointer bg-muted/30 text-xs disabled:cursor-not-allowed disabled:opacity-70`}
      >
        <option value="">
          {prospectTermsQuery.isLoading
            ? `Loading ${company || "company"} options…`
            : !company
              ? "Select company (TOUS/TOUK/TOIN/TOCN) first"
              : list.length
                ? `Select ${label} (${company})…`
                : `No options for ${company}`}
        </option>
        {current && !list.some((o) => o.value === current) && (
          <option disabled value={current}>
            {current} (review)
          </option>
        )}
        {list.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }

  function formatAccountAddressOption(addr: AccountAddress): string {
    const parts = [
      addr.addressName,
      addr.street1,
      addr.street2,
      addr.street3,
      addr.city,
      addr.state,
      addr.postalCode,
      addr.country,
    ].filter(Boolean);
    return `[${addr.addressType}] ${parts.join(", ")}`;
  }

  function applyBillingAddress(addr: AccountAddress) {
    if (isOrderLocked) return;
    setDetails((prev) => {
      if (!prev) return prev;
      const next: QuoteDocumentDetails = {
        ...prev,
        addressStreet1: addr.street1 ?? "",
        addressStreet2: addr.street2 ?? "",
        addressStreet3: addr.street3 ?? "",
        addressCity: addr.city ?? "",
        addressState: addr.state ?? "",
        addressPostalCode: addr.postalCode ?? "",
        addressCountry: addr.country ?? "",
        billingLocationId: addr.locationId ?? "",
        billingMappedToAx: addr.mappedToAx ?? null,
      };
      next.billToAddress = formatCustomerAddress(next);
      return next;
    });
    setDirty(true);
    setSaveMessage(null);
  }

  function applyDeliveryAddress(addr: AccountAddress) {
    if (isOrderLocked) return;
    setShipping({
      street1: addr.street1 ?? "",
      street2: addr.street2 ?? "",
      street3: addr.street3 ?? "",
      city: addr.city ?? "",
      state: addr.state ?? "",
      postalCode: addr.postalCode ?? "",
      country: addr.country ?? "",
    });
    const nextNamedPlace = formatNamedPlaceFromAddress({
      city: addr.city,
      state: addr.state,
      postalCode: addr.postalCode,
    });
    setDetails((prev) =>
      prev
        ? {
            ...prev,
            namedPlace: nextNamedPlace,
            shippingLocationId: addr.locationId ?? "",
            shippingMappedToAx: addr.mappedToAx ?? null,
          }
        : prev,
    );
    setDirty(true);
    setMissingShipping([]);
    setFormError(null);
    setSaveMessage(null);
  }

  function selectAccountContact(contact: AccountContact) {
    if (isOrderLocked) return;
    const fallbackAccountPhone =
      accountContactsQuery.data?.accountTelephone1 ?? details?.accountTelephone1 ?? "";
    setDetails((prev) =>
      prev
        ? {
            ...prev,
            customerId: accountContactsQuery.data?.accountId ?? prev.customerId,
            accountTelephone1: fallbackAccountPhone || prev.accountTelephone1,
            contactName: contact.fullName,
            contactId: contact.id,
            contactEmail: contact.email ?? "",
            contactPhone: contact.mobilePhone || fallbackAccountPhone || "",
          }
        : prev,
    );
    setDirty(true);
    setSaveMessage(null);
  }

  function applyOpportunityDetails(opp: Opportunity, markDirty = true) {
    if (isOrderLocked) return;
    setDetails((prev) => {
      if (!prev) return prev;
      const str = (v: string | number | null | undefined) => (v == null ? "" : String(v).trim());
      const customerProspect = str(opp.customerProspect);
      const isCustomer = customerProspect.toLowerCase() === "customer";
      const isOppProspect = customerProspect.toLowerCase() === "prospect";
      const companyCode = companyCodeFromUsUkIn(opp.usukin);
      const next: QuoteDocumentDetails = {
        ...prev,
        opportunityId: opp.id ?? prev.opportunityId,
        opportunityTopic: str(opp.topic) || prev.opportunityTopic,
        customerId: str(opp.customerId) || prev.customerId,
        customerProspect: customerProspect || prev.customerProspect,
        sellingEntity: str(opp.sellingEntity) || prev.sellingEntity,
        companyCode: companyCode || prev.companyCode,
        warrantyTerms: warrantyTermsFromUsUkIn(opp.usukin) || prev.warrantyTerms,
        accountNumber: isCustomer ? str(opp.accountNum) : "",
        salesGroup: isOppProspect ? "" : (str(opp.salesGroup) || prev.salesGroup),
        accountTelephone1: str(opp.accountTelephone1) || prev.accountTelephone1,
        customerCompany: str(opp.potentialCustomer) || prev.customerCompany,
        preparedBy: str(opp.owner) || prev.preparedBy,
        contactName: str(opp.contact) || prev.contactName,
        contactEmail: str(opp.contactEmail) || str(opp.emailAddress) || prev.contactEmail,
        contactPhone: str(opp.contactMobile) || str(opp.accountTelephone1) || prev.contactPhone,
        paymentMethod: isOppProspect ? "" : (str(opp.methodOfPayment) || prev.paymentMethod || ""),
        shipMethod: isOppProspect ? "" : (str(opp.modeOfDelivery) || prev.shipMethod),
        paymentTerms: isOppProspect ? "" : (str(opp.paymentTerm) || prev.paymentTerms),
        letterOfCredit: letterOfCreditFromPaymentAndUsUkIn(
          isOppProspect ? "" : (str(opp.paymentTerm) || prev.paymentTerms),
          opp.usukin || companyCode || prev.companyCode,
        ),
        deliveryTerms: isOppProspect ? "" : (str(opp.deliveryTerm) || prev.deliveryTerms),
        addressStreet1: str(opp.addressStreet1),
        addressStreet2: str(opp.addressStreet2),
        addressStreet3: str(opp.addressStreet3),
        addressCity: str(opp.addressCity),
        addressState: str(opp.addressState),
        addressPostalCode: str(opp.addressPostalCode),
        addressCountry: str(opp.addressCountry) || str(opp.country),
      };
      next.billToAddress = formatCustomerAddress(next);
      return next;
    });
    if (markDirty) {
      setDirty(true);
      setSaveMessage(null);
    }
  }

  // Document viewer (either current proposal or a historical revision)
  const [viewingSnapshot, setViewingSnapshot] = useState<{
    title: string;
    details: QuoteDocumentDetails;
    items: ProposalDetail["items"];
    layout: ProposalDetail["layout"];
    priceListId: ProposalDetail["priceListId"];
    priceListLabel: string;
    proposalNumber: string;
    revisionId: number;
    accepted?: boolean;
  } | null>(null);
  const [pendingPrintSnapshot, setPendingPrintSnapshot] = useState<typeof viewingSnapshot>(null);

  useEffect(() => {
    if (!query.data) return;
    setStatus(query.data.status);
    setDetails(query.data.details);
    setShipping(query.data.shippingAddress ?? EMPTY_SHIPPING_ADDRESS);
    setDirty(false);
    setFormError(null);
    setMissingShipping([]);

    // If linked to an Opportunity and Customer Address is still empty, pull it automatically (never on ordered/locked proposals).
    const d = query.data.details;
    const lockedFromServer =
      query.data.status === "ordered" ||
      Boolean((d as { foSalesOrder?: { salesOrderNumber?: string } }).foSalesOrder?.salesOrderNumber?.trim());
    const hasCustAddress = Boolean(
      d.addressStreet1?.trim() || d.addressCity?.trim() || d.addressPostalCode?.trim() || d.addressCountry?.trim(),
    );
    if (!lockedFromServer && d.opportunityId && !hasCustAddress && autoPulledOppRef.current !== `${query.data.id}:${d.opportunityId}`) {
      autoPulledOppRef.current = `${query.data.id}:${d.opportunityId}`;
      void getOpportunity(d.opportunityId)
        .then((opp) => applyOpportunityDetails(opp, true))
        .catch(() => { /* ignore if opportunity is no longer open */ });
    }
  }, [query.data]);

  // ETO lines take the price, lead time and description from the ETO app once ART has finished the Final ART
  // Review: checked each time the proposal is opened (not on ordered proposals). The page is refreshed only when
  // nothing is being edited, so unsaved changes are never lost.
  const etoSyncedRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  const [etoLineMessage, setEtoLineMessage] = useState<string | null>(null);
  useEffect(() => {
    const data = query.data;
    if (!data || etoSyncedRef.current === data.id) return;
    const locked = data.status === "ordered" ||
      Boolean((data.details as { foSalesOrder?: { salesOrderNumber?: string } }).foSalesOrder?.salesOrderNumber?.trim());
    const hasEtoLines = data.items.some((i) => Boolean(i.etoRequestNumber?.trim()));
    if (locked || !hasEtoLines) return;
    etoSyncedRef.current = data.id;
    void syncEtoLines(data.id)
      .then((r) => {
        const message = etoLineSyncMessage(r);
        if (!message) return;
        setEtoLineMessage(dirtyRef.current ? `${message}. Save your changes, then reload the page to see them.` : message);
        if (!dirtyRef.current) void queryClient.invalidateQueries({ queryKey: [...PROPOSALS_QUERY_KEY, "detail", data.id] });
      })
      .catch(() => undefined);
  }, [query.data, queryClient]);

  const saveMutation = useMutation({
    mutationFn: () =>
      updateProposal(proposalId, {
        status,
        customerCompany: details?.customerCompany,
        endUser: details?.endUser,
        preparedBy: details?.preparedBy,
        quoteDate: details?.quoteDate,
        validUntil: details?.validUntil,
        details: details ?? undefined,
        shippingAddress: shipping,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData([...PROPOSALS_QUERY_KEY, "detail", proposalId], updated);
      queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
      setDirty(false);
      setFormError(null);
      setMissingShipping([]);
      setSaveMessage("Changes saved");
      setTimeout(() => setSaveMessage(null), 3000);
    },
    onError: (err) => {
      if (err instanceof ProposalValidationError) {
        setFormError(err.message);
        setMissingShipping(err.missingShippingFields);
      } else {
        setFormError(err instanceof Error ? err.message : "Could not save changes.");
      }
    },
  });

  const revisionMutation = useMutation({
    mutationFn: () =>
      createProposalRevision(proposalId, {
        summary: revSummary.trim() || undefined,
        savedBy: user?.name ?? details?.preparedBy ?? null,
        status: "draft",
        details: details ?? undefined,
        shippingAddress: shipping,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData([...PROPOSALS_QUERY_KEY, "detail", proposalId], updated);
      queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
      setStatus(updated.status);
      setRevModalOpen(false);
      setRevSummary("");
      setDirty(false);
      setFormError(null);
      setMissingShipping([]);
      setSaveMessage(`Created Revision ${updated.revisionId} (Draft)`);
      setTimeout(() => setSaveMessage(null), 3500);
    },
    onError: (err) => {
      if (err instanceof ProposalValidationError) {
        setRevModalOpen(false);
        setFormError(err.message);
        setMissingShipping(err.missingShippingFields);
      } else {
        setFormError(err instanceof Error ? err.message : "Could not save new revision.");
      }
    },
  });

  const addNoteMutation = useMutation({
    mutationFn: () =>
      addProposalNote(proposalId, {
        salesOrderNoteId: salesOrderNoteId.trim(),
        notesType: notesType.trim(),
        restrictions: noteRestrictions.trim() || null,
        details: noteDetails.trim() || null,
      }),
    onSuccess: () => {
      setEditingNoteId(null);
      setSalesOrderNoteId("");
      setNotesType("");
      setNoteRestrictions("");
      setNoteDetails("");
      setNoteError(null);
      setNoteModalOpen(false);
      queryClient.invalidateQueries({ queryKey: [...PROPOSALS_QUERY_KEY, "detail", proposalId] });
    },
    onError: (err) => {
      setNoteError(err instanceof Error ? err.message : "Could not add sales note.");
    },
  });

  const updateNoteMutation = useMutation({
    mutationFn: (noteId: number) =>
      updateProposalNote(proposalId, noteId, {
        salesOrderNoteId: salesOrderNoteId.trim(),
        notesType: notesType.trim(),
        restrictions: noteRestrictions.trim() || null,
        details: noteDetails.trim() || null,
      }),
    onSuccess: () => {
      setEditingNoteId(null);
      setSalesOrderNoteId("");
      setNotesType("");
      setNoteRestrictions("");
      setNoteDetails("");
      setNoteError(null);
      setNoteModalOpen(false);
      queryClient.invalidateQueries({ queryKey: [...PROPOSALS_QUERY_KEY, "detail", proposalId] });
    },
    onError: (err) => {
      setNoteError(err instanceof Error ? err.message : "Could not update sales note.");
    },
  });

  const deleteNoteMutation = useMutation({
    mutationFn: (noteId: number) => deleteProposalNote(proposalId, noteId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...PROPOSALS_QUERY_KEY, "detail", proposalId] });
    },
  });

  const deleteAttachmentMutation = useMutation({
    mutationFn: (attachmentId: number) => deleteProposalAttachment(proposalId, attachmentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [...PROPOSALS_QUERY_KEY, "detail", proposalId] });
    },
  });

  function updateDetail(key: keyof QuoteDocumentDetails, value: string) {
    if (isOrderLocked) return;
    setDetails((prev) => {
      if (!prev) return prev;
      if (key === "paymentTerms") {
        return {
          ...prev,
          paymentTerms: value,
          letterOfCredit: letterOfCreditFromPaymentAndUsUkIn(value, prev.companyCode),
        };
      }
      return { ...prev, [key]: value };
    });
    setDirty(true);
    setSaveMessage(null);
  }

  function updateShippingField(key: keyof ShippingAddress, value: string) {
    if (isOrderLocked) return;
    const nextShipping = { ...shipping, [key]: value };
    setShipping(nextShipping);
    if (key === "city" || key === "state" || key === "postalCode") {
      const nextNamedPlace = formatNamedPlaceFromAddress(nextShipping);
      setDetails((prev) => (prev ? { ...prev, namedPlace: nextNamedPlace } : prev));
    }
    setDirty(true);
    setSaveMessage(null);
    setMissingShipping((prev) => prev.filter((k) => k !== key));
  }

  function copyCustomerAddressToShipping() {
    if (isOrderLocked || !details) return;
    const nextShipping = {
      street1: details.addressStreet1 || "",
      street2: details.addressStreet2 || "",
      street3: details.addressStreet3 || "",
      city: details.addressCity || "",
      state: details.addressState || "",
      postalCode: details.addressPostalCode || "",
      country: details.addressCountry || "",
    };
    setShipping(nextShipping);
    const nextNamedPlace = formatNamedPlaceFromAddress(nextShipping);
    setDetails((prev) =>
      prev
        ? {
            ...prev,
            namedPlace: nextNamedPlace,
            shippingLocationId: prev.billingLocationId ?? "",
            shippingMappedToAx: prev.billingMappedToAx ?? null,
          }
        : prev,
    );
    setDirty(true);
    setMissingShipping([]);
    setFormError(null);
  }

  function validateBeforeSave(): boolean {
    if (status === "ordered") {
      const missing = missingShippingAddressFields(shipping);
      if (missing.length > 0) {
        setMissingShipping(missing);
        setActiveTab("addresses");
        setFormError("A complete Shipping Address (Street 1, City, State/Province, Postal Code, and Country) is required before saving an Ordered proposal.");
        setTimeout(() => document.getElementById(`shipping-${missing[0]}`)?.focus(), 0);
        return false;
      }
    }
    return true;
  }

  function handleSaveClick() {
    if (!validateBeforeSave()) return;
    saveMutation.mutate();
  }

  function guardUnsavedChanges(label: string, run: () => void) {
    if (!dirty) {
      run();
      return;
    }
    setPendingAction({ label, run });
  }

  async function handleSaveAndContinuePending() {
    if (!pendingAction) return;
    const action = pendingAction;
    if (!validateBeforeSave()) {
      setPendingAction(null);
      return;
    }
    try {
      await saveMutation.mutateAsync();
      setPendingAction(null);
      action.run();
    } catch {
      setPendingAction(null);
    }
  }

  function handleContinueWithoutSavingPending() {
    if (!pendingAction) return;
    const action = pendingAction;
    setPendingAction(null);
    action.run();
  }

  async function handleFileSelection(files: FileList | null) {
    if (isOrderLocked || !files || files.length === 0) return;
    setUploading(true);
    setUploadError(null);
    try {
      for (const file of Array.from(files)) {
        await uploadProposalAttachment(proposalId, file, user?.name ?? details?.preparedBy ?? null);
      }
      queryClient.invalidateQueries({ queryKey: [...PROPOSALS_QUERY_KEY, "detail", proposalId] });
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Could not upload attachment.");
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  const viewingModel = useMemo(() => {
    if (!viewingSnapshot) return null;
    const region = PRICE_LIST_REGION[viewingSnapshot.priceListId];
    return buildQuoteDocument(viewingSnapshot.items, viewingSnapshot.layout, region, {
      includeOptional: viewingSnapshot.details.includeOptional,
    });
  }, [viewingSnapshot]);

  if (!Number.isInteger(proposalId) || proposalId <= 0) {
    return (
      <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-8">
        <p className="text-sm text-destructive">Invalid proposal ID.</p>
        <Link href="/proposals" className="mt-3 inline-flex items-center gap-1.5 text-sm text-primary underline">
          <ArrowLeft className="h-4 w-4" /> Back to Proposals
        </Link>
      </div>
    );
  }

  if (query.isLoading || !details) {
    return (
      <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-8 space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    );
  }

  if (query.isError || !query.data) {
    return (
      <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-8">
        <p role="alert" className="text-sm text-destructive">Could not load this proposal record.</p>
        <Link href="/proposals" className="mt-3 inline-flex items-center gap-1.5 text-sm text-primary underline">
          <ArrowLeft className="h-4 w-4" /> Back to Proposals
        </Link>
      </div>
    );
  }

  const proposal = query.data;
  const acceptedMissingShipping = status === "ordered" && missingShippingAddressFields(shipping).length > 0;

  function openRevisionViewer(rev: ProposalRevision) {
    const isCurrent = rev.revisionId === proposal.revisionId;
    setPendingPrintSnapshot({
      title: `Proposal ${proposal.proposalNumber} · Rev ${rev.revisionId}`,
      details: isCurrent && details ? details : rev.details,
      items: isCurrent ? proposal.items : rev.items,
      layout: isCurrent ? proposal.layout : rev.layout,
      priceListId: proposal.priceListId,
      priceListLabel: proposal.priceListLabel,
      proposalNumber: `${proposal.proposalNumber} (Rev ${rev.revisionId})`,
      revisionId: rev.revisionId,
      accepted: isCurrent ? (status === "accepted" || status === "ordered") : (rev.status === "accepted" || rev.status === "ordered"),
    });
  }

  function openCurrentViewer() {
    if (!details) return;
    setPendingPrintSnapshot({
      title: `Proposal ${proposal.proposalNumber} · Rev ${proposal.revisionId}`,
      details,
      items: proposal.items,
      layout: proposal.layout,
      priceListId: proposal.priceListId,
      priceListLabel: proposal.priceListLabel,
      proposalNumber: `${proposal.proposalNumber} (Rev ${proposal.revisionId})`,
      revisionId: proposal.revisionId,
      accepted: status === "accepted" || status === "ordered",
    });
  }

  function confirmProposalPrintOptions(options: ProposalPrintOptions) {
    if (!pendingPrintSnapshot) return;
    setViewingSnapshot({
      ...pendingPrintSnapshot,
      details: {
        ...pendingPrintSnapshot.details,
        showNetOnly: options.showNetOnly,
        showDiscounts: options.showNetOnly ? false : options.printDiscount,
        includeCommercialText: options.printCommercialText,
        includeOptional: options.printOptionalItems,
      },
    });
    setPendingPrintSnapshot(null);
  }

  return (
    <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
      {/* Top breadcrumb & action header */}
      <div className="mb-4">
        <Link href="/proposals" data-testid="link-back-proposals" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" /> Back to Proposals
        </Link>
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-border pb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 data-testid="proposal-detail-number" className="font-mono text-2xl sm:text-3xl font-bold tracking-tight">
              {proposal.proposalNumber}
            </h1>
            <span data-testid="proposal-revision-badge" className="inline-flex items-center gap-1 rounded-sm border border-border bg-muted px-2.5 py-0.5 font-mono text-xs font-semibold text-foreground">
              <GitBranch aria-hidden="true" className="h-3 w-3 text-sidebar-primary" />
              Rev {proposal.revisionId}
            </span>
            <span
              data-testid="proposal-status-badge"
              className={`inline-flex items-center gap-2 rounded-sm border-2 px-3.5 py-1 text-sm font-bold uppercase tracking-wider shadow-xs ${STATUS_BADGE[status]}`}
            >
              <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${STATUS_DOT[status]}`} />
              {STATUS_LABELS[status]}
            </span>
            {(() => {
              const fo = (details as { foSalesOrder?: { salesOrderNumber?: string; environment?: string; dataAreaId?: string } }).foSalesOrder;
              return fo?.salesOrderNumber ? (
                <span data-testid="proposal-fo-sales-order" className="inline-flex items-center gap-1 rounded-sm border border-border bg-muted px-2.5 py-0.5 font-mono text-xs font-semibold text-foreground">
                  <PackageCheck aria-hidden="true" className="h-3 w-3 text-sidebar-primary" />
                  F&amp;O {fo.environment ?? ""} {fo.salesOrderNumber}{fo.dataAreaId ? ` · ${fo.dataAreaId}` : ""}
                </span>
              ) : null;
            })()}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {details.customerCompany} · {proposal.priceListLabel} · Updated {formatDateTime(proposal.updatedAt)}
          </p>
          {(details.sentTo || details.sentDate) && (
            <p data-testid="proposal-sent-info" className="mt-1 text-xs text-muted-foreground">
              Sent{details.sentTo ? <> to <span className="font-medium text-foreground">{details.sentTo}</span></> : null}
              {details.sentDate ? <> on <span className="font-medium text-foreground">{details.sentDate}</span></> : null}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {saveMessage && (
            <span data-testid="status-proposal-detail-saved" className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 mr-1">
              <Check aria-hidden="true" className="h-3.5 w-3.5" /> {saveMessage}
            </span>
          )}
          {!isOrderLocked && status === "draft" && (
            <button
              type="button"
              onClick={() =>
                guardUnsavedChanges("Open in Configurator", () => {
                  const target = resumeDraftProposal(
                    {
                      ...proposal,
                      details: details ?? proposal.details,
                    },
                    `/proposals/${proposal.id}`,
                  );
                  navigate(target);
                })
              }
              data-testid="button-open-in-configurator"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" /> Open in Configurator
            </button>
          )}
          <button
            type="button"
            onClick={() => guardUnsavedChanges("View / Print PDF", openCurrentViewer)}
            data-testid="button-detail-view-pdf"
            className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
          >
            <Eye aria-hidden="true" className="h-3.5 w-3.5" /> View / Print PDF
          </button>
          {showOrderAgencySheet && (
            <button
              type="button"
              onClick={() => guardUnsavedChanges("Order Agency Sheet", () => setAgencySheetOpen(true))}
              data-testid="button-order-agency-sheet"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
            >
              <Eye aria-hidden="true" className="h-3.5 w-3.5" /> Order Agency Sheet
            </button>
          )}
          {!isOrderLocked && status === "sent" && (
            <button
              type="button"
              onClick={() => guardUnsavedChanges("Revise", () => setRevModalOpen(true))}
              data-testid="button-save-new-revision"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <GitBranch aria-hidden="true" className="h-3.5 w-3.5" /> Revise
            </button>
          )}
          {!isOrderLocked && (status === "draft" || status === "sent") && (
            <button
              type="button"
              onClick={() => guardUnsavedChanges("Send Email", () => setSendEmailOpen(true))}
              data-testid="button-send-email"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <Mail aria-hidden="true" className="h-3.5 w-3.5" />
              Send Email
            </button>
          )}
          {!isOrderLocked && status === "draft" && (
            <button
              type="button"
              onClick={() => guardUnsavedChanges("Activate", () => setMarkSentOpen(true))}
              data-testid="button-mark-as-sent"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <MailCheck aria-hidden="true" className="h-3.5 w-3.5" />
              Activate
            </button>
          )}
          {!isOrderLocked && status === "sent" && (
            <button
              type="button"
              onClick={() => guardUnsavedChanges("Finalize & Accept", () => setFinalizeOpen(true))}
              data-testid="button-finalize-accept"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />
              Finalize &amp; Accept
            </button>
          )}
          {!isOrderLocked && status === "accepted" && (
            <button
              type="button"
              onClick={() => guardUnsavedChanges("Create Order", () => setCreateOrderOpen(true))}
              data-testid="button-create-order"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              <PackageCheck aria-hidden="true" className="h-3.5 w-3.5" />
              Create Order
            </button>
          )}
          {!isOrderLocked && status === "accepted" && (
            <button
              type="button"
              disabled={returnToActiveMutation.isPending}
              onClick={() => guardUnsavedChanges("Return to Active", () => returnToActiveMutation.mutate())}
              data-testid="button-return-to-active"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              {returnToActiveMutation.isPending ? "Returning…" : "Return to Active"}
            </button>
          )}
          {!isOrderLocked && status === "archived" && (
            <button
              type="button"
              disabled={reopenAsDraftMutation.isPending}
              onClick={() => guardUnsavedChanges("Re-Open as Draft", () => reopenAsDraftMutation.mutate())}
              data-testid="button-reopen-as-draft"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
              {reopenAsDraftMutation.isPending ? "Re-opening…" : "Re-Open as Draft"}
            </button>
          )}
          {!isOrderLocked && (status === "draft" || status === "sent") && (
            <button
              type="button"
              onClick={() => guardUnsavedChanges("Archive", () => setArchiveModalOpen(true))}
              data-testid="button-archive-proposal"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
            >
              <Archive aria-hidden="true" className="h-3.5 w-3.5" />
              Archive
            </button>
          )}
          {!isOrderLocked && (dirty || saveMutation.isPending) && (
            <button
              type="button"
              onClick={handleSaveClick}
              disabled={saveMutation.isPending}
              data-testid="button-save-proposal"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Save aria-hidden="true" className="h-3.5 w-3.5" />
              {saveMutation.isPending ? "Saving…" : "Save Changes"}
            </button>
          )}
        </div>
      </header>

      {isOrderLocked && (
        <div
          role="status"
          data-testid="proposal-ordered-lock-banner"
          className="mt-4 flex items-start gap-2.5 rounded-md border border-teal-600/40 bg-teal-600/10 px-4 py-3 text-xs text-teal-950"
        >
          <Lock aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
          <span>
            {hasFoSalesOrder ? (
              <>
                This proposal is <strong>Ordered</strong> and linked to F&amp;O Sales Order{" "}
                <span className="font-mono font-semibold">
                  {foSalesOrder?.environment ? `${foSalesOrder.environment} ` : ""}
                  {foSalesOrder?.salesOrderNumber}
                  {foSalesOrder?.dataAreaId ? ` · ${foSalesOrder.dataAreaId}` : ""}
                </span>
                . Proposal details, attachments, sales notes, and related records are read-only, and a new order cannot be created.
              </>
            ) : (
              <>
                This proposal is <strong>Ordered</strong>. Proposal details, attachments, sales notes, and related records are read-only, and a new order cannot be created.
              </>
            )}
          </span>
        </div>
      )}

      {formError && (
        <div role="alert" data-testid="proposal-form-error" className="mt-4 flex items-start gap-2.5 rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{formError}</span>
        </div>
      )}

      {etoLineMessage && (
        <div role="status" data-testid="proposal-eto-lines-updated" className="mt-4 flex items-start gap-2.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-900">
          <CheckCircle2 aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span className="flex-1">{etoLineMessage}</span>
          <button type="button" onClick={() => setEtoLineMessage(null)} className="cursor-pointer text-emerald-800 hover:underline">Close</button>
        </div>
      )}

      <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* LEFT 2/3: Tabbed Proposal Form (Header / Lines / Addresses) */}
        <div className="lg:col-span-2 space-y-4">
          <div
            role="tablist"
            aria-label="Proposal sections"
            data-testid="proposal-form-tabs"
            className="inline-flex rounded-sm border border-border bg-card p-0.5"
          >
            {(
              [
                { id: "header", label: "Header" },
                { id: "lines", label: "Lines", count: proposal.lineCount },
                { id: "addresses", label: "Addresses", alert: acceptedMissingShipping },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`tab-proposal-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm px-4 text-xs font-medium transition-colors ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : "bg-card text-foreground hover:bg-muted"
                  }`}
                >
                  <span>{tab.label}</span>
                  {"count" in tab && (
                    <span
                      className={`rounded-sm px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                        active ? "bg-primary-foreground/15 text-primary-foreground" : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {tab.count}
                    </span>
                  )}
                  {"alert" in tab && tab.alert && (
                    <span
                      aria-label="Required fields missing"
                      className={`h-1.5 w-1.5 rounded-full ${active ? "bg-primary-foreground" : "bg-destructive"}`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          {/* HEADER TAB: Customer & Commercial Details */}
          {activeTab === "header" && (
          <section className="rounded-md border border-border bg-card p-5">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold">Proposal &amp; Customer Details</h2>
                {details.opportunityTopic && (
                  <p className="mt-0.5 text-xs text-primary">
                    Linked Opportunity: {details.opportunityTopic}
                  </p>
                )}
              </div>
              {!lockActiveFields && (
                <button
                  type="button"
                  onClick={() => {
                    setOppSearch(details.customerCompany ?? "");
                    setOppPickerOpen(true);
                  }}
                  data-testid="button-pull-opportunity-details"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted"
                >
                  <Link2 aria-hidden="true" className="h-3.5 w-3.5" /> Pull from Opportunity
                </button>
              )}
            </div>
            <div className="mt-4 grid gap-3.5 sm:grid-cols-2">
              {/* Row 1: Customer Name | Customer / Prospect */}
              <div>
                <label htmlFor="prop-customerCompany" className="mb-1 block text-xs font-medium">Customer Name <span className="text-destructive">*</span>{lockMark(lockCustomerFields)}</label>
                <input
                  id="prop-customerCompany"
                  readOnly={lockCustomerFields}
                  value={details.customerCompany}
                  onChange={(e) => { if (!lockCustomerFields) updateDetail("customerCompany", e.target.value); }}
                  className={`${inputClass} ${lockCustomerFields ? "bg-muted/30 text-muted-foreground" : ""}`}
                />
              </div>
              <div>
                <label htmlFor="prop-customerProspect" className="mb-1 block text-xs font-medium">Customer / Prospect{lockMark(lockCustomerFields)}</label>
                <select
                  id="prop-customerProspect"
                  data-testid="select-customer-prospect"
                  disabled={lockCustomerFields}
                  value={details.customerProspect ?? ""}
                  onChange={(e) => {
                    if (lockCustomerFields) return;
                    const nextVal = e.target.value;
                    setDetails((prev) =>
                      prev
                        ? {
                            ...prev,
                            customerProspect: nextVal,
                            accountNumber: nextVal.toLowerCase() === "customer" ? (prev.accountNumber ?? "") : "",
                          }
                        : prev,
                    );
                    setDirty(true);
                    setSaveMessage(null);
                  }}
                  className={`${inputClass} cursor-pointer disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground`}
                >
                  <option value="">—</option>
                  <option value="Customer">Customer</option>
                  <option value="Prospect">Prospect</option>
                  {details.customerProspect && !["Customer", "Prospect"].includes(details.customerProspect) && (
                    <option value={details.customerProspect}>{details.customerProspect}</option>
                  )}
                </select>
              </div>

              {/* Row 2: Account Number | Contact Name */}
              <div>
                <label htmlFor="prop-accountNumber" className="mb-1 block text-xs font-medium">Account Number{lockMark(lockCustomerFields || !isCustomerAccount)}</label>
                <input
                  id="prop-accountNumber"
                  data-testid="input-account-number"
                  value={(details.customerProspect ?? "").trim().toLowerCase() === "customer" ? (details.accountNumber ?? "") : ""}
                  disabled={(details.customerProspect ?? "").trim().toLowerCase() !== "customer"}
                  readOnly={lockCustomerFields}
                  onChange={(e) => { if (!lockCustomerFields) updateDetail("accountNumber", e.target.value); }}
                  placeholder={(details.customerProspect ?? "").trim().toLowerCase() === "customer" ? "Account number from opportunity" : "—"}
                  className={`${inputClass} font-mono ${lockCustomerFields ? "bg-muted/30 text-muted-foreground" : ""} disabled:bg-muted/30 disabled:text-muted-foreground`}
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor="prop-contactName" className="block text-xs font-medium">Contact Name</label>
                  {(accountContactsQuery.data?.contacts.length ?? 0) > 0 && (
                    <span className="text-[10px] font-medium text-muted-foreground">
                      {accountContactsQuery.data!.contacts.length} account {accountContactsQuery.data!.contacts.length === 1 ? "contact" : "contacts"}
                    </span>
                  )}
                </div>
                {(accountContactsQuery.data?.contacts.length ?? 0) > 0 && !isOrderLocked && (
                  <ContactLookupCombobox
                    testId="select-account-contact"
                    contacts={accountContactsQuery.data!.contacts}
                    disabled={isOrderLocked}
                    selectedId={
                      accountContactsQuery.data!.contacts.find((c) => c.id === (details as { contactId?: string }).contactId)?.id
                      ?? accountContactsQuery.data!.contacts.find(
                        (c) => c.fullName.toLowerCase() === (details.contactName ?? "").trim().toLowerCase()
                          || (c.email && c.email.toLowerCase() === (details.contactEmail ?? "").trim().toLowerCase()),
                      )?.id
                      ?? null
                    }
                    onSelect={(picked) => selectAccountContact(picked)}
                  />
                )}
                <div className={`flex items-center gap-2 ${(accountContactsQuery.data?.contacts.length ?? 0) > 0 && !isOrderLocked ? "mt-1.5" : ""}`}>
                  <span id="prop-contactName-label" className="w-28 shrink-0 whitespace-nowrap text-xs font-medium text-muted-foreground">Contact Name{lockMark(lockContactFields)}</span>
                  <input
                    id="prop-contactName"
                    data-testid="input-contact-name"
                    aria-labelledby="prop-contactName-label"
                    readOnly={lockContactFields}
                    value={details.contactName}
                    onChange={(e) => { if (!lockContactFields) updateDetail("contactName", e.target.value); }}
                    className={`${inputClass} min-w-0 flex-1 ${lockContactFields ? "bg-muted/30 text-muted-foreground" : ""}`}
                  />
                </div>
              </div>

              {/* Row 3: Contact Email | Contact Phone / Mobile */}
              <div>
                <label htmlFor="prop-contactEmail" className="mb-1 block text-xs font-medium">Contact Email{lockMark(lockContactFields)}</label>
                <input
                  id="prop-contactEmail"
                  type="email"
                  readOnly={lockContactFields}
                  value={details.contactEmail}
                  onChange={(e) => { if (!lockContactFields) updateDetail("contactEmail", e.target.value); }}
                  className={`${inputClass} ${lockContactFields ? "bg-muted/30 text-muted-foreground" : ""}`}
                />
              </div>
              <div>
                <label htmlFor="prop-contactPhone" className="mb-1 block text-xs font-medium">Contact Phone / Mobile{lockMark(lockContactFields)}</label>
                <input
                  id="prop-contactPhone"
                  type="tel"
                  data-testid="input-contact-phone"
                  readOnly={lockContactFields}
                  placeholder="Mobile phone or account telephone"
                  value={details.contactPhone}
                  onChange={(e) => { if (!lockContactFields) updateDetail("contactPhone", e.target.value); }}
                  className={`${inputClass} ${lockContactFields ? "bg-muted/30 text-muted-foreground" : ""}`}
                />
              </div>

              {/* Row 4: Prepared By | Proposal Date */}
              <div>
                <label htmlFor="prop-preparedBy" className="mb-1 block text-xs font-medium">Prepared By{lockMark(isOrderLocked)}</label>
                <select
                  id="prop-preparedBy"
                  data-testid="select-proposal-preparedBy"
                  disabled={isOrderLocked}
                  value={details.preparedBy}
                  onChange={(e) => updateDetail("preparedBy", e.target.value)}
                  className={`${inputClass} disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground`}
                >
                  <option value="">Select owner…</option>
                  {preparedByOptions.map((owner) => (
                    <option key={owner} value={owner}>{owner}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="prop-quoteDate" className="mb-1 block text-xs font-medium">Proposal Date{lockMark(lockActiveFields)}</label>
                <input
                  id="prop-quoteDate"
                  type="date"
                  readOnly={lockActiveFields}
                  disabled={lockActiveFields}
                  value={details.quoteDate}
                  onChange={(e) => updateDetail("quoteDate", e.target.value)}
                  className={`${inputClass} disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground`}
                />
              </div>

              {/* Row 5: Valid Until | Sales Group */}
              <div>
                <label htmlFor="prop-validUntil" className="mb-1 block text-xs font-medium">Valid Until{lockMark(lockActiveFields)}</label>
                <input
                  id="prop-validUntil"
                  type="date"
                  readOnly={lockActiveFields}
                  disabled={lockActiveFields}
                  value={details.validUntil}
                  onChange={(e) => updateDetail("validUntil", e.target.value)}
                  className={`${inputClass} disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground`}
                />
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label htmlFor="prop-salesGroup" className="block text-xs font-medium">Sales Group{lockMark(lockActiveFields)}</label>
                  {isProspect && (
                    <select
                      aria-label="Company for Prospect terms"
                      data-testid="select-prospect-company"
                      disabled={lockActiveFields}
                      value={effectiveCompanyCode}
                      onChange={(e) => updateDetail("companyCode", e.target.value)}
                      className="rounded-sm border border-border bg-muted/40 px-1.5 py-0.5 text-[10px] font-mono text-foreground disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      <option value="">Company…</option>
                      <option value="TOUS">TOUS (US)</option>
                      <option value="TOUK">TOUK (UK)</option>
                      <option value="TOIN">TOIN (IN)</option>
                      <option value="TOCN">TOCN (CN)</option>
                    </select>
                  )}
                </div>
                {isProspect && (
                  <select
                    aria-label="Select Sales Group"
                    data-testid="select-prospect-salesgroup"
                    disabled={lockActiveFields || salesGroupsQuery.isLoading || !(salesGroupsQuery.data?.salesGroups.length ?? 0)}
                    value={details.salesGroup ?? ""}
                    onChange={(e) => updateDetail("salesGroup", e.target.value)}
                    className={`${inputClass} mb-1.5 cursor-pointer bg-muted/30 text-xs disabled:cursor-not-allowed disabled:opacity-70`}
                  >
                    <option value="">
                      {salesGroupsQuery.isLoading
                        ? "Loading Sales Groups…"
                        : `Select Sales Group (${salesGroupsQuery.data?.salesGroups.length ?? 0})…`}
                    </option>
                    {details.salesGroup &&
                      !(salesGroupsQuery.data?.salesGroups ?? []).some((sg) => sg.salesgroup === details.salesGroup) && (
                        <option disabled value={details.salesGroup}>
                          {details.salesGroup} (review)
                        </option>
                      )}
                    {(salesGroupsQuery.data?.salesGroups ?? []).map((sg) => (
                      <option key={sg.salesgroup} value={sg.salesgroup}>
                        {sg.salesgroupDisplay}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  id="prop-salesGroup"
                  data-testid="input-sales-group"
                  readOnly={lockActiveFields || isProspect}
                  disabled={lockActiveFields}
                  value={details.salesGroup ?? ""}
                  onChange={(e) => { if (!lockActiveFields) updateDetail("salesGroup", e.target.value); }}
                  placeholder={isProspect ? "Selected from Sales Group list" : "Pulled from opportunity"}
                  className={`${inputClass} ${lockActiveFields || isProspect ? "bg-muted/30 text-muted-foreground" : ""} disabled:cursor-not-allowed`}
                />
              </div>

              {/* Row 6: Payment Terms | Ship Method */}
              <div>
                <label htmlFor="prop-paymentTerms" className="mb-1 block text-xs font-medium">Payment Terms{lockMark(isOrderLocked || isCustomerAccount)}</label>
                {isCustomerAccount ? (
                  <input
                    id="prop-paymentTerms"
                    data-testid="input-paymentTerms-readonly"
                    readOnly
                    value={details.paymentTerms || "—"}
                    className={`${inputClass} bg-muted/30 text-muted-foreground`}
                  />
                ) : isProspect ? (
                  renderProspectTermSelect("paymentTerms", "paymentterms", "Payment Terms")
                ) : (
                  renderStandardTermSelect("prop-paymentTerms", "paymentTerms", PAYMENT_TERMS_OPTIONS, "Select payment terms")
                )}
              </div>
              <div>
                <label htmlFor="prop-shipMethod" className="mb-1 block text-xs font-medium">Ship Method{lockMark(isOrderLocked || isCustomerAccount)}</label>
                {isCustomerAccount ? (
                  <input
                    id="prop-shipMethod"
                    data-testid="input-shipMethod-readonly"
                    readOnly
                    value={details.shipMethod || "—"}
                    className={`${inputClass} bg-muted/30 text-muted-foreground`}
                  />
                ) : isProspect ? (
                  renderProspectTermSelect("shipMethod", "modeofdelivery", "Ship Method")
                ) : (
                  renderStandardTermSelect("prop-shipMethod", "shipMethod", SHIP_METHOD_OPTIONS, "Select ship method")
                )}
              </div>

              {/* Row 7: Delivery Terms | Named Place */}
              <div>
                <label htmlFor="prop-deliveryTerms" className="mb-1 block text-xs font-medium">Delivery Terms{lockMark(isOrderLocked || isCustomerAccount)}</label>
                {isCustomerAccount ? (
                  <input
                    id="prop-deliveryTerms"
                    data-testid="input-deliveryTerms-readonly"
                    readOnly
                    value={details.deliveryTerms || "—"}
                    className={`${inputClass} bg-muted/30 text-muted-foreground`}
                  />
                ) : isProspect ? (
                  renderProspectTermSelect("deliveryTerms", "deliveryterms", "Delivery Terms")
                ) : (
                  renderStandardTermSelect("prop-deliveryTerms", "deliveryTerms", DELIVERY_TERMS_OPTIONS, "Select delivery terms")
                )}
              </div>
              <div>
                <label htmlFor="prop-namedPlace" className="mb-1 block text-xs font-medium">Named Place{lockMark(isOrderLocked)}</label>
                <input
                  id="prop-namedPlace"
                  readOnly={isOrderLocked}
                  value={details.namedPlace}
                  onChange={(e) => updateDetail("namedPlace", e.target.value)}
                  className={`${inputClass} ${isOrderLocked ? "bg-muted/30 text-muted-foreground" : ""}`}
                />
              </div>

              {/* Row 8: Customer Reference / RFQ | End User */}
              <div>
                <label htmlFor="prop-customerReference" className="mb-1 block text-xs font-medium">Customer Reference / RFQ{lockMark(isOrderLocked)}</label>
                <input
                  id="prop-customerReference"
                  readOnly={isOrderLocked}
                  value={details.customerReference}
                  onChange={(e) => updateDetail("customerReference", e.target.value)}
                  className={`${inputClass} ${isOrderLocked ? "bg-muted/30 text-muted-foreground" : ""}`}
                />
              </div>
              <div>
                <label htmlFor="prop-endUser" className="mb-1 block text-xs font-medium">End User{lockMark(isOrderLocked)}</label>
                <input
                  id="prop-endUser"
                  readOnly={isOrderLocked}
                  value={details.endUser}
                  onChange={(e) => updateDetail("endUser", e.target.value)}
                  className={`${inputClass} ${isOrderLocked ? "bg-muted/30 text-muted-foreground" : ""}`}
                />
              </div>

              {/* Row 8b: Requested Ship Date | Confirmed Ship Date */}
              <div>
                <label htmlFor="prop-requestedShipDate" className="mb-1 block text-xs font-medium">Requested Ship Date{lockMark(isOrderLocked)}</label>
                <input
                  id="prop-requestedShipDate"
                  data-testid="input-proposal-requestedShipDate"
                  type="date"
                  readOnly={isOrderLocked}
                  disabled={isOrderLocked}
                  value={details.requestedShipDate ?? ""}
                  onChange={(e) => updateDetail("requestedShipDate", e.target.value)}
                  className={`${inputClass} disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground`}
                />
              </div>
              <div>
                <label htmlFor="prop-confirmedShipDate" className="mb-1 block text-xs font-medium">Confirmed Ship Date{lockMark(isOrderLocked)}</label>
                <input
                  id="prop-confirmedShipDate"
                  data-testid="input-proposal-confirmedShipDate"
                  type="date"
                  readOnly={isOrderLocked}
                  disabled={isOrderLocked}
                  value={details.confirmedShipDate ?? ""}
                  onChange={(e) => updateDetail("confirmedShipDate", e.target.value)}
                  className={`${inputClass} disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground`}
                />
              </div>

              {/* Row 9: Sales Pool | Machine Type | Payment Method */}
              <div>
                <label htmlFor="prop-salesPool" className="mb-1 block text-xs font-medium">Sales Pool{lockMark(true)}</label>
                <input
                  id="prop-salesPool"
                  data-testid="input-sales-pool"
                  readOnly
                  value={
                    deriveSalesPool({
                      quoteType: proposal.quoteType,
                      systemCount: proposal.systemCount,
                      items: proposal.items,
                    }) || details.salesPool || ""
                  }
                  placeholder="—"
                  className={`${inputClass} bg-muted/30`}
                />
              </div>
              {(() => {
                const qt = (proposal.quoteType ?? "").toLowerCase();
                const isSystemProposal =
                  qt.includes("system") ||
                  proposal.systemCount > 0 ||
                  proposal.items.some((item) => item.source?.kind === "machine");
                const machineTypes: string[] = [];
                if (isSystemProposal) {
                  for (const item of proposal.items) {
                    const src = item.source;
                    if (!src || src.kind !== "machine") continue;
                    const label = [src.classification1?.trim(), src.classification3?.trim()].filter(Boolean).join(" ");
                    if (label && !machineTypes.includes(label)) machineTypes.push(label);
                  }
                }
                const machineTypeValue = machineTypes.join(", ");
                return (
                  <div>
                    <label htmlFor="prop-machineType" className="mb-1 block text-xs font-medium">Machine Type{lockMark(true)}</label>
                    <input
                      id="prop-machineType"
                      data-testid="input-machine-type"
                      readOnly
                      value={machineTypeValue}
                      placeholder="—"
                      className={`${inputClass} bg-muted/30`}
                    />
                  </div>
                );
              })()}
              <div>
                <label htmlFor="prop-paymentMethod" className="mb-1 block text-xs font-medium">Payment Method{lockMark(lockActiveFields)}</label>
                {!lockActiveFields && renderProspectTermSelect("paymentMethod", "methodofpayment", "Payment Method")}
                <input
                  id="prop-paymentMethod"
                  data-testid="input-payment-method"
                  readOnly={lockActiveFields || isProspect}
                  disabled={lockActiveFields}
                  value={details.paymentMethod ?? ""}
                  onChange={(e) => { if (!lockActiveFields) updateDetail("paymentMethod", e.target.value); }}
                  placeholder={isProspect ? "Selected from Payment Method list" : "—"}
                  className={`${inputClass} ${lockActiveFields || isProspect ? "bg-muted/30 text-muted-foreground" : ""} disabled:cursor-not-allowed`}
                />
              </div>

              {/* Row 10: Terms Warranty */}
              <div className="sm:col-span-2">
                <label htmlFor="prop-warrantyTerms" className="mb-1 block text-xs font-medium">Terms Warranty{lockMark(lockActiveFields)}</label>
                <select
                  id="prop-warrantyTerms"
                  data-testid="input-proposal-warrantyTerms"
                  disabled={lockActiveFields}
                  value={details.warrantyTerms?.trim() || warrantyTermsFromUsUkIn(details.companyCode)}
                  onChange={(e) => updateDetail("warrantyTerms", e.target.value)}
                  className={`${inputClass} disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground`}
                >
                  <option value="">Select terms warranty</option>
                  {WARRANTY_TERMS_OPTIONS.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </div>

              {/* Row 11: Warranty Period */}
              <div className="sm:col-span-2 rounded-sm border border-border bg-muted/15 p-3.5" data-testid="section-warranty-period">
                <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Warranty Period{lockMark(lockActiveFields)}
                </p>
                <div role="radiogroup" aria-label="Warranty Period" className="space-y-3">
                  {WARRANTY_PERIOD_OPTIONS.map((opt) => {
                    const selected = (details.warrantyPeriod?.trim() || DEFAULT_WARRANTY_PERIOD) === opt.value;
                    return (
                      <label key={opt.value} className={`flex items-start gap-2.5 ${lockActiveFields ? "cursor-not-allowed opacity-80" : "cursor-pointer"}`}>
                        <input
                          type="radio"
                          name="proposal-warranty-period"
                          value={opt.value}
                          checked={selected}
                          disabled={lockActiveFields}
                          onChange={() => { if (!lockActiveFields) updateDetail("warrantyPeriod", opt.value); }}
                          data-testid={`radio-warranty-${opt.months}m`}
                          className="mt-0.5 h-4 w-4 cursor-pointer accent-primary disabled:cursor-not-allowed"
                        />
                        <div className="text-sm leading-snug">
                          <span className="font-semibold text-foreground">{opt.label}</span>
                          {opt.description && (
                            <p className="mt-1 text-xs text-muted-foreground">
                              <span className="mr-3 font-medium">Description</span>
                              <span>{opt.description}</span>
                            </p>
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Row 12: Shipping Documents */}
              <div className="sm:col-span-2 rounded-sm border border-border bg-muted/15 p-3.5" data-testid="section-proposal-shipping-documents">
                <p className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Shipping Documents{lockMark(lockActiveFields)}
                </p>
                <div role="group" aria-label="Shipping Documents" className="grid gap-2 sm:grid-cols-2">
                  {SHIPPING_DOCUMENT_OPTIONS.map((doc) => {
                    const selectedDocs = normalizeShippingDocuments(details.shippingDocuments);
                    const checked = selectedDocs.includes(doc);
                    return (
                      <label key={doc} className={`flex items-center gap-2.5 text-sm font-medium text-foreground ${lockActiveFields ? "cursor-not-allowed opacity-80" : "cursor-pointer"}`}>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={lockActiveFields}
                          onChange={() => {
                            if (lockActiveFields) return;
                            setDetails((prev) =>
                              prev
                                ? { ...prev, shippingDocuments: toggleShippingDocument(prev.shippingDocuments, doc) }
                                : prev,
                            );
                            setDirty(true);
                            setSaveMessage(null);
                          }}
                          data-testid={`checkbox-proposal-shipdoc-${doc.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                          className="h-4 w-4 cursor-pointer accent-primary disabled:cursor-not-allowed"
                        />
                        <span>{doc}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Row 13: Bank Document | Letter of Credit */}
              <div>
                <label htmlFor="prop-bankDocument" className="mb-1 block text-xs font-medium">Bank Document{lockMark(lockActiveFields)}</label>
                <select
                  id="prop-bankDocument"
                  data-testid="input-proposal-bankDocument"
                  disabled={lockActiveFields}
                  value={details.bankDocument?.trim() || DEFAULT_BANK_DOCUMENT}
                  onChange={(e) => updateDetail("bankDocument", e.target.value)}
                  className={`${inputClass} disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground`}
                >
                  {BANK_DOCUMENT_OPTIONS.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="prop-letterOfCredit" className="mb-1 block text-xs font-medium">Letter of Credit{lockMark(lockActiveFields)}</label>
                <select
                  id="prop-letterOfCredit"
                  data-testid="input-proposal-letterOfCredit"
                  disabled={lockActiveFields}
                  value={details.letterOfCredit?.trim() || DEFAULT_LETTER_OF_CREDIT}
                  onChange={(e) => updateDetail("letterOfCredit", e.target.value)}
                  className={`${inputClass} disabled:cursor-not-allowed disabled:bg-muted/30 disabled:text-muted-foreground`}
                >
                  {LETTER_OF_CREDIT_OPTIONS.map((option) => (
                    <option key={option} value={option}>{option}</option>
                  ))}
                </select>
              </div>
              {BANK_DOCUMENT_DETAILS[details.bankDocument?.trim() || ""] && (
                <div className="sm:col-span-2 rounded-sm border border-border bg-muted/20 p-3.5" data-testid="preview-proposal-bank-details">
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Bank Details ({details.bankDocument})
                  </p>
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                    {BANK_DOCUMENT_DETAILS[details.bankDocument?.trim() || ""]}
                  </pre>
                </div>
              )}
              {LETTER_OF_CREDIT_DETAILS[details.letterOfCredit?.trim() || ""] && (
                <div className="sm:col-span-2 rounded-sm border border-border bg-muted/20 p-3.5" data-testid="preview-proposal-letter-of-credit">
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Letter of Credit Procedures ({details.letterOfCredit})
                  </p>
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-relaxed text-foreground">
                    {LETTER_OF_CREDIT_DETAILS[details.letterOfCredit?.trim() || ""]}
                  </pre>
                </div>
              )}
            </div>
          </section>
          )}

          {/* ADDRESSES TAB: Customer Address + Shipping Address */}
          {activeTab === "addresses" && (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <section data-testid="proposal-customer-address-section" className="rounded-md border border-border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold">Customer Address</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Billing / customer address pulled from the Opportunity.
                  </p>
                  {details.opportunityTopic && (
                    <p className="mt-1 text-[11px] font-medium text-primary truncate max-w-[260px]" title={details.opportunityTopic}>
                      Opportunity: {details.opportunityTopic}
                    </p>
                  )}
                </div>
                {!lockActiveFields && (
                  <button
                    type="button"
                    onClick={() => {
                      setOppSearch(details.customerCompany ?? "");
                      setOppPickerOpen(true);
                    }}
                    data-testid="button-pull-opportunity-address"
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm border border-border bg-background px-2 text-[11px] font-medium hover:bg-muted"
                  >
                    <Link2 aria-hidden="true" className="h-3 w-3" /> Pull from Opportunity
                  </button>
                )}
              </div>
              {!isOrderLocked && (() => {
                const all = accountAddressesQuery.data?.addresses ?? [];
                const invoiceAddrs = all.filter((a) => a.addressType === "Invoice");
                const primaryAddrs = all.filter((a) => a.addressType === "Primary");
                const billingAddrs = [...invoiceAddrs, ...primaryAddrs];
                const hasAccount = Boolean(accountAddressesQuery.data?.accountId);
                const billingPlaceholder = accountAddressesQuery.isLoading
                  ? "Loading account billing addresses…"
                  : !hasAccount
                    ? "Pull from Opportunity to load Invoice / Primary addresses…"
                    : billingAddrs.length === 0
                      ? "No Invoice or Primary addresses found on account"
                      : `Search & select Invoice / Primary address (${billingAddrs.length})…`;
                return (
                  <div className="mt-3">
                    <label htmlFor="select-billing-address" className="mb-1 block text-[11px] font-medium text-muted-foreground">
                      Billing Address Lookup (Invoice / Primary)
                    </label>
                    <AddressLookupCombobox
                      id="select-billing-address"
                      testId="select-billing-address"
                      addresses={billingAddrs}
                      placeholder={billingPlaceholder}
                      disabled={isOrderLocked || billingAddrs.length === 0}
                      onSelect={applyBillingAddress}
                    />
                  </div>
                );
              })()}
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {CUSTOMER_ADDRESS_FIELDS.map((field) => (
                  <div key={field.key} className={field.span ? "sm:col-span-2" : undefined}>
                    <label htmlFor={`cust-${field.key}`} className="mb-1 block text-xs font-medium">{field.label}{lockMark(lockBillingAddressFields)}</label>
                    <input
                      id={`cust-${field.key}`}
                      readOnly={lockBillingAddressFields}
                      value={(details[field.key] as string) ?? ""}
                      onChange={(e) => { if (!lockBillingAddressFields) updateDetail(field.key, e.target.value); }}
                      className={`${inputClass} ${lockBillingAddressFields ? "bg-muted/30 text-muted-foreground" : ""}`}
                    />
                  </div>
                ))}
                <div>
                  <label htmlFor="billing-location-id" className="mb-1 block text-xs font-medium">Location ID{lockMark(true)}</label>
                  <input
                    id="billing-location-id"
                    data-testid="input-billing-location-id"
                    readOnly
                    value={details.billingLocationId ?? ""}
                    placeholder="—"
                    className={`${inputClass} bg-muted/30 font-mono text-xs`}
                  />
                </div>
                <div>
                  <label htmlFor="billing-mapped-ax" className="mb-1 block text-xs font-medium">Mapped to AX</label>
                  <div
                    id="billing-mapped-ax"
                    data-testid="status-billing-mapped-ax"
                    className="flex h-[34px] items-center rounded-sm border border-input bg-muted/30 px-2.5 text-xs font-medium"
                  >
                    {resolvedBillingMappedToAx === true ? (
                      <span className="text-emerald-700">Yes</span>
                    ) : resolvedBillingMappedToAx === false ? (
                      <span className="text-amber-700">No</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </div>
                </div>
              </div>
            </section>

            <section
              data-testid="proposal-shipping-address-section"
              className={`rounded-md border bg-card p-5 ${acceptedMissingShipping ? "border-destructive/60 ring-1 ring-destructive/20" : "border-border"}`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-semibold">Shipping Address</h2>
                    <span className={`rounded-sm border px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
                      status === "ordered"
                        ? "border-destructive/40 bg-destructive/10 text-destructive"
                        : "border-border bg-muted text-muted-foreground"
                    }`}>
                      {status === "ordered" ? "Required" : "Required on Order"}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">Required before creating an Order.</p>
                </div>
                {!isOrderLocked && (
                  <button
                    type="button"
                    onClick={copyCustomerAddressToShipping}
                    data-testid="button-copy-customer-address"
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm border border-border bg-background px-2 text-[11px] font-medium hover:bg-muted"
                  >
                    <Copy aria-hidden="true" className="h-3 w-3" /> Copy Customer
                  </button>
                )}
              </div>
              {!isOrderLocked && (() => {
                const all = accountAddressesQuery.data?.addresses ?? [];
                const deliveryAddrs = all.filter((a) => a.addressType === "Delivery");
                const altDeliveryAddrs = all.filter((a) => a.addressType === "Alternate Delivery");
                const shippingAddrs = [...deliveryAddrs, ...altDeliveryAddrs];
                const hasAccount = Boolean(accountAddressesQuery.data?.accountId);
                const shippingPlaceholder = accountAddressesQuery.isLoading
                  ? "Loading account shipping addresses…"
                  : !hasAccount
                    ? "Pull from Opportunity to load Delivery / Shipping addresses…"
                    : shippingAddrs.length === 0
                      ? "No Delivery or Shipping addresses found on account"
                      : `Search & select Delivery / Shipping address (${shippingAddrs.length})…`;
                return (
                  <div className="mt-3">
                    <label htmlFor="select-shipping-address" className="mb-1 block text-[11px] font-medium text-muted-foreground">
                      Shipping Address Lookup (Delivery / Shipping)
                    </label>
                    <AddressLookupCombobox
                      id="select-shipping-address"
                      testId="select-shipping-address"
                      addresses={shippingAddrs}
                      placeholder={shippingPlaceholder}
                      disabled={isOrderLocked || shippingAddrs.length === 0}
                      onSelect={applyDeliveryAddress}
                    />
                  </div>
                );
              })()}
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {SHIPPING_FIELDS.map((field) => {
                  const isInvalid = missingShipping.includes(field.key);
                  return (
                    <div key={field.key} className={field.span ? "sm:col-span-2" : undefined}>
                      <label htmlFor={`shipping-${field.key}`} className="mb-1 block text-xs font-medium">
                        {field.label}
                        {field.required && status === "ordered" && <span className="text-destructive"> *</span>}
                        {lockMark(lockShippingAddressFields)}
                      </label>
                      <input
                        id={`shipping-${field.key}`}
                        data-testid={`input-shipping-${field.key}`}
                        readOnly={lockShippingAddressFields}
                        aria-invalid={isInvalid}
                        placeholder={field.placeholder}
                        value={shipping[field.key]}
                        onChange={(e) => { if (!lockShippingAddressFields) updateShippingField(field.key, e.target.value); }}
                        className={`${inputClass} ${lockShippingAddressFields ? "bg-muted/30 text-muted-foreground" : ""}`}
                      />
                      {isInvalid && <p className="mt-1 text-[11px] text-destructive">{field.label} is required when Accepted.</p>}
                    </div>
                  );
                })}
                <div>
                  <label htmlFor="shipping-location-id" className="mb-1 block text-xs font-medium">Location ID{lockMark(true)}</label>
                  <input
                    id="shipping-location-id"
                    data-testid="input-shipping-location-id"
                    readOnly
                    value={details.shippingLocationId ?? ""}
                    placeholder="—"
                    className={`${inputClass} bg-muted/30 font-mono text-xs`}
                  />
                </div>
                <div>
                  <label htmlFor="shipping-mapped-ax" className="mb-1 block text-xs font-medium">Mapped to AX</label>
                  <div
                    id="shipping-mapped-ax"
                    data-testid="status-shipping-mapped-ax"
                    className="flex h-[34px] items-center rounded-sm border border-input bg-muted/30 px-2.5 text-xs font-medium"
                  >
                    {resolvedShippingMappedToAx === true ? (
                      <span className="text-emerald-700">Yes</span>
                    ) : resolvedShippingMappedToAx === false ? (
                      <span className="text-amber-700">No</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
          )}

          {/* LINES TAB: Line Items Summary */}
          {activeTab === "lines" && (
          <section className="rounded-md border border-border bg-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-4">
              <div>
                <h2 className="text-base font-semibold">Proposal Line Items</h2>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {formatProposalScope(proposal)}
                </p>
              </div>
              {proposal.totals.length > 0 && (
                <div className="text-right font-mono text-sm font-semibold tabular-nums">
                  {proposal.totals.map((entry) => (
                    <div key={entry.currency}>Total: {formatCurrency(entry.net, entry.currency)}</div>
                  ))}
                </div>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border bg-muted/40 uppercase tracking-wide text-muted-foreground">
                    <th className="px-4 py-2.5">System</th>
                    <th className="px-4 py-2.5">Item Number</th>
                    <th className="px-4 py-2.5">Description</th>
                    <th className="px-4 py-2.5 text-right">Qty</th>
                    <th className="px-4 py-2.5 text-right">Unit Price</th>
                    <th className="px-4 py-2.5 text-center">Optional</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {proposal.items.map((item, idx) => (
                    <tr key={`${item.itemNumber}-${idx}`}>
                      <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">
                        {item.systemNumber != null ? `System ${item.systemNumber}` : "Standalone"}
                      </td>
                      <td className="px-4 py-2.5 font-mono font-medium whitespace-nowrap">
                        {item.itemNumber}
                        {item.configurationCode && <span className="ml-1.5 text-muted-foreground">/ {item.configurationCode}</span>}
                        {item.displayItemNumber && (
                          <div className="text-[11px] font-normal text-muted-foreground">Document #: {item.displayItemNumber}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {item.description}
                        {item.etoRequestNumber && (
                          <div className="text-xs text-muted-foreground">ETO Request #: {item.etoRequestNumber}</div>
                        )}
                        {item.leadTime?.trim() && (
                          <div className="text-xs text-muted-foreground" data-testid={`line-lead-time-${idx}`}>Lead time: {item.leadTime}</div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{item.quantity}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums whitespace-nowrap" data-testid={`line-unit-price-${idx}`}>
                        {(() => {
                          const region = PRICE_LIST_REGION[proposal.priceListId];
                          const price = region ? item.prices?.[region] : null;
                          return typeof price === "number" ? formatCurrency(price, currencyFor(region, item.prices)) : <span className="text-muted-foreground">TBC</span>;
                        })()}
                      </td>
                      <td className="px-4 py-2.5 text-center text-muted-foreground">{item.optional ? "Yes" : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          )}
        </div>

        {/* RIGHT 1/3: Revisions, Attachments, Sales Notes */}
        <div className="space-y-6">
          {/* ETO requests for this proposal (from the ETO Request app) */}
          <ProposalEtoRequests proposalNumber={proposal.proposalNumber} />
          {/* Revision History */}
          <section data-testid="proposal-revisions-section" className="rounded-md border border-border bg-card">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <GitBranch aria-hidden="true" className="h-4 w-4 text-sidebar-primary" />
                Revisions ({proposal.revisions.length})
              </h2>
            </div>
            {proposal.revisions.length === 0 ? (
              <p className="px-4 py-5 text-xs text-muted-foreground">No revisions recorded yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {proposal.revisions.map((rev) => {
                  const sent = getRevisionSendInfo(rev, proposal);
                  const hasSentInfo = Boolean(sent.sentTo || sent.sentDate || sent.sentAt || sent.sentEmail);
                  return (
                    <li key={rev.id} data-testid={`proposal-revision-${rev.revisionId}`} className="flex items-start justify-between gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold">Rev {rev.revisionId}</span>
                          {rev.revisionId === proposal.revisionId && (
                            <span className="rounded-sm bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">Current</span>
                          )}
                        </div>
                        {rev.summary && <p className="mt-0.5 text-xs text-foreground">{rev.summary}</p>}
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          {hasSentInfo
                            ? <>
                                Sent to: {sent.sentTo || "—"}
                                {sent.sentAt
                                  ? ` · ${formatDateTime(sent.sentAt)}`
                                  : sent.sentDate
                                    ? ` · ${sent.sentDate}`
                                    : ""}
                              </>
                            : "Not sent"}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {hasSentInfo && (
                          <button
                            type="button"
                            data-testid={`button-preview-sent-email-${rev.revisionId}`}
                            onClick={() => {
                              const email = sent.sentEmail;
                              const toList = email?.to?.length
                                ? email.to
                                : (sent.sentTo ? sent.sentTo.split(/[,;]+/).map((s) => s.trim()).filter(Boolean) : []);
                              setPreviewSentEmail({
                                revisionId: rev.revisionId,
                                from: email?.from ?? sent.sentFrom ?? null,
                                to: toList,
                                cc: email?.cc ?? [],
                                subject: email?.subject,
                                body: email?.body,
                                attachments: email?.attachments ?? [],
                                sentAt: email?.sentAt ?? sent.sentAt,
                                sentDate: sent.sentDate,
                                hasFullEmail: Boolean(email?.subject || email?.body),
                              });
                            }}
                            className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm border border-border bg-background px-2 text-[11px] font-medium hover:bg-muted"
                          >
                            <Mail aria-hidden="true" className="h-3 w-3" /> Email
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openRevisionViewer(rev)}
                          className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm border border-border bg-background px-2 text-[11px] font-medium hover:bg-muted"
                        >
                          <Eye aria-hidden="true" className="h-3 w-3" /> View
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Attachments */}
          <section data-testid="proposal-attachments-section" className="rounded-md border border-border bg-card">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Paperclip aria-hidden="true" className="h-4 w-4 text-sidebar-primary" />
                Attachments ({proposal.attachments.length})
              </h2>
              {!isOrderLocked && (
                <>
                  <button
                    type="button"
                    disabled={uploading}
                    onClick={() => fileInputRef.current?.click()}
                    data-testid="button-upload-attachment"
                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-sm border border-border bg-background px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
                  >
                    <Upload aria-hidden="true" className="h-3 w-3" /> {uploading ? "Uploading…" : "Upload"}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => void handleFileSelection(e.target.files)}
                  />
                </>
              )}
            </div>
            {uploadError && (
              <p role="alert" className="px-4 pt-3 text-xs text-destructive">{uploadError}</p>
            )}
            {proposal.attachments.length === 0 ? (
              <div className="px-4 py-6 text-center">
                <p className="text-xs text-muted-foreground">Attach customer RFQs, drawings, POs, or supporting documents (max 25 MB).</p>
              </div>
            ) : (
              <ul className="divide-y divide-border">
                {proposal.attachments.map((att) => (
                  <li key={att.id} data-testid={`proposal-attachment-${att.id}`} className="flex items-center justify-between gap-2 px-4 py-2.5">
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => setPreviewAttachment(att)}
                        className="block w-full cursor-pointer truncate text-left text-xs font-medium text-foreground hover:text-primary hover:underline"
                      >
                        {att.fileName}
                      </button>
                      <p className="text-[11px] text-muted-foreground">
                        {formatBytes(att.sizeBytes)} · {formatDateTime(att.createdAt)}
                        {att.uploadedBy ? ` · ${att.uploadedBy}` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        aria-label={`Preview ${att.fileName}`}
                        title="Preview"
                        data-testid={`button-preview-attachment-${att.id}`}
                        onClick={() => setPreviewAttachment(att)}
                        className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Eye aria-hidden="true" className="h-3.5 w-3.5" />
                      </button>
                      <a
                        href={attachmentDownloadUrl(att.downloadPath)}
                        aria-label={`Download ${att.fileName}`}
                        title="Download"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Download aria-hidden="true" className="h-3.5 w-3.5" />
                      </a>
                      {!isOrderLocked && (
                        <button
                          type="button"
                          aria-label={`Delete ${att.fileName}`}
                          title="Delete"
                          onClick={() => deleteAttachmentMutation.mutate(att.id)}
                          className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        >
                          <Trash2 aria-hidden="true" className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* Sales Notes */}
          <section data-testid="proposal-notes-section" className="rounded-md border border-border bg-card">
            <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3.5">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <MessageSquarePlus aria-hidden="true" className="h-4 w-4 text-sidebar-primary" />
                Sales Notes ({proposal.notes.length})
              </h2>
              {!isOrderLocked && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingNoteId(null);
                    setSalesOrderNoteId("");
                    setNotesType("");
                    setNoteRestrictions("");
                    setNoteDetails("");
                    setNoteError(null);
                    setNoteModalOpen(true);
                  }}
                  data-testid="button-add-sales-note"
                  className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
                >
                  Add Note
                </button>
              )}
            </div>
            {proposal.notes.length === 0 ? (
              <p className="px-4 py-5 text-xs text-muted-foreground">No sales notes yet.</p>
            ) : (
              <ul className="divide-y divide-border">
                {proposal.notes.map((note) => (
                  <li key={note.rowid} data-testid={`proposal-note-${note.rowid}`} className="px-4 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs text-foreground whitespace-pre-wrap break-words">
                          {note.details?.trim() ? note.details : note.salesOrderNoteId}
                        </p>
                        {(note.notesType?.trim() || note.restrictions?.trim()) && (
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {note.notesType?.trim() && (
                              <span
                                data-testid={`proposal-note-type-${note.rowid}`}
                                className="inline-flex items-center rounded-sm border border-border bg-muted/60 px-1.5 py-0.5 text-[10px] font-medium text-foreground"
                              >
                                {note.notesType}
                              </span>
                            )}
                            {note.restrictions?.trim() && (
                              <span
                                data-testid={`proposal-note-restrictions-${note.rowid}`}
                                className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[10px] font-medium ${
                                  note.restrictions.trim().toLowerCase() === "external"
                                    ? "border-emerald-600/30 bg-emerald-600/10 text-emerald-800"
                                    : "border-amber-600/30 bg-amber-600/10 text-amber-800"
                                }`}
                              >
                                {note.restrictions}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      {!isOrderLocked && (
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            aria-label="Edit sales note"
                            title="Edit sales note"
                            data-testid={`button-edit-sales-note-${note.rowid}`}
                            onClick={() => {
                              setEditingNoteId(note.rowid);
                              setSalesOrderNoteId(note.salesOrderNoteId ?? "");
                              setNotesType(note.notesType ?? "");
                              setNoteRestrictions(note.restrictions ?? "");
                              setNoteDetails(note.details ?? "");
                              setNoteError(null);
                              setNoteModalOpen(true);
                            }}
                            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-muted hover:text-foreground"
                          >
                            <Pencil aria-hidden="true" className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            aria-label="Delete sales note"
                            title="Delete sales note"
                            onClick={() => deleteNoteMutation.mutate(note.rowid)}
                            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded-sm text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                          >
                            <Trash2 aria-hidden="true" className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                    </div>
                    <p className="mt-1.5 text-[11px] text-muted-foreground">
                      {formatDateTime(note.createdOn)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {/* Add / Edit Sales Note dialog */}
      <Dialog
        open={noteModalOpen}
        onOpenChange={(open) => {
          setNoteModalOpen(open);
          if (!open) {
            setEditingNoteId(null);
            setNoteError(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg" data-testid="dialog-add-sales-note">
          <DialogHeader>
            <DialogTitle>{editingNoteId !== null ? "Edit Sales Note" : "Add Sales Note"}</DialogTitle>
            <DialogDescription>
              {editingNoteId !== null
                ? "Update the sales order note details for this proposal."
                : "Enter the sales order note details for this proposal."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4 pt-1"
            onSubmit={(event) => {
              event.preventDefault();
              if (!salesOrderNoteId.trim()) {
                setNoteError("Sales Note Description is required.");
                return;
              }
              if (!notesType.trim()) {
                setNoteError("Notes Type is required.");
                return;
              }
              setNoteError(null);
              if (editingNoteId !== null) {
                updateNoteMutation.mutate(editingNoteId);
              } else {
                addNoteMutation.mutate();
              }
            }}
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_1fr] sm:items-center">
              <label htmlFor="sales-order-note-id" className="flex items-center justify-between text-xs font-medium text-foreground">
                <span>Sales Note Description</span>
                <span className="text-destructive ml-1" aria-hidden="true">*</span>
              </label>
              <input
                id="sales-order-note-id"
                type="text"
                required
                value={salesOrderNoteId}
                onChange={(e) => {
                  setSalesOrderNoteId(e.target.value);
                  if (noteError) setNoteError(null);
                }}
                placeholder="Enter Sales Note Description"
                data-testid="input-sales-order-note-id"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_1fr] sm:items-center">
              <label htmlFor="sales-order-notes-type" className="flex items-center justify-between text-xs font-medium text-foreground">
                <span>Notes Type</span>
                <span className="text-destructive ml-1" aria-hidden="true">*</span>
              </label>
              <select
                id="sales-order-notes-type"
                required
                value={notesType}
                onChange={(e) => {
                  setNotesType(e.target.value);
                  if (noteError) setNoteError(null);
                }}
                data-testid="select-sales-order-notes-type"
                className={inputClass}
              >
                <option value="">--Select--</option>
                {SALES_ORDER_NOTE_TYPES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_1fr] sm:items-center">
              <label htmlFor="sales-order-note-restrictions" className="text-xs font-medium text-foreground">
                Restrictions
              </label>
              <select
                id="sales-order-note-restrictions"
                value={noteRestrictions}
                onChange={(e) => setNoteRestrictions(e.target.value)}
                data-testid="select-sales-order-note-restrictions"
                className={inputClass}
              >
                <option value="">--Select--</option>
                {SALES_ORDER_NOTE_RESTRICTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[160px_1fr] sm:items-start">
              <label htmlFor="sales-order-note-details" className="pt-1.5 text-xs font-medium text-foreground">
                Details
              </label>
              <textarea
                id="sales-order-note-details"
                rows={5}
                value={noteDetails}
                onChange={(e) => setNoteDetails(e.target.value)}
                placeholder="Enter note details…"
                data-testid="input-sales-note-details"
                className={inputClass}
              />
            </div>

            {noteError && (
              <p role="alert" className="text-xs text-destructive">
                {noteError}
              </p>
            )}

            <DialogFooter>
              <button
                type="button"
                onClick={() => {
                  setNoteModalOpen(false);
                  setEditingNoteId(null);
                }}
                className="inline-flex h-8 cursor-pointer items-center rounded-sm border border-border px-3 text-xs font-medium text-foreground hover:bg-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={addNoteMutation.isPending || updateNoteMutation.isPending}
                data-testid="button-save-sales-note"
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {addNoteMutation.isPending || updateNoteMutation.isPending
                  ? "Saving…"
                  : editingNoteId !== null
                    ? "Save Changes"
                    : "Save Note"}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Pull Customer Details & Address from Opportunity dialog */}
      <Dialog open={oppPickerOpen} onOpenChange={setOppPickerOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Pull Customer Details &amp; Address from Opportunity</DialogTitle>
            <DialogDescription>
              Select an open CRM Opportunity to copy Customer Name, Contact, Owner, Commercial Terms, and Billing Address onto this proposal.
            </DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <input
              type="search"
              value={oppSearch}
              onChange={(e) => setOppSearch(e.target.value)}
              placeholder="Filter by customer name, topic, or city…"
              data-testid="input-search-opportunity-address"
              className="h-9 w-full rounded-sm border border-input bg-background pl-8 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
          <div className="max-h-[340px] overflow-y-auto divide-y divide-border rounded-sm border border-border">
            {oppListQuery.isLoading ? (
              <div className="p-4 space-y-2">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : oppListQuery.isError ? (
              <p className="p-4 text-xs text-destructive">Could not load open opportunities from CRM.</p>
            ) : (() => {
              const needle = oppSearch.trim().toLowerCase();
              const filtered = (oppListQuery.data?.items ?? []).filter((opp) => {
                if (!needle) return true;
                return [opp.potentialCustomer, opp.topic, opp.addressStreet1, opp.addressCity, opp.addressCountry]
                  .filter(Boolean)
                  .some((v) => String(v).toLowerCase().includes(needle));
              });
              if (filtered.length === 0) {
                return <p className="p-4 text-xs text-muted-foreground">No matching opportunities found. Clear the filter to see all open opportunities.</p>;
              }
              return filtered.map((opp) => {
                const addrSummary = [
                  opp.addressStreet1,
                  opp.addressStreet2,
                  opp.addressStreet3,
                  [opp.addressCity, opp.addressState].filter(Boolean).join(", "),
                  opp.addressPostalCode,
                  opp.addressCountry ?? opp.country,
                ].filter(Boolean).join(" · ");
                return (
                  <button
                    key={opp.id ?? String(opp.topic)}
                    type="button"
                    onClick={() => {
                      applyOpportunityDetails(opp, true);
                      setOppPickerOpen(false);
                    }}
                    className="w-full cursor-pointer px-3.5 py-2.5 text-left hover:bg-muted/60 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-foreground truncate">
                        {opp.potentialCustomer ?? "Unnamed Customer"}
                      </span>
                      {opp.usukin && (
                        <span className="shrink-0 rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                          {opp.usukin}
                        </span>
                      )}
                    </div>
                    {opp.topic && <p className="mt-0.5 text-[11px] text-muted-foreground truncate">{opp.topic}</p>}
                    <p className="mt-1 text-[11px] text-foreground/80">
                      {addrSummary || "No billing address on this opportunity"}
                    </p>
                  </button>
                );
              });
            })()}
          </div>
          <DialogFooter>
            <button type="button" onClick={() => setOppPickerOpen(false)} className="h-9 cursor-pointer rounded-sm border border-border px-4 text-xs font-medium hover:bg-muted">
              Close
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Create New Revision dialog */}
      <Dialog open={revModalOpen} onOpenChange={setRevModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create Revision {proposal.revisionId + 1}</DialogTitle>
            <DialogDescription>
              Saves your current form edits and records a tracked snapshot as Rev {proposal.revisionId + 1}. Previous revisions remain viewable in Revision History.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <label htmlFor="revision-summary" className="block text-xs font-medium">Revision Summary (optional)</label>
            <textarea
              id="revision-summary"
              rows={3}
              value={revSummary}
              onChange={(e) => setRevSummary(e.target.value)}
              placeholder="e.g. Updated shipping address and payment terms per customer RFQ"
              data-testid="input-revision-summary"
              className={inputClass}
            />
          </div>
          <DialogFooter>
            <button type="button" onClick={() => setRevModalOpen(false)} className="h-9 cursor-pointer rounded-sm border border-border px-4 text-xs font-medium hover:bg-muted">
              Cancel
            </button>
            <button
              type="button"
              disabled={revisionMutation.isPending}
              onClick={() => revisionMutation.mutate()}
              data-testid="button-confirm-new-revision"
              className="h-9 cursor-pointer rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {revisionMutation.isPending ? "Creating…" : `Create Rev ${proposal.revisionId + 1}`}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={archiveModalOpen} onOpenChange={setArchiveModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Archive Proposal</DialogTitle>
            <DialogDescription>
              Mark {proposal.proposalNumber} as Archived? It will move out of Open Proposals and remain accessible under Archived Proposals or All Proposals.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <button
              type="button"
              onClick={() => setArchiveModalOpen(false)}
              className="h-9 cursor-pointer rounded-sm border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={archiveMutation.isPending}
              onClick={() => archiveMutation.mutate()}
              data-testid="button-confirm-archive-proposal"
              className="h-9 cursor-pointer rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {archiveMutation.isPending ? "Archiving…" : "Archive Proposal"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {sendEmailOpen && details && (
        <SendProposalEmailDialog
          proposal={proposal}
          details={details}
          senderName={user?.name ?? details.preparedBy ?? null}
          senderEmail={signedInEmail ?? details.preparedByEmail ?? null}
          accountEmail={accountContactsQuery.data?.accountEmail ?? null}
          accountContacts={accountContactsQuery.data?.contacts ?? []}
          onClose={() => setSendEmailOpen(false)}
          onSent={(updated, email) => {
            queryClient.setQueryData([...PROPOSALS_QUERY_KEY, "detail", proposalId], updated);
            queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
            setStatus(updated.status);
            setDetails(updated.details);
            setDirty(false);
            setFormError(null);
            setSendEmailOpen(false);
            const fromPart = email.from ? ` from ${email.from}` : "";
            const attPart =
              email.attachmentNames.length > 0
                ? ` · Attached: ${email.attachmentNames.join(", ")}`
                : "";
            setSaveMessage(
              `Test email sent${fromPart} to ${email.to.join(", ")}${attPart}`,
            );
            setTimeout(() => setSaveMessage(null), 7000);
          }}
        />
      )}

      <MarkProposalSentDialog
        open={markSentOpen}
        onOpenChange={setMarkSentOpen}
        proposal={proposal}
        sentBy={user?.name ?? details?.preparedBy ?? null}
        onMarkedSent={(updated) => {
          queryClient.setQueryData([...PROPOSALS_QUERY_KEY, "detail", proposalId], updated);
          queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
          setStatus(updated.status);
          setDetails(updated.details);
          setDirty(false);
          setFormError(null);
          setSaveMessage("Proposal status updated to Active");
          setTimeout(() => setSaveMessage(null), 4500);
        }}
      />

      {finalizeOpen && details && (
        <FinalizeAcceptDialog
          proposal={proposal}
          // The Selling Entity comes from the linked opportunity (as for the Order Agency Sheet button), so an Agent
          // proposal always gets its Order Agency Sheet attached at Finalize & Accept, even if the saved details lack it.
          details={effectiveSellingEntity != null ? { ...details, sellingEntity: effectiveSellingEntity } : details}
          uploadedBy={user?.name ?? details.preparedBy ?? null}
          onClose={() => setFinalizeOpen(false)}
          onCompleted={(updated, poCount) => {
            queryClient.setQueryData([...PROPOSALS_QUERY_KEY, "detail", proposalId], updated);
            queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
            setStatus(updated.status);
            setDetails(updated.details);
            setDirty(false);
            setFormError(null);
            setFinalizeOpen(false);
            setSaveMessage(poCount > 0 ? "Finalized & Accepted — PO & PDF attached" : "Finalized & Accepted — PDF attached");
            setTimeout(() => setSaveMessage(null), 5000);
            // The ETO Request summaries go with the accepted proposal (and so to the F&O sales order).
            attachEtoSummaries(proposalId)
              .then((r) => { if (r.attached.length) queryClient.invalidateQueries({ queryKey: [...PROPOSALS_QUERY_KEY, "detail", proposalId] }); })
              .catch(() => undefined);
          }}
        />
      )}

      {!isOrderLocked && createOrderOpen && details && (
        <CreateOrderDialog
          proposal={proposal}
          details={details}
          shipping={shipping}
          isProspect={isProspect}
          accountAddresses={accountAddressesQuery.data?.addresses ?? []}
          modeOfDeliveryOptions={prospectTermsQuery.data?.options?.fields.modeofdelivery ?? []}
          deliveryTermsOptions={prospectTermsQuery.data?.options?.fields.deliveryterms ?? []}
          onClose={() => setCreateOrderOpen(false)}
          onCompleted={(updated) => {
            queryClient.setQueryData([...PROPOSALS_QUERY_KEY, "detail", proposalId], updated);
            queryClient.invalidateQueries({ queryKey: PROPOSALS_QUERY_KEY });
            setStatus(updated.status);
            setDetails(updated.details);
            setShipping(updated.shippingAddress ?? EMPTY_SHIPPING_ADDRESS);
            setDirty(false);
            setMissingShipping([]);
            setFormError(null);
            setCreateOrderOpen(false);
            setSaveMessage("Order created — status updated to Ordered");
            setTimeout(() => setSaveMessage(null), 5000);
          }}
        />
      )}

      {pendingPrintSnapshot && (
        <ProposalPrintOptionsDialog
          open={Boolean(pendingPrintSnapshot)}
          initialOptions={{
            showNetOnly: pendingPrintSnapshot.details.showNetOnly === true,
            printDiscount: pendingPrintSnapshot.details.showNetOnly === true ? false : pendingPrintSnapshot.details.showDiscounts,
            printCommercialText: pendingPrintSnapshot.details.includeCommercialText !== false,
            printOptionalItems: pendingPrintSnapshot.details.includeOptional !== false,
          }}
          confirmLabel="View / Print Report"
          onOpenChange={(open) => { if (!open) setPendingPrintSnapshot(null); }}
          onConfirm={confirmProposalPrintOptions}
        />
      )}

      <Dialog
        open={pendingAction !== null}
        onOpenChange={(open) => {
          if (!open && !saveMutation.isPending) setPendingAction(null);
        }}
      >
        <DialogContent data-testid="dialog-unsaved-changes" className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle aria-hidden="true" className="h-4 w-4 text-amber-600" />
              Unsaved Changes
            </DialogTitle>
            <DialogDescription>
              You have unsaved changes on this proposal. Would you like to save your changes before continuing to{" "}
              <strong className="text-foreground">{pendingAction?.label}</strong>?
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => setPendingAction(null)}
              data-testid="button-unsaved-cancel"
              className="h-9 cursor-pointer rounded-sm border border-border px-3.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={handleContinueWithoutSavingPending}
              data-testid="button-unsaved-continue"
              className="h-9 cursor-pointer rounded-sm border border-border bg-card px-3.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
            >
              Continue without Saving
            </button>
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={() => void handleSaveAndContinuePending()}
              data-testid="button-unsaved-save-and-continue"
              className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <Save aria-hidden="true" className="h-3.5 w-3.5" />
              {saveMutation.isPending ? "Saving…" : "Save & Continue"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={previewSentEmail !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewSentEmail(null);
        }}
      >
        <DialogContent data-testid="dialog-sent-email-preview" className="sm:max-w-xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <Mail aria-hidden="true" className="h-4 w-4 text-primary" />
              Sent Email Preview — Rev {previewSentEmail?.revisionId}
            </DialogTitle>
            <DialogDescription>
              {proposal.proposalNumber} · {details.customerCompany || "—"}
            </DialogDescription>
          </DialogHeader>
          {previewSentEmail && (
            <div className="space-y-3 text-xs">
              <div className="grid grid-cols-[72px_1fr] gap-y-1.5 rounded-sm border border-border bg-muted/20 p-3">
                {previewSentEmail.from && (
                  <>
                    <span className="font-medium text-muted-foreground">From:</span>
                    <span className="text-foreground break-all">{previewSentEmail.from}</span>
                  </>
                )}
                <span className="font-medium text-muted-foreground">To:</span>
                <span className="text-foreground break-all">
                  {previewSentEmail.to.length > 0 ? previewSentEmail.to.join(", ") : "—"}
                </span>
                {previewSentEmail.cc.length > 0 && (
                  <>
                    <span className="font-medium text-muted-foreground">CC:</span>
                    <span className="text-foreground break-all">{previewSentEmail.cc.join(", ")}</span>
                  </>
                )}
                <span className="font-medium text-muted-foreground">Sent:</span>
                <span className="text-foreground">
                  {previewSentEmail.sentAt
                    ? formatDateTime(previewSentEmail.sentAt)
                    : previewSentEmail.sentDate || "—"}
                </span>
                {previewSentEmail.subject && (
                  <>
                    <span className="font-medium text-muted-foreground">Subject:</span>
                    <span className="font-semibold text-foreground">{previewSentEmail.subject}</span>
                  </>
                )}
              </div>

              {previewSentEmail.attachments.length > 0 && (
                <div className="rounded-sm border border-border bg-muted/10 p-3">
                  <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
                    <Paperclip aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
                    Attachments ({previewSentEmail.attachments.length})
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {previewSentEmail.attachments.map((fileName, idx) => (
                      <span
                        key={`${fileName}-${idx}`}
                        className="inline-flex items-center gap-1 rounded-sm border border-border bg-background px-2 py-0.5 text-[11px] text-foreground"
                      >
                        <Paperclip aria-hidden="true" className="h-3 w-3 text-muted-foreground" />
                        {fileName}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {previewSentEmail.hasFullEmail ? (
                <div className="rounded-sm border border-border bg-background p-3.5">
                  <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-foreground">
                    {previewSentEmail.body || "—"}
                  </p>
                </div>
              ) : (
                <p className="rounded-sm border border-dashed border-border bg-muted/20 px-3 py-2.5 text-[11px] text-muted-foreground">
                  Full email subject and message body were not stored for emails sent before this update. Emails sent going forward will display their full preview here.
                </p>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <AttachmentPreviewDialog
        attachment={previewAttachment}
        onClose={() => setPreviewAttachment(null)}
      />

      {showOrderAgencySheet && agencySheetOpen && details && (
        <OrderAgencySheetViewer
          open={agencySheetOpen}
          onClose={() => setAgencySheetOpen(false)}
          items={proposal.items}
          priceListId={proposal.priceListId}
          priceListLabel={proposal.priceListLabel}
          details={details}
          proposalNumber={proposal.proposalNumber}
          revisionNumber={proposal.revisionId}
        />
      )}

      {viewingSnapshot && viewingModel && (
        <QuoteDocumentViewer
          title={viewingSnapshot.title}
          documentTitle={proposalPdfBaseName(viewingSnapshot.proposalNumber, viewingSnapshot.revisionId, viewingSnapshot.accepted)}
          onClose={() => setViewingSnapshot(null)}
        >
          <QuoteDocument model={viewingModel} details={viewingSnapshot.details} priceListLabel={viewingSnapshot.priceListLabel} accepted={viewingSnapshot.accepted} revisionNumber={viewingSnapshot.revisionId} />
          <style>{`@page { size: ${viewingSnapshot.details.paperSize === "a4" ? "A4" : "letter"}; margin: 14mm 13mm 16mm;
            @bottom-left { content: "tiniusolsen.com"; color: #ff2f33; font: 7.5pt Inter, Arial, sans-serif; }
            @bottom-center { content: ${JSON.stringify(`Proposal ${viewingSnapshot.proposalNumber}`)}; color: #4d5c57; font: 7.5pt Inter, Arial, sans-serif; }
            @bottom-right { content: "Page " counter(page) " of " counter(pages); color: #4d5c57; font: 7.5pt Inter, Arial, sans-serif; } }`}</style>
        </QuoteDocumentViewer>
      )}
    </div>
  );
}
