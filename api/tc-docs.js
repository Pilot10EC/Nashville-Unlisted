// PDF documents for transactions. These are starting templates, not legal advice:
// have a Tennessee real estate attorney review each one before using it with sellers or buyers.
import PDFDocument from 'pdfkit';
import { KINDS, fmtDate } from './tc-flows.js';

const ENTITY = () => process.env.BUYER_ENTITY || 'Four Neighbors Home Buyers';
const money = n => (n || n === 0) && String(n).trim() !== '' && !isNaN(+String(n).replace(/[$,]/g, '')) ? '$' + Math.round(+String(n).replace(/[$,]/g, '')).toLocaleString('en-US') : '______________';
const blank = v => (v && String(v).trim()) || '______________________';

export const DOC_TYPES = {
  seller_disclosure: { name: 'Seller disclosure: intent to market equitable interest', kinds: ['assignment', 'double_close'] },
  seller_notice: { name: 'Seller notice of assignment (3 business days)', kinds: ['assignment'] },
  assignment: { name: 'Assignment of purchase contract', kinds: ['assignment'] },
  novation: { name: 'Novation agreement (draft)', kinds: ['novation'] },
  title_summary: { name: 'Deal summary for title', kinds: ['assignment', 'double_close', 'novation'] },
};

function render(build) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'LETTER', margins: { top: 64, bottom: 72, left: 64, right: 64 }, bufferPages: true, info: { Producer: ENTITY() } });
    const chunks = []; doc.on('data', c => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const h = (t, size = 18) => doc.font('Helvetica-Bold').fontSize(size).fillColor('#1c2629').text(t, { align: 'center' }).moveDown(0.6);
    const p = (t, opts = {}) => doc.font('Helvetica').fontSize(11).fillColor('#1c2629').text(t, { lineGap: 2, ...opts }).moveDown(0.6);
    const kv = rows => { for (const [k, v] of rows) { doc.font('Helvetica-Bold').fontSize(11).text(`${k}: `, { continued: true }).font('Helvetica').text(String(v)); } doc.moveDown(0.6); };
    const bold = t => doc.font('Helvetica-Bold').fontSize(14).fillColor('#000').text(t, { lineGap: 3 }).moveDown(0.8); // TN law: bold, large type
    const sig = (who, name) => { doc.moveDown(1.2); doc.font('Helvetica').fontSize(11).text('_________________________________________        Date: ______________'); doc.text(`${who}${name ? `: ${name}` : ''}`).moveDown(0.4); };
    const draft = () => { doc.font('Helvetica-Bold').fontSize(10).fillColor('#a12a1f').text('DRAFT TEMPLATE. Have a Tennessee real estate attorney review before use.', { align: 'center' }).fillColor('#1c2629').moveDown(0.8); };
    build({ doc, h, p, kv, bold, sig, draft });
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const bm = doc.page.margins.bottom; doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(8).fillColor('#6b7a7d').text(`Prepared by ${ENTITY()} transaction coordinator. Not legal advice. Page ${i + 1} of ${range.count}`, 64, doc.page.height - 50, { align: 'center', width: doc.page.width - 128, lineBreak: false });
      doc.page.margins.bottom = bm;
    }
    doc.end();
  });
}

export function makeDoc(type, d) {
  const entity = ENTITY(), buyer = d.buyer_company || d.buyer_name;
  switch (type) {
    case 'seller_disclosure': return render(({ h, p, kv, bold, sig, draft }) => {
      draft(); h('Disclosure to Seller: Intent to Market Equitable Interest');
      kv([['Property', d.address], ['Seller', blank(d.seller_name)], ['Buyer', entity]]);
      bold(`${entity.toUpperCase()} IS A REAL ESTATE INVESTOR, NOT A LICENSED REAL ESTATE AGENT. AFTER SIGNING THE PURCHASE CONTRACT FOR THIS PROPERTY, ${entity.toUpperCase()} INTENDS TO MARKET ITS EQUITABLE INTEREST IN THE CONTRACT AND MAY ASSIGN THE CONTRACT TO ANOTHER BUYER FOR A HIGHER PRICE THAN THE PRICE IN YOUR CONTRACT.`);
      bold(`IF THE CONTRACT IS ASSIGNED, YOU WILL RECEIVE WRITTEN NOTICE OF THE EFFECTIVE DATE OF THE ASSIGNMENT AT LEAST THREE (3) BUSINESS DAYS BEFORE IT TAKES EFFECT. YOUR PURCHASE PRICE AND CLOSING TERMS DO NOT CHANGE BECAUSE OF AN ASSIGNMENT.`);
      p('You are free to have an attorney or real estate agent review the contract, and to seek other offers, before you sign.');
      p('This disclosure is given before the purchase contract is signed, as required by Tennessee Code Annotated § 66-4-403.');
      sig('Seller acknowledges receipt', d.seller_name); sig('Seller (if more than one)'); sig(`For ${entity}`);
    });
    case 'seller_notice': return render(({ h, p, kv, bold, sig, draft }) => {
      draft(); h('Notice to Seller of Assignment of Purchase Contract');
      p(`Date of notice: ${fmtDate(d.today)}`);
      kv([['Property', d.address], ['Seller', blank(d.seller_name)], ['Purchase contract dated', fmtDate(d.contract_date) || blank()], ['Buyer (assignor)', entity], ['New buyer (assignee)', blank(buyer)], ['Title company', blank(d.title_company)]]);
      bold(`PLEASE TAKE NOTICE THAT ${entity.toUpperCase()} WILL ASSIGN ITS INTEREST IN THE PURCHASE CONTRACT FOR THE PROPERTY ABOVE TO ${String(blank(buyer)).toUpperCase()}. THE ASSIGNMENT WILL BE EFFECTIVE ON ${String(fmtDate(d.assign_date) || '______________').toUpperCase()}.`);
      p(`This notice is given at least three (3) business days before the effective date of the assignment, as required by Tennessee Code Annotated § 66-4-403. Your purchase price of ${money(d.purchase_price)} and the other terms of your contract do not change. The planned closing date is ${fmtDate(d.closing_date) || 'to be scheduled'} with ${d.title_company || 'the title company'}.`);
      p(`Questions? Call or text ${process.env.CONTACT_NAME || 'Ryan'} at ${process.env.CONTACT_PHONE || '(615) 314-2897'}.`);
      sig('Seller acknowledges receipt', d.seller_name); sig(`For ${entity}`);
    });
    case 'assignment': return render(({ h, p, kv, bold, sig, draft }) => {
      draft(); h('Assignment of Real Estate Purchase Contract');
      kv([['Assignor', entity], ['Assignee', blank(buyer)], ['Property', d.address], ['County', blank(d.county)], ['Seller', blank(d.seller_name)], ['Original contract dated', fmtDate(d.contract_date) || blank()], ['Purchase price under original contract', money(d.purchase_price)], ['Assignment fee', money(d.assignment_fee)], ["Assignee's deposit", money(d.buyer_emd)], ['Closing on or before', fmtDate(d.closing_date) || blank()], ['Title company', blank(d.title_company)]]);
      bold(`DISCLOSURE TO ASSIGNEE: ${entity.toUpperCase()} HOLDS ONLY AN EQUITABLE INTEREST IN THIS PROPERTY UNDER A PURCHASE CONTRACT WITH THE SELLER. ${entity.toUpperCase()} DOES NOT OWN OR HOLD TITLE TO THE PROPERTY. THIS AGREEMENT ASSIGNS ITS CONTRACT RIGHTS TO YOU; IT IS NOT A DEED OR A SALE OF THE PROPERTY BY ${entity.toUpperCase()}.`);
      p(`1. Assignment. For the assignment fee above, Assignor assigns to Assignee all of Assignor's rights, title and interest in the purchase contract described above (the "Contract"), and Assignee accepts the assignment and agrees to perform all of the buyer's obligations under the Contract, including paying the full purchase price and closing on or before the closing date.`);
      p(`2. Assignment fee and deposit. Assignee will deliver the deposit above to the title company within one (1) business day after signing. The deposit is credited toward the assignment fee at closing and is non-refundable to Assignee unless the Seller defaults or cannot deliver marketable title. The assignment fee is paid to Assignor at closing.`);
      p(`3. As-is. Assignee has had the opportunity to inspect the property and accepts it in its present condition. Assignor makes no warranties about the property, its value, repairs or rents; Assignee relies on its own investigation.`);
      p(`4. Seller notice. Assignor has given or will give the Seller written notice of the effective date of this assignment at least three (3) business days before it takes effect, as required by Tennessee law.`);
      p(`5. Default. If Assignee fails to close, Assignee forfeits the deposit and this assignment ends, without affecting Assignor's rights under the Contract.`);
      p(`6. Governing law. This agreement is governed by Tennessee law. A copy of the Contract has been provided to Assignee.`);
      sig(`Assignor: ${entity}`); sig('Assignee', buyer);
    });
    case 'novation': return render(({ h, p, kv, bold, sig, draft }) => {
      draft(); h('Novation Agreement');
      kv([['Owner (Seller)', blank(d.seller_name)], ['Company', entity], ['Property', d.address], ['County', blank(d.county)], ["Owner's net price", money(d.purchase_price)], ['Agreement date', fmtDate(d.contract_date) || blank()], ['Target closing', fmtDate(d.closing_date) || blank()]]);
      bold(`${entity.toUpperCase()} IS A REAL ESTATE INVESTOR, NOT A LICENSED REAL ESTATE AGENT. THE PROPERTY WILL BE LISTED AND MARKETED TO THE PUBLIC ONLY BY A LICENSED TENNESSEE REAL ESTATE BROKER. ${entity.toUpperCase()} WILL BE PAID THE DIFFERENCE BETWEEN THE FINAL SALE PRICE AND THE OWNER'S NET PRICE, LESS SALE COSTS, AS SHOWN ON THE SETTLEMENT STATEMENT.`);
      p(`1. Purpose. Owner and Company agree that the purchase contract between them will be replaced (novated) by a sale of the property directly from Owner to a third-party buyer, so that the property can be sold on the open market after improvements paid for by Company.`);
      p(`2. Owner's net price. Owner will receive no less than the Owner's net price above at closing, after payoff of Owner's mortgage and liens. Company pays for the agreed repairs, the listing broker's commission and normal seller closing costs, except Owner's own liens, taxes owed through closing and any amounts stated otherwise in writing.`);
      p(`3. Repairs and marketing. Owner allows Company and its contractors access to make the agreed repairs. Company will engage a licensed listing broker. Owner will sign the listing agreement and the purchase contract with the buyer the parties approve.`);
      p(`4. Company's fee. At closing, the title company pays Company the sale price minus the Owner's net price and the costs paid by Company, as shown on the settlement statement Owner signs.`);
      p(`5. Term. If the property has not closed by the target date above, either party may end this agreement in writing. Any terms for repair costs Company has paid must be written here before signing: ______________________________________________.`);
      p(`6. Independent advice. Owner has been encouraged to have an attorney or real estate agent review this agreement and may cancel by written notice within 3 business days after signing.`);
      sig('Owner', d.seller_name); sig('Owner (if more than one)'); sig(`For ${entity}`);
    });
    case 'title_summary': return render(({ h, p, kv }) => {
      h(`Deal Summary for Title: ${KINDS[d.kind]}`);
      kv([['Property', d.address], ['County', blank(d.county)], ['Deal type', KINDS[d.kind]]]);
      kv([['Seller', blank(d.seller_name)], ['Seller phone', blank(d.seller_phone)], ['Seller email', blank(d.seller_email)]]);
      kv([[d.kind === 'novation' ? 'Company' : 'Our buyer entity', entity], ['End buyer', blank(buyer)], ['End buyer phone', blank(d.buyer_phone)], ['End buyer email', blank(d.buyer_email)]]);
      kv([['Purchase price (A–B)', money(d.purchase_price)], [d.kind === 'assignment' ? 'Assignment fee' : 'Resale price (B–C)', d.kind === 'assignment' ? money(d.assignment_fee) : money(d.resale_price)], ['Our earnest money', money(d.emd_amount)], ["End buyer's deposit", money(d.buyer_emd)]]);
      kv([['Contract date', fmtDate(d.contract_date) || '-'], ['Inspection period ends', fmtDate(d.inspection_end) || '-'], ['Closing', `${fmtDate(d.closing_date) || '-'}${d.closing_time ? ` at ${d.closing_time}` : ''}`]]);
      p({
        assignment: 'Instructions: the purchase contract has been assigned to the end buyer. Please show the assignment fee as a payment to our buyer entity on the settlement statement and close the end buyer directly with the seller.',
        double_close: 'Instructions: this is a double close. Please prepare two settlement statements: Seller to our buyer entity (A–B), then our buyer entity to the end buyer (B–C), funded and recorded the same day.',
        novation: 'Instructions: novation. The seller sells directly to the third-party buyer. Please pay the company the amount owed under the novation agreement (copy provided) from the seller proceeds on the settlement statement.',
      }[d.kind]);
      p(`Contact: ${process.env.CONTACT_NAME || 'Ryan'}, ${process.env.CONTACT_PHONE || '(615) 314-2897'}`);
    });
    default: throw new Error('unknown document type');
  }
}
