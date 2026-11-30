import mongoose from 'mongoose';

const transactionItemSchema = new mongoose.Schema(
  {
    itemId: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'Item' 
    },
    name: { 
        type: String, 
        required: true 
    },
    qty: { 
        type: Number, 
        required: true 
    },
    unit: { 
        type: String, 
        default: 'pcs' 
    },
    unitPrice: { 
        type: Number, 
        required: true 
    },
    lineTotal: { 
        type: Number, 
        required: true 
    }
  },
  { _id: false }
);



const transactionSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['UDHAAR', 'SETTLEMENT', 'SALE', 'RESTOCK'],
      required: true,
    },
    customerId: { 
        type: mongoose.Schema.Types.ObjectId, 
        ref: 'Customer', 
        default: null 
    },
    customerName: { 
        type: String, 
        default: 'Walk-in Customer' 
    },
    items: [transactionItemSchema],
    totalAmount: { 
        type: Number, 
        required: true, min: 0 
    },
    rawTranscript: { 
        type: String, 
        default: '' 
    },
    parserMode: { 
        type: String, 
        enum: ['gemini', 'fallback', 'manual'], 
        default: 'gemini' 
    },
    isUndone: { 
        type: Boolean, 
        default: false 
    }
  },
  { timestamps: true }
);

export const Transaction = mongoose.model('Transaction', transactionSchema);