const BASE_URL = process.env.API_URL || 'http://localhost:3000/api';

let passed = 0;
let failed = 0;

async function test(name, fn) {
  try {
    await fn();
    console.log(`✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌ FAIL: ${name}\n   → ${err.message}`);
    failed++;
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function api(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function run() {
  console.log(`\nRunning BoliKhata API tests against ${BASE_URL}\n`);

  // --- 1. Dashboard Baseline ---
  let dashboard;
  await test('GET /dashboard returns seeded shopkeeper, items, and customers', async () => {
    const { status, data } = await api('/dashboard');
    assert(status === 200, `Expected 200, got ${status}`);
    assert(data.shopkeeper?._id, 'Missing shopkeeper');
    assert(Array.isArray(data.items) && data.items.length > 0, 'No seeded items found');
    assert(Array.isArray(data.customers) && data.customers.length > 0, 'No seeded customers found');
    dashboard = data;
  });

  if (!dashboard) {
    console.error('\nStopping early: /dashboard failed. Is the server running and seeded?');
    process.exit(1);
  }

  const sampleItem = dashboard.items[0];
  const kgItem = dashboard.items.find((i) => i.unit === 'kg' || i.unit === 'kilo') || sampleItem;
  const sampleCustomer = dashboard.customers[0];

  // --- 2. Voice Parsing (Core Intents) ---
  await test('POST /voice/parse detects SALE intent & Hinglish number words', async () => {
    const transcript = `do ${sampleItem.unit} ${sampleItem.name} diya`;
    const { status, data } = await api('/voice/parse', {
      method: 'POST',
      body: JSON.stringify({ transcript }),
    });
    assert(status === 200, `Expected 200, got ${status}`);
    assert(data.parsed.type === 'SALE', `Expected SALE, got ${data.parsed.type}`);
    assert(data.parsed.items.length >= 1, 'Expected at least 1 matched item');
    assert(data.parsed.items[0].qty === 2, `Expected qty 2, got ${data.parsed.items[0].qty}`);
    console.log(`   (parserUsed: ${data.parsed.parserUsed}, total: ₹${data.parsed.totalAmount})`);
  });

  await test('POST /voice/parse detects UDHAAR intent & existing customer', async () => {
    const transcript = `${sampleCustomer.name} ko 1 ${sampleItem.name} udhaar likh de`;
    const { status, data } = await api('/voice/parse', {
      method: 'POST',
      body: JSON.stringify({ transcript }),
    });
    assert(status === 200, `Expected 200, got ${status}`);
    assert(data.parsed.type === 'UDHAAR', `Expected UDHAAR, got ${data.parsed.type}`);
    assert(
      String(data.parsed.customerId) === String(sampleCustomer._id),
      `Expected customerId ${sampleCustomer._id}, got ${data.parsed.customerId}`
    );
  });

  await test('POST /voice/parse detects PAYMENT intent & explicit rupee amount', async () => {
    const transcript = `${sampleCustomer.name} ne 250 rupaye jama kiye`;
    const { status, data } = await api('/voice/parse', {
      method: 'POST',
      body: JSON.stringify({ transcript }),
    });
    assert(status === 200, `Expected 200, got ${status}`);
    assert(data.parsed.type === 'PAYMENT', `Expected PAYMENT, got ${data.parsed.type}`);
    assert(data.parsed.totalAmount === 250, `Expected ₹250, got ₹${data.parsed.totalAmount}`);
  });

  await test('POST /voice/parse detects RESTOCK intent', async () => {
    const transcript = `10 ${sampleItem.unit} ${sampleItem.name} stock aaya`;
    const { status, data } = await api('/voice/parse', {
      method: 'POST',
      body: JSON.stringify({ transcript }),
    });
    assert(status === 200, `Expected 200, got ${status}`);
    assert(data.parsed.type === 'RESTOCK', `Expected RESTOCK, got ${data.parsed.type}`);
  });

  // --- 3. Voice Parsing (Edge Cases) ---
  await test('Edge Case: Empty transcript returns 400', async () => {
    const { status } = await api('/voice/parse', {
      method: 'POST',
      body: JSON.stringify({ transcript: '   ' }),
    });
    assert(status === 400, `Expected 400, got ${status}`);
  });

  await test('Edge Case: Grams-to-kg conversion (500 gram -> 0.5 kg)', async () => {
    if (kgItem.unit !== 'kg' && kgItem.unit !== 'kilo') {
      console.log('   (Skipped: no kg-unit item in seed data)');
      return;
    }
    const { status, data } = await api('/voice/parse', {
      method: 'POST',
      body: JSON.stringify({ transcript: `500 gram ${kgItem.name} de do` }),
    });
    assert(status === 200, `Expected 200, got ${status}`);
    const matched = data.parsed.items.find((i) => String(i.itemId) === String(kgItem._id));
    assert(matched, `Failed to match ${kgItem.name}`);
    assert(matched.qty === 0.5, `Expected 0.5 kg, got ${matched.qty}`);
  });

  await test('Edge Case: Low-stock warning triggers when requested qty exceeds stock', async () => {
    const hugeQty = (sampleItem.stock || 10) + 500;
    const { status, data } = await api('/voice/parse', {
      method: 'POST',
      body: JSON.stringify({ transcript: `${hugeQty} ${sampleItem.name} becha` }),
    });
    assert(status === 200, `Expected 200, got ${status}`);
    assert(
      data.warnings.some((w) => w.toLowerCase().includes('low stock')),
      `Expected low stock warning, got: ${JSON.stringify(data.warnings)}`
    );
  });

  await test('Edge Case: UDHAAR with no customer name returns a warning', async () => {
    const { status, data } = await api('/voice/parse', {
      method: 'POST',
      body: JSON.stringify({ transcript: `1 ${sampleItem.name} udhaar likh de` }),
    });
    assert(status === 200, `Expected 200, got ${status}`);
    assert(
      data.warnings.some((w) => w.toLowerCase().includes('customer')),
      `Expected missing customer warning, got: ${JSON.stringify(data.warnings)}`
    );
  });

  // --- 4. Confirm + Undo Mutation & Reversal Cycle ---
  const initialStock = sampleItem.stock;
  const initialBalance = sampleCustomer.balance || 0;
  const testQty = 2;
  const expectedTotal = Math.round(testQty * sampleItem.price);
  let createdTxId;

  await test('POST /transactions/confirm (UDHAAR) decrements stock & increments balance', async () => {
    const { status, data } = await api('/transactions/confirm', {
      method: 'POST',
      body: JSON.stringify({
        type: 'UDHAAR',
        transcript: 'automated test udhaar',
        customerId: sampleCustomer._id,
        items: [
          {
            itemId: sampleItem._id,
            name: sampleItem.name,
            qty: testQty,
            unit: sampleItem.unit,
            unitPrice: sampleItem.price,
          },
        ],
        totalAmount: expectedTotal,
        paymentMode: 'UDHAAR',
      }),
    });
    assert(status === 201, `Expected 201, got ${status}: ${JSON.stringify(data)}`);
    createdTxId = data.transaction._id;

    // Verify DB state via /dashboard
    const { data: after } = await api('/dashboard');
    const updatedItem = after.items.find((i) => String(i._id) === String(sampleItem._id));
    const updatedCust = after.customers.find((c) => String(c._id) === String(sampleCustomer._id));

    assert(
      updatedItem.stock === initialStock - testQty,
      `Stock mismatch: expected ${initialStock - testQty}, got ${updatedItem.stock}`
    );
    assert(
      updatedCust.balance === initialBalance + expectedTotal,
      `Balance mismatch: expected ${initialBalance + expectedTotal}, got ${updatedCust.balance}`
    );
  });

  await test('POST /transactions/:id/undo restores stock & customer balance exactly', async () => {
    const { status, data } = await api(`/transactions/${createdTxId}/undo`, {
      method: 'POST',
    });
    assert(status === 200, `Expected 200, got ${status}`);
    assert(data.transaction.isUndone === true, 'Transaction not marked isUndone: true');

    const { data: after } = await api('/dashboard');
    const restoredItem = after.items.find((i) => String(i._id) === String(sampleItem._id));
    const restoredCust = after.customers.find((c) => String(c._id) === String(sampleCustomer._id));

    assert(restoredItem.stock === initialStock, `Stock not restored: expected ${initialStock}, got ${restoredItem.stock}`);
    assert(restoredCust.balance === initialBalance, `Balance not restored: expected ${initialBalance}, got ${restoredCust.balance}`);
  });

  // --- 5. Transaction Validation Edge Cases ---
  await test('Edge Case: Double-undo on same transaction returns 400', async () => {
    const { status } = await api(`/transactions/${createdTxId}/undo`, { method: 'POST' });
    assert(status === 400, `Expected 400 on double undo, got ${status}`);
  });

  await test('Edge Case: Confirming UDHAAR without customer returns 400', async () => {
    const { status } = await api('/transactions/confirm', {
      method: 'POST',
      body: JSON.stringify({ type: 'UDHAAR', items: [], totalAmount: 100 }),
    });
    assert(status === 400, `Expected 400, got ${status}`);
  });

  await test('Edge Case: Invalid transaction type returns 400', async () => {
    const { status } = await api('/transactions/confirm', {
      method: 'POST',
      body: JSON.stringify({ type: 'INVALID_TYPE', totalAmount: 50 }),
    });
    assert(status === 400, `Expected 400, got ${status}`);
  });

  await test('Edge Case: Undo with non-existent ObjectId returns 404', async () => {
    const { status } = await api('/transactions/000000000000000000000000/undo', {
      method: 'POST',
    });
    assert(status === 404, `Expected 404, got ${status}`);
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed.\n`);
  process.exit(failed > 0 ? 1 : 0);
}

run();