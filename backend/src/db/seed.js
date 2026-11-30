import { Shopkeeper } from '../models/shopkeeper.model.js';
import { Item } from '../models/items.model.js';
import { Customer } from '../models/customer.model.js';
import { Transaction } from '../models/transaction.model.js';

const DEFAULT_ITEMS = [
    { name: 'Aashirvaad Atta', aliases: ['atta', 'aata', 'flour', 'gehu'], unit: 'kg', price: 48, stockQty: 40 },
    { name: 'Sugar', aliases: ['cheeni', 'chini', 'shakkar', 'sugar'], unit: 'kg', price: 44, stockQty: 30 },
    { name: 'Amul Taaza Milk', aliases: ['doodh', 'dudh', 'milk', 'amul'], unit: 'litre', price: 54, stockQty: 20 },
    { name: 'Maggi Noodles', aliases: ['maggi', 'maggie', 'noodles'], unit: 'packet', price: 14, stockQty: 60 },
    { name: 'Fortune Mustard Oil', aliases: ['tel', 'oil', 'sarso tel', 'mustard oil'], unit: 'litre', price: 165, stockQty: 18 },
    { name: 'Basmati Rice', aliases: ['chawal', 'rice', 'basmati'], unit: 'kg', price: 90, stockQty: 35 },
    { name: 'Toor Dal', aliases: ['dal', 'daal', 'toor dal', 'arhar'], unit: 'kg', price: 145, stockQty: 25 },
    { name: 'Tata Salt', aliases: ['namak', 'salt', 'tata namak'], unit: 'packet', price: 28, stockQty: 45 },
    { name: 'Tata Tea Gold', aliases: ['chai', 'chai patti', 'tea', 'patti'], unit: 'packet', price: 120, stockQty: 22 },
    { name: 'Parle-G Biscuit Oreo GoodDay', aliases: ['parle g', 'parleg', 'biscuit', 'biskut', 'oreo', 'goodday'], unit: 'packet', price: 10, stockQty: 80 },
    { name: 'Dettol Soap Cinthol Lux', aliases: ['sabun', 'soap', 'dettol', 'cinthol', 'lux'], unit: 'pcs', price: 38, stockQty: 30 },
    { name: 'Eggs', aliases: ['anda', 'ande', 'anday', 'egg', 'eggs'], unit: 'pcs', price: 7, stockQty: 90 },
];

const DEFAULT_CUSTOMERS = [
    { name: 'Ramesh Sharma', aliases: ['ramesh', 'sharma ji'], phone: '9876543210', currentBalance: 320 },
    { name: 'Sunita Devi', aliases: ['sunita', 'sunita ji', 'aunty'], phone: '9876543211', currentBalance: 145 },
    { name: 'Raju Verma', aliases: ['raju', 'verma'], phone: '9876543212', currentBalance: 580 },
    { name: 'Anita Patel', aliases: ['anita', 'patel'], phone: '9876543213', currentBalance: 0 },
];

export const seedDatabase = async () => {
    const existingShop = await Shopkeeper.countDocuments();
    if (existingShop === 0) {
        await Shopkeeper.create({
            name: 'Mahesh Gupta',
            shopName: 'Gupta Kirana & General Store',
            language: 'hinglish',
        });
    }

    const existingItems = await Item.countDocuments();
    if (existingItems === 0) {
        await Item.insertMany(DEFAULT_ITEMS);
        console.log(`Seeded ${DEFAULT_ITEMS.length} kirana items.`);
    }

    const existingCustomers = await Customer.countDocuments();
    if (existingCustomers === 0) {
        const createdCustomers = await Customer.insertMany(DEFAULT_CUSTOMERS);
        console.log(`Seeded ${createdCustomers.length} customers.`);

        // Seed 2 starter audit records so the dashboard isn't blank on first load
        await Transaction.insertMany([
            {
                type: 'UDHAAR',
                customerId: createdCustomers[0]._id,
                customerName: createdCustomers[0].name,
                items: [
                    { name: 'Aashirvaad Atta', qty: 5, unit: 'kg', unitPrice: 48, lineTotal: 240 },
                    { name: 'Parle-G Biscuit', qty: 8, unit: 'packet', unitPrice: 10, lineTotal: 80 },
                ],
                totalAmount: 320,
                rawTranscript: 'Ramesh ke khate mein 5 kilo aata aur 8 Parle-G likh do',
                parserMode: 'gemini',
            },
            {
                type: 'SETTLEMENT',
                customerId: createdCustomers[1]._id,
                customerName: createdCustomers[1].name,
                items: [],
                totalAmount: 200,
                rawTranscript: 'Sunita ji ne 200 rupay jama karwaye',
                parserMode: 'gemini',
            },
        ]);
    }
};