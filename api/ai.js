import Anthropic from '@anthropic-ai/sdk';
import sharp from 'sharp';

const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
let client = null;
export const aiReady = () => /^sk-ant-/.test(process.env.ANTHROPIC_API_KEY || ''); // ignores the placeholder until a real key is pasted in
export function ai() {
  if (!client) client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
  return client;
}

// Default Middle Tennessee repair costs. Tune these to your crew's real prices,
// or override them all by setting REPAIR_COSTS_JSON on Render.
export const DEFAULT_COSTS = {
  'Interior paint (per sq ft of floor)': [2.5, 4],
  'LVP flooring installed (per sq ft)': [5, 8],
  'Carpet installed (per sq ft)': [3, 5],
  'Kitchen, cosmetic (paint cabinets, counters, hardware, appliances)': [8000, 15000],
  'Kitchen, full remodel': [25000, 45000],
  'Bathroom, cosmetic': [4000, 8000],
  'Bathroom, full remodel': [12000, 20000],
  'Roof replacement, asphalt shingle': [9000, 16000],
  'HVAC replacement': [7000, 12000],
  'Water heater': [1500, 2500],
  'Windows (each)': [600, 1000],
  'Exterior paint or siding repair': [5000, 12000],
  'Electrical panel': [2500, 4000],
  'Full rewire': [10000, 20000],
  'Plumbing repipe': [6000, 12000],
  'Foundation repair': [5000, 30000],
  'Trash out and cleanup': [1000, 5000],
  'Landscaping and yard cleanup': [1000, 4000],
};
function costs() {
  try { return process.env.REPAIR_COSTS_JSON ? JSON.parse(process.env.REPAIR_COSTS_JSON) : DEFAULT_COSTS; }
  catch { return DEFAULT_COSTS; }
}

export async function prepImage(buf) {
  return sharp(buf, { failOn: 'none' }).rotate().resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 78 }).toBuffer();
}
const imgBlock = b => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b.toString('base64') } });

const money = n => '$' + Math.round(n).toLocaleString('en-US');

const estimateTool = {
  name: 'repair_estimate',
  description: 'Report a rough repair scope and cost range for the house in the photos.',
  input_schema: {
    type: 'object',
    properties: {
      overall_condition: { type: 'string', enum: ['light', 'moderate', 'heavy', 'full_renovation'] },
      summary: { type: 'string', description: 'Two or three plain sentences for the homeowner. Friendly, no jargon, no promises.' },
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            area: { type: 'string' },
            finding: { type: 'string', description: 'What is visible in the photos.' },
            work: { type: 'string', description: 'Likely work needed.' },
            low: { type: 'number' },
            high: { type: 'number' },
          },
          required: ['area', 'finding', 'work', 'low', 'high'],
        },
      },
      not_visible: { type: 'array', items: { type: 'string' }, description: 'Important things the photos do not show (roof, HVAC, foundation...) that could change the number.' },
      confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
    },
    required: ['overall_condition', 'summary', 'items', 'not_visible', 'confidence'],
  },
};

export async function estimateRepairs({ images, facts }) {
  const sys = `You are the estimator for ${'Four Neighbors Home Buyers'}, a local home buyer in Middle Tennessee whose owner also runs a remodeling crew.
Look at the homeowner's photos and estimate the repairs an investor would make before reselling the house at normal retail quality (not luxury).
Rules:
- Only list work you can actually see evidence for, plus nothing invented. If a photo is unclear, say so in not_visible instead of guessing.
- Use these local cost ranges (USD) and scale by the square footage given, or assume 1,400 sq ft if none is given:
${Object.entries(costs()).map(([k, v]) => `  - ${k}: ${v[0]}–${v[1]}`).join('\n')}
- Be honest and neutral. Do not talk the house down. Never state an offer price or promise anything.
- If the photos are not of a house (or are inappropriate), return one item with area "Photos" explaining that, low 0 and high 0, confidence low.`;
  const factLine = Object.entries(facts).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n') || 'No details given.';
  const res = await ai().messages.create({
    model: MODEL,
    max_tokens: 2000,
    system: sys,
    tools: [estimateTool],
    tool_choice: { type: 'tool', name: 'repair_estimate' },
    messages: [{ role: 'user', content: [...images.map(imgBlock), { type: 'text', text: `Homeowner's details:\n${factLine}\n\nEstimate the repairs.` }] }],
  });
  const out = res.content.find(c => c.type === 'tool_use')?.input;
  if (!out) throw new Error('no estimate returned');
  out.items = (out.items || []).map(i => ({ ...i, low: Math.max(0, Math.round(+i.low || 0)), high: Math.max(0, Math.round(+i.high || 0)) }));
  out.total_low = out.items.reduce((s, i) => s + i.low, 0);
  out.total_high = out.items.reduce((s, i) => s + Math.max(i.high, i.low), 0);
  out.model = MODEL;
  return out;
}

const sheetTool = {
  name: 'deal_sheet',
  description: 'Write an investor deal sheet for an off-market property.',
  input_schema: {
    type: 'object',
    properties: {
      headline: { type: 'string', description: 'Short, factual, e.g. "3/1 ranch in Madison, big lot, needs roof and kitchen".' },
      summary: { type: 'string', description: 'Two or three sentences.' },
      highlights: { type: 'array', items: { type: 'string' } },
      repair_scope: { type: 'array', items: { type: 'string' }, description: 'Work visible in photos or stated in the notes.' },
      ideal_for: { type: 'array', items: { type: 'string', enum: ['Fix and flip', 'Buy and hold', 'BRRRR', 'New construction / lots', 'Wholesale'] } },
      sms_text: { type: 'string', description: 'Under 280 characters for a text alert. Include city, beds/baths, price and the word DEAL. No link; it is added automatically.' },
    },
    required: ['headline', 'summary', 'highlights', 'repair_scope', 'ideal_for', 'sms_text'],
  },
};

export async function writeDealSheet({ images, facts }) {
  const sys = `You write deal sheets for Four Neighbors Home Buyers, an off-market real estate wholesaler in Middle Tennessee.
Use only the facts and numbers given and what is visible in the photos. Never invent comps, rents, square footage, school ratings or numbers.
Write plainly and factually, like an experienced investor would. No hype words like "goldmine" or "won't last".`;
  const factLine = Object.entries(facts).filter(([, v]) => v !== '' && v != null).map(([k, v]) => `${k}: ${v}`).join('\n');
  const res = await ai().messages.create({
    model: MODEL,
    max_tokens: 1500,
    system: sys,
    tools: [sheetTool],
    tool_choice: { type: 'tool', name: 'deal_sheet' },
    messages: [{ role: 'user', content: [...images.map(imgBlock), { type: 'text', text: `Property facts:\n${factLine}\n\nWrite the deal sheet.` }] }],
  });
  const out = res.content.find(c => c.type === 'tool_use')?.input;
  if (!out) throw new Error('no deal sheet returned');
  return out;
}

export { money, MODEL };

// ---------- contract reader (transaction coordinator) ----------
const contractTool = {
  name: 'contract_terms',
  description: 'Report the key terms of a real estate purchase contract (or assignment / novation agreement).',
  input_schema: {
    type: 'object',
    properties: {
      document_type: { type: 'string', description: 'e.g. Purchase and sale agreement, Assignment of contract, Novation agreement, Other' },
      suggested_kind: { type: 'string', enum: ['assignment', 'double_close', 'novation', 'unknown'] },
      address: { type: 'string', description: 'Full property address as written' },
      county: { type: 'string', description: 'County name only, e.g. "Davidson". Empty if not stated.' },
      seller_names: { type: 'string' },
      seller_phone: { type: 'string' }, seller_email: { type: 'string' },
      buyer_name: { type: 'string', description: 'Buyer as named in the contract' },
      purchase_price: { type: 'number' },
      earnest_money: { type: 'number' },
      earnest_money_due: { type: 'string', description: 'YYYY-MM-DD if a date can be determined, else empty' },
      contract_date: { type: 'string', description: 'Binding agreement / effective date, YYYY-MM-DD, else empty' },
      inspection_period_end: { type: 'string', description: 'YYYY-MM-DD if determinable (compute from days after binding date if stated), else empty' },
      closing_date: { type: 'string', description: 'YYYY-MM-DD or empty' },
      title_company: { type: 'string' },
      assignable: { type: 'string', enum: ['yes', 'no', 'not stated'] },
      assignment_clause: { type: 'string', description: 'Short quote of the assignment language, or empty' },
      wholesale_disclosure_found: { type: 'string', enum: ['yes', 'no'], description: 'Does it contain a disclosure that the buyer intends to market or assign its equitable interest?' },
      contingencies: { type: 'array', items: { type: 'string' } },
      special_terms: { type: 'array', items: { type: 'string' }, description: 'Anything unusual: seller financing, leasebacks, personal property, deadlines' },
      red_flags: { type: 'array', items: { type: 'string' }, description: 'Problems for a wholesaler: not assignable, missing signatures, missing dates, inconsistent price' },
      signatures_complete: { type: 'string', enum: ['yes', 'no', 'unclear'] },
    },
    required: ['document_type', 'suggested_kind', 'address', 'assignable', 'wholesale_disclosure_found', 'red_flags', 'signatures_complete'],
  },
};

export async function readContract({ data, mime }) {
  const block = mime === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: data.toString('base64') } }
    : { type: 'image', source: { type: 'base64', media_type: mime, data: data.toString('base64') } };
  const res = await ai().messages.create({
    model: MODEL, max_tokens: 2500,
    system: `You read real estate contracts for a Tennessee wholesaler's transaction coordinator. Extract only what the document says. Use empty strings for anything not stated; never guess names, prices or dates. Dates as YYYY-MM-DD. If a deadline is "X days after binding agreement" and the binding date is known, compute it.`,
    tools: [contractTool], tool_choice: { type: 'tool', name: 'contract_terms' },
    messages: [{ role: 'user', content: [block, { type: 'text', text: 'Extract the contract terms.' }] }],
  });
  const out = res.content.find(c => c.type === 'tool_use')?.input;
  if (!out) throw new Error('contract not read');
  return out;
}
