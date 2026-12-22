import logo from "@/assets/tinius-olsen-logo.svg";
import icon from "@/assets/tinius-olsen-icon.svg";
import { money } from "@/lib/format";
import { resolvePartImageUrl, usePrimaryPartImages, type PartImageItem } from "@/lib/part-images";
import { usePartCommercialTexts } from "@/lib/part-commercial-text";
import {
  BANK_DOCUMENT_DETAILS,
  DEFAULT_BANK_DOCUMENT,
  formatCustomerAddress,
  resolveLetterOfCreditForReport,
  warrantyPeriodMonths,
  type CurrencyTotal,
  type DocumentLine,
  type QuoteDocumentDetails,
  type QuoteDocumentModel,
} from "@/lib/quote-document";
import "./quote-document.css";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDocumentDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return "";
  return `${MONTHS[Number(match[2]) - 1] ?? ""} ${Number(match[3])}, ${match[1]}`;
}

function formatShortDocumentDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return "";
  return `${SHORT_MONTHS[Number(match[2]) - 1] ?? ""} ${Number(match[3])}, ${match[1]}`;
}

const amount = (cents: number, currency: string, code: boolean) => `${money(cents / 100, currency)}${code ? ` ${currency}` : ""}`;

function discountText(line: DocumentLine, code: boolean) {
  if (!line.discount) return "—";
  return line.discount.type === "percent" ? `${line.discount.value}%` : `${amount(Math.round(line.discount.value * 100), line.discount.currency, code)} / unit`;
}

function LineTable({ lines, showDiscounts, showNetOnly, printConfigline, code, optional = false, primaryImages }: {
  lines: DocumentLine[];
  showDiscounts: boolean;
  showNetOnly: boolean;
  printConfigline: boolean;
  code: boolean;
  optional?: boolean;
  primaryImages?: Record<string, PartImageItem | null>;
}) {
  const showListColumn = !showNetOnly;
  const showDiscountColumn = !showNetOnly && showDiscounts;
  const unpricedColSpan = showNetOnly ? 2 : showDiscountColumn ? 4 : 3;
  return (
    <table className="qd-table" data-testid={optional ? "quote-document-optional-table" : "quote-document-table"}>
      <colgroup>
        <col className="qd-col-pos" /><col className="qd-col-pn" /><col /><col className="qd-col-qty" />
        <col className="qd-col-money" />
        {showDiscountColumn && <col className="qd-col-disc" />}
        {showListColumn && <col className="qd-col-money" />}
        <col className="qd-col-money" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">Item</th><th scope="col">Part Number</th><th scope="col">Description</th>
          <th scope="col" className="qd-num">Qty</th>
          <th scope="col" className="qd-num">{showListColumn ? "List Price" : "Net Price"}</th>
          {showDiscountColumn && <th scope="col" className="qd-num">Discount</th>}
          {showListColumn && <th scope="col" className="qd-num">Net Price</th>}
          <th scope="col" className="qd-num">Extended</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((line) => {
          const thumb = primaryImages?.[line.itemNumber] ?? null;
          return (
          <tr key={line.key} data-testid="quote-document-line">
            <td className="qd-pos">{line.position}</td>
            <td className="qd-pn">{line.displayItemNumber || line.itemNumber}</td>
            <td>
              <div className="qd-desc-row">
                {thumb && (
                  <div className="qd-thumb-wrap">
                    <img
                      src={resolvePartImageUrl(thumb.url, "thumb")}
                      alt={line.description}
                      className="qd-thumb"
                      data-testid="quote-document-line-image"
                    />
                  </div>
                )}
                <div className="qd-desc-text">
                  <span className="qd-desc">{line.description}</span>
                  {printConfigline && line.configurationCode && <span className="qd-config">Configuration {line.configurationCode}{line.configurationName ? ` — ${line.configurationName}` : ""}</span>}
                  {optional && <span className="qd-config">{line.systemNumber === null ? "Optional additional item" : `Option for System ${line.systemNumber}`}</span>}
                  {line.problem && line.problem !== "Price to be confirmed" && <span className="qd-flag">{line.problem}</span>}
                </div>
              </div>
            </td>
            <td className="qd-num">{line.quantity}</td>
            {line.netCents === null ? <td className="qd-num qd-muted" colSpan={unpricedColSpan}>{line.problem === "Discount requires review" ? "Pending review" : "Price to be confirmed"}</td> : <>
              <td className="qd-num">{amount(showListColumn ? line.listUnitCents! : line.netUnitCents!, line.currency, code)}</td>
              {showDiscountColumn && <td className="qd-num">{discountText(line, code)}</td>}
              {showListColumn && <td className="qd-num">{amount(line.netUnitCents!, line.currency, code)}</td>}
              <td className="qd-num qd-strong">{amount(line.netCents, line.currency, code)}</td>
            </>}
          </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function TotalsRows({ totals, showDiscounts, showNetOnly, code, label }: { totals: CurrencyTotal[]; showDiscounts: boolean; showNetOnly: boolean; code: boolean; label: string }) {
  return <>{totals.map((total) => (
    <div key={total.currency} className="qd-totals-group">
      {!showNetOnly && total.discountCents > 0 && <>
        <div className="qd-total-row"><span>List Total</span><span>{amount(total.listCents, total.currency, code)}</span></div>
        {showDiscounts && <div className="qd-total-row"><span>Discount</span><span>−{amount(total.discountCents, total.currency, code)}</span></div>}
      </>}
      <div className="qd-total-row qd-total-net"><span>{label}{code ? ` (${total.currency})` : ""}</span><span>{amount(total.netCents, total.currency, code)}</span></div>
    </div>
  ))}</>;
}

function Detail({ label, value }: { label: string; value: string }) {
  if (!value.trim()) return null;
  return <div className="qd-detail"><dt>{label}</dt><dd>{value}</dd></div>;
}

export function QuoteDocument({ model, details, priceListLabel, accepted = false, revisionNumber }: {
  model: QuoteDocumentModel;
  details: QuoteDocumentDetails;
  priceListLabel: string;
  accepted?: boolean;
  revisionNumber?: number | null;
}) {
  const allLines = [...model.sections.flatMap((s) => s.lines), ...model.optionalLines];
  const includeImages = details.includeImages !== false;
  const includeCommercialText = details.includeCommercialText !== false;
  const printConfigline = details.printConfigline !== false;
  const showNetOnly = details.showNetOnly === true;
  const warrantyMonths = warrantyPeriodMonths(details.warrantyPeriod);
  const primaryImages = usePrimaryPartImages(includeImages ? allLines.map((line) => line.itemNumber) : []);
  const commercialTexts = usePartCommercialTexts(includeCommercialText ? allLines.map((line) => line.itemNumber) : []);
  const currencies = new Set(allLines.map((line) => line.currency));
  const code = currencies.size > 1;
  const primaryCurrency =
    model.totals[0]?.currency ??
    allLines[0]?.currency ??
    (/\bGBP\b/i.test(priceListLabel) ? "GBP" : /\bCNY\b/i.test(priceListLabel) ? "CNY" : /\bEUR\b/i.test(priceListLabel) ? "EUR" : "USD");
  const selectedBankName = (details.bankDocument ?? "").trim();
  const hasSelectedBank = Boolean(selectedBankName && selectedBankName !== DEFAULT_BANK_DOCUMENT);
  const selectedBankDetails = hasSelectedBank ? BANK_DOCUMENT_DETAILS[selectedBankName] ?? "" : "";
  const resolvedLc = resolveLetterOfCreditForReport({
    letterOfCredit: details.letterOfCredit,
    paymentTerms: details.paymentTerms,
    usukin: details.companyCode,
    currency: primaryCurrency,
  });
  const showDiscounts = !showNetOnly && details.showDiscounts;
  const number = details.quoteNumber.trim();
  const customerAddress = formatCustomerAddress(details);
  const contactName = details.contactName.trim();
  const contactPhone = details.contactPhone.trim();
  const contactEmail = details.contactEmail.trim();
  const hasContact = Boolean(contactName || contactPhone || contactEmail);
  const terms = [
    ["Proposal Valid Until", formatDocumentDate(details.validUntil)],
    ["Payment Terms", details.paymentTerms], ["Delivery Terms", details.deliveryTerms], ["Lead Time", details.leadTime],
    ["Ship Method", details.shipMethod], ["Named Place", details.namedPlace], ["End User", details.endUser],
  ].filter(([, value]) => value!.trim()) as [string, string][];
  return (
    <article className={`qd-sheet qd-${details.paperSize}`} data-testid="quote-document" aria-label="Quote document">
      <header className="qd-header">
        <img src={logo} alt="Tinius Olsen" className="qd-logo" />
        <div className="qd-header-right">
          {accepted && (
            <div className="qd-accepted-stamp" data-testid="quote-document-accepted-stamp" aria-label="Accepted">
              ACCEPTED
            </div>
          )}
          <div className="qd-title-block">
            <p className="qd-eyebrow">{number ? "Proposal" : "Draft Proposal"}</p>
            <h1 className="qd-title" data-testid="quote-document-number">{number || "Draft"}</h1>
            {revisionNumber != null && revisionNumber > 0 && (
              <p className="qd-revision" data-testid="quote-document-revision">Revision {revisionNumber}</p>
            )}
          </div>
        </div>
      </header>

      <dl className="qd-meta">
        <div><dt>Proposal Date</dt><dd>{formatDocumentDate(details.quoteDate)}</dd></div>
        <div><dt>Valid Until</dt><dd>{formatDocumentDate(details.validUntil) || "—"}</dd></div>
        <div><dt>Price List</dt><dd>{priceListLabel}</dd></div>
        <div><dt>Customer Reference</dt><dd>{details.customerReference.trim() || "—"}</dd></div>
      </dl>

      <section className="qd-parties" aria-label="Proposal parties and contact details">
        <div className="qd-party qd-party-for">
          <h2>Prepared for</h2>
          <p className="qd-party-name" data-testid="quote-document-customer">{details.customerCompany}</p>
        </div>
        <div className="qd-party qd-party-by">
          <h2>Prepared by</h2>
          <p className="qd-party-name">{details.preparedBy.trim() || "Tinius Olsen"}</p>
          {details.preparedBy.trim() && <p>Tinius Olsen</p>}
          {details.preparedByEmail.trim() && <p>{details.preparedByEmail}</p>}
          {details.preparedByPhone.trim() && <p>{details.preparedByPhone}</p>}
          <p className="qd-web">tiniusolsen.com</p>
        </div>
        {(customerAddress || hasContact) && (
          <>
            <div className="qd-info-box" data-testid="quote-document-address">
              <h2>Customer Address</h2>
              {customerAddress ? <p className="qd-pre">{customerAddress}</p> : <p className="qd-muted">—</p>}
            </div>
            <div className="qd-info-box qd-info-box-contact" data-testid="quote-document-contact">
              <h2>Contact</h2>
              {hasContact ? (
                <>
                  {contactName && <p>{contactName}</p>}
                  {contactPhone && <p>{contactPhone}</p>}
                  {contactEmail && <p>{contactEmail}</p>}
                </>
              ) : (
                <p className="qd-muted">—</p>
              )}
            </div>
          </>
        )}
      </section>

      {model.sections.map((section) => (
        <section key={section.id} className="qd-section" data-testid="quote-document-section">
          <div className="qd-section-head">
            <h2>{section.title}</h2>
            {section.subtitle && <p>{section.subtitle}</p>}
          </div>
          <LineTable lines={section.lines} showDiscounts={showDiscounts} showNetOnly={showNetOnly} printConfigline={printConfigline} code={code} primaryImages={includeImages ? primaryImages : undefined} />
          {section.totals.map((total) => (
            <div key={total.currency} className="qd-subtotal">
              <span>{section.title} Subtotal{code ? ` (${total.currency})` : ""}</span><span>{amount(total.netCents, total.currency, code)}</span>
            </div>
          ))}
        </section>
      ))}

      {!model.sections.length && <p className="qd-empty">This proposal has no included line items.</p>}

      <section className="qd-totals" aria-label="Quote totals" data-testid="quote-document-totals">
        <TotalsRows totals={model.totals} showDiscounts={showDiscounts} showNetOnly={showNetOnly} code={code} label="Proposal Total" />
        {model.unpricedLines > 0 && <p className="qd-flag-note">
          {model.unpricedLines} {model.unpricedLines === 1 ? "item is" : "items are"} priced to be confirmed and not included in this total.
        </p>}
      </section>

      {model.optionalLines.length > 0 && (
        <section className="qd-section qd-optional" data-testid="quote-document-optional">
          <div className="qd-section-head">
            <h2>Optional Items</h2>
            <p>Available on request. Not included in the proposal total.</p>
          </div>
          <LineTable lines={model.optionalLines} showDiscounts={showDiscounts} showNetOnly={showNetOnly} printConfigline={printConfigline} code={code} optional primaryImages={includeImages ? primaryImages : undefined} />
          <div className="qd-totals qd-totals-optional">
            <TotalsRows totals={model.optionalTotals} showDiscounts={false} showNetOnly={true} code={code} label="Optional Items Total" />
            {model.unpricedOptionalLines > 0 && <p className="qd-flag-note">
              {model.unpricedOptionalLines} optional {model.unpricedOptionalLines === 1 ? "item is" : "items are"} priced to be confirmed.
            </p>}
          </div>
        </section>
      )}

      {(terms.length > 0 || details.notes.trim()) && (
        <section className="qd-terms">
          <h2>Terms &amp; Notes</h2>
          {terms.length > 0 && <dl className="qd-details">{terms.map(([label, value]) => <Detail key={label} label={label} value={value} />)}</dl>}
          {details.notes.trim() && <p className="qd-pre qd-notes">{details.notes}</p>}
        </section>
      )}

      <section className="qd-accept">
        <h2>Acceptance</h2>
        <p>To place an order, sign below and return this proposal with your purchase order.</p>
        <div className="qd-sign-grid">
          {["Name", "Title", "Signature", "Date", "Purchase Order No."].map((label) => <div key={label} className="qd-sign"><span>{label}</span></div>)}
        </div>
      </section>

      <footer className="qd-footer">
        <span className="qd-web">tiniusolsen.com</span>
        <span>{number ? `Proposal ${number}` : "Draft Proposal"} · {formatDocumentDate(details.quoteDate)}</span>
        <img src={icon} alt="" className="qd-icon" />
      </footer>

      {includeCommercialText && allLines.length > 0 && (
        <section className="qd-commercial-page qd-page-break-section" data-testid="quote-document-commercial-page" aria-label="Commercial text specifications">
          <header className="qd-header">
            <img src={logo} alt="Tinius Olsen" className="qd-logo" />
            <div className="qd-title-block">
              <p className="qd-eyebrow">{number ? `Proposal ${number}` : "Draft Proposal"}</p>
              <h2 className="qd-title qd-commercial-title">Commercial Text</h2>
            </div>
          </header>

          {model.sections.map((section) => (
            <div key={`ct-${section.id}`} className="qd-section">
              <div className="qd-section-head">
                <h2>{section.title}</h2>
                {section.subtitle && <p>{section.subtitle}</p>}
              </div>
              <div className="qd-ct-list">
                {section.lines.map((line) => {
                  const thumb = includeImages ? (primaryImages[line.itemNumber] ?? null) : null;
                  const text = commercialTexts[line.itemNumber];
                  return (
                    <div key={`ct-${line.key}`} className="qd-ct-item" data-testid="quote-document-commercial-item">
                      <div className="qd-ct-item-head">
                        {thumb && (
                          <div className="qd-thumb-wrap">
                            <img src={resolvePartImageUrl(thumb.url, "thumb")} alt={line.description} className="qd-thumb" />
                          </div>
                        )}
                        <div className="qd-ct-item-meta">
                          <div className="qd-ct-item-top">
                            <span className="qd-ct-pos">Item {line.position}</span>
                            <span className="qd-ct-pn">{line.displayItemNumber || line.itemNumber}</span>
                            <span className="qd-ct-qty">Qty {line.quantity}</span>
                          </div>
                          <p className="qd-ct-desc">{line.description}</p>
                          {printConfigline && line.configurationCode && (
                            <p className="qd-config">Configuration {line.configurationCode}{line.configurationName ? ` — ${line.configurationName}` : ""}</p>
                          )}
                        </div>
                      </div>
                      {text && (
                        <div className="qd-ct-body">
                          <p className="qd-pre">{text}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {model.optionalLines.length > 0 && (
            <div className="qd-section qd-optional">
              <div className="qd-section-head">
                <h2>Optional Items</h2>
                <p>Available on request. Not included in the proposal total.</p>
              </div>
              <div className="qd-ct-list">
                {model.optionalLines.map((line) => {
                  const thumb = includeImages ? (primaryImages[line.itemNumber] ?? null) : null;
                  const text = commercialTexts[line.itemNumber];
                  return (
                    <div key={`ct-opt-${line.key}`} className="qd-ct-item" data-testid="quote-document-commercial-item">
                      <div className="qd-ct-item-head">
                        {thumb && (
                          <div className="qd-thumb-wrap">
                            <img src={resolvePartImageUrl(thumb.url, "thumb")} alt={line.description} className="qd-thumb" />
                          </div>
                        )}
                        <div className="qd-ct-item-meta">
                          <div className="qd-ct-item-top">
                            <span className="qd-ct-pos">Item {line.position}</span>
                            <span className="qd-ct-pn">{line.displayItemNumber || line.itemNumber}</span>
                            <span className="qd-ct-qty">Qty {line.quantity}</span>
                          </div>
                          <p className="qd-ct-desc">{line.description}</p>
                          {printConfigline && line.configurationCode && (
                            <p className="qd-config">Configuration {line.configurationCode}{line.configurationName ? ` — ${line.configurationName}` : ""}</p>
                          )}
                          <p className="qd-config">{line.systemNumber === null ? "Optional additional item" : `Option for System ${line.systemNumber}`}</p>
                        </div>
                      </div>
                      {text && (
                        <div className="qd-ct-body">
                          <p className="qd-pre">{text}</p>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <footer className="qd-footer">
            <span className="qd-web">tiniusolsen.com</span>
            <span>{number ? `Proposal ${number}` : "Draft Proposal"} · Commercial Text · {formatDocumentDate(details.quoteDate)}</span>
            <img src={icon} alt="" className="qd-icon" />
          </footer>
        </section>
      )}

      <section className="qd-standard-terms-page qd-page-break-section" data-testid="quote-document-terms-page" aria-label="Proposal Terms and Warranty">
        <div className="qd-std-block">
          <h3>Payment Terms of Sale:</h3>
          <div className="qd-std-kv">
            <span className="qd-std-kv-label">Payment Terms:</span>
            <span>{details.paymentTerms.trim() || "Net 30 days"}</span>
          </div>
        </div>

        <div className="qd-std-block">
          <h3>Training Terms:</h3>
          <p>
            Training is available at your facility, to be conducted by the Regional Sales Manager or an applications engineer from the Tinius Olsen corporate office. Pricing for training is based on level of training, number of trainees, and location of training. Detailed in-depth training on your particular system is offered at our plant in Horsham, PA, for a nominal charge. Customer pays travel and living expenses for their personnel being trained at our plant.
          </p>
        </div>

        <div className="qd-std-block">
          <h3>Sales Terms &amp; Warranty:</h3>
          <div className="qd-std-kv">
            <span className="qd-std-kv-label">Warranty Terms:</span>
            <span data-testid="quote-document-warranty-months">{warrantyMonths} Month</span>
          </div>
          <p data-testid="quote-document-warranty-statement">
            Seller warrants that the Products will be free from defects in material and workmanship under normal use and service for which they were intended, and under condition of proper maintenance for {warrantyMonths} month from date of shipment.
          </p>
          <p>
            Seller shall incur no liability under the foregoing warranty unless: (a) the allegedly defective Products are returned prepaid to Seller within fifteen (15) days of the discovery of the alleged defect in accordance with Seller&apos;s then current repair procedures; and (b) Seller&apos;s tests disclose that alleged defect is due solely to defects in material or workmanship. This warranty is personal to Buyer only and shall not extend to any third party.
          </p>
          <p>
            The liability of Seller under this warranty shall, in any event, be limited at Seller&apos;s option to either repair, or replacement of, the defective products at its own expense or to reimburse the Buyer its price paid to Seller for the defective products. The provision of any warranty does not apply to any products that have been used for a purpose for which they were not designed, have been altered in any manner, used in any way as to adversely affect their performance and reliability, or have been subject to misuse, abuse, neglect, alteration, accident, repair, operation outside the environmental specifications for the products, improper installation, improper handling during or after shipment, improper testing or the like after shipment, or for any other cause not attributable to defects of material or workmanship on the part of Seller.
          </p>
        </div>

        <div className="qd-std-block">
          <h3>Taxes &amp; Duties</h3>
          <p>
            Prices quoted exclude taxes and the buyer is responsible to pay all tax levies, tariffs or duties, of any kind on the products purchased, or the Buyer shall provide to the Seller a tax exemption certificate acceptable to the taxing authorities.
          </p>
        </div>

        <div className="qd-std-block">
          <h3>Changes:</h3>
          <p>
            Seller reserves the right to alter, modify, or redesign its products without any obligation to replace previous shipments to Buyer.
          </p>
        </div>

        <div className="qd-std-block">
          <h3>Cancellations:</h3>
          <p>
            In the event of Buyer cancelling an order such cancellation must be notified to Seller in writing, and Seller reserves the right to impose a cancellation charge up to the full value of the contract.
          </p>
        </div>

        <div className="qd-std-block">
          <h3>Quote Validity:</h3>
          <div className="qd-std-kv">
            <span className="qd-std-kv-label">This Quote is Valid Until:</span>
            <span>{formatShortDocumentDate(details.validUntil) || "—"}</span>
          </div>
        </div>

        <div className="qd-std-block">
          <h3>Ordering Terms:</h3>
          <p>
            When ready to place the order, and to expedite the entry of your order, send all purchasing documents.
          </p>
        </div>

        <footer className="qd-footer">
          <span className="qd-web">tiniusolsen.com</span>
          <span>{number ? `Proposal ${number}` : "Draft Proposal"} · Terms &amp; Warranty · {formatDocumentDate(details.quoteDate)}</span>
          <img src={icon} alt="" className="qd-icon" />
        </footer>
      </section>

      {hasSelectedBank && (
        <section className="qd-bank-page qd-page-break-section" data-testid="quote-document-bank-page" aria-label="Bank Details">
          <header className="qd-header">
            <img src={logo} alt="Tinius Olsen" className="qd-logo" />
            <div className="qd-title-block">
              <p className="qd-eyebrow">{number ? `Proposal ${number}` : "Draft Proposal"}</p>
              <h2 className="qd-title qd-commercial-title">Bank Details</h2>
            </div>
          </header>

          <div className="qd-bank-meta">
            <span><strong>Bank Account:</strong> {selectedBankName}</span>
            {primaryCurrency && <span><strong>Currency:</strong> {primaryCurrency}</span>}
            {details.companyCode?.trim() && <span><strong>Entity:</strong> {details.companyCode.trim()}</span>}
          </div>

          <div className="qd-bank-card" data-testid="quote-document-bank-details">
            <p className="qd-pre">
              {selectedBankDetails || `Bank Account Selected: ${selectedBankName}\nPlease contact Tinius Olsen Accounting for wire transfer details.`}
            </p>
          </div>

          <footer className="qd-footer">
            <span className="qd-web">tiniusolsen.com</span>
            <span>{number ? `Proposal ${number}` : "Draft Proposal"} · Bank Details · {formatDocumentDate(details.quoteDate)}</span>
            <img src={icon} alt="" className="qd-icon" />
          </footer>
        </section>
      )}

      {resolvedLc && (
        <section className="qd-lc-page qd-page-break-section" data-testid="quote-document-lc-page" aria-label="Letter of Credit Procedures">
          <header className="qd-header">
            <img src={logo} alt="Tinius Olsen" className="qd-logo" />
            <div className="qd-title-block">
              <p className="qd-eyebrow">{number ? `Proposal ${number}` : "Draft Proposal"}</p>
              <h2 className="qd-title qd-commercial-title">Letter of Credit Procedures</h2>
            </div>
          </header>

          <div className="qd-lc-meta">
            <span><strong>Procedure:</strong> {resolvedLc.option}</span>
            {details.paymentTerms.trim() && <span><strong>Payment Terms:</strong> {details.paymentTerms.trim()}</span>}
            {details.companyCode?.trim() && <span><strong>Region / Entity:</strong> {details.companyCode.trim()}</span>}
            {resolvedLc.currency && <span><strong>Currency:</strong> {resolvedLc.currency}</span>}
          </div>

          <div className="qd-lc-card" data-testid="quote-document-letter-of-credit">
            <p className="qd-pre">{resolvedLc.body}</p>
          </div>

          <footer className="qd-footer">
            <span className="qd-web">tiniusolsen.com</span>
            <span>{number ? `Proposal ${number}` : "Draft Proposal"} · Letter of Credit · {formatDocumentDate(details.quoteDate)}</span>
            <img src={icon} alt="" className="qd-icon" />
          </footer>
        </section>
      )}
    </article>
  );
}
