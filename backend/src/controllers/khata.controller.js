import { Shopkeeper } from '../models/shopkeeper.model.js';
import { Item } from '../models/items.model.js';
import { Customer } from '../models/customer.model.js';
import { Transaction } from '../models/transaction.model.js';
import { parseVoiceCommand } from '../services/voiceParser.service.js';

const LOW_STOCK_THRESHOLD = 10;
const VALID_TYPES = ['SALE', 'UDHAAR', 'SETTLEMENT', 'RESTOCK'];

// 1. GET /api/dashboard
export async function getDashboard(req, res) {
  try {
    const shopkeeper = await Shopkeeper.findOne();
    if (!shopkeeper) {
      return res.status(404).json({ error: 'No shopkeeper found. Run seed.js first.' });
    }

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const [items, customers, recentTransactions, todayTransactions] = await Promise.all([
      Item.find().sort({ name: 1 }),
      Customer.find().sort({ currentBalance: -1, name: 1 }),
      Transaction.find()
        .sort({ createdAt: -1 })
        .limit(20)
        .populate('customerId', 'name phone currentBalance'),
      Transaction.find({
        isUndone: { $ne: true },
        createdAt: { $gte: startOfToday },
      }),
    ]);

    const todaySales = todayTransactions
      .filter((t) => t.type === 'SALE')
      .reduce((sum, t) => sum + (t.totalAmount || 0), 0);

    const todayUdhaar = todayTransactions
      .filter((t) => t.type === 'UDHAAR')
      .reduce((sum, t) => sum + (t.totalAmount || 0), 0);

    const todayPayments = todayTransactions
      .filter((t) => t.type === 'SETTLEMENT')
      .reduce((sum, t) => sum + (t.totalAmount || 0), 0);

    const totalPendingUdhaar = customers.reduce(
      (sum, c) => sum + Math.max(0, c.currentBalance || 0),
      0
    );

    const lowStockItems = items.filter((item) => (item.stockQty ?? 0) <= LOW_STOCK_THRESHOLD);

    return res.json({
      shopkeeper,
      summary: {
        todaySales,
        todayUdhaar,
        todayPayments,
        totalPendingUdhaar,
        lowStockCount: lowStockItems.length,
        totalCustomers: customers.length,
        totalItems: items.length,
      },
      lowStockItems,
      items,
      customers,
      recentTransactions,
    });
  } catch (err) {
    console.error('[getDashboard]', err);
    return res.status(500).json({ error: 'Failed to load dashboard data' });
  }
}

// 2. POST /api/voice/parse
export async function parseVoice(req, res) {
  try {
    const { transcript } = req.body;
    if (!transcript || !transcript.trim()) {
      return res.status(400).json({ error: 'Transcript is required' });
    }

    // Fetch catalog + customers to pass to the parser
    const [items, customers] = await Promise.all([Item.find(), Customer.find()]);
    const parsed = await parseVoiceCommand(transcript.trim(), items, customers);

    const warnings = [];

    //  Bug 1 fix: Re-fetch fresh stock for matched items only, so we never
    //   compare against a stale snapshot taken before Gemini responded.
    //  Bug 2 fix: Warn when an item returned by the parser has no itemId
    //   (not found in catalog) instead of silently skipping it.
    if (parsed.type === 'SALE' || parsed.type === 'UDHAAR') {
      const matchedIds = parsed.items
        .filter((line) => line.itemId)
        .map((line) => line.itemId);

      // Fresh DB read — only the items we actually need
      const freshItems = matchedIds.length > 0
        ? await Item.find({ _id: { $in: matchedIds } })
        : [];

      const freshItemMap = new Map(freshItems.map((i) => [String(i._id), i]));

      for (const line of parsed.items) {
        if (!line.itemId) {
          // Bug 2: item not recognised in catalog at all
          warnings.push(`"${line.name}" was not found in your catalog — verify the item before confirming.`);
          continue;
        }

        const dbItem = freshItemMap.get(String(line.itemId));
        if (dbItem && dbItem.stockQty < line.qty) {
          // Bug 1: using fresh stock figure, not the stale pre-parse snapshot
          warnings.push(`Low stock: ${dbItem.name} has only ${dbItem.stockQty} ${dbItem.unit} left.`);
        }
      }
    }

    //  Bug 3 fix: Use a stronger, accurate warning for SETTLEMENT (which will
    //   actually be rejected by confirmTransaction, not just warned).
    if (parsed.type === 'SETTLEMENT' && !parsed.customerName) {
      warnings.push('Customer name is required for SETTLEMENT — this transaction will be rejected without one.');
    } else if (parsed.type === 'UDHAAR' && !parsed.customerName) {
      warnings.push('Customer name not detected. Please select or enter a customer before confirming.');
    }

    return res.json({
      transcript: transcript.trim(),
      parsed,
      warnings,
    });
  } catch (err) {
    console.error('[parseVoice]', err);
    return res.status(500).json({ error: 'Failed to parse voice command' });
  }
}

// 3. POST /api/transactions/confirm
export async function confirmTransaction(req, res) {
  try {
    const {
      type,
      transcript = '',
      rawTranscript,
      customerId,
      customerName,
      items = [],
      totalAmount,
      parserMode = 'gemini',
    } = req.body;

    const normalizedType = type === 'SALE' ? 'SALE' : type;

    if (!VALID_TYPES.includes(normalizedType)) {
      return res.status(400).json({ error: 'Invalid transaction type' });
    }

    // 1. Resolve customer (instantiate in memory if new—do not save yet)
    let customerDoc = null;
    let isNewCustomer = false;

    if (customerId) {
      customerDoc = await Customer.findById(customerId);
    } else if (customerName && customerName.trim()) {
      const trimmed = customerName.trim();
      const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      customerDoc = await Customer.findOne({
        $or: [
          { name: new RegExp(`^${escaped}$`, 'i') },
          { aliases: new RegExp(`^${escaped}$`, 'i') },
        ],
      });

      if (!customerDoc && (normalizedType === 'UDHAAR' || normalizedType === 'SETTLEMENT')) {
        customerDoc = new Customer({
          name: trimmed,
          aliases: [trimmed.toLowerCase()],
          currentBalance: 0,
        });
        isNewCustomer = true;
      }
    }

    if ((normalizedType === 'UDHAAR' || normalizedType === 'SETTLEMENT') && !customerDoc) {
      return res
        .status(400)
        .json({ error: 'Customer is required for UDHAAR or SETTLEMENT transactions' });
    }

    // 2. Normalize items and compute final total (no DB writes yet)
    const normalizedItems = items.map((line) => {
      const qty = Number(line.qty || 0);
      const unitPrice = Number(line.unitPrice || 0);
      return {
        itemId: line.itemId || undefined,
        name: line.name,
        qty,
        unit: line.unit || 'pcs',
        unitPrice,
        lineTotal: Math.round(qty * unitPrice),
      };
    });

    const itemsSum = normalizedItems.reduce((sum, i) => sum + i.lineTotal, 0);
    const finalTotal = Number(totalAmount) > 0 ? Math.round(Number(totalAmount)) : itemsSum;

    // 3. Build and validate draft documents BEFORE mutating anything
    const txDraft = new Transaction({
      customerId: customerDoc ? customerDoc._id : undefined,
      customerName: customerDoc ? customerDoc.name : customerName || undefined,
      type: normalizedType,
      rawTranscript: rawTranscript || transcript,
      items: normalizedItems,
      totalAmount: finalTotal,
      parserMode,
      isUndone: false,
    });

    if (isNewCustomer) {
      await customerDoc.validate();
    }
    await txDraft.validate();

    // 4. All validations passed — apply inventory mutations
    for (const line of normalizedItems) {
      if (line.qty <= 0) continue;
      const delta =
        normalizedType === 'RESTOCK'
          ? line.qty
          : normalizedType === 'SALE' || normalizedType === 'UDHAAR'
            ? -line.qty
            : 0;
      if (delta === 0) continue;

      if (line.itemId) {
        await Item.findByIdAndUpdate(line.itemId, { $inc: { stockQty: delta } });
      } else if (line.name) {
        await Item.findOneAndUpdate({ name: line.name }, { $inc: { stockQty: delta } });
      }
    }

    // 5. Apply customer balance mutation and persist customer
    if (customerDoc) {
      if (finalTotal > 0) {
        if (normalizedType === 'UDHAAR') {
          customerDoc.currentBalance = (customerDoc.currentBalance || 0) + finalTotal;
        } else if (normalizedType === 'SETTLEMENT') {
          customerDoc.currentBalance = (customerDoc.currentBalance || 0) - finalTotal;
        }
      }
      if (
        isNewCustomer ||
        (finalTotal > 0 && (normalizedType === 'UDHAAR' || normalizedType === 'SETTLEMENT'))
      ) {
        await customerDoc.save();
      }
    }

    // 6. Save validated transaction
    const transaction = await txDraft.save();

    return res.status(201).json({
      message: 'Transaction recorded',
      transaction,
      updatedCustomer: customerDoc,
    });
  } catch (err) {
    console.error('[confirmTransaction]', err);
    if (err.name === 'ValidationError') {
      return res.status(400).json({ error: err.message });
    }
    return res.status(500).json({ error: 'Failed to confirm transaction' });
  }
}

// 4. POST /api/transactions/:id/undo
export async function undoTransaction(req, res) {
  try {
    const { id } = req.params;
    const tx = await Transaction.findById(id);

    if (!tx) return res.status(404).json({ error: 'Transaction not found' });
    if (tx.isUndone) return res.status(400).json({ error: 'Transaction is already undone' });

    // 1. Reverse inventory mutations
    for (const line of tx.items || []) {
      if (!line.qty) continue;
      const reverseDelta =
        tx.type === 'RESTOCK'
          ? -line.qty
          : tx.type === 'SALE' || tx.type === 'UDHAAR'
            ? line.qty
            : 0;

      if (reverseDelta !== 0) {
        if (line.itemId) {
          await Item.findByIdAndUpdate(line.itemId, { $inc: { stockQty: reverseDelta } });
        } else if (line.name) {
          await Item.findOneAndUpdate({ name: line.name }, { $inc: { stockQty: reverseDelta } });
        }
      }
    }

    // 2. Reverse customer balance mutation
    let updatedCustomer = null;
    if (tx.customerId && tx.totalAmount > 0) {
      const balanceDelta =
        tx.type === 'UDHAAR'
          ? -tx.totalAmount
          : tx.type === 'SETTLEMENT'
            ? tx.totalAmount
            : 0;
      if (balanceDelta !== 0) {
        updatedCustomer = await Customer.findByIdAndUpdate(
          tx.customerId,
          { $inc: { currentBalance: balanceDelta } },
          { new: true }
        );
      }
    }

    // 3. Mark transaction undone
    tx.isUndone = true;
    await tx.save();

    return res.json({
      message: 'Transaction undone successfully',
      transaction: tx,
      updatedCustomer,
    });
  } catch (err) {
    console.error('[undoTransaction]', err);
    return res.status(500).json({ error: 'Failed to undo transaction' });
  }
}