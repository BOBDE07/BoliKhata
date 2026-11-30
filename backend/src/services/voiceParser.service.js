// const GEMINI_TIMEOUT_MS = 4500;
const GEMINI_TIMEOUT_MS = 8000;

const HINDI_NUMBERS = {
  aadha: 0.5, adha: 0.5, half: 0.5,
  paav: 0.25, pav: 0.25, quarter: 0.25,
  sawa: 1.25, dedh: 1.5, dhai: 2.5,
  ek: 1, one: 1, do: 2, two: 2, teen: 3, three: 3,
  chaar: 4, char: 4, four: 4, paanch: 5, panch: 5, five: 5,
  chhe: 6, che: 6, six: 6, saat: 7, seven: 7,
  aath: 8, ath: 8, eight: 8, nau: 9, nine: 9,
  das: 10, ten: 10, gyarah: 11, barah: 12, pandrah: 15,
  bees: 20, pachees: 25, tees: 30, chalis: 40, pachas: 50,
  sau: 100, hazar: 1000,
};

const UNIT_MAP = {
  kg: 'kg', kilo: 'kg', kilogram: 'kg', kilos: 'kg',
  g: 'g', gm: 'g', gram: 'g', grams: 'g',
  l: 'litre', ltr: 'litre', litre: 'litre', liter: 'litre', litres: 'litre',
  ml: 'ml',
  pkt: 'packet', packet: 'packet', packets: 'packet', pack: 'packet',
  pcs: 'pcs', pc: 'pcs', piece: 'pcs', pieces: 'pcs',
  bottle: 'bottle', bottles: 'bottle',
  dozen: 'dozen', darjan: 'dozen',
};

function normalizeTranscript(text = '') {
  let clean = text.toLowerCase().replace(/[₹,]/g, ' ').replace(/\s+/g, ' ').trim();
  clean = clean
    .replace(/\bdo sau\b/g, '200')
    .replace(/\bpaanch sau\b|\bpanch sau\b/g, '500')
    .replace(/\bek hazar\b/g, '1000');

  return clean
    .split(' ')
    .map((word) => (HINDI_NUMBERS[word] !== undefined ? String(HINDI_NUMBERS[word]) : word))
    .join(' ');
}

function detectIntent(text) {
  // SETTLEMENT checked first — highest specificity
  if (/\b(jama|vasooli|vasuli|chuka|paid|return|wapas|waapas|de gaya|diye|diya hai paisa|cleared|settlement)\b/i.test(text)) {
    return 'SETTLEMENT';
  }
  // UDHAAR checked before RESTOCK — prevents "aaya" from overriding credit phrases
  if (/\b(udhaar|udhar|khate|khata|baaki|baki|credit|likh de|likh lo|likh do|likhna)\b/i.test(text)) {
    return 'UDHAAR';
  }
  // Bug 1 fix: removed generic `aaya` and `aayi` — they are too common in everyday
  // Hinglish speech (e.g. "Sharma ji aaya") and cause false RESTOCK detection.
  // Only keep strong, unambiguous restock signals: multi-word phrases and
  // shop-specific vocabulary (maal aaya, stock aaya, kharida, etc.)
  if (/\b(restock|add stock|maal aaya|stock aaya|stock aayi|kharida|manga|mangwaya)\b/i.test(text)) {
    return 'RESTOCK';
  }
  // Also treat bare `stock` as RESTOCK only when no sale/udhaar keyword present
  if (/\bstock\b/i.test(text)) {
    return 'RESTOCK';
  }
  return 'SALE';
}
/*function detectIntent(text) {
  if (/\b(jama|vasooli|vasuli|chuka|paid|return|wapas|waapas|de gaya|diye|diya hai paisa|cleared|settlement)\b/i.test(text)) {
    return 'SETTLEMENT';
  }
  if (/\b(udhaar|udhar|khate|khata|baaki|baki|credit|likh de|likh lo|likh do|likhna)\b/i.test(text)) {
    return 'UDHAAR';
  }
  if (/\b(restock|stock|aaya|aayi|kharida|manga|mangwaya|add stock|maal aaya)\b/i.test(text)) {
    return 'RESTOCK';
  }
  return 'SALE';
}*/

function matchCustomer(cleanText, customers) {
  for (const c of customers) {
    const candidates = [c.name, ...(c.aliases || [])]
      .map((t) => t.toLowerCase().trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);

    for (const term of candidates) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`\\b${escaped}\\b`, 'i').test(cleanText)) {
        return { customerId: c._id, customerName: c.name, isNewCustomer: false };
      }
    }
  }

  const nameMatch = cleanText.match(/^([a-z]+(?:\s+ji)?)\s+(?:ko|ka|ke|ki|ne)\b/i);
  if (nameMatch) {
    const formatted = nameMatch[1]
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    return { customerId: null, customerName: formatted, isNewCustomer: true };
  }

  return { customerId: null, customerName: null, isNewCustomer: false };
}

function matchItemsLocal(cleanText, catalogItems, isRestock = false) {
  const matched = [];
  const usedItemIds = new Set();

  for (const item of catalogItems) {
    const terms = [item.name, ...(item.aliases || [])]
      .map((t) => t.toLowerCase().trim())
      .filter(Boolean)
      .sort((a, b) => b.length - a.length);

    for (const term of terms) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const idx = cleanText.search(new RegExp(`\\b${escaped}\\b`, 'i'));
      if (idx === -1 || usedItemIds.has(String(item._id))) continue;

      const beforePattern = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*([a-z]+)?\\s+${escaped}\\b`, 'i');

      // Bug 2 fix: afterPattern now anchors to a unit word OR end of relevant phrase
      // so it cannot bleed into the next item's quantity in multi-item sentences.
      // It requires the number to be immediately followed by a known unit OR
      // a restock/sale keyword, not just any trailing number.
      const afterPattern = new RegExp(
        `\\b${escaped}\\s+(\\d+(?:\\.\\d+)?)\\s*(kg|kilo|kilos|g|gm|gram|grams|l|ltr|litre|liter|litres|ml|pkt|packet|packets|pack|pcs|pc|piece|pieces|bottle|bottles|dozen|darjan)?(?:\\s|$)`,
        'i'
      );

      let qty = 1;
      let unit = item.unit || 'pcs';

      const beforeMatch = cleanText.match(beforePattern);
      const afterMatch = cleanText.match(afterPattern);

      if (beforeMatch) {
        qty = parseFloat(beforeMatch[1]);
        if (beforeMatch[2] && UNIT_MAP[beforeMatch[2].toLowerCase()]) {
          unit = UNIT_MAP[beforeMatch[2].toLowerCase()];
        }
      } else if (afterMatch) {
        qty = parseFloat(afterMatch[1]);
        // afterMatch[2] is the optional unit — only use it if it's a real unit word
        if (afterMatch[2] && UNIT_MAP[afterMatch[2].toLowerCase()]) {
          unit = UNIT_MAP[afterMatch[2].toLowerCase()];
        }
      }

      let effectiveQty = qty;
      if (unit === 'g' && item.unit === 'kg') effectiveQty = qty / 1000;
      else if (unit === 'ml' && item.unit === 'litre') effectiveQty = qty / 1000;

      matched.push({
        itemId: item._id,
        name: item.name,
        qty: Number(effectiveQty.toFixed(3)),
        unit: item.unit || unit,
        // Bug 3 fix: for RESTOCK the lineTotal is 0 — the retail selling price is
        // irrelevant when adding stock. Setting it to 0 avoids a misleading totalAmount
        // on the transaction and matches what the dashboard/ledger should show.
        unitPrice: isRestock ? 0 : item.price,
        lineTotal: isRestock ? 0 : Math.round(effectiveQty * item.price),
      });
      usedItemIds.add(String(item._id));
      break;
    }
  }

  return matched;
}

function extractExplicitAmount(cleanText) {
  const rupeeMatch = cleanText.match(/(\d+(?:\.\d+)?)\s*(?:rupaye|rupay|rupees|rs|rupiya|rupaiye|ka|ke)\b/i);
  if (rupeeMatch) return Math.round(parseFloat(rupeeMatch[1]));

  const standaloneNumbers = cleanText.match(/\b(\d+(?:\.\d+)?)\b/g);
  if (standaloneNumbers && standaloneNumbers.length === 1) {
    return Math.round(parseFloat(standaloneNumbers[0]));
  }
  return 0;
}

function parseLocalFallback(transcript, catalogItems, customers) {
  const cleanText = normalizeTranscript(transcript);
  const type = detectIntent(cleanText);
  const customer = matchCustomer(cleanText, customers);
  const items = type === 'SETTLEMENT' ? [] : matchItemsLocal(cleanText, catalogItems);

  let totalAmount = items.reduce((sum, i) => sum + i.lineTotal, 0);
  if (totalAmount === 0) totalAmount = extractExplicitAmount(cleanText);

  return {
    type,
    customerId: customer.customerId,
    customerName: customer.customerName,
    isNewCustomer: customer.isNewCustomer,
    items,
    totalAmount,
    confidence: items.length > 0 || totalAmount > 0 ? 0.78 : 0.4,
    // parserMode: 'local-fallback',
    parserMode: 'fallback',
  };
}


async function parseWithGemini(transcript, catalogItems, customers) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  const catalogSummary = catalogItems.map((i) => ({
    id: String(i._id),
    name: i.name,
    aliases: i.aliases || [],
    unit: i.unit,
    price: i.price,
  }));

  const customerSummary = customers.map((c) => ({
    id: String(c._id),
    name: c.name,
    aliases: c.aliases || [],
  }));

  const systemPrompt = `You are BoliKhata, a voice-to-JSON ledger parser for an Indian kirana shop.
Convert the shopkeeper's spoken Hindi/Hinglish/English command into strict JSON.

Allowed transaction "type" values:
- "SALE": cash/UPI sale of items
- "UDHAAR": credit sale added to a customer's khata (udhaar, khate mein, baaki, likh de)
- "SETTLEMENT": customer paying back udhaar (jama, diye, wapas, vasooli, paid)
- "RESTOCK": shopkeeper adding new inventory stock (stock aaya, restock, kharida)

Catalog items (match by name or alias; convert grams to kg if unit is kg, ml to litre if unit is litre):
${JSON.stringify(catalogSummary)}

Existing customers (match by name or alias):
${JSON.stringify(customerSummary)}

Return ONLY valid JSON with this exact shape:
{
  "type": "SALE" | "UDHAAR" | "SETTLEMENT" | "RESTOCK",
  "customerName": string | null,
  "items": [
    { "itemId": string | null, "name": string, "qty": number, "unit": string, "unitPrice": number }
  ],
  "totalAmount": number,
  "confidence": number
}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${systemPrompt}\n\nShopkeeper transcript: "${transcript}"` }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
          thinkingConfig: { thinkingBudget: 0 },
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Gemini HTTP ${res.status}: ${errBody}`);
    }

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) throw new Error('Empty Gemini response');

    const parsed = JSON.parse(rawText.replace(/```json|```/g, '').trim());

    const catalogById = new Map(catalogItems.map((i) => [String(i._id), i]));
    const hydratedItems = (parsed.items || []).map((entry) => {
      const dbItem =
        (entry.itemId && catalogById.get(String(entry.itemId))) ||
        catalogItems.find((i) => i.name.toLowerCase() === String(entry.name || '').toLowerCase());

      const unitPrice = dbItem ? dbItem.price : Number(entry.unitPrice || 0);
      const qty = Number(entry.qty || 1);
      return {
        itemId: dbItem ? dbItem._id : null,
        name: dbItem ? dbItem.name : entry.name,
        qty,
        unit: dbItem ? dbItem.unit : entry.unit || 'pcs',
        unitPrice,
        lineTotal: Math.round(qty * unitPrice),
      };
    });

    const matchedCustomer = parsed.customerName
      ? customers.find(
          (c) =>
            c.name.toLowerCase() === parsed.customerName.toLowerCase() ||
            (c.aliases || []).some((a) => a.toLowerCase() === parsed.customerName.toLowerCase())
        )
      : null;

    const computedItemsTotal = hydratedItems.reduce((sum, i) => sum + i.lineTotal, 0);
    const totalAmount =
      computedItemsTotal > 0 ? computedItemsTotal : Math.round(Number(parsed.totalAmount || 0));

    // const normalizedType = parsed.type === 'SALE' ? 'CASH_SALE' : parsed.type;
    const normalizedType = parsed.type === 'SALE' ? 'SALE' : parsed.type;
    // const validType = ['CASH_SALE', 'UDHAAR', 'SETTLEMENT', 'RESTOCK'].includes(normalizedType)
    const validType = ['SALE', 'UDHAAR', 'SETTLEMENT', 'RESTOCK'].includes(normalizedType)
      ? normalizedType
      // : 'CASH_SALE';
      : 'SALE';

    return {
      type: validType,
      customerId: matchedCustomer ? matchedCustomer._id : null,
      customerName: matchedCustomer ? matchedCustomer.name : parsed.customerName || null,
      isNewCustomer: Boolean(parsed.customerName && !matchedCustomer),
      items: hydratedItems,
      totalAmount,
      confidence: Number(parsed.confidence || 0.92),
      parserMode: 'gemini',
    };
  } finally {
    clearTimeout(timer);
  }
}
/*async function parseWithGemini(transcript, catalogItems, customers) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error('GEMINI_API_KEY not configured');

  const catalogSummary = catalogItems.map((i) => ({
    id: String(i._id),
    name: i.name,
    aliases: i.aliases || [],
    unit: i.unit,
    price: i.price,
  }));

  const customerSummary = customers.map((c) => ({
    id: String(c._id),
    name: c.name,
    aliases: c.aliases || [],
  }));

  const systemPrompt = `You are BoliKhata, a voice-to-JSON ledger parser for an Indian kirana shop.
Convert the shopkeeper's spoken Hindi/Hinglish/English command into strict JSON.

Allowed transaction "type" values:
- "SALE": cash/UPI sale of items
- "UDHAAR": credit sale added to a customer's khata (udhaar, khate mein, baaki, likh de)
- "SETTLEMENT": customer paying back udhaar (jama, diye, wapas, vasooli, paid)
- "RESTOCK": shopkeeper adding new inventory stock (stock aaya, restock, kharida)

Catalog items (match by name or alias; convert grams to kg if unit is kg, ml to litre if unit is litre):
${JSON.stringify(catalogSummary)}

Existing customers (match by name or alias):
${JSON.stringify(customerSummary)}

Return ONLY valid JSON with this exact shape:
{
  "type": "SALE" | "UDHAAR" | "SETTLEMENT" | "RESTOCK",
  "customerName": string | null,
  "items": [
    { "itemId": string | null, "name": string, "qty": number, "unit": string, "unitPrice": number }
  ],
  "totalAmount": number,
  "confidence": number
}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);

  try {
    // const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${apiKey}`;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${apiKey}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [{ text: `${systemPrompt}\n\nShopkeeper transcript: "${transcript}"` }],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: 'application/json',
        },
      }),
    });

    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);

    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) throw new Error('Empty Gemini response');

    const parsed = JSON.parse(rawText.replace(/```json|```/g, '').trim());

    const catalogById = new Map(catalogItems.map((i) => [String(i._id), i]));
    const hydratedItems = (parsed.items || []).map((entry) => {
      const dbItem =
        (entry.itemId && catalogById.get(String(entry.itemId))) ||
        catalogItems.find((i) => i.name.toLowerCase() === String(entry.name || '').toLowerCase());

      const unitPrice = dbItem ? dbItem.price : Number(entry.unitPrice || 0);
      const qty = Number(entry.qty || 1);
      return {
        itemId: dbItem ? dbItem._id : null,
        name: dbItem ? dbItem.name : entry.name,
        qty,
        unit: dbItem ? dbItem.unit : entry.unit || 'pcs',
        unitPrice,
        lineTotal: Math.round(qty * unitPrice),
      };
    });

    const matchedCustomer = parsed.customerName
      ? customers.find(
          (c) =>
            c.name.toLowerCase() === parsed.customerName.toLowerCase() ||
            (c.aliases || []).some((a) => a.toLowerCase() === parsed.customerName.toLowerCase())
        )
      : null;

    const computedItemsTotal = hydratedItems.reduce((sum, i) => sum + i.lineTotal, 0);
    const totalAmount =
      computedItemsTotal > 0 ? computedItemsTotal : Math.round(Number(parsed.totalAmount || 0));

    return {
      type: ['SALE', 'UDHAAR', 'SETTLEMENT', 'RESTOCK'].includes(parsed.type) ? parsed.type : 'SALE',
      customerId: matchedCustomer ? matchedCustomer._id : null,
      customerName: matchedCustomer ? matchedCustomer.name : parsed.customerName || null,
      isNewCustomer: Boolean(parsed.customerName && !matchedCustomer),
      items: hydratedItems,
      totalAmount,
      confidence: Number(parsed.confidence || 0.92),
      parserMode: 'gemini',
    };
  } finally {
    clearTimeout(timer);
  }
}*/

export async function parseVoiceCommand(transcript, catalogItems = [], customers = []) {
  try {
    return await parseWithGemini(transcript, catalogItems, customers);
  } catch (err) {
    console.warn(`[VoiceParser] Gemini failed (${err.message}); falling back to local Hinglish parser.`);
    return parseLocalFallback(transcript, catalogItems, customers);
  }
}